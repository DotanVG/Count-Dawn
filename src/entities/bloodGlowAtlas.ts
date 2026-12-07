import Phaser from 'phaser';
import { BLOOD, BLOOD_GLOW } from '../data/balance';
import { TEXTURES } from '../utils/assetKeys';
import { BLOOD_GLOW_TEXTURES, ensureBloodGlowTextures } from './bloodGlow';
import { GLOW_PULSE_LEVELS, GLOW_SPARKLE_LEVELS } from './glowSelection';

const ATLAS = 'tex-blood-glow-atlas';
const FRAME_COUNT = GLOW_PULSE_LEVELS * (GLOW_SPARKLE_LEVELS + 1);

/** One bake/upload per TextureManager; all drops use the same ordinary sprite atlas. */
export function ensureBloodGlowAtlas(scene: Phaser.Scene): Phaser.Textures.Frame[] {
  if (scene.textures.exists(ATLAS)) {
    const atlas = scene.textures.get(ATLAS);
    return Array.from({ length: FRAME_COUNT }, (_, i) => atlas.get(i));
  }
  const art = ensureBloodGlowTextures(scene);
  const k = BLOOD_GLOW;
  const source = scene.textures.get(TEXTURES.blood).getSourceImage() as HTMLImageElement;
  const haloSize = art.h * k.haloSize;
  const starSize = k.twinkleSize / BLOOD.dropletScale;
  const starX = art.cx + art.w * 0.3, starY = art.cy - art.h * 0.32;
  const rimPad = k.rimPx + 2;
  const left = Math.floor(Math.min(-rimPad, art.cx - haloSize / 2, starX - starSize / 2)) - 2;
  const top = Math.floor(Math.min(-rimPad, art.cy - haloSize / 2, starY - starSize / 2)) - 2;
  const width = Math.ceil(Math.max(art.frameW + rimPad, art.cx + haloSize / 2, starX + starSize / 2)) - left + 2;
  const height = Math.ceil(Math.max(art.frameH + rimPad, art.cy + haloSize / 2, starY + starSize / 2)) - top + 2;
  // Near-square packing keeps the current 64px art below even a 2048px
  // texture limit, instead of laying all 17 pulse levels in one wide row.
  const columns = Math.ceil(Math.sqrt(FRAME_COUNT * height / width));
  const atlas = scene.textures.createCanvas(ATLAS, columns * width, Math.ceil(FRAME_COUNT / columns) * height)!;
  const ctx = atlas.getContext();
  ctx.imageSmoothingEnabled = false;

  // Tint masks once with the native Canvas API, rather than per-drop images/FX.
  const tinted = (key: string, color: number) => {
    const image = scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const c = canvas.getContext('2d')!;
    c.drawImage(image, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    c.fillRect(0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const outline = tinted(BLOOD_GLOW_TEXTURES.outline, k.outlineColor);
  const rim = tinted(BLOOD_GLOW_TEXTURES.rim, k.rimColor);
  const halo = tinted(BLOOD_GLOW_TEXTURES.halo, k.haloColor);
  const star = tinted(BLOOD_GLOW_TEXTURES.star, k.twinkleColor);
  const frames: Phaser.Textures.Frame[] = [];
  for (let row = 0; row <= GLOW_SPARKLE_LEVELS; row++) {
    for (let level = 0; level < GLOW_PULSE_LEVELS; level++) {
      const pulse = level / (GLOW_PULSE_LEVELS - 1);
      const flying = row === GLOW_SPARKLE_LEVELS;
      const index = row * GLOW_PULSE_LEVELS + level;
      const x = index % columns * width, y = Math.floor(index / columns) * height;
      ctx.save();
      ctx.translate(x - left, y - top);
      if (!flying) {
        // Precomposited alpha halo avoids a separate additive render pass.
        ctx.globalAlpha = k.haloAlphaMin + pulse * (k.haloAlphaMax - k.haloAlphaMin);
        ctx.drawImage(halo, art.cx - haloSize / 2, art.cy - haloSize / 2, haloSize, haloSize);
      }
      ctx.globalAlpha = k.rimAlphaMax - pulse * (k.rimAlphaMax - k.rimAlphaMin);
      ctx.drawImage(rim, -rimPad, -rimPad);
      ctx.globalAlpha = k.outlineAlpha;
      ctx.drawImage(outline, -rimPad, -rimPad);
      ctx.globalAlpha = 1;
      ctx.drawImage(source, 0, 0);
      if (!flying && row > 0) {
        const size = starSize * row / (GLOW_SPARKLE_LEVELS - 1);
        ctx.drawImage(star, starX - size / 2, starY - size / 2, size, size);
      }
      ctx.restore();
      const frame = atlas.add(index, 0, x, y, width, height)!;
      // Padding extends the rendered quad without moving/resizing the original
      // sprite or its Arcade circle (including during the collection scale tween).
      frame.setTrim(art.frameW, art.frameH, left, top, width, height);
      frames.push(frame);
    }
  }
  atlas.refresh();
  return frames;
}
