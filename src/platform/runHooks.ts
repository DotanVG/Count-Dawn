// A tiny seam between scenes and the platform layer. Scenes only announce
// moments; the Playgama entry decides what to do with them. On the normal
// site nothing ever registers, so these calls do nothing.
type Hook = () => void;
type ProgressHook = (fraction: number) => void;

let runEnded: Hook | null = null;
let loadProgress: ProgressHook | null = null;

export function setRunEndedHook(hook: Hook | null): void {
  runEnded = hook;
}

/** A night ended (game over or victory) and the result screen is showing. */
export function notifyRunEnded(): void {
  runEnded?.();
}

export function setLoadProgressHook(hook: ProgressHook | null): void {
  loadProgress = hook;
}

/** The asset loader moved on; `fraction` runs from 0 to 1. */
export function notifyLoadProgress(fraction: number): void {
  loadProgress?.(fraction);
}
