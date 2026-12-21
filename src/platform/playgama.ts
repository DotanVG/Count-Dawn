import { GAME_SETTINGS_STORAGE_KEY } from '../data/gameSettings.ts';
import { AUDIO_BALANCE_STORAGE_KEY } from '../data/audioBalance.ts';
import { setRunEndedHook } from './runHooks.ts';

/** The slice of the Playgama Bridge SDK (window.bridge) this game uses. */
export interface PlaygamaBridge {
  initialize(): Promise<unknown>;
  EVENT_NAME: {
    INTERSTITIAL_STATE_CHANGED: string;
    AUDIO_STATE_CHANGED: string;
    PAUSE_STATE_CHANGED: string;
  };
  platform: {
    sendMessage(message: string): unknown;
    on(event: string, callback: (value: boolean) => void): unknown;
    isAudioEnabled?: boolean;
  };
  advertisement: {
    isInterstitialSupported?: boolean;
    showInterstitial(placement?: string): unknown;
    on(event: string, callback: (state: string) => void): unknown;
  };
  storage: {
    get(keys: string[]): Promise<unknown>;
    set(keys: string[], values: unknown[]): Promise<unknown>;
  };
}

/** What the platform layer needs from the running game. */
export interface GameHandle {
  events: { once(event: string, callback: () => void): unknown };
  pause(): void;
  resume(): void;
  sound: { mute: boolean };
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Everything the game remembers between visits. Both are small JSON strings. */
export const SAVED_KEYS = [GAME_SETTINGS_STORAGE_KEY, AUDIO_BALANCE_STORAGE_KEY];

/** Copies Bridge saves into localStorage before the game reads its settings. */
export async function hydrateSaves(bridge: PlaygamaBridge, store: KeyValueStore): Promise<void> {
  const values = await bridge.storage.get(SAVED_KEYS);
  if (!Array.isArray(values)) return;
  SAVED_KEYS.forEach((key, index) => {
    const value = values[index];
    if (typeof value === 'string' && value !== '') store.setItem(key, value);
  });
}

/**
 * Returns a function that pushes changed saves to Bridge storage. It writes
 * only when something changed, so calling it often stays cheap and keeps
 * Playgama's "don't write storage too often" rule.
 */
export function createSaveSync(bridge: PlaygamaBridge, store: KeyValueStore): () => void {
  const read = () => SAVED_KEYS.map((key) => store.getItem(key) ?? '');
  let last = JSON.stringify(read());
  return () => {
    const values = read();
    const next = JSON.stringify(values);
    if (next === last) return;
    last = next;
    void Promise.resolve()
      .then(() => bridge.storage.set(SAVED_KEYS, values))
      .catch(() => { last = ''; });
  };
}

/**
 * Pause and mute have several independent causes (an ad, the portal pausing
 * the game, the portal turning sound off). The game stays paused or muted
 * while any cause is active, and the player's own mute setting is restored
 * once the last one clears.
 */
export function createHolds(game: GameHandle) {
  const pauses = new Set<string>();
  const mutes = new Set<string>();
  let mutedBefore = false;
  return {
    pause(reason: string, on: boolean): void {
      const was = pauses.size > 0;
      if (on) pauses.add(reason); else pauses.delete(reason);
      const now = pauses.size > 0;
      if (now && !was) game.pause();
      if (!now && was) game.resume();
    },
    mute(reason: string, on: boolean): void {
      const was = mutes.size > 0;
      if (on) mutes.add(reason); else mutes.delete(reason);
      const now = mutes.size > 0;
      if (now && !was) { mutedBefore = game.sound.mute; game.sound.mute = true; }
      if (!now && was) game.sound.mute = mutedBefore;
    },
  };
}

interface PlaygamaWindow {
  bridge?: PlaygamaBridge;
  localStorage: KeyValueStore;
  addEventListener(type: 'pagehide', listener: () => void): void;
}

interface PlaygamaDocument {
  visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Boot order Playgama asks for: Bridge ready, saves restored, then the game
 * loads; `game_ready` goes out once the menu is on screen.
 */
export async function startPlaygama(
  loadGame: () => Promise<GameHandle>,
  win: PlaygamaWindow,
  doc: PlaygamaDocument,
): Promise<GameHandle> {
  const bridge = win.bridge;
  if (bridge) {
    try { await bridge.initialize(); } catch { /* Bridge falls back to its mock platform. */ }
    try { await hydrateSaves(bridge, win.localStorage); } catch { /* Start with defaults. */ }
    bridge.platform.sendMessage('in_game_loading_started');
  }

  const game = await loadGame();
  if (!bridge) return game;

  game.events.once('menu-ready', () => {
    bridge.platform.sendMessage('in_game_loading_stopped');
    bridge.platform.sendMessage('game_ready');
  });

  const holds = createHolds(game);
  const E = bridge.EVENT_NAME;
  bridge.advertisement.on(E.INTERSTITIAL_STATE_CHANGED, (state) => {
    const showing = state === 'opened' || state === 'loading';
    holds.pause('ad', showing);
    holds.mute('ad', showing);
  });
  bridge.platform.on(E.PAUSE_STATE_CHANGED, (paused) => holds.pause('platform', paused === true));
  bridge.platform.on(E.AUDIO_STATE_CHANGED, (enabled) => holds.mute('platform', enabled === false));
  if (bridge.platform.isAudioEnabled === false) holds.mute('platform', true);

  const syncSaves = createSaveSync(bridge, win.localStorage);
  win.addEventListener('pagehide', syncSaves);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') syncSaves();
  });

  setRunEndedHook(() => {
    syncSaves();
    // Bridge owns the timing (minimum delay between ads), so asking after
    // every night is safe; it simply declines when it is too soon.
    if (bridge.advertisement.isInterstitialSupported) bridge.advertisement.showInterstitial('night_end');
  });

  return game;
}
