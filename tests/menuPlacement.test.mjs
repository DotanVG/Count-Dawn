import test from 'node:test';
import assert from 'node:assert/strict';
import { menuLift, START_Y, START_PEAK } from '../src/ui/menuPlacement.ts';

test('first visit clears the centered consent bar at peak START NIGHT scale', () => {
  const canvas = { left: 0, right: 1280, top: 0, width: 1280 };
  const bar = { left: 360, right: 920, top: 657.625, width: 560 };
  const lift = menuLift(canvas, bar, 284, 93);
  assert.ok(START_Y - lift + 93 * START_PEAK / 2 <= bar.top - 6);
  assert.equal(menuLift(canvas, null, 284, 93), 0);
});

test('compact touch menu stays in place beside the corner bar', () => {
  const canvas = { left: 102, right: 742, top: 15, width: 640 };
  const bar = { left: 8, right: 308, top: 280, width: 300 };
  assert.equal(menuLift(canvas, bar, 284, 93), 0);
});
