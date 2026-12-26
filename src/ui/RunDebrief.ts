import Phaser from 'phaser';
import { TEXTURES } from '../utils/assetKeys';
import { scoreStats } from '../leaderboard/rules';
import type { Box } from '../leaderboard/layout';
import type { RunSummary } from '../types/game';
import { END_LANES, END_SCREEN as C, easeOut, laneTiming } from './endScreenConfig';
import { isTouchDevice } from '../game/device';
import { recordBestScore } from '../platform/bestScore';
import { laneLabelLayout, scoreLabelY } from './endScreenLayout';

const ASSETS = 'assets/ui/endscreen/';
const GLYPHS = '0123456789,.x:';

/** The Pixo digit sheet has no ':'; derive one (frame 13) by stacking the period dot twice. */
function addColonGlyph(scene: Phaser.Scene, key: string): void {
  const texture = scene.textures.get(key);
  const source = texture.getSourceImage() as HTMLImageElement;
  if (source.width >= 14 * 12) return;
  const canvas = document.createElement('canvas'); canvas.width = 14 * 12; canvas.height = 17;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  for (const y of [4, 10]) ctx.drawImage(source, 11 * 12 + 3, 12, 6, 5, 13 * 12 + 3, y, 6, 5);
  scene.textures.remove(key);
  scene.textures.addSpriteSheet(key, canvas as unknown as HTMLImageElement, { frameWidth: 12, frameHeight: 17 });
}

/** Pixo strips and native Phaser nine-slices; no replacement art. */
export function preloadEndScreen(scene: Phaser.Scene): void {
  for (const { kind } of END_LANES) {
    for (const pose of ['walk', 'stand']) scene.load.spritesheet(`es-${pose}-${kind}`, `${ASSETS}${pose}_down_${kind}.png`, { frameWidth: 64, frameHeight: 64 });
  }
  for (const [key, file] of [['es-plaque', 'plaque_9slice.png'], ['es-plaque-zero', 'plaque_zero.png']]) scene.load.image(key, ASSETS + file);
  scene.load.spritesheet('es-digits', ASSETS + 'digits_pixel.png', { frameWidth: 12, frameHeight: 17 });
  scene.load.spritesheet('es-digits-blood', ASSETS + 'digits_pixel_blood.png', { frameWidth: 12, frameHeight: 17 });
  scene.load.spritesheet('es-blood-burst', ASSETS + 'fx_blood_burst_6f.png', { frameWidth: 64, frameHeight: 64 });
}

/** Stable glyph pool: count-up doesn't allocate textures or game objects. */
class PixelNumber {
  readonly container: Phaser.GameObjects.Container;
  private readonly glyphs: Phaser.GameObjects.Image[];
  private value = '';
  constructor(scene: Phaser.Scene, blood = false) {
    this.container = scene.add.container();
    addColonGlyph(scene, blood ? 'es-digits-blood' : 'es-digits');
    this.glyphs = Array.from({ length: 24 }, () => scene.add.image(0, 0, blood ? 'es-digits-blood' : 'es-digits', 0));
    this.container.add(this.glyphs);
  }
  set(value: number, exact?: string): void {
    const text = exact ?? Math.round(value).toLocaleString('en-US');
    if (text === this.value) return;
    this.value = text;
    this.glyphs.forEach((glyph, i) => {
      glyph.setVisible(i < text.length);
      if (i < text.length) glyph.setFrame(GLYPHS.indexOf(text[i])).setX(Math.round((i - (text.length - 1) / 2) * 10));
    });
  }
  /** Rendered width: 10px advance per glyph at 1x, times the container scale. */
  get width(): number {
    return Math.max(0, this.value.length * 10 - 2) * this.container.scaleX;
  }
}

interface Lane {
  sprite: Phaser.GameObjects.Sprite;
  plaque: Phaser.GameObjects.NineSlice;
  digits: PixelNumber;
  label: Phaser.GameObjects.Text;
  value: number;
  count: number;
}

/**
 * The living kill tally from 998f80a, adapted to an eight-lane parade.
 * This owns presentation time only; the finished run supplies every number.
 */
export class RunDebrief {
  readonly container: Phaser.GameObjects.Container;
  readonly lanes: Lane[];
  finished = false;
  readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly title: Phaser.GameObjects.Text;
  private readonly cause: Phaser.GameObjects.Text;
  private readonly titleBacking: Phaser.GameObjects.Graphics;
  private readonly groups: Phaser.GameObjects.Text[];
  private readonly rules: Phaser.GameObjects.Rectangle[];
  private readonly strip: Phaser.GameObjects.Rectangle;
  private readonly stats: PixelNumber[];
  private readonly statSuffix: Phaser.GameObjects.Text[];
  private readonly statLabels: Phaser.GameObjects.Text[];
  private readonly finalNight: Phaser.GameObjects.Text;
  private readonly scoreLabel: Phaser.GameObjects.Text;
  private readonly score: PixelNumber;
  private readonly hint: Phaser.GameObjects.Text;
  private readonly narrative: Phaser.GameObjects.Text;
  private readonly burst: Phaser.GameObjects.Sprite;
  private readonly totals;
  private readonly personalBest: boolean;
  private elapsed = 0;
  private skippedAt: number | null = null;
  private scoreLanded = false;
  private width = 1280;
  private height = 720;
  private boardOpen = false;
  private compact = false;
  private tight = false;
  private spriteScale = 3;
  private plaqueY = 340;
  private footY = 300;
  private scoreScale = 5;
  private scoreX = 0;
  private readonly startedAt = performance.now();
  private readonly updateBound = () => this.update();

  constructor(private readonly scene: Phaser.Scene, private readonly summary: RunSummary, private readonly onReady: (immediate: boolean) => void) {
    this.totals = scoreStats(summary.stats);
    scene.cameras.main.setBackgroundColor('#362f43');
    const snapshotKey = 'end-screen-arena-snapshot';
    const arena = summary.arenaSnapshot && scene.textures.addImage(snapshotKey, summary.arenaSnapshot);
    scene.add.image(640, 360, arena ? snapshotKey : TEXTURES.roomBg).setDisplaySize(1280, 720);
    if (arena) scene.events.once('shutdown', () => scene.textures.remove(snapshotKey));
    scene.add.rectangle(640, 360, 1280, 720, 0x0d0716, 0.55);
    const shade = scene.add.graphics();
    for (let i = 0; i < 32; i++) {
      shade.lineStyle(4, 0x0d0716, 0.55 * (1 - i / 32) ** 2);
      shade.strokeRect(i * 4, i * 4, 1280 - i * 8, 720 - i * 8);
    }
    for (const { kind } of END_LANES) {
      for (const [pose, frames, fps] of [['walk', 4, C.walkFps], ['stand', 2, C.standFps]] as const) {
        const key = `es-${pose}-${kind}`;
        if (!scene.anims.exists(key)) scene.anims.create({ key, frames: scene.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }), frameRate: fps, repeat: -1 });
      }
    }
    if (!scene.anims.exists('es-burst')) scene.anims.create({ key: 'es-burst', frames: scene.anims.generateFrameNumbers('es-blood-burst', { start: 0, end: 5 }), frameRate: C.burstFps, repeat: 0 });
    this.container = scene.add.container();
    this.titleBacking = scene.add.graphics();
    this.container.add(this.titleBacking);
    this.title = this.text('DAWN CLAIMS YOU', 48, C.colors.heading, true);
    this.cause = this.text(summary.cause === 'dawn' ? 'The sun found you outside your coffin.' : 'The hunters bled you dry.', 20);
    this.rules = [0, 1].map(() => scene.add.rectangle(0, 0, 100, 1, 0x9d8bbf, 0.5));
    this.container.add(this.rules);
    this.groups = [this.text('Hunters drained', 18, C.colors.heading), this.text('Mini-bosses slain', 18, C.colors.heading)];
    this.lanes = END_LANES.map(({ kind, label, group }) => {
      const value = group === 'hunters' ? summary.stats.hunters[kind] : summary.stats.bosses[kind];
      const sprite = scene.add.sprite(0, 0, `es-stand-${kind}`).setOrigin(0.5, 60 / 64).setAlpha(value ? 1 : 0.35);
      const plaque = scene.add.nineslice(0, 0, value ? 'es-plaque' : 'es-plaque-zero', undefined, 128, 56, 16, 16, 16, 16).setOrigin(0.5, 0);
      const digits = new PixelNumber(scene); digits.set(0); digits.container.setAlpha(value ? 1 : 0.35);
      const name = this.text(label, 16, value ? C.colors.muted : '#655873').setBackgroundColor('#0d0716').setPadding(2);
      this.container.add([sprite, plaque, digits.container]);
      this.container.bringToTop(name);
      return { sprite, plaque, digits, label: name, value, count: 0 };
    });
    this.strip = scene.add.rectangle(0, 0, 100, 64, 0x0d0716, 0.88); this.container.add(this.strip);
    this.stats = Array.from({ length: 4 }, () => { const digits = new PixelNumber(scene); this.container.add(digits.container); return digits; });
    this.statSuffix = ['kills', 'nights', 'blood', 'survived'].map(label => this.text(label, 12, C.colors.muted).setVisible(false));
    this.statLabels = ['Total kills', 'Nights survived', 'Blood drained', 'Time survived'].map(label => this.text(label, 16, C.colors.muted));
    this.finalNight = this.text('', 16, C.colors.muted).setBackgroundColor('#0d0716').setPadding(4, 2);
    // The portal build has no online leaderboard, so it keeps a best score of its own.
    this.personalBest = recordBestScore(this.totals.score).isNew;
    this.scoreLabel = this.text('Final score', 20, C.colors.heading, true);
    this.score = new PixelNumber(scene, true); this.container.add(this.score.container); this.score.set(0);
    // No keyboard hint on touch screens (Playgama 1.4.7).
    const hint = isTouchDevice() ? 'Tap to reveal your reckoning' : 'Click or press Space to reveal your reckoning';
    this.hint = this.text(hint, 16, C.colors.muted);
    this.narrative = this.text('The night takes its toll.', 24, C.colors.heading, true);
    this.burst = scene.add.sprite(0, 0, 'es-blood-burst').setVisible(false); this.container.add(this.burst);
    this.burst.on('animationcomplete', () => this.burst.setVisible(false));
    scene.events.on('update', this.updateBound);
    scene.events.once('shutdown', () => scene.events.off('update', this.updateBound));
    this.layout();
    this.paint();
  }

  /** CSS-pixel region shared with DOM, excluding letterbox and consent. */
  setArea(area: Box): void {
    const canvas = this.scene.game.canvas.getBoundingClientRect();
    const scale = canvas.width / this.scene.scale.width;
    this.container.setScale(1 / scale);
    this.container.setPosition(this.snapWorld((area.left - canvas.left) / scale), this.snapWorld((area.top - canvas.top) / scale));
    this.width = area.right - area.left; this.height = area.bottom - area.top;
    this.compact = this.height < C.compactHeight;
    this.tight = this.compact && this.height < C.tightHeight;
    this.layout(); this.paint();
  }

  setBoard(open: boolean): void {
    if (!this.scene.scene.isActive()) return;
    this.boardOpen = open; this.layout(); this.paint();
  }

  refreshFont(): void {
    for (const child of this.container.list) if (child instanceof Phaser.GameObjects.Text) child.updateText();
  }

  beginExit(): void {
    this.scene.events.off('update', this.updateBound);
    this.burst.stop().setVisible(false);
    this.scene.cameras.main.resetFX();
  }

  snapshot() {
    return {
      finished: this.finished, reducedMotion: this.reducedMotion, elapsed: this.elapsed,
      counts: this.lanes.map(lane => lane.count), values: this.lanes.map(lane => lane.value),
      score: this.totals.score, canRestart: this.canRestart,
    };
  }

  get canRestart(): boolean {
    return (this.skippedAt === null || this.elapsed - this.skippedAt >= C.skipRestartGuardMs);
  }

  skip(): void {
    if (this.finished || this.skippedAt !== null) return;
    this.skippedAt = this.elapsed;
    this.burst.stop().setVisible(false);
    this.scene.cameras.main.resetFX();
    // No deferred lane tween or timer can overwrite the settled values.
    this.paint();
  }

  private text(value: string, size: number, color: string = C.colors.value, bold = false): Phaser.GameObjects.Text {
    const object = this.scene.add.text(0, 0, value, { fontFamily: C.font, fontSize: size, color, fontStyle: bold ? 'bold' : '', align: 'center' }).setOrigin(0.5);
    this.container.add(object); return object;
  }

  /** Snap a container-space coordinate onto a whole world (game framebuffer) pixel. */
  private snapWorld(v: number): number {
    const world = this.container.scaleX || 1;
    return Math.round(v * world) / world;
  }

  /** Compact: child scale so the bitmap-digit scale in world pixels is a whole number >= 1. */
  private crispScale(base: number): number {
    if (!this.compact) return base;
    const world = this.container.scaleX || 1;
    return Math.max(1, Math.round(base * world)) / world;
  }

  private layout(): void {
    const w = this.width * (this.tight ? 0.48 : this.boardOpen && !this.compact ? 0.59 : 1), h = this.height;
    const tiny = this.compact;
    this.title.setPosition(this.width / 2, this.tight ? 16 : tiny ? 22 : 48).setFontSize(this.tight ? 24 : tiny ? 30 : 48);
    this.cause.setPosition(this.width / 2, this.tight ? 36 : tiny ? 47 : 84).setFontSize(this.tight ? 11 : tiny ? 13 : 20);
    const titleWidth = Math.min(this.width, tiny ? 420 : 680), titleHeight = this.tight ? 32 : tiny ? 44 : 70;
    this.titleBacking.clear().fillStyle(0x0d0716, 0.82)
      .fillRoundedRect((this.width - titleWidth) / 2, (this.tight ? 16 : tiny ? 22 : 48) - titleHeight / 2, titleWidth, titleHeight, 10);
    const margin = this.tight ? 0 : tiny ? 6 : 40;
    const groupY = this.tight ? 53 : h * (tiny ? 0.205 : 0.21), laneW = (w - margin * 2) / 8;
    this.groups.forEach((group, i) => group.setPosition(margin + laneW * (i === 0 ? 2.5 : 6.5), groupY).setFontSize(this.tight ? 10 : tiny ? 12 : 18));
    this.rules.forEach((rule, i) => rule.setPosition(margin + laneW * (i === 0 ? 2.5 : 6.5), groupY + (tiny ? 12 : 20)).setSize(laneW * (i === 0 ? 5 : 3) - 18, 1));
    this.spriteScale = tiny ? 1 : this.boardOpen ? 2 : 3;
    this.footY = this.tight ? 98 : h * (tiny ? 0.37 : 0.435); this.plaqueY = this.tight ? 100 : h * (tiny ? 0.395 : 0.475);
    const statY = this.tight ? h * 0.33 : h * (tiny ? 0.585 : 0.665);
    this.lanes.forEach((lane, i) => {
      const x = Math.round(margin + laneW * (i + 0.5));
      lane.sprite.setX(x).setScale(this.spriteScale);
      lane.plaque.setPosition(x, Math.round(this.plaqueY)).setSize(Math.round(Math.max(32, Math.min(128, laneW - (tiny ? 8 : 16)))), tiny ? 32 : 56);
      lane.digits.container.setPosition(x, Math.round(this.plaqueY + (tiny ? 16 : 28))).setScale(tiny || this.boardOpen ? 1 : 2);
      const name = END_LANES[i].label;
      const label = laneLabelLayout(this.plaqueY, statY, tiny, this.tight, this.tight ? 10 : tiny ? 12 : this.boardOpen ? 13 : 16, name.split('\n').length);
      lane.label.setText(label.oneLine ? name.replace('\n', ' ') : name);
      lane.label.setPosition(x, this.snapWorld(label.y)).setFontSize(label.fontSize);
    });
    this.strip.setPosition(w / 2, statY).setSize(w - Math.max(12, margin * 2), this.tight ? 20 : tiny ? 24 : 64);
    this.stats.forEach((stat, i) => stat.container.setPosition(this.snapWorld(w * (i + 0.5) / 2), this.snapWorld(statY - (tiny ? 0 : 9))).setScale(this.crispScale(tiny ? 1 : 2)));
    this.statSuffix.forEach(label => label.setFontSize(this.tight ? 10 : 12));
    if (tiny) {
      const res = Math.max(1, Math.round((this.container.scaleX || 1) * 2));
      this.statSuffix.forEach(label => label.setResolution(res));
      this.lanes.forEach(lane => lane.label.setResolution(res));
    }
    this.statLabels.forEach((label, i) => label.setPosition(w * (i + 0.5) / 2, statY + 18).setVisible(!tiny));
    this.finalNight.setText(`Final night: ${this.summary.bloodCollected} / ${this.summary.bloodTarget} blood  ·  survived ${this.summary.timeSurvivedSeconds}s`)
      .setPosition(w / 2, h * 0.745).setFontSize(tiny ? 11 : 16);
    if (tiny) this.finalNight.setPosition(w * 0.23, h * 0.655).setText(`Final night: ${this.summary.bloodCollected}/${this.summary.bloodTarget} blood · ${this.summary.timeSurvivedSeconds}s`);
    const scoreX = this.boardOpen && !tiny ? w / 2 : w * 0.27;
    const scoreLabelFont = this.tight ? 11 : tiny ? 14 : 20;
    const digits = this.totals.score.toLocaleString('en-US').length;
    this.scoreScale = Math.max(1, Math.min(this.tight ? 1 : tiny ? 3 : 3, Math.floor(w * (this.boardOpen ? 0.8 : 0.43) / (digits * 10 + 2))));
    const scoreY = this.tight ? h * 0.64 : h * (tiny ? 0.795 : 0.836);
    this.scoreLabel.setPosition(scoreX, scoreLabelY(this.tight ? h * 0.49 : h * (tiny ? 0.70 : 0.79), scoreY, this.scoreScale, scoreLabelFont)).setFontSize(scoreLabelFont);
    this.score.container.setPosition(this.tight ? w / 2 : scoreX, scoreY).setScale(this.scoreScale);
    if (this.tight) this.scoreLabel.setX(w / 2);
    this.scoreX = this.tight ? w / 2 : scoreX;
    this.burst.setPosition(scoreX, this.score.container.y).setScale(tiny ? 2 : 4);
    this.narrative.setPosition(this.width / 2, h * 0.70).setFontSize(tiny ? 18 : 24);
    this.hint.setPosition(this.width / 2, h - (tiny ? 58 : 66)).setFontSize(tiny ? 12 : 16).setBackgroundColor('#0d0716').setPadding(3, 2);
  }

  private update(): void {
    this.elapsed = performance.now() - this.startedAt;
    if (this.finished) return;
    this.paint();
    const settled = this.skippedAt !== null && this.elapsed - this.skippedAt >= C.skipSettleMs;
    if (!this.finished && (this.reducedMotion || settled || this.elapsed >= C.saveAtMs)) {
      this.finished = true; this.paint(); this.onReady(this.reducedMotion || this.skippedAt !== null);
    }
  }

  private paint(): void {
    const instant = this.reducedMotion || this.skippedAt !== null || this.finished;
    const time = instant ? C.saveAtMs : this.elapsed;
    const entrance = instant ? 1 : easeOut(time / C.titleEnterMs);
    const rise = (1 - entrance) * C.titleRisePixels;
    this.titleBacking.setVisible(!(this.tight && this.finished));
    this.title.setVisible(!(this.tight && this.finished)).setAlpha(entrance).setY((this.tight ? 16 : this.compact ? 22 : 48) + rise);
    this.cause.setVisible(false).setAlpha(entrance).setY((this.tight ? 36 : this.compact ? 47 : 84) + rise);
    this.lanes.forEach((lane, i) => {
      const timing = laneTiming(i, lane.value);
      const progress = Phaser.Math.Clamp((time - timing.start) / C.travelMs, 0, 1);
      const travel = progress * progress * (3 - 2 * progress);
      lane.sprite.setY(Math.round(this.footY - (1 - travel) * (this.compact ? 32 : 80)));
      lane.sprite.setVisible(lane.value > 0 && time >= timing.start && !(this.tight && this.finished));
      lane.plaque.setVisible(false); lane.label.setVisible(false); lane.digits.container.setVisible(false);
      const walking = !instant && lane.value > 0 && time >= timing.start && time < timing.land;
      const anim = `es-${walking ? 'walk' : 'stand'}-${END_LANES[i].kind}`;
      if (lane.value > 0 && lane.sprite.anims.currentAnim?.key !== anim) lane.sprite.play(anim);
      lane.count = Math.round(lane.value * easeOut((time - timing.land) / (timing.end - timing.land))); lane.digits.set(lane.count);
      const age = time - timing.land;
      const punch = !instant && lane.value > 0 && age >= 0 && age < C.punchMs ? 1 + C.punchAmount * Math.sin(Math.PI * age / C.punchMs) : 1;
      lane.digits.container.setScale((this.compact || this.boardOpen ? 1 : 2) * punch);
    });
    const values = [this.totals.kills, this.totals.nights, this.totals.blood, this.summary.totalTimeSurvivedSeconds ?? this.summary.timeSurvivedSeconds];
    this.stats.forEach((stat, i) => {
      const n = Math.round(values[i] * easeOut((time - C.statsAtMs - i * C.statsStaggerMs) / C.statsCountMs));
      const text = i === 3 ? `${Math.floor(n / 60).toString().padStart(2, '0')}:${(n % 60).toString().padStart(2, '0')}` : this.compact ? String(n) : n.toLocaleString('en-US');
      stat.set(n, text); stat.container.setVisible(i < 2 && time >= C.statsAtMs);
      const suffix = this.statSuffix[i], showSuffix = this.compact && i < 2 && time >= C.statsAtMs;
      // Compact save cards start halfway across the result, including during a retry.
      const sw = this.width * (this.compact ? 0.48 : this.boardOpen ? 0.59 : 1);
      const cx = sw * (i + 0.5) / 2, group = stat.width + 5 + suffix.width;
      stat.container.x = this.snapWorld(showSuffix ? cx - group / 2 + stat.width / 2 : cx);
      if (showSuffix) suffix.setPosition(this.snapWorld(cx + group / 2 - suffix.width / 2), this.snapWorld(stat.container.y));
      suffix.setVisible(showSuffix);
    });
    this.strip.setVisible(false);
    this.groups.forEach((group, i) => group.setVisible(time >= C.enterMs && !(this.tight && this.finished) &&
      this.lanes.slice(i ? 5 : 0, i ? 8 : 5).some(lane => lane.value > 0)));
    this.rules.forEach(rule => rule.setVisible(false));
    this.statLabels.forEach((label, i) => label.setVisible(i < 2 && !this.compact && time >= C.statsAtMs));
    this.finalNight.setVisible(false);
    const scoreProgress = Phaser.Math.Clamp((time - C.scoreAtMs) / C.scoreCountMs, 0, 1);
    this.score.set(this.totals.score * scoreProgress ** 2);
    const slide = instant ? 1 : easeOut((time - C.scoreAtMs - C.scoreCountMs) / (C.saveAtMs - C.scoreAtMs - C.scoreCountMs));
    const scoreX = Phaser.Math.Linear(this.width / 2, this.scoreX, slide);
    this.score.container.setX(scoreX); this.scoreLabel.setX(scoreX); this.burst.setX(scoreX);
    this.score.container.setVisible(time >= C.scoreAtMs); this.scoreLabel.setVisible(time >= C.scoreAtMs); this.hint.setVisible(time < C.scoreAtMs);
    this.narrative.setVisible(false);
    if (!this.scoreLanded && time >= C.scoreAtMs + C.scoreCountMs) {
      this.scoreLanded = true;
      if (this.personalBest) this.scoreLabel.setText('New High Score').setColor('#ffc1d2');
      if (!instant && this.totals.score > 0) {
        this.burst.setAlpha(this.personalBest ? 1 : 0.55).setVisible(true).play('es-burst');
      }
    }
    const age = time - C.scoreAtMs - C.scoreCountMs;
    const punch = !instant && age >= 0 && age < C.punchMs ? 1 + (this.personalBest ? C.punchAmount : C.punchAmount / 2) * Math.sin(Math.PI * age / C.punchMs) : 1;
    this.score.container.setScale(this.scoreScale * (0.88 + 0.12 * scoreProgress) * punch);
  }
}

