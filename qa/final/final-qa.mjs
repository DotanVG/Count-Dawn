/* global console, document, getComputedStyle, localStorage, setTimeout, URL, window */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values } = parseArgs({ options: { output: { type: 'string' }, playwright: { type: 'string' } } });
const root = values.output ? resolve(values.output) : fileURLToPath(new URL('./', import.meta.url));
const playwrightModule = values.playwright ? pathToFileURL(resolve(values.playwright)).href
  : new URL('../../node_modules/playwright/index.mjs', import.meta.url).href;
const { chromium } = await import(playwrightModule);
await mkdir(root, { recursive: true });
const baseUrl = 'http://127.0.0.1:4187';
const viewports = [[1280, 720], [390, 844], [844, 390], [568, 320]];
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function png(page, viewport, group, name) {
  const dir = `${root}/frames/${viewport}/${group}`;
  await mkdir(dir, { recursive: true });
  const path = `${dir}/${name}.png`;
  await page.screenshot({ path });
  console.log(`${viewport}: ${group}/${name}`);
  return path;
}

function rows(range) {
  return Array.from({ length: 50 }, (_, i) => ({
    rank: i + 1,
    nickname: i === 0 ? 'שלום' : i === 1 ? '<img src=x onerror=window.bad=1>' : `Hunter ${range} ${i + 1}`,
    score: 50000 - i * 800, nights: 14 - i % 10, kills: 250 - i, blood: 2000 - i * 13,
  }));
}

async function setup(width, height) {
  const viewport = `${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1,
    isMobile: width !== 1280, hasTouch: width !== 1280 });
  const page = await context.newPage();
  const errors = [], consoleErrors = [], calls = [];
  page.on('pageerror', error => errors.push(error.stack ?? error.message));
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(message.text())) consoleErrors.push(message.text()); });
  const state = { submit: 'success', submitDelay: 900, board: 'rows', boardDelay: 0, submitCount: 0, submitSettled: 0, boardCount: 0 };
  page.on('requestfinished', request => {
    if (new URL(request.url()).pathname === '/api/run/submit') state.submitSettled++;
  });

  await page.route('**/assets/index-*.js*', async route => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(/([A-Za-z_$][\w$]*)=new ([A-Za-z_$][\w$]*)\.Game\(/, '$1=window.game=new $2.Game(');
    await route.fulfill({ response, body });
  });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    calls.push(`${route.request().method()} ${url.pathname}${url.search}`);
    if (url.pathname.endsWith('/start')) return route.fulfill({ json: { token: `${calls.length}`.padStart(64, 'a').slice(-64) } });
    if (url.pathname.endsWith('/checkpoint')) return route.fulfill({ json: { ok: true } });
    if (url.pathname.endsWith('/submit')) {
      state.submitCount++;
      const mode = state.submit;
      await sleep(state.submitDelay);
      if (mode === 'network-once') { state.submit = 'success'; return route.abort('failed'); }
      if (mode === '503-once') { state.submit = 'success'; return route.fulfill({ status: 503, json: { error: 'Leaderboard maintenance. Try again.' } }); }
      if (mode === '401') return route.fulfill({ status: 401, json: { error: 'Run token expired. Start a new run.' } });
      if (mode === '400') return route.fulfill({ status: 400, json: { error: 'That nickname is not allowed.' } });
      return route.fulfill({ json: { ok: true } });
    }
    state.boardCount++;
    await sleep(state.boardDelay);
    const range = url.searchParams.get('range') ?? 'all';
    if (state.board === 'error') return route.fulfill({ status: 503, json: { error: 'Board offline.' } });
    return route.fulfill({ json: { range, entries: state.board === 'empty' ? [] : rows(range) } });
  });

  await page.goto(baseUrl);
  await page.waitForFunction(() => window.game?.scene);
  await page.waitForSelector('#cd-menu-board');
  assert.equal(calls.some(call => call.includes('/start')), false, 'menu must not mint a run token');

  async function endRun({ portrait = width < height } = {}) {
    if (portrait) await page.setViewportSize({ width: 844, height: 390 });
    // SceneManager.start leaves other scenes running. Use the owning scene's
    // plugin so SHUTDOWN removes the previous result and listeners.
    await page.evaluate(() => {
      const manager = window.game.scene;
      const gameScene = manager.getScene('GameScene');
      window.qaMenuCreated = false;
      gameScene.events.once('create', () => { window.qaMenuCreated = true; });
      const owner = manager.getScene(manager.isActive('GameOverScene') ? 'GameOverScene' : 'GameScene');
      owner.scene.start('GameScene', { autostart: false });
    });
    // The old instance can still say "menu" until the queued restart runs.
    // CREATE proves we are observing the next instance, not that stale phase.
    await page.waitForFunction(() => window.qaMenuCreated && window.game.scene.isActive('GameScene')
      && !window.game.scene.isActive('GameOverScene')
      && window.game.scene.getScene('GameScene').phase === 'menu'
      && !document.querySelector('#cd-result'));
    assert.equal(await page.locator('#cd-menu-board').count(), 1);
    await page.evaluate(() => {
      const scene = window.game.scene.getScene('GameScene');
      scene.playCinematic = false; scene.startIntro();
    });
    await page.waitForFunction(() => window.game.scene.getScene('GameScene').phase === 'playing' && window.game.scene.getScene('GameScene').scoreRun);
    // Let the real intro and music handoff settle instead of synthesizing
    // startPlaying + death in the same frame (an impossible user sequence).
    await page.waitForFunction(() => window.game.scene.getScene('GameScene').audio.fades.length === 0);
    await page.evaluate(() => {
      const scene = window.game.scene.getScene('GameScene');
      // Controlled visual fixtures stay in browser memory, never in source/dist.
      scene.runStats = { nightsSurvived: 6, bloodCollected: 1098,
        hunters: { spike: 134, pitchfork: 0, torch: 0, thrower: 20 },
        bosses: { captain: 6, garlicCaptain: 0, crossCaptain: 0, priest: 1 } };
      // Exercise the real death delay, summary builder and ScenePlugin handoff.
      scene.onGameEnded('death');
    });
    await page.waitForFunction(() => window.game.scene.isActive('GameOverScene')
      && !window.game.scene.isActive('GameScene'));
    await page.waitForSelector('#cd-save');
    assert.equal(await page.locator('#cd-result').count(), 1);
    if (portrait) { await page.setViewportSize({ width, height }); await page.waitForTimeout(250); }
    await page.waitForTimeout(150); // Phaser refit + consent ResizeObserver layout
  }

  async function layout(label) {
    const value = await page.evaluate(() => {
      const rect = selector => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const save = document.querySelector('#cd-save'), sr = save?.getBoundingClientRect();
      const hit = sr ? document.elementFromPoint(sr.left + sr.width / 2, sr.top + sr.height / 2) : null;
      return { save: rect('#cd-save'), card: rect('#cd-save-card'), title: rect('.cd-result-header h1'), score: rect('.cd-score'),
        consent: rect('.dvc-bar'), region: rect('#cd-result .cd-region'), saveHit: hit === save || save?.contains(hit),
        fullscreen: getComputedStyle(document.querySelector('#fullscreen-btn')).display,
        rotate: document.querySelector('#rotate-overlay') ? getComputedStyle(document.querySelector('#rotate-overlay')).display : null };
    });
    assert.ok(value.saveHit, `${viewport} ${label}: Save is occluded`);
    assert.ok(value.save.bottom <= page.viewportSize().height + 0.5, `${viewport} ${label}: Save is outside viewport`);
    assert.ok(value.save.left >= 0 && value.save.right <= page.viewportSize().width + 0.5, `${viewport} ${label}: Save outside horizontal viewport`);
    assert.ok(value.title.bottom <= value.card.top && value.score.bottom <= value.card.top, `${viewport} ${label}: header overlaps save card`);
    assert.equal(value.rotate, 'none', `${viewport} ${label}: rotate overlay blocks result`);
    assert.equal(value.fullscreen, 'none', `${viewport} ${label}: fullscreen must be hidden on result`);
    results.push({ viewport, label, ...value });
    return value;
  }

  return { viewport, width, height, context, page, state, calls, errors, consoleErrors, endRun, layout };
}

async function normalFlows(env) {
  const { viewport, width, page, state, endRun, layout } = env;
  await png(page, viewport, 'save-success', '00-menu');
  await endRun();
  const measured = await layout('result');
  if (viewport === '568x320') {
    assert.ok(measured.consent, '568x320 consent banner missing');
    assert.ok(measured.save.bottom < measured.consent.top, '568x320 consent covers Save');
    await png(page, viewport, 'consent', '568x320-consent');
    results.push({ viewport, label: 'consent-save-visible', pass: true });
  }
  await png(page, viewport, 'save-success', '01-result');
  const name = width === 1280 ? 'Count Dracula' : 'דראקולה';
  const input = page.getByRole('textbox', { name: 'Nickname', exact: true });
  await input.fill(name);
  assert.equal(await input.inputValue(), name);
  state.submit = 'success'; state.submitDelay = 1100;
  if (width === 1280) await input.press('Enter'); else await page.getByRole('button', { name: 'Save score', exact: true }).tap();
  await page.waitForSelector('#cd-saving:not([hidden])');
  assert.equal(await page.locator('#cd-saving').evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  await png(page, viewport, 'save-success', '02-saving');
  await page.waitForFunction(() => document.querySelector('#cd-save')?.textContent === 'Saved');
  await png(page, viewport, 'save-success', '03-saved');
  assert.equal(await page.evaluate(() => localStorage.getItem('cd.nickname')), name);

  state.board = 'rows'; state.boardDelay = 700;
  await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
  await page.waitForSelector('#cd-board');
  await page.getByText('Loading the hunters…', { exact: true }).waitFor();
  await png(page, viewport, 'leaderboard', '00-loading');
  await page.waitForSelector('.cd-board-list li');
  assert.equal(await page.locator('.cd-board-list li').count(), 50);
  assert.equal(await page.locator('#cd-board img').count(), 0);
  assert.equal(await page.evaluate(() => window.bad), undefined);
  assert.equal(await page.locator('#fullscreen-btn').evaluate(el => getComputedStyle(el).display), 'none');
  await png(page, viewport, 'leaderboard', '01-all-time');
  await page.getByRole('button', { name: 'Weekly', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.cd-board-list')?.textContent.includes('Hunter week'));
  await png(page, viewport, 'leaderboard', '02-weekly');
  await page.locator('.cd-board-list').evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.equal(await page.locator('.cd-board-list li').last().evaluate(el => {
    const r = el.getBoundingClientRect(), parent = el.parentElement.getBoundingClientRect();
    return r.top >= parent.top && r.bottom <= parent.bottom + 1;
  }), true, `${viewport}: row 50 cannot be reached`);
  await png(page, viewport, 'leaderboard', '03-weekly-row-50');
  const close = page.getByRole('button', { name: 'Close', exact: true });
  const closeHit = await close.evaluate(el => { const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit === el || el.contains(hit); });
  assert.equal(closeHit, true, `${viewport}: Close pointer target is blocked`);
  await close.click();
  await page.waitForSelector('#cd-board', { state: 'detached' });

  // A stored nickname starts the next save without reopening or refilling the form.
  state.submitDelay = 700; const before = state.submitCount;
  await endRun();
  await page.waitForSelector('#cd-saving:not([hidden])');
  assert.equal(await input.inputValue(), name);
  await page.waitForFunction(() => document.querySelector('#cd-save')?.textContent === 'Saved');
  assert.equal(state.submitCount, before + 1);
  results.push({ viewport, label: 'remembered-auto-save', pass: true });

  // Permanent rejection: exact reason, no Retry.
  await page.evaluate(() => localStorage.removeItem('cd.nickname'));
  state.submit = '401'; state.submitDelay = 700;
  await endRun(); await page.getByRole('textbox', { name: 'Nickname', exact: true }).fill(name);
  await png(page, viewport, 'save-failure', '00-ready');
  await page.getByRole('button', { name: 'Save score', exact: true }).click();
  await page.waitForSelector('#cd-saving:not([hidden])');
  await png(page, viewport, 'save-failure', '01-saving');
  await page.getByText('Run token expired. Start a new run.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0);
  await png(page, viewport, 'save-failure', '02-reason');
  results.push({ viewport, label: '401-no-retry', pass: true });

  if (viewport === '844x390') {
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300); await layout('actual-portrait');
    await png(page, viewport, 'rotation', 'portrait');
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(300); await layout('actual-landscape-return');
    await png(page, viewport, 'rotation', 'landscape-return');
  }
}

async function edgeFlows(env) {
  const { viewport, page, state, endRun } = env;
  const nickname = 'Retry Hunter';
  const newResult = async mode => {
    await page.evaluate(() => localStorage.removeItem('cd.nickname'));
    state.submit = mode; state.submitDelay = 450;
    await endRun({ portrait: false });
    await page.getByRole('textbox', { name: 'Nickname', exact: true }).fill(nickname);
    await page.getByRole('button', { name: 'Save score', exact: true }).click();
  };

  await newResult('503-once');
  await page.getByText('Leaderboard maintenance. Try again.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#cd-save')?.textContent === 'Saved');
  results.push({ viewport, label: '503-retry-success', pass: true });

  await newResult('network-once');
  await page.getByText('Connection lost. Please try again.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#cd-save')?.textContent === 'Saved');
  results.push({ viewport, label: 'network-retry-success', pass: true });

  await newResult('400');
  await page.getByText('That nickname is not allowed.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0);
  results.push({ viewport, label: '400-no-retry', pass: true });

  // Board loading, empty, error, then Refresh recovery.
  state.board = 'empty'; state.boardDelay = 500;
  await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
  await page.getByText('Loading the hunters…', { exact: true }).waitFor();
  await page.getByText('No scores yet. Be the first to survive.', { exact: true }).waitFor();
  state.board = 'error'; await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByText('The leaderboard is unavailable. Try again.', { exact: true }).waitFor();
  state.board = 'rows'; state.boardDelay = 0; await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.waitForSelector('.cd-board-list li');
  assert.equal(await page.locator('.cd-board-list li').count(), 50);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  results.push({ viewport, label: 'board-loading-empty-error-refresh', pass: true });

  // Reduced motion disables spinner animation.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await newResult('success');
  await page.waitForSelector('#cd-saving:not([hidden])');
  assert.equal(await page.locator('.cd-spinner').evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.waitForFunction(() => document.querySelector('#cd-save')?.textContent === 'Saved');
  results.push({ viewport, label: 'reduced-motion-spinner', pass: true });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Prove a real delayed mock response arrives after the result unmounts.
  // Clear the remembered nickname separately so it cannot auto-submit Restart.
  for (const action of ['Menu', 'Restart']) {
    await page.evaluate(() => localStorage.removeItem('cd.nickname'));
    state.submit = 'success'; state.submitDelay = 1800;
    await endRun({ portrait: false });
    await page.getByRole('textbox', { name: 'Nickname', exact: true }).fill(`${action} Test`);
    const before = state.submitCount, settled = state.submitSettled;
    await page.getByRole('button', { name: 'Save score', exact: true }).click();
    await page.waitForSelector('#cd-saving:not([hidden])');
    assert.equal(state.submitCount, before + 1, `${action}: mock submit has not started`);
    await page.getByRole('button', { name: action, exact: true }).click();
    await page.waitForFunction(() => window.game.scene.isActive('GameScene')
      && !window.game.scene.isActive('GameOverScene') && !document.querySelector('#cd-result'));
    assert.equal(state.submitSettled, settled, `${action}: response completed before navigation`);
    if (action === 'Menu') {
      await page.waitForSelector('#cd-menu-board');
      assert.equal(await page.evaluate(() => window.game.scene.getScene('GameScene').phase), 'menu');
      assert.equal(await page.locator('#cd-menu-board').count(), 1);
    } else {
      await page.waitForFunction(() => window.game.scene.getScene('GameScene').phase === 'intro');
      assert.equal(await page.locator('#cd-menu-board').count(), 0);
    }
    await png(page, viewport, 'navigation', `${action.toLowerCase()}-before-response`);
    const deadline = Date.now() + 5000;
    while (state.submitSettled === settled && Date.now() < deadline) await page.waitForTimeout(50);
    assert.equal(state.submitSettled, settled + 1, `${action}: delayed mock response never completed`);
    await page.waitForTimeout(100); // response.json() and subscribers can now run
    assert.equal(await page.locator('#cd-result, #cd-saving, #cd-save-status').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-cd-result')), false);
    assert.equal(await page.evaluate(() => window.game.scene.isActive('GameScene')
      && !window.game.scene.isActive('GameOverScene')), true);
    await png(page, viewport, 'navigation', `${action.toLowerCase()}-after-response`);
    results.push({ viewport, label: `pending-${action.toLowerCase()}-late-response-isolated`, pass: true,
      delayedReceipts: state.submitSettled - settled });
  }
}

try {
  for (const [width, height] of viewports) {
    const env = await setup(width, height);
    try {
      await normalFlows(env);
      if (width === 1280) await edgeFlows(env);
      assert.deepEqual(env.errors, [], `${env.viewport}: page errors`);
      assert.deepEqual(env.consoleErrors, [], `${env.viewport}: unexpected console errors`);
      results.push({ viewport: env.viewport, label: 'runtime', errors: env.errors, consoleErrors: env.consoleErrors, calls: env.calls });
    } catch (error) {
      await png(env.page, env.viewport, 'diagnostics', 'failure');
      results.push({ viewport: env.viewport, label: 'failed', error: error.stack,
        scenes: await env.page.evaluate(() => window.game.scene.getScenes(false).map(scene => ({
          name: scene.sys.settings.key, status: scene.sys.settings.status, phase: scene.phase }))),
        errors: env.errors, consoleErrors: env.consoleErrors, calls: env.calls });
      throw error;
    } finally {
      await writeFile(`${root}/final-results.json`, JSON.stringify(results, null, 2));
      await env.context.close();
    }
  }

  await writeFile(`${root}/final-results.json`, JSON.stringify(results, null, 2));
  console.log(`Final visual QA passed: ${results.length} evidence records`);
} finally { await browser.close(); }
