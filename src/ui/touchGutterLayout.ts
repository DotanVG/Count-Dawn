import { GAME_WIDTH, GAME_HEIGHT } from '../game/constants.ts';

interface Box { left: number; top: number; right: number; bottom: number }
export interface GutterControl { x: number; y: number; size: number }

const GAP = 6;
const intersects = (x: number, y: number, size: number, b: Box) =>
  x + size / 2 + GAP > b.left && x - size / 2 - GAP < b.right &&
  y + size / 2 + GAP > b.top && y - size / 2 - GAP < b.bottom;

/** Fit all three controls or keep the original overlays. Never resize the playfield. */
export function gutterLayout(board: Box, safe: Box, blocked: Box[]) {
  if (safe.right - safe.left <= safe.bottom - safe.top) return null;
  const scale = Math.min((board.right - board.left) / GAME_WIDTH, (board.bottom - board.top) / GAME_HEIGHT);
  if (scale <= 0) return null;
  const [move, attack, bat] = [200, 144, 104].map((diameter) => Math.max(44, Math.ceil(diameter * scale)));
  const left = board.left - safe.left;
  const right = safe.right - board.right;
  if (left < move + 2 * GAP || right < attack + 2 * GAP) return null;
  const minY = Math.max(board.top, safe.top) + GAP;
  const maxY = Math.min(board.bottom, safe.bottom) - GAP;
  const leftX = safe.left + left / 2;
  const rightX = board.right + right / 2;
  const moveBottom = Math.min(maxY, board.top + 0.88 * (board.bottom - board.top) + move / 2);
  for (let bottom = moveBottom; bottom - move >= minY; bottom -= GAP) {
    const y = bottom - move / 2;
    if (blocked.some((b) => intersects(leftX, y, move, b))) continue;
    for (let stack = maxY; stack - attack - bat - GAP >= minY; stack -= GAP) {
      const attackY = stack - attack / 2;
      const batY = stack - attack - GAP - bat / 2;
      if (blocked.some((b) => intersects(rightX, attackY, attack, b) || intersects(rightX, batY, bat, b))) continue;
      return [{ x: leftX, y, size: move }, { x: rightX, y: attackY, size: attack }, { x: rightX, y: batY, size: bat }] as const;
    }
  }
  return null;
}