import test from 'node:test';
import assert from 'node:assert/strict';
import { END_LANES, END_SCREEN, easeOut, laneTiming } from '../src/ui/endScreenConfig.ts';

test('all eight parade lanes finish before 3.1 seconds even at maximum counter duration', () => {
  assert.equal(END_LANES.length, 8);
  assert.equal(new Set(END_LANES.map(lane => lane.kind)).size, 8);
  for (let i = 0; i < END_LANES.length; i++) {
    const timing = laneTiming(i, 100000);
    assert.ok(timing.end <= 3100);
    assert.equal(timing.start, 300 + i * 120);
  }
  assert.ok(END_SCREEN.scoreAtMs + END_SCREEN.scoreCountMs <= 4500);
  assert.ok(END_SCREEN.skipSettleMs < 200);
  assert.ok(END_SCREEN.skipRestartGuardMs > END_SCREEN.skipSettleMs);
});

test('counter interpolation clamps early and late frames exactly', () => {
  assert.equal(easeOut(-1), 0);
  assert.equal(easeOut(0), 0);
  assert.equal(easeOut(1), 1);
  assert.equal(easeOut(10), 1);
  assert.ok(easeOut(0.5) > 0.5);
  assert.equal(laneTiming(7, 0).land, 1840);
  assert.equal(laneTiming(7, 1).land, 1920);
});

test('lane names stay clear of the stats strip and the score label clear of the digits on short windows', async () => {
  const { laneLabelLayout, scoreLabelY } = await import('../src/ui/endScreenLayout.ts');
  // Tall window: the designed spot is untouched.
  assert.deepEqual(laneLabelLayout(0.475 * 900, 0.665 * 900, false, false, 16), { y: 0.475 * 900 + 76, fontSize: 16, oneLine: false });
  assert.equal(laneLabelLayout(0.475 * 900, 0.665 * 900, false, false, 16, 2).oneLine, false, 'two-line names stay two lines on tall windows');
  for (const h of [500, 540, 560, 600, 660]) {
    const plaqueY = 0.475 * h, statY = 0.665 * h;
    for (const lines of [1, 2]) {
      const { y, fontSize, oneLine } = laneLabelLayout(plaqueY, statY, false, false, 16, lines);
      const rows = oneLine ? 1 : lines;
      assert.ok(y + (rows * fontSize * 1.25) / 2 <= statY - 32 + 1, `label above the strip at h=${h}, ${lines} line(s)`);
      assert.ok(fontSize >= 10 && fontSize <= 16);
    }
    const labelY = scoreLabelY(0.79 * h, 0.836 * h, 3, 20);
    assert.ok(labelY + 10 <= 0.836 * h - (17 * 3) / 2, `score label above the digits at h=${h}`);
  }
  assert.equal(scoreLabelY(0.79 * 1000, 0.836 * 1000, 3, 20), 0.79 * 1000, 'tall windows keep the designed spot');
});
