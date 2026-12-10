/** Outbound-only cabinet feedback for the two canonical Man Cave hosts. */
const PARENT_ORIGINS = new Set([
  'https://dotanv.vercel.app',
  'https://dotanv-git-staging-dotanvgs-projects.vercel.app',
]);

export function cabinetParentOrigin(referrer: string, embedded: boolean): string | null {
  if (!embedded) return null;
  try {
    const origin = new URL(referrer).origin;
    return PARENT_ORIGINS.has(origin) ? origin : null;
  } catch {
    return null;
  }
}

export interface CabinetSnapshot { x: number; y: number; buttons: number }

const neutral: CabinetSnapshot = { x: 0, y: 0, buttons: 0 };

export function createCabinetPublisher(referrer: string, embedded: boolean,
  post: (message: CabinetSnapshot & { type: 'dv-arcade'; v: 1; kind: 'controls' }, origin: string) => void,
) {
  const origin = cabinetParentOrigin(referrer, embedded);
  let previous: CabinetSnapshot | null = null;
  let postedAt = -Infinity;
  function publish(state: CabinetSnapshot, now: number) {
    if (!origin) return;
    const changed = !previous || state.x !== previous.x || state.y !== previous.y || state.buttons !== previous.buttons;
    const held = Boolean(state.x || state.y || state.buttons);
    if (!changed && !(held && now - postedAt >= 150)) return;
    // Keep an independent snapshot: games commonly reuse their movement vector.
    previous = { ...state };
    postedAt = now;
    post({ type: 'dv-arcade', v: 1, kind: 'controls', ...previous }, origin);
  }
  return { publish, clear: (now: number) => publish(neutral, now) };
}
