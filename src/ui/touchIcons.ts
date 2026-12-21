// Drawn icons for the touch buttons. The site keeps its text glyphs; the
// Playgama build draws these shapes instead, because portals reject emoji used
// as icons (Playgama requirement 4.3.2) and emoji fonts differ per phone.
//
// Every shape is in button units: (0, 0) is the button's centre and 1 is its
// radius, so the same icon fits the big strike button and the small pause one.

export type IconName = 'strike' | 'dash' | 'ultimate' | 'pause';

export interface Point { x: number; y: number }

/** Filled polygons (each a closed outline) that make up one icon. */
export function iconPolygons(name: IconName): Point[][] {
  const p = (pairs: number[]): Point[] => {
    const out: Point[] = [];
    for (let i = 0; i < pairs.length; i += 2) out.push({ x: pairs[i], y: pairs[i + 1] });
    return out;
  };
  switch (name) {
    case 'strike':
      // A short sword pointing up and to the right: blade, cross-guard, grip.
      return [
        p([0.52, -0.52, 0.42, -0.30, -0.12, 0.24, -0.24, 0.12, 0.30, -0.42]),
        p([-0.34, 0.06, -0.06, 0.34, -0.12, 0.40, -0.40, 0.12]),
        p([-0.20, 0.28, -0.12, 0.36, -0.40, 0.64, -0.48, 0.56]),
      ];
    case 'dash':
      // A bat: two scalloped wings and a small body.
      return [
        p([0, -0.14, -0.22, -0.32, -0.62, -0.30, -0.56, -0.08, -0.44, 0.02, -0.30, -0.02, -0.18, 0.14, -0.06, 0.06, 0, 0.22,
          0.06, 0.06, 0.18, 0.14, 0.30, -0.02, 0.44, 0.02, 0.56, -0.08, 0.62, -0.30, 0.22, -0.32]),
        p([-0.08, -0.22, -0.12, -0.34, -0.03, -0.26, 0.03, -0.26, 0.12, -0.34, 0.08, -0.22]),
      ];
    case 'ultimate':
      // A lightning bolt.
      return [p([0.16, -0.62, -0.34, 0.08, -0.02, 0.08, -0.18, 0.62, 0.36, -0.12, 0.04, -0.12])];
    case 'pause':
      return [
        p([-0.34, -0.42, -0.10, -0.42, -0.10, 0.42, -0.34, 0.42]),
        p([0.10, -0.42, 0.34, -0.42, 0.34, 0.42, 0.10, 0.42]),
      ];
  }
}

/** Scales an icon to a button of radius `r` centred on (`cx`, `cy`). */
export function placeIcon(name: IconName, cx: number, cy: number, r: number): Point[][] {
  return iconPolygons(name).map((shape) => shape.map(({ x, y }) => ({ x: cx + x * r, y: cy + y * r })));
}
