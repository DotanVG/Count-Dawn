import test from 'node:test';
import assert from 'node:assert/strict';
import { joystickY, TOUCH_JOYSTICK } from '../src/ui/joystickPlacement.ts';

test('compact landscape clears the cookie pill throughout the joystick grab radius', () => {
  const canvas = { left: 0, top: 0.25, width: 568 };
  const pill = { left: 8, top: 284, right: 71, bottom: 312 };
  const scale = canvas.width / 1280;
  const placed = joystickY(canvas, pill);
  assert.ok(placed < TOUCH_JOYSTICK.y);
  assert.ok(canvas.top + (placed + TOUCH_JOYSTICK.grabRadius) * scale <= pill.top - 6);
  assert.ok(placed >= TOUCH_JOYSTICK.grabRadius);
});

test('leaves the shared position unchanged when consent is dismissed or beside the board', () => {
  const pill = { left: 8, top: 354, right: 71, bottom: 382 };
  assert.equal(joystickY({ left: 102, top: 15, width: 640 }, pill), TOUCH_JOYSTICK.y);
  assert.equal(joystickY({ left: 0, top: 0.25, width: 568 }, null), TOUCH_JOYSTICK.y);
});
