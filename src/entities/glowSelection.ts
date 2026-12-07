/** World pixels: enter before the sprite/halo reaches the screen, leave later. */
export const GLOW_ENTER_MARGIN = 32;
export const GLOW_EXIT_MARGIN = 64;
export const GLOW_PHASES = 16;
export const GLOW_PULSE_LEVELS = 17;
export const GLOW_SPARKLE_LEVELS = 5;

interface GlowDrop { x: number; y: number; active: boolean; collecting: boolean }
interface GlowView { x: number; y: number; width: number; height: number }

/** Allocation-free bounds test; a claimed pickup keeps its rim until destroyed. */
export function shouldGlow(drop: GlowDrop, view: GlowView, glowing: boolean): boolean {
  if (!drop.active) return false;
  if (drop.collecting) return true;
  const margin = glowing ? GLOW_EXIT_MARGIN : GLOW_ENTER_MARGIN;
  return drop.x >= view.x - margin && drop.x <= view.x + view.width + margin
    && drop.y >= view.y - margin && drop.y <= view.y + view.height + margin;
}

export function glowPulse(time: number, period: number, reduced: boolean): number {
  return reduced ? 0.5 : (1 - Math.cos(time * Math.PI * 2 / period)) / 2;
}

/** Only 16 samples per shared update, independent of the number of drops. */
export function sparkleLevel(time: number, phase: number, reduced: boolean): number {
  if (reduced) return 0;
  const sparkle = Math.max(0, Math.sin(time * Math.PI * 2 / 2100 + phase * Math.PI * 2 / GLOW_PHASES)) ** 16;
  return Math.round(sparkle * (GLOW_SPARKLE_LEVELS - 1));
}

/** The last row has rim + outline + blood only, for the fly-to-bar tween. */
export function glowFrame(pulse: number, sparkle: number, collecting: boolean): number {
  return (collecting ? GLOW_SPARKLE_LEVELS : sparkle) * GLOW_PULSE_LEVELS
    + Math.round(pulse * (GLOW_PULSE_LEVELS - 1));
}
