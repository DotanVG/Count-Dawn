// Entry point of the Playgama build only. vite.config.ts swaps index.html's
// /src/game/main.ts for this file when building with `--mode playgama`.
// Bridge has to be ready before the game starts loading, so the normal game
// entry is imported only after startPlaygama has initialised it.
import { startPlaygama, type PlaygamaBridge } from './playgama.ts';
import { createMemoryStore, memorySaves } from './saveStore.ts';

void startPlaygama(
  () => import('../game/main').then((module) => module.default),
  window as unknown as Window & { bridge?: PlaygamaBridge },
  document,
  // memorySaves is always set in this build; the fallback only satisfies types.
  memorySaves ?? createMemoryStore(),
);
