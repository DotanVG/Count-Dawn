// Small layout rules for the end screen, kept free of Phaser so tests can run them.
/** Pixel digits are 17px tall at 1x and drawn centred on their y. */
const DIGIT_HEIGHT = 17;

/** Phaser text lines are a little taller than the font size. */
const LINE_HEIGHT = 1.25;

/**
 * Lane names sit under their plaques, but on short windows that spot runs
 * into the stats strip, which then hides them. Keep them between the plaque
 * and the strip: a two-line name goes on one line, and the font shrinks
 * when the gap is narrow.
 */
export function laneLabelLayout(
  plaqueY: number, statY: number, tiny: boolean, tight: boolean, fontSize: number, lines = 1,
): { y: number; fontSize: number; oneLine: boolean } {
  const plaqueBottom = plaqueY + (tiny ? 32 : 56);
  const stripTop = statY - (tight ? 10 : tiny ? 12 : 32);
  const wanted = plaqueY + (tiny ? 43 : 76);
  const fits = (font: number, rows: number) => {
    const half = (rows * font * LINE_HEIGHT) / 2;
    const y = Math.min(wanted, stripTop - half - 3);
    return y - half >= plaqueBottom ? y : null;
  };
  const asDesigned = fits(fontSize, lines);
  if (asDesigned !== null) return { y: asDesigned, fontSize, oneLine: false };
  const single = fits(fontSize, 1);
  if (single !== null) return { y: single, fontSize, oneLine: lines > 1 };
  // Very short windows: the smallest readable font on one line, resting on
  // the strip. It may cover the plaque's bottom edge, but it is never hidden.
  const small = Math.max(10, Math.min(fontSize, Math.floor((stripTop - plaqueBottom - 2) / LINE_HEIGHT)));
  return { y: stripTop - (small * LINE_HEIGHT) / 2 - 1, fontSize: small, oneLine: lines > 1 };
}

/** "Final score" sits above the big digits; on short windows they used to overlap it. */
export function scoreLabelY(wanted: number, scoreY: number, scale: number, fontSize: number): number {
  return Math.min(wanted, scoreY - (DIGIT_HEIGHT * scale) / 2 - fontSize / 2 - 4);
}
