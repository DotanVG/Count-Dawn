export const GLOW_LIMIT = 40;
/** Selection runs at 5 Hz; squared distances avoid square roots. */
export function nearestGlow<T extends { x: number; y: number; active: boolean; collecting: boolean }>(
  drops: readonly T[], x: number, y: number, limit = GLOW_LIMIT,
): Set<T> {
  return new Set(drops.filter(d => d.active && !d.collecting)
    .map(d => ({ d, distance: (d.x - x) ** 2 + (d.y - y) ** 2 }))
    .sort((a, b) => a.distance - b.distance).slice(0, limit).map(row => row.d));
}
