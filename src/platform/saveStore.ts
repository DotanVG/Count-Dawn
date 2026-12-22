// Where the game keeps what it remembers between visits (settings, sound
// balance, best score, leaderboard nickname).
//
// On the site this is the browser's localStorage, as before. Playgama forbids
// localStorage, sessionStorage, IndexedDB and cookies (requirement 3.2.1), so
// the portal build keeps the values in memory instead: they are filled from
// Bridge storage before the game loads and written back through Bridge
// (see playgama.ts). Nothing in the portal build touches browser storage.
import { IS_PLAYGAMA } from './target.js';

export interface SaveStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MemorySaveStore extends SaveStore {
  /** Called after every change, so the platform layer can save soon after. */
  onChange(listener: () => void): () => void;
}

export function createMemoryStore(initial: Record<string, string> = {}): MemorySaveStore {
  const data = new Map(Object.entries(initial));
  const listeners = new Set<() => void>();
  const changed = () => { for (const listener of listeners) listener(); };
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      const next = String(value);
      if (data.get(key) === next) return;
      data.set(key, next);
      changed();
    },
    removeItem: (key) => {
      if (!data.delete(key)) return;
      changed();
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** localStorage, looked up on every call so tests and private mode behave as before. */
function browserStore(): SaveStore {
  return {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
}

export const memorySaves: MemorySaveStore | null = IS_PLAYGAMA ? createMemoryStore() : null;

// Written as a ternary on the build flag so the portal bundle drops the
// localStorage wrapper entirely.
export const saveStore: SaveStore = IS_PLAYGAMA ? (memorySaves as MemorySaveStore) : browserStore();
