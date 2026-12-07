import Phaser from 'phaser';
import { BLOOD, BLOOD_GLOW } from '../data/balance';
import { DEPTHS } from '../game/constants';
import { TEXTURES } from '../utils/assetKeys';
import { ensureBloodGlowAtlas } from './bloodGlowAtlas';
import { GLOW_PHASES, glowFrame, glowPulse, shouldGlow, sparkleLevel } from './glowSelection';

interface GlowState {
  drops: Set<BloodPickup>;
  pulse: number;
  sparkles: Uint8Array;
  reduced: boolean;
  nextPhase: number;
  frames: Phaser.Textures.Frame[];
}
const states = new WeakMap<Phaser.Scene, GlowState>();

function sharedGlow(scene: Phaser.Scene): GlowState {
  const previous = states.get(scene);
  if (previous) return previous;
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  const state: GlowState = { drops: new Set(), pulse: 0.5, sparkles: new Uint8Array(GLOW_PHASES),
    reduced: media.matches, nextPhase: 0, frames: ensureBloodGlowAtlas(scene) };
  states.set(scene, state);
  const preference = () => { state.reduced = media.matches; };
  media.addEventListener('change', preference);
  const update = (time: number) => {
    if (!state.drops.size) return;
    state.pulse = glowPulse(time, BLOOD_GLOW.rimPeriodMs, state.reduced);
    for (let phase = 0; phase < GLOW_PHASES; phase++) {
      state.sparkles[phase] = sparkleLevel(time, phase, state.reduced);
    }
    // Four bounds comparisons per drop; no sort, selection arrays, cap, or
    // object churn at camera edges. All animation uses this one shared batch.
    const view = scene.cameras.main.worldView;
    for (const drop of state.drops) drop.updateGlow(view);
  };
  scene.events.on(Phaser.Scenes.Events.UPDATE, update);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.events.off(Phaser.Scenes.Events.UPDATE, update);
    media.removeEventListener('change', preference);
    state.drops.clear();
    states.delete(scene);
  });
  return state;
}

/** A single sprite per drop, with shared baked glow frames and no glow tweens. */
export class BloodPickup extends Phaser.Physics.Arcade.Sprite {
  readonly amount = BLOOD.dropletValue;
  /** Set once the fly-to-bar tween has claimed this droplet. */
  collecting = false;
  glowing = false;

  private readonly glow: GlowState;
  private readonly phase: number;
  private readonly plainFrame: Phaser.Textures.Frame;
  private restingY: number | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, TEXTURES.blood);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTHS.pickup).setScale(BLOOD.dropletScale).setCircle(11, 30, 18);
    this.plainFrame = this.frame;
    this.glow = sharedGlow(scene);
    this.phase = this.glow.nextPhase;
    this.glow.nextPhase = (this.phase + 7) % GLOW_PHASES;
    this.glow.drops.add(this);
    this.updateGlow(scene.cameras.main.worldView);
  }

  updateGlow(view: Phaser.Geom.Rectangle): void {
    this.glowing = shouldGlow(this, view, this.glowing);
    const next = this.glowing
      ? this.glow.frames[glowFrame(this.glow.pulse, this.glow.sparkles[this.phase], this.collecting)]
      : this.plainFrame;
    if (this.frame !== next) this.setFrame(next, false, false);
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    if (this.restingY !== null && !this.collecting) this.y = this.restingY - (this.glow.reduced ? 0 : this.glow.pulse * 4);
  }

  override destroy(fromScene?: boolean): void {
    this.glow?.drops.delete(this);
    super.destroy(fromScene);
  }

  settleAt(x: number, y: number): void {
    this.scene.tweens.add({ targets: this, x, y, duration: 220, ease: 'Quad.easeOut',
      onComplete: () => { if (this.active) this.restingY = y; } });
  }
}
