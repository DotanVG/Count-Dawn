import { GAME_WIDTH } from '../game/constants.ts';

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'width'>;
export const START_Y = 630;
export const START_PEAK = 1.05;

export function menuLift(canvas: Box, bar: Box | null, width: number, height: number): number {
  const scale = canvas.width / GAME_WIDTH;
  if (!bar?.width || !scale) return 0;
  const center = canvas.left + canvas.width / 2;
  const reach = width * START_PEAK * scale / 2;
  if (bar.right <= center - reach || bar.left >= center + reach) return 0;
  const bottom = START_Y + height * START_PEAK / 2;
  // Reserve one pixel for offsetTop rounding plus six for clearance. Cap the lift at the cover margin.
  return Math.min(110, Math.max(0, Math.ceil(bottom - (bar.top - canvas.top - 7) / scale)));
}
