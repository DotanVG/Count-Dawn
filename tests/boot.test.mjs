import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function boot(cabinet = false, production = false, dvConsent) {
  const filters = [];
  const events = new EventEmitter();
  const messages = [];
  const alerts = [];
  let constructions = 0;
  let pixelFitInstalls = 0;
  const source = readFileSync(new URL('../src/game/main.ts', import.meta.url), 'utf8')
    .replace('import.meta.env.DEV', 'false');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const dependencies = {
    phaser: { Game: class {
      constructor(config) {
        constructions++;
        assert.equal(config.audio, undefined, 'use the normal Phaser audio unlock');
        this.events = events;
        config.callbacks.preBoot(this);
        config.callbacks.postBoot(this);
      }
    } },
    '@vercel/analytics': {inject({ beforeSend }) { filters.push(beforeSend); }},
    '@vercel/speed-insights': {injectSpeedInsights({ beforeSend }) { filters.push(beforeSend); }},
    './device': { isCabinetEmbed: () => cabinet },
    './config': { gameConfig: {} },
    './fullscreen': { installFullscreenButton() {} },
    './installPixelFit': { installPixelFit() { pixelFitInstalls++; } },
    './orientation': { installOrientationGate() {} },
    './vampireCursor': { installVampireCursor() {} },
    '../data/gameSettings': { gameSettings: { install() {} } },
  };
  runInNewContext(outputText, {
    exports: {}, require: name => dependencies[name],
    location: { origin: 'https://count-dawn.vercel.app', pathname: '/', hostname: production ? 'count-dawn.vercel.app' : 'localhost' },
    window: { dvConsent, addEventListener() {}, parent: { postMessage: (...args) => messages.push(args) } },
    document: {
      createElement: () => ({ setAttribute() {} }),
      getElementById: () => ({ append: message => alerts.push(message) }),
    },
  });
  return { events, messages, alerts, constructions, filters, pixelFitInstalls };
}

test('boot is immediate but iframe ready waits for the original menu, once', () => {
  const game = boot();
  assert.equal(game.constructions, 1);
  assert.equal(game.pixelFitInstalls, 1);
  assert.deepEqual(game.messages, []);
  game.events.emit('menu-ready');
  game.events.emit('menu-ready');
  assert.deepEqual(game.messages, [['count-dawn:ready', '*']]);
});

test('critical preload failure shows recovery text without falsely marking the iframe ready', () => {
  const game = boot();
  game.events.emit('boot-load-error');
  game.events.emit('boot-load-error');
  assert.deepEqual(game.messages, []);
  assert.equal(game.alerts.length, 1);
  assert.match(game.alerts[0].textContent, /could not load.*Reload/);
});

test('production loaders require a grant and both filters honor revocation', () => {
  let state = null;
  let change;
  const consent = { get: () => state, onChange(fn) { change = fn; } };
  const { filters } = boot(false, true, consent);
  assert.equal(filters.length, 0);
  state = 'denied';
  change();
  assert.equal(filters.length, 0);
  state = 'granted';
  change();
  change();
  assert.equal(filters.length, 2);
  for (const filter of filters) assert.equal(filter({ url: '/?private' }).url, 'https://count-dawn.vercel.app/');
  state = 'denied';
  change();
  for (const filter of filters) assert.equal(filter({ url: '/' }), null);
  state = 'granted';
  change();
  assert.equal(filters.length, 2);
  assert.equal(boot(false, true, consent).filters.length, 2);
  assert.equal(boot(true, true, consent).filters.length, 0);
  assert.equal(boot(false, false, consent).filters.length, 0);
});

test('trusted cabinet does not load either consent bootstrap script', () => {
  const source = readFileSync(new URL('../src/game/privacyBootstrap.ts', import.meta.url), 'utf8')
    .replace('import.meta.env.BASE_URL', "'/'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  for (const cabinet of [false, true]) {
    const scripts = [];
    runInNewContext(outputText, {
      exports: {}, require: () => ({ isCabinetEmbed: () => cabinet }),
      document: { createElement: () => ({}), head: { append: script => scripts.push(script) } },
    });
    assert.deepEqual(scripts.map(({ src, async }) => [src, async]),
      cabinet ? [] : [['/analytics.js', false], ['/consent.js', false]]);
  }
});
