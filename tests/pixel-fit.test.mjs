import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPACT_HEIGHT, COMPACT_WIDTH, needsCompactPresentation, useCompactPixelFit } from '../src/game/pixelFit.ts';

test('only playable compact landscape sizes snap to the half-resolution grid', () => {
  for (const dpr of [1, 2, 3, 4]) {
    assert.equal(useCompactPixelFit(844, 390, dpr), true);
    assert.equal(useCompactPixelFit(640, 360, dpr), true);
    assert.equal(useCompactPixelFit(1280, 800, dpr), false);
    assert.equal(useCompactPixelFit(639, 390, dpr), false);
    assert.equal(useCompactPixelFit(844, 359, dpr), false);
    assert.equal(useCompactPixelFit(390, 844, dpr), false);
  }
  assert.equal(useCompactPixelFit(844, 390, 1.25), false);
  assert.deepEqual([COMPACT_WIDTH, COMPACT_HEIGHT], [640, 360]);
});

test('only odd high-density screens require the 640x360 nearest presentation', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(needsCompactPresentation), [false, false, true, false, true]);
});
