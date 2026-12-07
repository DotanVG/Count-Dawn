import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOW_ENTER_MARGIN, GLOW_EXIT_MARGIN, GLOW_PHASES, GLOW_PULSE_LEVELS,
  GLOW_SPARKLE_LEVELS, shouldGlow, glowPulse, sparkleLevel, glowFrame } from '../src/entities/glowSelection.ts';

const view = { x: 100, y: 200, width: 1280, height: 720 };
const drop = (x = 300, y = 400, extra = {}) => ({ x, y, active: true, collecting: false, ...extra });

test('all 180 on-screen active drops glow, without a nearest-N cap', () => {
  const drops = Array.from({ length: 180 }, (_, i) => drop(110 + i % 18 * 60, 210 + Math.floor(i / 18) * 50));
  assert(drops.every(d => shouldGlow(d, view, false)));
});

test('entry margin includes all four edges and corners', () => {
  const m = GLOW_ENTER_MARGIN;
  for (const x of [view.x - m, view.x + view.width + m]) {
    for (const y of [view.y - m, view.y + view.height + m]) assert(shouldGlow(drop(x, y), view, false));
  }
  assert(!shouldGlow(drop(view.x - m - 1, 400), view, false));
  assert(!shouldGlow(drop(view.x + view.width + m + 1, 400), view, false));
  assert(!shouldGlow(drop(300, view.y - m - 1), view, false));
  assert(!shouldGlow(drop(300, view.y + view.height + m + 1), view, false));
});

test('hysteresis holds through edge jitter and does not re-enter in the outer band', () => {
  const d = drop(view.x - GLOW_ENTER_MARGIN);
  let glowing = shouldGlow(d, view, false);
  for (const offset of [40, 60, 33, 64, 34, 63]) {
    d.x = view.x - offset;
    glowing = shouldGlow(d, view, glowing);
    assert(glowing);
  }
  d.x = view.x - GLOW_EXIT_MARGIN - 1;
  glowing = shouldGlow(d, view, glowing);
  assert(!glowing);
  d.x = view.x - 40;
  assert(!shouldGlow(d, view, glowing));
  d.x = view.x - GLOW_ENTER_MARGIN;
  assert(shouldGlow(d, view, glowing));
});

test('exit margin includes all four edges, then disables far-off-screen glow', () => {
  const m = GLOW_EXIT_MARGIN;
  for (const [x, y, outsideX, outsideY] of [
    [view.x - m, 400, view.x - m - 1, 400],
    [view.x + view.width + m, 400, view.x + view.width + m + 1, 400],
    [300, view.y - m, 300, view.y - m - 1],
    [300, view.y + view.height + m, 300, view.y + view.height + m + 1],
  ]) {
    assert(shouldGlow(drop(x, y), view, true));
    assert(!shouldGlow(drop(outsideX, outsideY), view, true));
  }
});

test('culling follows camera world coordinates, including a resized/zoomed view', () => {
  const moved = { x: 2000, y: -1000, width: 640, height: 360 };
  assert(shouldGlow(drop(2200, -800), moved, false));
  assert(!shouldGlow(drop(300, 400), moved, true));
});

test('fly-to-bar always retains rim until collection, including when starting unlit', () => {
  const d = drop(9999, -9999, { collecting: true });
  for (const wasGlowing of [true, false]) assert(shouldGlow(d, view, wasGlowing));
  d.active = false;
  assert(!shouldGlow(d, view, true));
  assert(!shouldGlow(drop(300, 400, { active: false }), view, true));
});

test('stable phase offsets give different twinkle levels on one shared timeline', () => {
  const phases = new Set(Array.from({ length: GLOW_PHASES }, (_, i) => i * 7 % GLOW_PHASES));
  assert.equal(phases.size, GLOW_PHASES);
  const levels = [...phases].map(phase => sparkleLevel(0, phase, false));
  assert(new Set(levels).size > 1);
  assert(levels.every(level => Number.isInteger(level) && level >= 0 && level < GLOW_SPARKLE_LEVELS));
  for (const phase of phases) assert.equal(sparkleLevel(0, phase, false), sparkleLevel(2100, phase, false));
});

test('reduced motion stays at pulse 0.5 and sparkle 0 for all phases and times', () => {
  for (const time of [0, 200, 600, 1400, 12345]) {
    assert.equal(glowPulse(time, 1400, true), 0.5);
    for (let phase = 0; phase < GLOW_PHASES; phase++) assert.equal(sparkleLevel(time, phase, true), 0);
    assert.equal(glowFrame(0.5, 0, false), 8);
  }
});

test('flying frames exclude halo and sparkle at every pulse/phase', () => {
  for (let level = 0; level < GLOW_PULSE_LEVELS; level++) {
    for (let sparkle = 0; sparkle < GLOW_SPARKLE_LEVELS; sparkle++) {
      assert.equal(glowFrame(level / 16, sparkle, true), GLOW_PULSE_LEVELS * GLOW_SPARKLE_LEVELS + level);
      assert.equal(glowFrame(level / 16, sparkle, false), GLOW_PULSE_LEVELS * sparkle + level);
    }
  }
});
