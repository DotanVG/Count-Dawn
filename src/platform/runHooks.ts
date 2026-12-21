// A tiny seam between scenes and the platform layer. Scenes only announce
// moments; the Playgama entry decides what to do with them. On the normal
// site nothing ever registers, so these calls do nothing.
type Hook = () => void;

let runEnded: Hook | null = null;

export function setRunEndedHook(hook: Hook | null): void {
  runEnded = hook;
}

/** A night ended (game over or victory) and the result screen is showing. */
export function notifyRunEnded(): void {
  runEnded?.();
}
