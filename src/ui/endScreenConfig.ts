/** Presentation only: never used by the run log, game clock or score verifier. */
export const END_SCREEN = {
  enterMs: 300,
  titleEnterMs: 240,
  titleRisePixels: 8,
  exitMs: 176,
  cardEnterMs: 220,
  rowEnterMs: 180,
  rowStaggerMs: 30,
  rowPulseMs: 240,
  buttonPressScale: 0.97,
  punchAmount: 0.3,
  laneStaggerMs: 120,
  travelMs: 700,
  tickBaseMs: 300,
  tickPerKillMs: 25,
  tickMaxMs: 900,
  bossHoldMs: 80,
  punchMs: 120,
  statsAtMs: 2200,
  statsStaggerMs: 30,
  statsCountMs: 500,
  scoreAtMs: 3300,
  scoreCountMs: 900,
  saveAtMs: 4500,
  skipSettleMs: 150,
  skipRestartGuardMs: 400,
  crossfadeMs: 120,
  shakeMs: 140,
  shakePixels: 8,
  walkFps: 8,
  standFps: 2.2,
  burstFps: 14,
  compactHeight: 500,
  tightHeight: 310,
  font: 'Pixelify Sans, Trebuchet MS, sans-serif',
  colors: { heading: '#c9a7ff', value: '#e8ddff', muted: '#9d8bbf', blood: '#f0b7bd' },
} as const;

export const END_LANES = [
  { kind: 'spike', label: 'Spike', group: 'hunters' },
  { kind: 'pitchfork', label: 'Pitchfork', group: 'hunters' },
  { kind: 'torch', label: 'Torch', group: 'hunters' },
  { kind: 'thrower', label: 'Garlic', group: 'hunters' },
  { kind: 'priest', label: 'Priest', group: 'bosses' },
  { kind: 'captain', label: 'Hunter\ncaptain', group: 'bosses' },
  { kind: 'garlicCaptain', label: 'Garlic\ncaptain', group: 'bosses' },
  { kind: 'crossCaptain', label: 'Cross\ncaptain', group: 'bosses' },
] as const;

export function easeOut(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return 1 - (1 - t) ** 3;
}

export function laneTiming(index: number, count: number) {
  const start = END_SCREEN.enterMs + index * END_SCREEN.laneStaggerMs;
  const land = start + END_SCREEN.travelMs + (index >= 5 && count > 0 ? END_SCREEN.bossHoldMs : 0);
  const end = land + Math.min(END_SCREEN.tickMaxMs, END_SCREEN.tickBaseMs + END_SCREEN.tickPerKillMs * count);
  return { start, land, end };
}
