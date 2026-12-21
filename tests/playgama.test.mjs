import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { playgamaHtml, BRIDGE_SCRIPT_URL } from '../scripts/playgama-html.mjs';
import { readdirSync } from 'node:fs';
import {
  SAVED_KEYS, createHolds, createSaveSync, hydrateSaves, loadPercent, pickLanguage, startPlaygama,
} from '../src/platform/playgama.ts';
import { notifyLoadProgress, notifyRunEnded, setRunEndedHook } from '../src/platform/runHooks.ts';
import { ESC_PAUSES, IS_PLAYGAMA, LOCAL_BEST_SCORE, ONLINE_LEADERBOARD } from '../src/platform/target.ts';
import { createMemoryStore, memorySaves } from '../src/platform/saveStore.ts';
import { BEST_SCORE_STORAGE_KEY, recordBestScore, scoreLabelText } from '../src/platform/bestScore.ts';
import { platformSaysTouch, setPlatformDeviceType } from '../src/platform/deviceType.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

function fakeBridge(saved = [], extra = {}) {
  const calls = [];
  const handlers = {};
  const on = (event, cb) => { handlers[event] = cb; };
  return {
    calls, handlers,
    initialize: async () => { calls.push('initialize'); },
    setGameLoadingProgress: (p) => calls.push(`progress:${p}`),
    EVENT_NAME: { INTERSTITIAL_STATE_CHANGED: 'ad', AUDIO_STATE_CHANGED: 'audio', PAUSE_STATE_CHANGED: 'pause' },
    platform: { sendMessage: (m) => calls.push(`message:${m}`), on, isAudioEnabled: true, language: 'en', ...extra.platform },
    device: { type: 'desktop', ...extra.device },
    advertisement: {
      isInterstitialSupported: true, showInterstitial: (p) => calls.push(`interstitial:${p}`), on, ...extra.advertisement,
    },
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

test('the site build keeps Esc, the online leaderboard and localStorage', () => {
  assert.equal(IS_PLAYGAMA, false);
  assert.equal(ONLINE_LEADERBOARD, true);
  assert.equal(ESC_PAUSES, true);
  assert.equal(LOCAL_BEST_SCORE, false);
  assert.equal(memorySaves, null, 'site saves still go to localStorage');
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
  assert.equal(store.getItem(SAVED_KEYS[2]), null);

  const sync = createSaveSync(bridge, store);
  sync();
  await Promise.resolve();
  assert.ok(!bridge.calls.some((c) => c.startsWith('set:')), 'nothing changed yet');
  store.setItem(SAVED_KEYS[1], '{"b":2}');
  sync(); sync();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(bridge.calls.filter((c) => c.startsWith('set:')), ['set:["{\\"a\\":1}","{\\"b\\":2}",""]']);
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

test('boot order: Bridge, language, device, saves, game with progress, then game_ready on the menu', async () => {
  const bridge = fakeBridge([], { device: { type: 'tablet' } });
  const game = fakeGame();
  const listeners = {};
  const attrs = {};
  const doc = { visibilityState: 'visible', documentElement: { lang: '', setAttribute: (k, v) => { attrs[k] = v; } }, addEventListener: (t, cb) => { listeners[t] = cb; } };
  let loadedAfter = [];
  await startPlaygama(
    async () => { loadedAfter = [...bridge.calls]; return game; },
    { bridge, addEventListener: (t, cb) => { listeners[t] = cb; } },
    doc,
    createMemoryStore(),
  );
  assert.deepEqual(loadedAfter, ['initialize', 'get:3', 'message:in_game_loading_started', 'progress:0']);
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(platformSaysTouch(), true, 'a tablet gets touch controls');
  assert.equal(attrs['data-cd-touch'], 'yes');
  notifyLoadProgress(0.5); notifyLoadProgress(1);
  assert.deepEqual(bridge.calls.slice(-2), ['progress:50', 'progress:99'], '100 waits for the menu');
  assert.ok(!bridge.calls.includes('message:game_ready'));
  game.once['menu-ready']();
  assert.deepEqual(bridge.calls.slice(-3), ['progress:100', 'message:in_game_loading_stopped', 'message:game_ready']);
  notifyLoadProgress(0.2);
  assert.equal(bridge.calls.at(-1), 'message:game_ready', 'no progress after the game is ready');

  bridge.handlers.ad('opened');
  assert.deepEqual([game.paused, game.sound.mute], [1, true]);
  bridge.handlers.ad('closed');
  assert.deepEqual([game.resumed, game.sound.mute], [1, false]);

  notifyRunEnded();
  assert.equal(bridge.calls.at(-1), 'interstitial:night_end');
  setRunEndedHook(null);
  setPlatformDeviceType(null);
  assert.equal(typeof listeners.pagehide, 'function');
  assert.equal(typeof listeners.visibilitychange, 'function');
});

test('a change to the saves is written to Bridge once things go quiet, in one call', async () => {
  const bridge = fakeBridge([]);
  const store = createMemoryStore();
  await startPlaygama(async () => fakeGame(), { bridge, addEventListener() {} },
    { visibilityState: 'visible', addEventListener() {} }, store, { saveDelayMs: 5 });
  store.setItem(SAVED_KEYS[1], '{"m":1}');
  store.setItem(SAVED_KEYS[1], '{"m":2}');
  store.setItem(SAVED_KEYS[1], '{"m":2}');
  assert.ok(!bridge.calls.some((c) => c.startsWith('set:')), 'waits for a quiet moment');
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(bridge.calls.filter((c) => c.startsWith('set:')), ['set:["","{\\"m\\":2}",""]']);
  setRunEndedHook(null);
  setPlatformDeviceType(null);
});

test('platform mute, platform pause and an ad already open are honoured at start', async () => {
  const bridge = fakeBridge([], { platform: { isAudioEnabled: false }, advertisement: { interstitialState: 'opened' } });
  const game = fakeGame();
  await startPlaygama(async () => game, { bridge, addEventListener() {} },
    { visibilityState: 'visible', addEventListener() {} }, createMemoryStore());
  assert.equal(game.sound.mute, true);
  assert.equal(game.paused, 1);
  bridge.handlers.ad('closed');
  assert.equal(game.sound.mute, true, 'platform still says no sound');
  bridge.handlers.audio(true);
  assert.equal(game.sound.mute, false);
  setRunEndedHook(null);
  setPlatformDeviceType(null);
});

test('without Bridge (local preview) the game still boots', async () => {
  const game = fakeGame();
  const result = await startPlaygama(async () => game, { addEventListener() {} },
    { visibilityState: 'visible', addEventListener() {} }, createMemoryStore());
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

test('language comes from Bridge and falls back to English', () => {
  assert.equal(pickLanguage('en'), 'en');
  assert.equal(pickLanguage('en-US'), 'en');
  assert.equal(pickLanguage('ru'), 'en');
  assert.equal(pickLanguage(undefined), 'en');
});

test('loading progress is whole percents from 0 to 100', () => {
  assert.deepEqual([0, 0.333, 1, 2, -1, NaN].map(loadPercent), [0, 33, 100, 100, 0, 0]);
});

test('device type from Bridge picks the control scheme', () => {
  setPlatformDeviceType('desktop'); assert.equal(platformSaysTouch(), false);
  setPlatformDeviceType('mobile'); assert.equal(platformSaysTouch(), true);
  setPlatformDeviceType('something else'); assert.equal(platformSaysTouch(), null, 'unknown: fall back to the pointer');
  setPlatformDeviceType(null);
});

test('the memory save store reports changes only when something changed', () => {
  const store = createMemoryStore();
  let changes = 0;
  store.onChange(() => { changes++; });
  store.setItem('a', '1'); store.setItem('a', '1'); store.removeItem('missing'); store.removeItem('a');
  assert.equal(changes, 2);
  assert.equal(store.getItem('a'), null);
});

test('best score is kept and only goes up', () => {
  const store = createMemoryStore();
  assert.deepEqual(recordBestScore(0, store), { best: 0, isNew: false });
  assert.equal(scoreLabelText({ best: 0, isNew: false }), 'Final score', 'no "best 0"');
  assert.deepEqual(recordBestScore(1200, store), { best: 1200, isNew: true });
  assert.equal(store.getItem(BEST_SCORE_STORAGE_KEY), '1200');
  assert.deepEqual(recordBestScore(800, store), { best: 1200, isNew: false });
  store.setItem(BEST_SCORE_STORAGE_KEY, 'junk');
  assert.deepEqual(recordBestScore(5, store), { best: 5, isNew: true });
  assert.equal(scoreLabelText({ best: 5, isNew: true }), 'Final score - new best!');
  assert.equal(scoreLabelText({ best: 1200, isNew: false }), 'Final score - best 1200');
  assert.ok(SAVED_KEYS.includes(BEST_SCORE_STORAGE_KEY), 'best score is saved through Bridge');
});

test('no game code touches browser storage directly (Playgama 3.2.1)', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { walk(path); continue; }
      if (!/\.ts$/.test(entry.name) || path === 'src/platform/saveStore.ts') continue;
      if (/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\.cookie/.test(read(path).replace(/^\s*(\/\/|\/\*|\*).*$/gm, ''))) offenders.push(path);
    }
  };
  walk('src');
  assert.deepEqual(offenders, []);
});

test('the Bridge config ships with the night_end interstitial', () => {
  const config = JSON.parse(read('playgama/playgama-bridge-config.json'));
  assert.ok(config.advertisement.interstitial.placements.some((p) => p.id === 'night_end'));
  assert.match(read('vite.config.ts'), /playgama-bridge-config\.json/);
});

test('Bridge v2 (current) loads from Playgama and Vercel analytics stay out of the portal build', () => {
  assert.match(BRIDGE_SCRIPT_URL, /^https:\/\/bridge\.playgama\.com\/v2\/stable\/playgama-bridge\.js$/);
  assert.match(read('vite.config.ts'), /@vercel\\\/\(analytics\|speed-insights\)/);
  assert.match(read('src/scenes/PreloadScene.ts'), /this\.load\.on\('progress', \(fraction: number\) => notifyLoadProgress\(fraction\)\)/);
});

test('the end screen shows no keyboard hint on touch screens', () => {
  const debrief = read('src/ui/RunDebrief.ts');
  assert.match(debrief, /isTouchDevice\(\) \? 'Tap to reveal your reckoning'/);
  assert.doesNotMatch(debrief, /Tap, click or press Space/);
});

test('touch buttons get drawn icons on portals instead of emoji (Playgama 4.3.2)', async () => {
  const { iconPolygons, placeIcon } = await import('../src/ui/touchIcons.ts');
  const { DRAWN_TOUCH_ICONS } = await import('../src/platform/target.ts');
  assert.equal(DRAWN_TOUCH_ICONS, false, 'the site keeps its glyphs');
  for (const name of ['strike', 'dash', 'ultimate', 'pause']) {
    const shapes = iconPolygons(name);
    assert.ok(shapes.length > 0, name);
    for (const shape of shapes) {
      assert.ok(shape.length >= 3, `${name} shapes are polygons`);
      for (const { x, y } of shape) assert.ok(Math.hypot(x, y) <= 0.9, `${name} stays inside its button`);
    }
  }
  const [bolt] = placeIcon('ultimate', 100, 50, 10);
  assert.deepEqual(bolt[0], { x: 101.6, y: 43.8 });
  const controls = read('src/ui/TouchControls.ts');
  assert.match(controls, /DRAWN_TOUCH_ICONS \? this\.drawIcon\(icon, x, y, r\)/);
  for (const name of ['strike', 'dash', 'ultimate', 'pause']) assert.match(controls, new RegExp(`'${name}', `));
});

test('the portal page hides the rotate overlay when Bridge says desktop', () => {
  const out = playgamaHtml(read('index.html'));
  assert.match(out, /html\[data-cd-touch="no"\] #rotate-overlay \{ display: none !important; \}/);
  assert.match(read('src/game/orientation.ts'), /platformSaysTouch\(\) \?\? coarsePointerQuery\.matches/);
});

test('square and tall windows show the castle brick wall around the game, not empty bars (1.6.8)', async () => {
  const { BACKDROP_PATH } = await import('../scripts/playgama-html.mjs');
  const out = playgamaHtml(read('index.html'));
  assert.match(out, new RegExp(`#game-root \\{ background: #0d0716 url\\("${BACKDROP_PATH.replaceAll('.', '\\.')}"\\) repeat;`));
  assert.ok(readFileSync(new URL('../playgama/backdrop.png', import.meta.url)).length > 0);
  assert.match(read('vite.config.ts'), /playgama\/backdrop\.png/);
  assert.doesNotMatch(read('index.html'), /playgama-backdrop/, 'the site page is unchanged');
});
