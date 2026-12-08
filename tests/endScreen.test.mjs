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
