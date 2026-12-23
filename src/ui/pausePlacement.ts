import type Phaser from 'phaser';
import { GAME_WIDTH } from '../game/constants.ts';

/** The touch pause button in game pixels, where it sits when nothing is in its way. */
export const PAUSE_BUTTON = { x: GAME_WIDTH - 56, y: 140, radius: 30 } as const;
/** Lowest position that still clears the Ultimate button below it. */
const MAX_Y = 340;
/** Clear space around the fullscreen button, in CSS px. */
const GAP = 6;

interface Box { left: number; top: number; right: number; bottom: number }

/**
 * The fullscreen button keeps a fixed CSS size in the window's corner while the canvas shrinks
 * with the screen, so on a small phone it reaches down over the pause button. Returns the pause
 * button's y (game px) that clears it. Unchanged when the two are side by side.
 */
export function pauseButtonY(canvas: { left: number; top: number; width: number }, fullscreen: Box | null): number {
  const scale = canvas.width / GAME_WIDTH;
  if (!fullscreen || scale <= 0) return PAUSE_BUTTON.y;
  const x = canvas.left + PAUSE_BUTTON.x * scale;
  const reach = PAUSE_BUTTON.radius * scale + GAP;
  if (x + reach <= fullscreen.left || x - reach >= fullscreen.right) return PAUSE_BUTTON.y;
  const below = (fullscreen.bottom + GAP - canvas.top) / scale + PAUSE_BUTTON.radius;
  return Math.min(MAX_Y, Math.max(PAUSE_BUTTON.y, Math.ceil(below)));
}

/** Places a pause button and its label now and after every canvas refit, until it is destroyed. */
export function keepPauseClear(
  scene: Phaser.Scene,
  circle: Phaser.GameObjects.Arc,
  label: Phaser.GameObjects.Text | Phaser.GameObjects.Graphics,
  onMove?: (y: number) => void,
): void {
  const labelY = label.y;
  const place = (): void => {
    const button = document.getElementById('fullscreen-btn');
    const box = button?.getBoundingClientRect();
    const y = pauseButtonY(scene.game.canvas.getBoundingClientRect(), box?.width ? box : null);
    circle.setY(y);
    label.setY(labelY + y - PAUSE_BUTTON.y);
    onMove?.(y);
  };
  place();
  // fullscreen.ts and orientation.ts refresh the scale after every change, which ends in 'resize'.
  scene.scale.on('resize', place);
  circle.once('destroy', () => scene.scale.off('resize', place));
}
