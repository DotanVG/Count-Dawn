// Playgama asks a high-score game to save the best score (requirement 3.2.2).
// The site has the online leaderboard for that, so only the portal build keeps
// a best score of its own, in the save store that Bridge storage backs.
import { saveStore, type SaveStore } from './saveStore.ts';

export const BEST_SCORE_STORAGE_KEY = 'count-dawn.best-score';

export interface BestScore { best: number; isNew: boolean }

export function recordBestScore(score: number, store: SaveStore = saveStore): BestScore {
  let previous = 0;
  try {
    const parsed = Number(store.getItem(BEST_SCORE_STORAGE_KEY));
    if (Number.isSafeInteger(parsed) && parsed > 0) previous = parsed;
  } catch { /* Unreadable save: treat as no best yet. */ }
  const safe = Number.isSafeInteger(score) && score > 0 ? score : 0;
  if (safe <= previous) return { best: previous, isNew: false };
  try { store.setItem(BEST_SCORE_STORAGE_KEY, String(safe)); } catch { /* Still show it this session. */ }
  return { best: safe, isNew: true };
}

/** The line above the final score on the end screen. */
export function scoreLabelText(result: BestScore): string {
  if (result.isNew) return 'Final score - new best!';
  return result.best > 0 ? `Final score - best ${result.best}` : 'Final score';
}
