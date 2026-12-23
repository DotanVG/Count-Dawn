import { GAME_SETTINGS_STORAGE_KEY } from '../data/gameSettings.ts';
import { AUDIO_BALANCE_STORAGE_KEY } from '../data/audioBalance.ts';
import { BEST_SCORE_STORAGE_KEY } from './bestScore.ts';
import { platformSaysTouch, setPlatformDeviceType } from './deviceType.ts';
import { setLoadProgressHook, setRunEndedHook } from './runHooks.ts';

/** The slice of the Playgama Bridge SDK (window.bridge) this game uses. */
export interface PlaygamaBridge {
  initialize(): Promise<unknown>;
  setGameLoadingProgress?(percent: number): unknown;
  EVENT_NAME: {
    INTERSTITIAL_STATE_CHANGED: string;
    AUDIO_STATE_CHANGED: string;
    PAUSE_STATE_CHANGED: string;
  };
  platform: {
    language?: string;
    sendMessage(message: string): unknown;
    on(event: string, callback: (value: boolean) => void): unknown;
    isAudioEnabled?: boolean;
  };
  device?: { type?: string };
  advertisement: {
    isInterstitialSupported?: boolean;
    interstitialState?: string;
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

/** The in-memory save store (saveStore.ts) that stands in for localStorage on portals. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  onChange?(listener: () => void): unknown;
}

/** Everything the game remembers between visits. All are small strings. */
export const SAVED_KEYS = [GAME_SETTINGS_STORAGE_KEY, AUDIO_BALANCE_STORAGE_KEY, BEST_SCORE_STORAGE_KEY];

/** Languages the game's text exists in. English is the default and the fallback. */
export const SUPPORTED_LANGUAGES = ['en'] as const;

/**
 * The game's language comes only from Bridge's platform.language (Playgama
 * 3.4.2), never from the browser. Anything we have no text for falls back to
 * English.
 */
export function pickLanguage(platformLanguage: unknown): (typeof SUPPORTED_LANGUAGES)[number] {
  const code = typeof platformLanguage === 'string' ? platformLanguage.slice(0, 2).toLowerCase() : '';
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(code)
    ? (code as (typeof SUPPORTED_LANGUAGES)[number])
    : 'en';
}

/** Copies Bridge saves into the save store before the game reads its settings. */
export async function hydrateSaves(bridge: PlaygamaBridge, store: KeyValueStore): Promise<void> {
  const values = await bridge.storage.get(SAVED_KEYS);
  if (!Array.isArray(values)) return;
  SAVED_KEYS.forEach((key, index) => {
    const value = values[index];
    if (typeof value === 'string' && value !== '') store.setItem(key, value);
  });
}

/**
 * Returns a function that pushes changed saves to Bridge storage, all keys in
 * one call. It writes only when something changed, so calling it often stays
 * cheap and keeps Playgama's "don't write storage too often" rule.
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

/** Bridge wants whole percents from 0 to 100. Phaser reports 0..1. */
export function loadPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0;
  return Math.max(0, Math.min(100, Math.round(fraction * 100)));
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
  addEventListener(type: 'pagehide', listener: () => void): void;
}

interface PlaygamaDocument {
  visibilityState: string;
  documentElement?: { lang: string; setAttribute?(name: string, value: string): void };
  addEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface StartOptions {
  /** How long to wait after the last save-store change before writing to Bridge. */
  saveDelayMs?: number;
}

/**
 * Boot order Playgama asks for: Bridge ready, saves restored, then the game
 * loads while reporting its progress; `game_ready` goes out once the menu is
 * on screen and can be played.
 */
export async function startPlaygama(
  loadGame: () => Promise<GameHandle>,
  win: PlaygamaWindow,
  doc: PlaygamaDocument,
  store: KeyValueStore,
  { saveDelayMs = 1000 }: StartOptions = {},
): Promise<GameHandle> {
  const bridge = win.bridge;
  if (bridge) {
    try { await bridge.initialize(); } catch { /* Bridge falls back to its mock platform. */ }
    // Read once, right after initialization (Bridge required step 3).
    const language = pickLanguage(bridge.platform.language);
    if (doc.documentElement) doc.documentElement.lang = language;
    setPlatformDeviceType(bridge.device?.type);
    // The rotate-device overlay is CSS; this lets the portal page hide it on
    // desktops whatever their pointer reports (see playgama-html.mjs).
    const touch = platformSaysTouch();
    if (touch !== null) doc.documentElement?.setAttribute?.('data-cd-touch', touch ? 'yes' : 'no');
    try { await hydrateSaves(bridge, store); } catch { /* Start with defaults. */ }
    bridge.platform.sendMessage('in_game_loading_started');
    bridge.setGameLoadingProgress?.(0);
    setLoadProgressHook((fraction) => {
      // 100 is sent with game_ready, once the menu really is on screen.
      bridge.setGameLoadingProgress?.(Math.min(99, loadPercent(fraction)));
    });
  }

  const game = await loadGame();
  if (!bridge) return game;

  game.events.once('menu-ready', () => {
    setLoadProgressHook(null);
    bridge.setGameLoadingProgress?.(100);
    bridge.platform.sendMessage('in_game_loading_stopped');
    bridge.platform.sendMessage('game_ready');
  });

  const holds = createHolds(game);
  const E = bridge.EVENT_NAME;
  const onAdState = (state: string) => {
    const showing = state === 'opened' || state === 'loading';
    holds.pause('ad', showing);
    holds.mute('ad', showing);
  };
  bridge.advertisement.on(E.INTERSTITIAL_STATE_CHANGED, onAdState);
  // An ad can already be open when the game starts (Bridge interstitial docs).
  if (bridge.advertisement.interstitialState === 'opened') onAdState('opened');
  bridge.platform.on(E.PAUSE_STATE_CHANGED, (paused) => holds.pause('platform', paused === true));
  bridge.platform.on(E.AUDIO_STATE_CHANGED, (enabled) => holds.mute('platform', enabled === false));
  if (bridge.platform.isAudioEnabled === false) holds.mute('platform', true);

  const syncSaves = createSaveSync(bridge, store);
  // Save soon after a meaningful change (settings, sound, a new best score),
  // waiting for a quiet moment so a dragged slider is one write, not fifty.
  let pending: ReturnType<typeof setTimeout> | null = null;
  store.onChange?.(() => {
    if (pending !== null) clearTimeout(pending);
    pending = setTimeout(() => { pending = null; syncSaves(); }, saveDelayMs);
  });
  const flush = () => {
    if (pending !== null) { clearTimeout(pending); pending = null; }
    syncSaves();
  };
  win.addEventListener('pagehide', flush);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') flush();
  });

  setRunEndedHook(() => {
    flush();
    // Bridge owns the timing (minimum delay between ads), so asking after
    // every night is safe; it simply declines when it is too soon.
    if (bridge.advertisement.isInterstitialSupported) bridge.advertisement.showInterstitial('night_end');
  });

  return game;
}
