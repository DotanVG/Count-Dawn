import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { playgamaHtml, BRIDGE_SCRIPT_URL } from '../scripts/playgama-html.mjs';
import {
  SAVED_KEYS, createHolds, createSaveSync, hydrateSaves, startPlaygama,
} from '../src/platform/playgama.ts';
import { notifyRunEnded, setRunEndedHook } from '../src/platform/runHooks.ts';
import { ESC_PAUSES, IS_PLAYGAMA, ONLINE_LEADERBOARD } from '../src/platform/target.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

function fakeBridge(saved = []) {
  const calls = [];
  const handlers = {};
  const on = (event, cb) => { handlers[event] = cb; };
  return {
    calls, handlers,
    initialize: async () => { calls.push('initialize'); },
    EVENT_NAME: { INTERSTITIAL_STATE_CHANGED: 'ad', AUDIO_STATE_CHANGED: 'audio', PAUSE_STATE_CHANGED: 'pause' },
    platform: { sendMessage: (m) => calls.push(`message:${m}`), on, isAudioEnabled: true },
    advertisement: { isInterstitialSupported: true, showInterstitial: (p) => calls.push(`interstitial:${p}`), on },
    storage: {
      get: async (keys) => { calls.push(`get:${keys.length}`); return saved; },
      set: async (keys, values) => { calls.push(`set:${JSON.stringify(values)}`); },
    },
  };
}

function fakeGame() {
  const once = {};
  return {
    once, paused: 0, resumed: 0, sound: { mute: false },
    events: { once: (event, cb) => { once[event] = cb; } },
    pause() { this.paused++; }, resume() { this.resumed++; },
  };
}

test('the site build keeps Esc and the online leaderboard', () => {
  assert.equal(IS_PLAYGAMA, false);
  assert.equal(ONLINE_LEADERBOARD, true);
  assert.equal(ESC_PAUSES, true);
});

test('portal page loads Bridge first and drops analytics, consent, outside links and emoji', () => {
  const out = playgamaHtml(read('index.html'));
  assert.match(out, new RegExp(`<head>\\s*<script src="${BRIDGE_SCRIPT_URL.replaceAll('.', '\\.')}"></script>`));
  assert.match(out, /src="\/src\/platform\/playgamaMain\.ts"/);
  assert.doesNotMatch(out, /src\/game\/main\.ts|privacyBootstrap|google-site-verification|og:|twitter:|ld\+json|game-description|<noscript>|🦇/);
  const urls = out.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
  assert.deepEqual(urls.filter((u) => !u.startsWith('http://www.w3.org/')), [BRIDGE_SCRIPT_URL]);
  assert.match(out, /id="boot-loader">Waking the Count/);
});

test('the site index.html is not changed by the portal build', () => {
  const html = read('index.html');
  assert.match(html, /src="\/src\/game\/main\.ts"/);
  assert.doesNotMatch(html, /playgama/i);
});

test('saves come back from Bridge storage and only changes are written', async () => {
  const store = memoryStore();
  const bridge = fakeBridge(['{"a":1}', '']);
  await hydrateSaves(bridge, store);
  assert.equal(store.getItem(SAVED_KEYS[0]), '{"a":1}');
  assert.equal(store.getItem(SAVED_KEYS[1]), null);

  const sync = createSaveSync(bridge, store);
  sync();
  await Promise.resolve();
  assert.ok(!bridge.calls.some((c) => c.startsWith('set:')), 'nothing changed yet');
  store.setItem(SAVED_KEYS[1], '{"b":2}');
  sync(); sync();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(bridge.calls.filter((c) => c.startsWith('set:')), ['set:["{\\"a\\":1}","{\\"b\\":2}"]']);
});

test('ads and portal pauses stack, and the player mute setting comes back', () => {
  const game = fakeGame();
  game.sound.mute = true;
  const holds = createHolds(game);
  holds.pause('ad', true); holds.pause('platform', true); holds.pause('ad', false);
  assert.deepEqual([game.paused, game.resumed], [1, 0]);
  holds.pause('platform', false);
  assert.deepEqual([game.paused, game.resumed], [1, 1]);
  holds.mute('ad', true);
  assert.equal(game.sound.mute, true);
  holds.mute('ad', false);
  assert.equal(game.sound.mute, true, 'player had muted, so stays muted');
  game.sound.mute = false;
  holds.mute('platform', true); assert.equal(game.sound.mute, true);
  holds.mute('platform', false); assert.equal(game.sound.mute, false);
});

test('boot order: Bridge, saves, game, then game_ready on the menu; nights end with an ad', async () => {
  const bridge = fakeBridge([]);
  const game = fakeGame();
  const listeners = {};
  let loadedAfter = [];
  await startPlaygama(
    async () => { loadedAfter = [...bridge.calls]; return game; },
    { bridge, localStorage: memoryStore(), addEventListener: (t, cb) => { listeners[t] = cb; } },
    { visibilityState: 'visible', addEventListener: (t, cb) => { listeners[t] = cb; } },
  );
  assert.deepEqual(loadedAfter, ['initialize', 'get:2', 'message:in_game_loading_started']);
  assert.ok(!bridge.calls.includes('message:game_ready'));
  game.once['menu-ready']();
  assert.deepEqual(bridge.calls.slice(-2), ['message:in_game_loading_stopped', 'message:game_ready']);

  bridge.handlers.ad('opened');
  assert.deepEqual([game.paused, game.sound.mute], [1, true]);
  bridge.handlers.ad('closed');
  assert.deepEqual([game.resumed, game.sound.mute], [1, false]);

  notifyRunEnded();
  assert.equal(bridge.calls.at(-1), 'interstitial:night_end');
  setRunEndedHook(null);
  assert.equal(typeof listeners.pagehide, 'function');
  assert.equal(typeof listeners.visibilitychange, 'function');
});

test('without Bridge (local preview) the game still boots', async () => {
  const game = fakeGame();
  const result = await startPlaygama(async () => game, { localStorage: memoryStore(), addEventListener() {} },
    { visibilityState: 'visible', addEventListener() {} });
  assert.equal(result, game);
});

test('portal-only switches are wired where the checklist needs them', () => {
  const scene = read('src/scenes/GameScene.ts');
  assert.match(scene, /if \(ESC_PAUSES\) this\.input\.keyboard\?\.on\('keydown-ESC', this\.requestPause, this\)/);
  assert.match(scene, /ONLINE_LEADERBOARD \? new ScoreRun\(\) : null/);
  assert.match(read('src/scenes/PauseScene.ts'), /if \(ESC_PAUSES\) this\.input\.keyboard\?\.on\('keydown-ESC', leaveOrResume\)/);
  assert.match(read('src/leaderboard/panel.ts'), /if \(!ONLINE_LEADERBOARD\) return \(\) => \{\};/);
  assert.match(read('src/scenes/GameOverScene.ts'), /notifyRunEnded\(\);/);
});
