import Phaser from 'phaser';
import { BLOOD, BLOOD_GLOW } from '../data/balance';
import { DEPTHS } from '../game/constants';
import { TEXTURES } from '../utils/assetKeys';
import { BLOOD_GLOW_TEXTURES, ensureBloodGlowTextures, type BloodArtBox } from './bloodGlow';
import { nearestGlow } from './glowSelection';

interface GlowState {
  drops: Set<BloodPickup>; selected: Set<BloodPickup>; nextSelection: number;
  pulse: number; sparkle: number; reduced: boolean;
}
const states = new WeakMap<Phaser.Scene, GlowState>();
function sharedGlow(scene: Phaser.Scene): GlowState {
  const previous = states.get(scene);
  if (previous) return previous;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state: GlowState = { drops: new Set(), selected: new Set(), nextSelection: 0,
    pulse: 0.5, sparkle: 0, reduced: media.matches };
  states.set(scene, state);
  const preference = () => { state.reduced = media.matches; };
  media.addEventListener('change', preference);
  const update = (time: number) => {
    state.pulse = state.reduced ? 0.5 : (1 - Math.cos(time * Math.PI * 2 / BLOOD_GLOW.rimPeriodMs)) / 2;
    state.sparkle = state.reduced ? 0 : Math.max(0, Math.sin(time * Math.PI * 2 / 2100)) ** 16;
    if (time < state.nextSelection) return;
    state.nextSelection = time + 200;
    const player = (scene as Phaser.Scene & { player?: { x: number; y: number } }).player;
    const selected = nearestGlow([...state.drops], player?.x ?? 640, player?.y ?? 360);
    for (const drop of state.selected) if (!selected.has(drop)) drop.setGlow(false);
    for (const drop of selected) if (!state.selected.has(drop)) drop.setGlow(true);
    state.selected = selected;
  };
  scene.events.on(Phaser.Scenes.Events.UPDATE, update);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.UPDATE, update);
    media.removeEventListener('change', preference);
    states.delete(scene);
  });
  return state;
}
/** A single shared phase drives glow and bob; at most 40 drops own glow images. */
export class BloodPickup extends Phaser.Physics.Arcade.Sprite {
  readonly amount = BLOOD.dropletValue;
  /** Set once the fly-to-bar tween has claimed this droplet. */
  collecting = false;

  private parts: Phaser.GameObjects.Image[] = [];
  private readonly art: BloodArtBox;
  private readonly glow: GlowState;
  private restingY: number | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, TEXTURES.blood);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTHS.pickup).setScale(BLOOD.dropletScale).setCircle(11, 30, 18);
    this.art = ensureBloodGlowTextures(scene);
    this.glow = sharedGlow(scene);
    this.glow.drops.add(this);
  }

  setGlow(enabled: boolean): void {
    if (!enabled) { this.parts.forEach(part => part.destroy()); this.parts = []; return; }
    if (this.parts.length || !this.active) return;
    const k = BLOOD_GLOW;
    this.parts = [
      this.scene.add.image(this.x, this.y, BLOOD_GLOW_TEXTURES.outline).setTint(k.outlineColor).setAlpha(k.outlineAlpha),
      this.scene.add.image(this.x, this.y, BLOOD_GLOW_TEXTURES.rim).setTint(k.rimColor),
      this.scene.add.image(this.x, this.y, BLOOD_GLOW_TEXTURES.halo).setTint(k.haloColor).setBlendMode(Phaser.BlendModes.ADD)
        .setDisplaySize(this.art.h * BLOOD.dropletScale * k.haloSize, this.art.h * BLOOD.dropletScale * k.haloSize),
      this.scene.add.image(this.x, this.y, BLOOD_GLOW_TEXTURES.star).setTint(k.twinkleColor).setBlendMode(Phaser.BlendModes.ADD),
    ];
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    if (this.restingY !== null && !this.collecting) this.y = this.restingY - (this.glow.reduced ? 0 : this.glow.pulse * 4);
    if (!this.parts.length) return;
    const [outline, rim, halo, star] = this.parts;
    const s = this.scaleX, k = BLOOD_GLOW, p = this.glow.pulse;
    const ox = (this.art.cx - this.art.frameW / 2) * s;
    const oy = (this.art.cy - this.art.frameH / 2) * s;
    outline.setPosition(this.x, this.y).setScale(s).setDepth(this.depth - 0.005);
    rim.setPosition(this.x, this.y).setScale(s).setDepth(this.depth - 0.01).setAlpha(k.rimAlphaMax - p * (k.rimAlphaMax - k.rimAlphaMin));
    halo.setPosition(this.x + ox, this.y + oy).setDepth(this.depth - 0.02)
      .setAlpha(k.haloAlphaMin + p * (k.haloAlphaMax - k.haloAlphaMin)).setVisible(!this.collecting);
    star.setPosition(this.x + ox + this.art.w * 0.3 * s, this.y + oy - this.art.h * 0.32 * s)
      .setDepth(this.depth + 0.01).setScale(this.glow.sparkle * k.twinkleSize / 15)
      .setVisible(!this.collecting && !this.glow.reduced);
  }

  override destroy(fromScene?: boolean): void {
    this.glow?.drops.delete(this);
    this.glow?.selected.delete(this);
    this.setGlow(false);
    super.destroy(fromScene);
  }

  settleAt(x: number, y: number): void {
    this.scene.tweens.add({ targets: this, x, y, duration: 220, ease: 'Quad.easeOut',
      onComplete: () => { if (this.active) this.restingY = y; } });
  }
}
