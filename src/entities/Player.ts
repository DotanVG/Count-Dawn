import Phaser from 'phaser';
import { BAT, DASH, PLAYER } from '../data/balance';
import { DEPTHS } from '../game/constants';
import { EVENTS, type GameEventEmitter } from '../game/events';
import { ANIMS, TEXTURES, animKey, type Dir4 } from '../utils/assetKeys';
import { angleToDir4, deathRenderDirection } from '../utils/direction';
import { VAMPIRE_ATTACK_DURATION_MS } from '../utils/animations';
import { DashEffects } from '../systems/DashEffects';
import { BAT_BODY, COUNT_BODY, COUNT_FOOT_OFFSET_Y, COUNT_FOOT_ORIGIN, COUNT_TORSO_ORIGIN, COUNT_TORSO_OFFSET_Y, COUNT_TRANSFORM_MS, countSheet, countTexture } from '../utils/countAnimations';

/** The charge-and-burst stretch of the magic layer, used as his cast. */
const CAST_FLARE_FRAMES = [3, 4, 5, 6, 7, 8];
const CAST_FLARE_SCALE = 1.25;
/**
 * How far out along his aim the spell appears, in world pixels. It scales with
 * the flare so a bigger burst still clears his face rather than sitting on it.
 */
const CAST_FLARE_DISTANCE = 62;

/**
 * The vampire. Handles movement, the bat dash, directional animation, health,
 * damage invulnerability and the hurt flash. Attack timing lives in
 * CombatSystem; this class plays the matching animation via playAttackAnim().
 */
export class Player extends Phaser.Physics.Arcade.Sprite {
  health: number = PLAYER.maxHealth;
  /** Radians toward the current aim point; CombatSystem reads this. */
  aimAngle = 0;

  private invulnUntil = 0;
  private attackAnimUntil = 0;
  private hurtAnimUntil = 0;
  private formAnimUntil = 0;
  private formTimers: Phaser.Time.TimerEvent[] = [];
  /** Drawing only; logical Player and physics retain the existing anchor. */
  readonly visual: Phaser.GameObjects.Sprite;
  private dashUntil = 0;
  private nextDashAt = 0;
  private batForm = false;
  /**
   * What is currently keeping him a bat: his own dash, or a coffin flight.
   * The dash must only undo a bat form it still owns — see setBatForm.
   */
  private batFormCause: 'flight' | 'dash' | null = null;
  /**
   * The dash's queued shape-restore, held so a death can cancel it. Left to
   * run it plays his idle pose over the death animation — see stopForDeath.
   */
  private dashRestore?: Phaser.Time.TimerEvent;
  private facing: Dir4 = 'down';
  /** Cinematic perspective scale; gameplay always uses native scale 1. */
  private baseScale: number = PLAYER.spriteScale;
  private readonly dashFx: DashEffects;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    private readonly emitter: GameEventEmitter,
  ) {
    super(scene, x, y, countTexture(countSheet('idle', 'down')), 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    // Centered 96px physics carrier at scale 1, with the legacy WORLD circle.
    this.setCircle(COUNT_BODY.radius, COUNT_BODY.offsetX, COUNT_BODY.offsetY);
    this.visual = scene.add.sprite(x, y, this.texture.key, 0);
    scene.events.on('postupdate', this.syncVisual, this);
    this.once('destroy', () => {
      this.cancelFormTimers();
      scene.events.off('postupdate', this.syncVisual, this);
      this.visual.destroy();
    });
    this.setCollideWorldBounds(true);
    this.setDepth(DEPTHS.player);
    this.play(animKey('vampire', 'idle', 'down'));
    this.syncVisual();
    this.dashFx = new DashEffects(scene, this.visual, true);
  }

  get isAlive(): boolean {
    return this.health > 0;
  }

  get isInvulnerable(): boolean {
    return this.scene.time.now < this.invulnUntil;
  }

  get isDashing(): boolean {
    return this.scene.time.now < this.dashUntil;
  }

  /** 0..1 — how much of the dash cooldown has recovered, for the HUD pip. */
  get dashCooldownProgress(): number {
    const remaining = this.nextDashAt - this.scene.time.now;
    if (remaining <= 0) return 1;
    return 1 - remaining / DASH.cooldownMs;
  }

  /** moveX/moveY is a normalized direction from InputController. */
  move(moveX: number, moveY: number): void {
    if (this.isDashing) return; // the dash owns the velocity until it ends
    this.setVelocity(moveX * PLAYER.moveSpeed, moveY * PLAYER.moveSpeed);
    this.updateAnimation(moveX !== 0 || moveY !== 0);
  }

  /**
   * The bat dash: a short, fast, invulnerable burst — the escape hatch from a
   * crowd of hunters and the answer to a garlic thrower's lock. Dashes in the
   * requested direction, or straight ahead (aim direction) when standing
   * still. Returns false if it's still on cooldown or he's down.
   */
  tryDash(dirX: number, dirY: number): boolean {
    const now = this.scene.time.now;
    if (!this.isAlive || this.isDashing || now < this.nextDashAt) return false;

    const dir = new Phaser.Math.Vector2(dirX, dirY);
    if (dir.lengthSq() < 0.01) dir.set(Math.cos(this.aimAngle), Math.sin(this.aimAngle));
    dir.normalize();

    this.dashUntil = now + DASH.durationMs;
    this.nextDashAt = now + DASH.cooldownMs;
    // Invulnerable slightly past the burst so the escape lands clean.
    this.invulnUntil = Math.max(this.invulnUntil, now + DASH.invulnerabilityMs);
    this.facing = angleToDir4(Math.atan2(dir.y, dir.x));

    this.setVelocity(dir.x * DASH.speed, dir.y * DASH.speed);
    this.setBatForm(true, 'dash');
    this.spawnDashTrail(dir.x, dir.y);

    this.dashRestore = this.scene.time.delayedCall(DASH.durationMs, () => {
      this.dashRestore = undefined;
      if (!this.active) return;
      // Dashing into an open coffin ends the night mid-dash, and the coffin
      // flight takes the bat over. This timer is still queued from before that
      // happened, so it has to check it still owns the shape — otherwise it
      // turns him back into a man halfway into his own coffin, which is the
      // intermittent bug this guard exists for.
      if (this.batFormCause !== 'dash') return;
      this.setVelocity(0, 0);
      this.cancelFormTimers();
      this.batForm = false;
      this.applyPhysicsForm();
      this.batFormCause = null;
      this.formAnimUntil = 0;
      this.anims.timeScale = 1;
      this.playCount('idle');
      this.syncVisual();
      this.emitter.emit(EVENTS.BAT_FORM_CHANGED, false, 'dash');
      this.dashFx.finish();
    });

    return true;
  }

  /**
   * The single place the Count stops being a man. Every caller goes through
   * here — the dash above, and the coffin fly-out/fly-in
   * (GameScene.riseFromCoffin / playVictoryOutro) — so the bat sheet, the
   * mirroring and the *poof* only exist once. The same sheet will dress the
   * future bat-minion summons that pull hunter aggro.
   *
   * The bat has no directional rows: it is painted facing right, so left is
   * flipX and up/down keep whatever mirroring the last horizontal facing set.
   */
  setBatForm(active: boolean, cause: 'flight' | 'dash' = 'flight'): void {
    // A coffin can claim an already transformed bat. Release the dash's
    // render double before flight code starts animating scale/visibility.
    if (cause === 'flight') this.dashFx.cancel();
    if (this.batForm === active) {
      // Already the right shape, but the OWNER may be changing hands — which
      // matters. Dash into an open coffin and the flight claims a bat the dash
      // is still holding; without this the dash's own cleanup would fire a
      // moment later and turn him back into a man mid-flight.
      if (active && cause !== this.batFormCause) {
        this.cancelFormTimers();
        this.anims.timeScale = 1;
        this.play(ANIMS.batFly, false);
        this.batFormCause = cause;
        this.emitter.emit(EVENTS.BAT_FORM_CHANGED, true, cause);
      }
      return;
    }
    this.batForm = active;
    this.applyPhysicsForm();
    this.batFormCause = active ? cause : null;
    this.cancelFormTimers();
    this.playTransformPuff();
    this.setFlipX(this.facing === 'left');
    const transition = active ? 'transform_to_bat' : 'transform_from_bat';
    this.play(animKey('vampire', transition, this.facing), false);
    // Both authored 166.7ms transitions fit inside the UNCHANGED 175ms dash
    // by retiming playback only: one third in, one third fly, one third out.
    const transitionMs = cause === 'dash' ? DASH.durationMs / 3 : COUNT_TRANSFORM_MS;
    this.anims.timeScale = COUNT_TRANSFORM_MS / transitionMs;
    this.formAnimUntil = this.scene.time.now + (active && cause === 'dash' ? DASH.durationMs : transitionMs);
    const later = (delay: number, action: () => void) => {
      this.formTimers.push(this.scene.time.delayedCall(delay, () => {
        if (this.active && this.isAlive) action();
      }));
    };
    later(transitionMs, () => {
      this.anims.timeScale = 1;
      if (active) this.play(ANIMS.batFly, false);
      else this.playCount('idle');
    });
    if (active && cause === 'dash') {
      later(DASH.durationMs * 2 / 3, () => {
        if (this.batFormCause !== 'dash') return;
        this.anims.timeScale = COUNT_TRANSFORM_MS / transitionMs;
        this.play(animKey('vampire', 'transform_from_bat', this.facing), false);
      });
    }
    this.syncVisual();
    this.emitter.emit(EVENTS.BAT_FORM_CHANGED, active, cause);
  }

  /**
   * Cinematic perspective affects the drawing alone. Both forms use scale 1
   * in gameplay; the physics carrier is never resized by a visual effect.
   */
  setBaseScale(scale: number): this {
    this.baseScale = scale;
    return this.applyFormScale();
  }

  /** The scale the Count would render at if he were not currently a bat. */
  get displayBaseScale(): number {
    return this.baseScale;
  }

  /** Mirrors the bat to match which way the flight is actually carrying him. */
  faceBatTowards(dx: number): void {
    if (!this.batForm || Math.abs(dx) < 0.05) return;
    this.setFlipX(dx < 0);
  }

  private applyFormScale(): this {
    if (this.visual) this.syncVisual();
    return this;
  }

  private applyPhysicsForm(): void {
    const b = this.batForm ? BAT_BODY : COUNT_BODY;
    this.setCircle(b.radius, b.offsetX, b.offsetY);
  }

  private cancelFormTimers(): void {
    for (const timer of this.formTimers) timer.remove();
    this.formTimers = [];
  }

  private playCount(action: string, ignoreIfPlaying = true): void {
    this.setFlipX(this.facing === 'left');
    this.play(animKey('vampire', action, this.facing), ignoreIfPlaying);
  }

  private syncVisual(): void {
    const key = this.anims.currentAnim?.key ?? '';
    const torso = key === ANIMS.batFly || key.includes('transform_') || key.includes('bat_fly');
    const origin = torso ? COUNT_TORSO_ORIGIN : COUNT_FOOT_ORIGIN;
    this.visual.setTexture(this.texture.key, this.frame.name)
      .setOrigin(origin.x, origin.y)
      .setPosition(this.x, this.y + (COUNT_FOOT_OFFSET_Y + (torso ? COUNT_TORSO_OFFSET_Y : 0)) * this.baseScale)
      .setScale(this.baseScale).setFlip(this.flipX, this.flipY)
      .setDepth(this.depth).setAlpha(this.alpha)
      .setTint(this.tintTopLeft, this.tintTopRight, this.tintBottomLeft, this.tintBottomRight)
      .setTintMode(this.tintMode)
      .setScrollFactor(this.scrollFactorX, this.scrollFactorY);
    // The dash render double owns visual visibility until recovery finishes.
    if (!this.dashFx?.ownsSourceVisibility) this.visual.setVisible(this.visible);
  }

  // Phaser's renderer entry points: the physics carrier never draws itself.
  renderWebGL(): void {}
  renderCanvas(): void {}

  /**
   * The *poof*: a ball of smoke that swallows him at the instant the shape
   * changes, in either direction, so man and bat never visibly morph into one
   * another — they are simply hidden by the burst for a frame.
   */
  private playTransformPuff(): void {
    const puff = this.scene.add
      .particles(this.x, this.y - 10, TEXTURES.particle, {
        speed: { min: 40, max: 160 },
        angle: { min: 0, max: 360 },
        lifespan: { min: 260, max: 560 },
        scale: { start: 2.8, end: 0 },
        alpha: { start: 0.85, end: 0 },
        tint: [0x9d6bff, 0x6b4d8f, 0x241830, 0xe8ddff],
        emitting: false,
      })
      .setDepth(DEPTHS.attackFx);

    puff.explode(BAT.puffParticles);
    this.scene.time.delayedCall(700, () => puff.destroy());
  }

  /** Pooled bat-frame afterimages and the other cosmetic dash layers. */
  private spawnDashTrail(dirX: number, dirY: number): void {
    this.dashFx.start(dirX, dirY);
  }

  /**
   * Where a strike would go, and which way he is drawn. The Count faces the
   * cursor: he is aiming, not steering, so the pointer is the thing he is
   * looking at whether he is standing still or running the other way.
   *
   * Note this deliberately does NOT re-mirror the bat: GameScene aims at the
   * cursor every frame, which would otherwise spin the bat around to face the
   * pointer mid-dash instead of the way he is actually hurtling. In bat form
   * the mirror belongs to the dash direction (setBatForm) or the coffin flight
   * (faceBatTowards); `facing` here only decides which vampire row he lands
   * back on.
   */
  aimAt(worldX: number, worldY: number): void {
    this.aimAngle = Phaser.Math.Angle.Between(this.x, this.y, worldX, worldY);
    this.facing = angleToDir4(this.aimAngle);
  }

  /**
   * Point him somewhere without a world position to aim at — the cutscenes,
   * which hand him to the player already facing the room rather than facing
   * whatever the last flight left him on.
   */
  setFacing(dir: Dir4): void {
    this.facing = dir;
    if (!this.batForm) this.playCount('idle');
  }

  /**
   * Called by CombatSystem the moment an attack fires: the BITE, which is what
   * a click gets you. Holds the pose for the full 400ms so every frame actually
   * plays instead of being cut short by movement resuming. Native art stays
   * at scale 1 through the strike; the spell effect retains its previous size.
   *
   * Does nothing in bat form. The strike itself still lands — CombatSystem
   * owns that — but a bat has no vampire pose to strike in, and playing one
   * here would swap the bat sheet out mid-dash and leave the Count dashing as
   * a man. Bat form owns the sprite for as long as it lasts, exactly as in
   * updateAnimation.
   */
  playAttackAnim(): void {
    this.playStrike('bite');
  }

  /**
   * The SPECIAL: the rear-up-and-roar Romi drew first, which the bite replaced
   * as the regular attack. Nothing calls this yet — it is waiting on the
   * BeatEmPie lightning, which is the point of keeping the pose rather than
   * deleting it. It is a whole method rather than a flag so that wiring it up
   * later is a call site and not a rewrite.
   */
  playSpecialAttackAnim(): void {
    this.playStrike('attack');
  }

  private playStrike(action: 'bite' | 'attack'): void {
    if (this.batForm) return;

    this.spawnCastFlare();
    this.attackAnimUntil = this.scene.time.now + VAMPIRE_ATTACK_DURATION_MS;
    // Held input can fire again before the previous animation finishes.
    // Force each accepted attack to restart instead of leaving the sprite
    // parked on the completed animation's final frame between strikes.
    this.playCount(action, false);
  }

  /**
   * The magic Romi's attack poses do not contain. She drew him rearing up and
   * roaring, not casting, so the spell itself is the CraftPix pack's
   * effects-only layer thrown out along his aim — close enough to his raised
   * hands that the pose reads as the thing that launched it, far enough that
   * it does not sit on top of his face. The burst that lands on a hunter is a
   * separate one, spawned by CombatSystem on the target.
   */
  private spawnCastFlare(): void {
    const flare = this.scene.add
      .sprite(
        this.x + Math.cos(this.aimAngle) * CAST_FLARE_DISTANCE,
        this.y + Math.sin(this.aimAngle) * CAST_FLARE_DISTANCE - 6,
        TEXTURES.vampireAttackMagic,
        CAST_FLARE_FRAMES[0],
      )
      .setDepth(DEPTHS.attackFx)
      .setScale(2.3 * CAST_FLARE_SCALE) // Preserve the existing spell VFX size.
      .setAlpha(0.9);

    flare.play(ANIMS.castFlare);
    flare.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => flare.destroy());
  }

  /**
   * Drops back to the idle pose. Cutscenes need this explicitly: nothing is
   * calling updateAnimation for them, so a strike would otherwise leave the
   * Count frozen on the attack animation's final frame for the rest of the
   * scene.
   */
  playIdleAnim(): void {
    if (this.batForm) return;
    this.attackAnimUntil = 0;
    this.playCount('idle');
  }

  /**
   * Silences everything that could animate over his death, so whichever death
   * animation plays next is the last thing to touch the sprite.
   *
   * This is not housekeeping — it is the fix for a hard freeze. The dawn ending
   * waits on the sunburn's ANIMATION_COMPLETE before it shows the game-over
   * screen. Die within a dash's 175ms and the dash's queued restore played his
   * idle pose over the sunburn, so it never completed, the event never fired,
   * and the run sat there forever with the music still going.
   */
  private stopForDeath(): void {
    this.dashFx.cancel();
    this.dashRestore?.remove();
    this.dashRestore = undefined;
    this.dashUntil = 0;
    this.attackAnimUntil = 0;
    this.cancelFormTimers();
    this.formAnimUntil = this.hurtAnimUntil = 0;
    this.anims.timeScale = 1;
    this.setVelocity(0, 0);

    // Drop bat form WITHOUT going through setBatForm: that plays an idle pose,
    // which is the very thing being guarded against here.
    if (this.batForm) {
      this.batForm = false;
      this.applyPhysicsForm();
      this.batFormCause = null;
      this.setFlipX(false);
      this.applyFormScale();
      this.emitter.emit(EVENTS.BAT_FORM_CHANGED, false, 'flight');
    }
  }

  playDeathAnim(): void {
    this.stopForDeath();
    const render = deathRenderDirection(this.facing);
    this.setFlipX(render.flipX);
    this.play(animKey('vampire', 'death', render.animationDirection), true);
  }

  /**
   * The other ending. Where playDeathAnim is just the fall, this carries on
   * through Romi's burning frames and then her ash frames — the Count catching
   * the sunrise, which is the one death the game is actually named after.
   */
  playSunburnAnim(): void {
    this.stopForDeath();
    const render = deathRenderDirection(this.facing);
    this.setFlipX(render.flipX);
    this.play(animKey('vampire', 'sunburn', render.animationDirection), true);
  }

  /**
   * Called between rounds in the seamless day/night loop: the Player entity
   * persists across rounds (unlike GameFlowSystem, which is recreated), so
   * without this its `health` field would carry over from the previous
   * night instead of reflecting what the overnight transfer actually healed
   * him to. `health` defaults to a full top-off but GameScene now normally
   * passes the real, possibly-partial result of computeOvernightTransfer —
   * healing overnight is a real cost, not an unconditional reset to full.
   */
  resetForNewRound(health: number = PLAYER.maxHealth): void {
    this.dashFx.cancel();
    this.health = Phaser.Math.Clamp(health, 0, PLAYER.maxHealth);
    this.invulnUntil = 0;
    this.dashUntil = 0;
    this.nextDashAt = 0;
    this.clearTint();
    this.setTintMode(Phaser.TintModes.MULTIPLY);
    this.setAlpha(1);
  }

  /**
   * Blood drunk past the night's quota goes into the Count instead. Returns
   * the amount actually restored, so callers can skip the effects when he was
   * already at full health.
   */
  heal(amount: number): number {
    if (!this.isAlive) return 0;
    const restored = Math.min(amount, PLAYER.maxHealth - this.health);
    if (restored <= 0) return 0;

    this.health += restored;
    this.emitter.emit(EVENTS.PLAYER_HEALED, this.health, PLAYER.maxHealth);
    return restored;
  }

  takeDamage(amount: number): void {
    if (!this.isAlive || this.isInvulnerable) return;

    this.health = Math.max(0, this.health - amount);
    this.invulnUntil = this.scene.time.now + PLAYER.invulnerabilityMs;
    if (this.health > 0 && !this.batForm) {
      this.hurtAnimUntil = this.scene.time.now + 250;
      this.playCount('hurt', false);
    }
    this.emitter.emit(EVENTS.PLAYER_DAMAGED, this.health, PLAYER.maxHealth);

    this.scene.tweens.add({
      targets: this,
      alpha: 0.25,
      duration: 80,
      yoyo: true,
      repeat: Math.floor(PLAYER.invulnerabilityMs / 160) - 1,
      onComplete: () => this.setAlpha(1),
    });

    if (!this.isAlive) {
      this.setVelocity(0, 0);
      this.playDeathAnim();
      this.emitter.emit(EVENTS.PLAYER_DIED);
    }
  }

  private updateAnimation(moving: boolean): void {
    if (!this.isAlive) return;
    if (this.batForm) return; // bat form (dash / coffin flight) owns the sprite
    if (this.scene.time.now < this.formAnimUntil || this.scene.time.now < this.hurtAnimUntil) return;
    if (this.scene.time.now < this.attackAnimUntil) return; // let the strike finish

    const action = moving ? 'run' : 'idle';
    const key = animKey('vampire', action, this.facing);
    if (this.anims.currentAnim?.key !== key) {
      this.playCount(action);
    }
  }
}
