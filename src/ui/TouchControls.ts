import Phaser from 'phaser';
import { DEPTHS, GAME_WIDTH, GAME_HEIGHT } from '../game/constants';
import { DRAWN_TOUCH_ICONS } from '../platform/target';
import { keepJoystickClear, TOUCH_JOYSTICK } from './joystickPlacement';
import { keepPauseClear, PAUSE_BUTTON } from './pausePlacement';
import { installTouchGutters } from './touchGutters';
import { placeIcon, type IconName } from './touchIcons';

const JOY_COLOR = 0xc41e2f;
const THUMB_COLOR = 0xff4d4d;
const ICON_COLOR = 0xfff1f1;
let firstTouchCueShown = false;

export interface TouchCallbacks {
  /** Tap anywhere on the playfield: strike toward that world point. */
  onTapAttack(worldX: number, worldY: number): void;
  /** Pause button. */
  onPause(): void;
  onControls?(): void;
}

/**
 * Mobile-only on-screen controls (blood-red to match the palette): a fixed
 * bottom-left virtual joystick for movement, a bottom-right ⚔ button that
 * strikes the nearest hunter once per press (mirroring a desktop click — no
 * holding it down for a stream of hits), a small pause button, a ⚡ Ultimate
 * button that only appears once Wrath is charged, and tap-anywhere-else to
 * strike in that direction (also once per tap, mirroring desktop mouse
 * clicks). Adapted from BeatEmPie.
 *
 * Wide safe gutters optionally host the same controls without resizing the playfield.
 */
export class TouchControls {
  private moveVec = { x: 0, y: 0 };
  private heldActions = new Map<number, number>();
  private joyGlow: Phaser.GameObjects.Arc;
  private base: Phaser.GameObjects.Arc;
  private innerRing: Phaser.GameObjects.Arc;
  private thumb: Phaser.GameObjects.Arc;
  private thumbGlyph: Phaser.GameObjects.Text;
  private joyPointerId = -1;
  private readonly radius = TOUCH_JOYSTICK.radius;
  /** Latched by the ⚔ button, consumed once by GameScene — one press, one strike. */
  private autoAttackPressed = false;
  /** Latched by the 🦇 button, consumed once by GameScene — one press, one dash. */
  private dashPressed = false;
  /** Latched by the ⚡ button, consumed once by GameScene — one press, one Ultimate. */
  private ultimatePressed = false;
  private ultimateAvailable = false;
  private ultButton!: Phaser.GameObjects.Arc;
  private ultButtonLabel!: Phaser.GameObjects.Text | Phaser.GameObjects.Graphics;
  /** Circular keep-out zones (buttons) where a tap must NOT trigger a strike. */
  private controlZones: { x: number; y: number; r: number; enabled: boolean }[] = [];
  private gutterActive = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly callbacks: TouchCallbacks,
  ) {
    // Phaser tracks a single touch pointer by default; add more so the
    // joystick, attack button and taps can all be held at the same time.
    // Without this, moving and attacking are mutually exclusive.
    scene.input.addPointer(2);

    const joyX = TOUCH_JOYSTICK.x;
    const joyY = TOUCH_JOYSTICK.y;
    this.joyGlow = scene.add
      .circle(joyX, joyY, this.radius + 7, 0x1b0d26, 0.18)
      .setStrokeStyle(2, 0x6b4d8f, 0.42)
      .setDepth(DEPTHS.hud + 9)
      .setScrollFactor(0);
    this.base = scene.add
      .circle(joyX, joyY, this.radius, 0x160c20, 0.58)
      .setStrokeStyle(4, JOY_COLOR, 0.72)
      .setDepth(DEPTHS.hud + 10)
      .setScrollFactor(0);
    this.innerRing = scene.add
      .circle(joyX, joyY, this.radius * 0.62, 0x000000, 0)
      .setStrokeStyle(2, 0xc9a7ff, 0.45)
      .setDepth(DEPTHS.hud + 10)
      .setScrollFactor(0);
    this.thumb = scene.add
      .circle(joyX, joyY, 27, THUMB_COLOR, 0.58)
      .setStrokeStyle(3, 0xff9aaa, 0.9)
      .setDepth(DEPTHS.hud + 10)
      .setScrollFactor(0);
    this.thumbGlyph = scene.add
      .text(joyX, joyY, 'V', {
        fontFamily: 'Trebuchet MS, sans-serif',
        fontSize: '18px',
        color: '#f1e8ff',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(DEPTHS.hud + 11)
      .setScrollFactor(0);

    // Four small notches give the control a deliberate compass/socket shape
    // without adding interactive objects that could steal combat taps.
    const notches = ([
      [joyX, joyY - this.radius + 8, true],
      [joyX, joyY + this.radius - 8, true],
      [joyX - this.radius + 8, joyY, false],
      [joyX + this.radius - 8, joyY, false],
    ] as const).map(([x, y, horizontal]) => scene.add
        .rectangle(x, y, horizontal ? 15 : 3, horizontal ? 3 : 15, 0xff7180, 0.75)
        .setDepth(DEPTHS.hud + 11)
        .setScrollFactor(0));
    keepJoystickClear(scene, this.base, (dy) => {
      for (const part of [this.joyGlow, this.innerRing, this.thumb, this.thumbGlyph, ...notches]) part.y += dy;
    });
    // Strike button: one press, one strike toward the nearest hunter.
    const strike = this.makeButton(GAME_WIDTH - 130, GAME_HEIGHT - 140, 72, '⚔', 'strike', (pointer) => {
      this.autoAttackPressed = true;
      this.setAction(pointer.id, 1);
    });
    // Bat dash, tucked above and inside the strike button.
    const dash = this.makeButton(GAME_WIDTH - 250, GAME_HEIGHT - 96, 52, '🦇', 'dash', (pointer) => {
      this.dashPressed = true;
      this.setAction(pointer.id, 2);
    });
    // Ultimate: above and to the right of the strike button (not directly
    // above it, which is the dash's spot) — hidden until Wrath is charged.
    // Far enough up-and-right that its 42px radius clears the strike
    // button's 72px one by a comfortable margin (they used to overlap).
    const ult = this.makeButton(GAME_WIDTH - 70, GAME_HEIGHT - 270, 42, '⚡', 'ultimate', (pointer) => {
      if (this.ultimateAvailable) {
        this.ultimatePressed = true;
        this.setAction(pointer.id, 4);
      }
    });
    this.ultButton = ult.circle;
    this.ultButtonLabel = ult.text;
    this.ultButton.setVisible(false).disableInteractive();
    this.ultButtonLabel.setVisible(false);
    // Mobile-only pause, below the fullscreen button at any screen size.
    const pause = this.makeButton(PAUSE_BUTTON.x, PAUSE_BUTTON.y, PAUSE_BUTTON.radius, '⏸', 'pause', () => this.callbacks.onPause());
    keepPauseClear(scene, pause.circle, pause.text, (y) => { pause.zone.y = y; });

    const joyParts = [this.joyGlow, this.base, this.innerRing, this.thumb, this.thumbGlyph, ...notches];
    const gutters = installTouchGutters(scene, {
      layout: (active) => {
        this.gutterActive = active;
        this.reset();
        this.callbacks.onControls?.();
        joyParts.forEach((part) => part.setVisible(!active));
        for (const control of [strike, dash]) {
          control.circle.setVisible(!active);
          control.text.setVisible(!active);
          control.zone.enabled = !active;
          if (active) control.circle.disableInteractive();
          else control.circle.setInteractive();
        }
      },
      move: (x, y) => {
        this.moveVec = { x, y };
        this.callbacks.onControls?.();
      },
      action: (id, bit) => {
        if (bit === 1) this.autoAttackPressed = true;
        else this.dashPressed = true;
        this.setAction(id, bit);
      },
      release: (id) => {
        if (this.heldActions.delete(id)) this.callbacks.onControls?.();
      },
    });
    // One cue per page play session rather than a permanently breathing stick.
    if (!firstTouchCueShown) {
      firstTouchCueShown = true;
      if (gutters?.isActive()) {
        const controls = ['move', 'strike', 'dash'] as const;
        controls.forEach((kind) => gutters.cue(kind, true));
        scene.time.delayedCall(1200, () => controls.forEach((kind) => gutters.cue(kind, false)));
      } else {
        const cues = [this.base, strike.circle, dash.circle].map((circle) => scene.add
          .circle(circle.x, circle.y, circle.radius + 5, 0, 0)
          .setStrokeStyle(4, 0xffc5d2, 0.9)
          .setDepth(DEPTHS.hud + 12).setScrollFactor(0));
        const finish = () => cues.forEach((cue) => cue.destroy());
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) scene.time.delayedCall(1200, finish);
        else scene.tweens.add({ targets: cues, alpha: { from: 0, to: 1 }, duration: 450,
          ease: 'Sine.easeInOut', yoyo: true, onComplete: finish });
      }
    }

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
  }

  private makeButton(
    x: number,
    y: number,
    r: number,
    label: string,
    icon: IconName,
    onDown: (pointer: Phaser.Input.Pointer) => void,
  ): {
    circle: Phaser.GameObjects.Arc;
    text: Phaser.GameObjects.Text | Phaser.GameObjects.Graphics;
    zone: { x: number; y: number; r: number; enabled: boolean };
  } {
    const btn = this.scene.add
      .circle(x, y, r, JOY_COLOR, 0.28)
      .setStrokeStyle(4, THUMB_COLOR, 0.8)
      .setDepth(DEPTHS.hud + 10)
      .setScrollFactor(0)
      .setInteractive();
    const text = DRAWN_TOUCH_ICONS ? this.drawIcon(icon, x, y, r) : this.scene.add
      .text(x, y, label, { fontSize: `${Math.round(r * 0.9)}px` })
      .setOrigin(0.5)
      .setDepth(DEPTHS.hud + 11)
      .setScrollFactor(0);
    btn.on('pointerdown', (p: Phaser.Input.Pointer, _lx: number, _ly: number, e: Phaser.Types.Input.EventData) => {
      e.stopPropagation();
      this.flashButton(btn);
      onDown(p);
    });
    const zone = { x, y, r, enabled: true };
    this.controlZones.push(zone);
    return { circle: btn, text, zone };
  }

  /** The portal build's drawn icon in place of a text glyph (see touchIcons.ts). */
  private drawIcon(icon: IconName, x: number, y: number, r: number): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics().setDepth(DEPTHS.hud + 11).setScrollFactor(0);
    g.fillStyle(ICON_COLOR, 0.95);
    for (const shape of placeIcon(icon, x, y, r)) g.fillPoints(shape.map(({ x: px, y: py }) => new Phaser.Math.Vector2(px, py)), true);
    return g;
  }

  /** Brighter fill and a quick pop on press, easing back to resting — the tap actually landed. */
  private flashButton(btn: Phaser.GameObjects.Arc): void {
    this.scene.tweens.killTweensOf(btn);
    btn.setScale(1.15);
    this.scene.tweens.add({ targets: btn, scale: 1, duration: 220, ease: 'Quad.easeOut' });
    this.scene.tweens.addCounter({
      from: 0.75,
      to: 0.28,
      duration: 220,
      onUpdate: (tween) => btn.setFillStyle(JOY_COLOR, tween.getValue() ?? 0.28),
    });
  }

  /** True once per ⚔ press; reading it clears the latch — GameScene strikes the nearest hunter. */
  consumeAutoAttackPressed(): boolean {
    const pressed = this.autoAttackPressed;
    this.autoAttackPressed = false;
    return pressed;
  }

  /** True once per 🦇 press; reading it clears the latch. */
  consumeDashPressed(): boolean {
    const pressed = this.dashPressed;
    this.dashPressed = false;
    return pressed;
  }

  /** True once per ⚡ press (only latches while available); reading it clears the latch. */
  consumeUltimatePressed(): boolean {
    const pressed = this.ultimatePressed;
    this.ultimatePressed = false;
    return pressed;
  }

  /** Shows/hides and enables/disables the ⚡ button — only interactive once Wrath is full. */
  setUltimateAvailable(available: boolean): void {
    if (this.ultimateAvailable === available) return;
    this.ultimateAvailable = available;
    this.ultButton.setVisible(available);
    this.ultButtonLabel.setVisible(available);
    if (available) this.ultButton.setInteractive();
    else this.ultButton.disableInteractive();
  }

  getButtonMask(): number {
    let mask = 0;
    for (const action of this.heldActions.values()) mask |= action;
    return this.ultimateAvailable ? mask : mask & ~4;
  }

  reset(): void {
    this.heldActions.clear();
    this.autoAttackPressed = false;
    this.dashPressed = false;
    this.ultimatePressed = false;
    this.releaseJoystick();
    this.moveVec = { x: 0, y: 0 };
  }

  private setAction(id: number, bit: number): void {
    this.heldActions.set(id, bit);
    this.callbacks.onControls?.();
  }

  getMove(): { x: number; y: number } {
    return this.moveVec;
  }

  private onDown(pointer: Phaser.Input.Pointer, currentlyOver: Phaser.GameObjects.GameObject[]): void {
    if (currentlyOver.length > 0) return; // a button handled it

    // Joystick: a touch starting on/near the fixed base engages it.
    const joyDist = Math.hypot(pointer.x - this.base.x, pointer.y - this.base.y);
    if (!this.gutterActive && this.joyPointerId < 0 && joyDist <= TOUCH_JOYSTICK.grabRadius) {
      this.joyPointerId = pointer.id;
      this.onMove(pointer);
      return;
    }

    for (const z of this.controlZones) {
      if (z.enabled && Math.hypot(pointer.x - z.x, pointer.y - z.y) <= z.r + 8) return;
    }

    // Otherwise: strike toward the tap point, exactly like a PC left-click.
    this.setAction(pointer.id, 1);
    this.callbacks.onTapAttack(pointer.worldX, pointer.worldY);
  }

  private onMove(pointer: Phaser.Input.Pointer): void {
    if (pointer.id !== this.joyPointerId) return;
    const dx = pointer.x - this.base.x;
    const dy = pointer.y - this.base.y;
    const len = Math.hypot(dx, dy) || 1;
    const travelRadius = this.radius * 0.58;
    const clamped = Math.min(len, travelRadius);
    const nx = dx / len;
    const ny = dy / len;
    const thumbX = this.base.x + nx * clamped;
    const thumbY = this.base.y + ny * clamped;
    this.thumb.setPosition(thumbX, thumbY);
    this.thumbGlyph.setPosition(thumbX, thumbY);
    const mag = clamped / travelRadius;
    this.moveVec = { x: nx * mag, y: ny * mag };
    this.callbacks.onControls?.();
  }

  private onUp(pointer: Phaser.Input.Pointer): void {
    const actionReleased = this.heldActions.delete(pointer.id);
    if (pointer.id === this.joyPointerId) this.releaseJoystick();
    else if (!actionReleased) return;
    this.callbacks.onControls?.();
  }

  private releaseJoystick(): void {
    if (this.joyPointerId < 0) return;
    this.joyPointerId = -1;
    this.moveVec = { x: 0, y: 0 };
    this.thumb.setPosition(this.base.x, this.base.y);
    this.thumbGlyph.setPosition(this.base.x, this.base.y);
  }
}
