// DOT-177: at phone sizes nothing on the page may sit on top of a control.
// Starts its own dev server. Playwright is not a project dependency: install it elsewhere and
// pass its path, as .github/workflows/ci.yml does.
// Usage: node tools/check-touch-overlap.mjs [playwright module] [--channel chrome] [--out folder]
/* global window, document, getComputedStyle, console, URL */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { channel: { type: 'string' }, out: { type: 'string' } },
});
const { chromium } = await import(positionals[0] ?? 'playwright');
if (values.out) await mkdir(values.out, { recursive: true });

const phones = [[568, 320], [640, 304], [640, 360], [667, 331], [667, 375], [740, 360], [844, 390], [915, 412], [1024, 768]];
// iPhone browsers have no fullscreen for pages, so the button is absent there.
const runs = [...phones.map((size) => ({ size, fullscreen: true })), { size: [667, 375], fullscreen: false }];
const board = Array.from({ length: 12 }, (_, i) => ({ nickname: `player${i}`, score: 9000 - i, nights: 3, kills: 40, blood: 90 }));

/** Runs in the page: how much of every control is under some other element. */
function covered() {
  const canvas = document.querySelector('#game-root canvas');
  const frame = canvas.getBoundingClientRect();
  const scale = frame.width / 1280;
  const controls = [];
  const add = (scene, object) => {
    const b = object.getBounds();
    controls.push({ name: `${scene.scene.key} ${object.text || object.type} @${Math.round(b.centerX)},${Math.round(b.centerY)}`,
      own: canvas, round: object.type === 'Arc', left: frame.left + b.x * scale, top: frame.top + b.y * scale,
      width: b.width * scale, height: b.height * scale });
  };
  for (const scene of window.game.scene.getScenes(true)) {
    const visit = (object) => {
      if (!object.visible) return;
      object.list?.forEach(visit);
      if (object.input?.enabled) add(scene, object);
    };
    scene.children.list.forEach(visit);
    if (scene.touch) add(scene, scene.touch.base);
  }
  // An open leaderboard covers the menu on purpose: then only its own controls count.
  const modal = document.querySelector('#cd-board');
  if (modal) controls.length = 0;
  for (const own of (modal ?? document).querySelectorAll('button, input, a[href]')) {
    const style = getComputedStyle(own);
    if (own.closest('.visually-hidden') || style.visibility === 'hidden') continue;
    // A link that wraps has one box per line.
    for (const { left, top, width, height } of own.getClientRects()) if (width) {
      const radius = parseFloat(style.borderTopLeftRadius) * (style.borderTopLeftRadius.endsWith('%') ? width / 100 : 1);
      controls.push({ name: own.id || own.textContent.trim() || own.name, own, left, top, width, height,
        radius: Math.min(radius, width / 2, height / 2) });
    }
  }
  const steps = 24;
  return controls.map(({ name, own, round, radius = 0, left, top, width, height }) => {
    let points = 0, hidden = 0;
    const by = new Set();
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const u = (i / steps) * 1.96 - 0.98, v = (j / steps) * 1.96 - 0.98;
      if (round && u * u + v * v > 0.95) continue;
      // The corner outside a rounded edge is not part of the button.
      const cx = Math.max(0, (Math.abs(u) * width) / 2 - width / 2 + radius), cy = Math.max(0, (Math.abs(v) * height) / 2 - height / 2 + radius);
      if (radius && Math.hypot(cx, cy) > radius - 1) continue;
      const hit = document.elementFromPoint(left + ((u + 1) / 2) * width, top + ((v + 1) / 2) * height);
      if (!hit) continue; // off screen
      points++;
      if (hit !== own && !own.contains(hit)) { hidden++; by.add(hit.id || hit.className || hit.tagName); }
    }
    return { name, percent: points ? Math.round((100 * hidden) / points) : 0, by: [...by].join(', ') };
  });
}

const failures = [];
async function run(browser, url, { size: [width, height], fullscreen }) {
  const tag = `${width}x${height}${fullscreen ? '' : '-no-fullscreen'}`;
  const context = await browser.newContext({ viewport: { width, height }, screen: { width, height }, isMobile: true, hasTouch: true });
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.hostname !== '127.0.0.1') return route.abort();
    if (target.pathname.startsWith('/api/')) {
      return target.pathname.includes('leaderboard') ? route.fulfill({ json: { entries: board } }) : route.fulfill({ status: 503, json: {} });
    }
    return route.continue();
  });
  if (!fullscreen) await context.addInitScript(() => {
    for (const key of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(document, key, { get: () => false });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => failures.push(`${tag} page error: ${error.message}`));
  const phase = (name) => page.waitForFunction((wanted) => window.game?.scene.getScene('GameScene')?.phase === wanted, name, { timeout: 60_000 });
  const check = async (state) => {
    const rows = await page.evaluate(covered);
    assert.ok(rows.length > 1, `${tag} ${state}: no controls found`);
    const bad = rows.filter((row) => row.percent > 0).map((r) => `${r.name} ${r.percent}% under ${r.by}`);
    console.log(`${tag} ${state}: ${rows.length} controls, ${bad.join(' | ') || 'all clear'}`);
    failures.push(...bad.map((text) => `${tag} ${state}: ${text}`));
    if (values.out) await page.screenshot({ path: `${values.out}/${tag}-${state}.png` });
  };
  const scale = Math.min(width / 1280, height / 720);

  await page.goto(url);
  await page.locator('.cd-menu-board').waitFor({ timeout: 60_000 });
  await page.locator('.dvc-bar').waitFor();
  await page.waitForTimeout(300);
  await check('menu-first-visit');
  await page.locator('.cd-menu-board').tap();
  await page.locator('#cd-board li').first().waitFor();
  await page.waitForTimeout(500);
  await check('leaderboard');
  await page.keyboard.press('Escape');
  await page.locator('#cd-board').waitFor({ state: 'detached' });
  await page.touchscreen.tap(width / 2, height / 2 + (630 - 360) * scale);
  await phase('intro');
  await page.waitForTimeout(500);
  await check('intro');
  await page.evaluate(() => window.game.scene.getScene('GameScene').scene.restart({ autostart: true }));
  await page.waitForTimeout(300);
  await phase('playing');
  await page.evaluate(() => window.game.scene.getScene('GameScene').touch.setUltimateAvailable(true));
  await check('playing');
  if (width === 568 && height === 320) {
    await page.locator('[data-dvc="pill"]').waitFor();
    const clearance = await page.evaluate(() => {
      const canvas = document.querySelector('#game-root canvas').getBoundingClientRect();
      const pill = document.querySelector('[data-dvc="pill"]').getBoundingClientRect();
      const scene = window.game.scene.getScene('GameScene');
      // Test the real hit area, not the transient outline of the breathing animation.
      const scale = canvas.width / 1280;
      return pill.top - (canvas.top + (scene.touch.base.y + 100) * scale);
    });
    if (clearance < 5.5) failures.push(`${tag} joystick grab-area clearance: ${clearance.toFixed(2)}px (expected 6px)`);
  }
  await page.evaluate(() => window.game.scene.getScene('GameScene').player.takeDamage(99999));
  await page.waitForFunction(() => 'cdResult' in document.documentElement.dataset, null, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await check('game-over');
  await context.close();
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: true, channel: values.channel,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
try {
  const queue = [...runs];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run(browser, server.resolvedUrls.local[0], next);
  };
  await Promise.all([worker(), worker(), worker()]);
} finally {
  await browser.close();
  await server.close();
}
assert.deepEqual(failures, []);
