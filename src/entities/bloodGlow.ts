import Phaser from 'phaser';
import { BLOOD_GLOW } from '../data/balance';
import { TEXTURES } from '../utils/assetKeys';

/**
 * Derived textures for collectible-blood emphasis. Built once, lazily, from
 * whatever TEXTURES.blood actually is (Romi's 64x64 droplet, or the generated
 * placeholder if her art is ever missing), so nothing here needs a new asset.
 */
export const BLOOD_GLOW_TEXTURES = {
  outline: 'tex-blood-outline',
  rim: 'tex-blood-rim',
  halo: 'tex-blood-halo',
  star: 'tex-blood-star',
} as const;

export interface BloodArtBox {
  /** Centre / size of the droplet's opaque pixels, in SOURCE px, from the frame's top-left. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Source frame size. */
  frameW: number;
  frameH: number;
}

let artBox: BloodArtBox | null = null;

export function ensureBloodGlowTextures(scene: Phaser.Scene): BloodArtBox {
  if (artBox && scene.textures.exists(BLOOD_GLOW_TEXTURES.outline)) return artBox;

  const src = scene.textures.get(TEXTURES.blood).getSourceImage() as CanvasImageSource & {
    width: number;
    height: number;
  };
  const fw = src.width;
  const fh = src.height;

  // Opaque bounding box of the droplet.
  const probe = document.createElement('canvas');
  probe.width = fw;
  probe.height = fh;
  const pctx = probe.getContext('2d', { willReadFrequently: true })!;
  pctx.drawImage(src, 0, 0);
  const px = pctx.getImageData(0, 0, fw, fh).data;
  let minX = fw, minY = fh, maxX = -1, maxY = -1;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      if (px[(y * fw + x) * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) { minX = 0; minY = 0; maxX = fw - 1; maxY = fh - 1; }
  artBox = {
    cx: (minX + maxX + 1) / 2,
    cy: (minY + maxY + 1) / 2,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    frameW: fw,
    frameH: fh,
  };

  // Outline + rim: the droplet's silhouette dilated by outlinePx / rimPx, flat
  // white (tinted at use). Padded equally on every side, so a sprite centred on
  // the same point as the droplet lines up with no offset maths.
  const pad = BLOOD_GLOW.rimPx + 2;
  const dilated = (key: string, radius: number) => {
    const tex = scene.textures.createCanvas(key, fw + pad * 2, fh + pad * 2);
    if (!tex) return;
    const ctx = tex.getContext();
    for (let a = 0; a < 24; a++) {
      const t = (a / 24) * Math.PI * 2;
      ctx.drawImage(src, pad + Math.round(Math.cos(t) * radius), pad + Math.round(Math.sin(t) * radius));
    }
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, fw + pad * 2, fh + pad * 2);
    tex.refresh();
  };
  dilated(BLOOD_GLOW_TEXTURES.outline, BLOOD_GLOW.outlinePx);
  dilated(BLOOD_GLOW_TEXTURES.rim, BLOOD_GLOW.rimPx);

  // Halo: soft radial falloff, white, tinted + ADD-blended at use.
  const halo = scene.textures.createCanvas(BLOOD_GLOW_TEXTURES.halo, 64, 64);
  if (halo) {
    const ctx = halo.getContext();
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    halo.refresh();
    halo.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  // Twinkle: pixel-art four-point sparkle, 1px core, arms tapering out.
  const star = scene.textures.createCanvas(BLOOD_GLOW_TEXTURES.star, 15, 15);
  if (star) {
    const ctx = star.getContext();
    ctx.fillStyle = '#ffffff';
    for (let off = 1; off <= 7; off++) {
      const thick = off <= 2 ? 3 : 1; // fat near the core, one-pixel hairline tips
      const half = (thick - 1) / 2;
      ctx.fillRect(7 + off, 7 - half, 1, thick);
      ctx.fillRect(7 - off, 7 - half, 1, thick);
      ctx.fillRect(7 - half, 7 + off, thick, 1);
      ctx.fillRect(7 - half, 7 - off, thick, 1);
    }
    ctx.fillRect(6, 6, 3, 3); // bright centre
    star.refresh();
  }

  return artBox;
}
