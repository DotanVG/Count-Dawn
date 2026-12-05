import Phaser from 'phaser';
import { BLOOD, BLOOD_GLOW } from '../data/balance';
import { DEPTHS } from '../game/constants';
import { TEXTURES } from '../utils/assetKeys';
import { BLOOD_GLOW_TEXTURES, ensureBloodGlowTextures, type BloodArtBox } from './bloodGlow';

/**
 * A dropped bloodlet worth BLOOD.dropletValue. Bobs in place until the player
 * overlaps it; the scene then flies it to the blood bar (see GameScene) —
 * no floating "+N" text, the flight itself is the feedback.
 *
 * Readability: the droplet is tiny red-on-red, so each one carries three
 * decorations that exist ONLY on collectible blood (see BLOOD_GLOW): a dark
 * outline plus pale rim, a breathing additive halo, and an occasional four-point
 * twinkle. They are plain images re-synced to this sprite every frame (no
 * per-object shader/filter, no particles), so a boss flood stays cheap.
 */
export class BloodPickup extends Phaser.Physics.Arcade.Sprite {
  readonly amount = BLOOD.dropletValue;
  /** Set once the fly-to-bar tween has claimed this droplet. */
  collecting = false;

  private readonly outline: Phaser.GameObjects.Image;
  private readonly rim: Phaser.GameObjects.Image;
  private readonly halo: Phaser.GameObjects.Image;
  private readonly twinkle: Phaser.GameObjects.Image;
  private readonly art: BloodArtBox;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, TEXTURES.blood);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTHS.pickup);
    this.setScale(BLOOD.dropletScale);
    // Romi's droplet is 45x20 of paint sitting low and right in a 64px frame.
    // Left at the frame's own bounds the pickup radius would be triple the
    // droplet, and blood would leap into the Count from a body away.
    this.setCircle(11, 30, 18);

    this.art = ensureBloodGlowTextures(scene);
    const k = BLOOD_GLOW;
    this.outline = scene.add
      .image(x, y, BLOOD_GLOW_TEXTURES.outline)
      .setTint(k.outlineColor)
      .setAlpha(k.outlineAlpha)
      .setScale(BLOOD.dropletScale);
    this.rim = scene.add
      .image(x, y, BLOOD_GLOW_TEXTURES.rim)
      .setTint(k.rimColor)
      .setScale(BLOOD.dropletScale);
    this.halo = scene.add
      .image(x, y, BLOOD_GLOW_TEXTURES.halo)
      .setTint(k.haloColor)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDisplaySize(this.art.h * BLOOD.dropletScale * k.haloSize, this.art.h * BLOOD.dropletScale * k.haloSize);
    this.twinkle = scene.add
      .image(x, y, BLOOD_GLOW_TEXTURES.star)
      .setTint(k.twinkleColor)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(0);
    this.syncGlow();

    // Each droplet breathes and twinkles on its own random phase.
    scene.tweens.add({
      targets: this.rim,
      alpha: { from: k.rimAlphaMax, to: k.rimAlphaMin },
      duration: k.rimPeriodMs / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      delay: Phaser.Math.Between(0, k.rimPeriodMs),
    });
    scene.tweens.add({
      targets: this.halo,
      alpha: { from: k.haloAlphaMin, to: k.haloAlphaMax },
      duration: k.rimPeriodMs / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      delay: Phaser.Math.Between(0, k.rimPeriodMs),
    });
    scene.tweens.add({
      targets: this.twinkle,
      scale: k.twinkleSize / 15,
      angle: 45,
      duration: k.twinkleMs / 2,
      yoyo: true,
      repeat: -1,
      repeatDelay: k.twinkleGapMs + Phaser.Math.Between(0, k.twinkleJitterMs),
      ease: 'Sine.easeOut',
      delay: Phaser.Math.Between(0, k.twinkleGapMs + k.twinkleJitterMs),
    });
  }

  /** Keep the decorations on the droplet's painted pixels (the art sits low-right in its frame). */
  private syncGlow(): void {
    const s = this.scaleX;
    const ox = (this.art.cx - this.art.frameW / 2) * s;
    const oy = (this.art.cy - this.art.frameH / 2) * s;
    const d = this.depth;
    this.outline.setPosition(this.x, this.y).setScale(s).setDepth(d - 0.005);
    this.rim.setPosition(this.x, this.y).setScale(s).setDepth(d - 0.01);
    this.halo.setPosition(this.x + ox, this.y + oy).setDepth(d - 0.02);
    // Twinkle lands on the shoulder of the drop, top-right of its painted pixels.
    this.twinkle
      .setPosition(this.x + ox + this.art.w * 0.3 * s, this.y + oy - this.art.h * 0.32 * s)
      .setDepth(d + 0.01);
    // Once the Count has claimed it, it just flies to the bar: rim rides along, sparkle stops.
    const flying = this.collecting;
    this.halo.setVisible(!flying);
    this.twinkle.setVisible(!flying);
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    this.syncGlow();
  }

  override destroy(fromScene?: boolean): void {
    for (const part of [this.outline, this.rim, this.halo, this.twinkle]) {
      this.scene?.tweens?.killTweensOf(part);
      part.destroy();
    }
    super.destroy(fromScene);
  }

  /**
   * Scatters to its resting place and only THEN starts bobbing.
   *
   * The bob used to start in the constructor, which meant an endless yoyo on
   * `y` anchored to where the droplet spawned - the corpse. It fought the
   * scatter tween for the same property and won, dragging every droplet back
   * to the corpse's y. A hunter killed against a wall therefore left its blood
   * outside the playfield, where it could not be picked up at all.
   */
  settleAt(x: number, y: number): void {
    this.scene.tweens.add({
      targets: this,
      x,
      y,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => {
        if (!this.active) return;
        this.scene.tweens.add({
          targets: this,
          y: y - 4,
          duration: 600,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      },
    });
  }
}
