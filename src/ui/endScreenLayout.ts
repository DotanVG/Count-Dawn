// Small layout rules for the end screen, kept free of Phaser so tests can run them.
/** Pixel digits are 17px tall at 1x and drawn centred on their y. */
const DIGIT_HEIGHT = 17;

/**
 * Lane names sit under their plaques, but on short windows that spot runs
 * into the stats strip, which then hides them. Keep them between the plaque
 * and the strip, with a smaller font when the gap is narrow.
 */
export function laneLabelLayout(
  plaqueY: number, statY: number, tiny: boolean, tight: boolean, fontSize: number,
): { y: number; fontSize: number } {
  const plaqueBottom = plaqueY + (tiny ? 32 : 56);
  const stripTop = statY - (tight ? 10 : tiny ? 12 : 32);
  const wanted = plaqueY + (tiny ? 43 : 76);
  const y = Math.min(wanted, stripTop - fontSize / 2 - 3);
  if (y - fontSize / 2 >= plaqueBottom) return { y, fontSize };
  // Very short windows: the smallest readable font, resting on the strip.
  // It may cover the plaque's bottom edge, but it is never hidden.
  const small = Math.max(10, Math.min(fontSize, Math.floor(stripTop - plaqueBottom - 2)));
  return { y: stripTop - small / 2 - 1, fontSize: small };
}

/** "Final score" sits above the big digits; on short windows they used to overlap it. */
export function scoreLabelY(wanted: number, scoreY: number, scale: number, fontSize: number): number {
  return Math.min(wanted, scoreY - (DIGIT_HEIGHT * scale) / 2 - fontSize / 2 - 4);
}
