import { GAME_HEIGHT, GAME_WIDTH } from './constants.ts';

export const COMPACT_WIDTH = GAME_WIDTH / 2;
export const COMPACT_HEIGHT = GAME_HEIGHT / 2;

/**
 * Keep the existing FIT layout on desktop, portrait, and anything too small
 * for the half-resolution surface. A 640x360 landscape surface fits the
 * 844x390 target without fitting the 1280x720 backing grid at 0.54x.
 */
export function useCompactPixelFit(width: number, height: number, dpr: number): boolean {
  return Number.isInteger(dpr) && dpr >= 1 && width >= COMPACT_WIDTH && height >= COMPACT_HEIGHT
    && width > height && height < 500 && width < 1000;
}

/** Odd high-DPR displays would otherwise map one world pixel to 1.5x, 2.5x, ... */
export function needsCompactPresentation(dpr: number): boolean {
  return Number.isInteger(dpr) && dpr > 1 && dpr % 2 !== 0;
}
