import type Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../game/constants.ts';

/** Shared by the live joystick and the hold-to-skip opening control. */
export const TOUCH_JOYSTICK = Object.freeze({
  x: 142,
  y: GAME_HEIGHT - 150,
  radius: 68,
  grabRadius: 100,
});

const PILL = '[data-dvc="pill"]';
const GAP = 6;
interface Box { left: number; top: number; right: number; bottom: number }

export function joystickY(canvas: { left: number; top: number; width: number }, pill: Box | null): number {
  const scale = canvas.width / GAME_WIDTH;
  if (!pill || scale <= 0) return TOUCH_JOYSTICK.y;
  const x = canvas.left + TOUCH_JOYSTICK.x * scale;
  const y = canvas.top + TOUCH_JOYSTICK.y * scale;
  // Keep the full active circle clear, including the breathing animation.
  const reach = TOUCH_JOYSTICK.grabRadius * scale + GAP;
  if (x + reach <= pill.left || x - reach >= pill.right ||
      y + reach <= pill.top || y - reach >= pill.bottom) return TOUCH_JOYSTICK.y;
  return Math.max(TOUCH_JOYSTICK.grabRadius, Math.floor((pill.top - GAP - canvas.top) / scale - TOUCH_JOYSTICK.grabRadius));
}

/** Update only on a canvas refit or when the consent banner swaps its pill in or out. */
export function keepJoystickClear(
  scene: Phaser.Scene,
  anchor: Phaser.GameObjects.Arc,
  onMove: (dy: number) => void,
): void {
  const place = (): void => {
    const pill = document.querySelector(PILL)?.getBoundingClientRect();
    const y = joystickY(scene.game.canvas.getBoundingClientRect(), pill?.width ? pill : null);
    if (y === anchor.y) return;
    const dy = y - anchor.y;
    anchor.setY(y);
    onMove(dy);
  };
  place();
  scene.scale.on('resize', place);
  const observer = new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes, ...r.removedNodes]
      .some((node) => node instanceof Element && node.matches(PILL)))) place();
  });
  observer.observe(document.body, { childList: true });
  anchor.once('destroy', () => {
    observer.disconnect();
    scene.scale.off('resize', place);
  });
}
