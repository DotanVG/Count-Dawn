import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canvasFrame, clipToCanvas, menuBoardAnchor, MENU_BOARD_INSET } from '../src/leaderboard/layout.ts';

const GAME_WIDTH = 1280;
const GAME_HEIGHT = 720;
/** Approximate laid-out size of the 18px "Leaderboard" control (min-height 44). */
const BUTTON = { width: 148, height: 44 };

/** Phaser FIT + CENTER_BOTH box for the 1280x720 canvas in a viewport. */
function fitCanvas(viewWidth, viewHeight) {
  const scale = Math.min(viewWidth / GAME_WIDTH, viewHeight / GAME_HEIGHT);
  const width = GAME_WIDTH * scale;
  const height = GAME_HEIGHT * scale;
  const left = (viewWidth - width) / 2;
  const top = (viewHeight - height) / 2;
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function buttonBox(anchor) {
  return {
    left: anchor.left,
    top: anchor.top,
    right: anchor.left + BUTTON.width,
    bottom: anchor.top + BUTTON.height,
  };
}

function assertInside(box, canvas, label) {
  assert.ok(box.left >= canvas.left - 1e-9, `${label} left`);
  assert.ok(box.top >= canvas.top - 1e-9, `${label} top`);
  assert.ok(box.right <= canvas.right + 1e-9, `${label} right`);
  assert.ok(box.bottom <= canvas.bottom + 1e-9, `${label} bottom`);
}

test('menu board anchor sits inside the letterboxed canvas at embed and phone sizes', () => {
  const safe = { top: 0, left: 0 };
  for (const [width, height] of [[746, 560], [390, 844]]) {
    const canvas = fitCanvas(width, height);
    const anchor = menuBoardAnchor(canvas, safe, BUTTON);
    const label = `${width}x${height}`;
    assert.ok(canvas.top > 12, `${label} canvas is vertically letterboxed`);
    assert.equal(anchor.left, canvas.left + MENU_BOARD_INSET);
    assert.equal(anchor.top, canvas.top + MENU_BOARD_INSET);
    assert.ok(anchor.top > 12, `${label} leaves the iframe's top letterbox band`);
    assertInside(buttonBox(anchor), canvas, label);
  }
});

test('full-bleed canvas keeps the original 12px corner, safe area can push it further in', () => {
  const canvas = { left: 0, top: 0, right: 1280, bottom: 720 };
  assert.deepEqual(menuBoardAnchor(canvas, { top: 0, left: 0 }, BUTTON), { top: 12, left: 12 });
  const notched = menuBoardAnchor(canvas, { top: 47, left: 34 }, BUTTON);
  assert.deepEqual(notched, { top: 47, left: 34 });
  assertInside(buttonBox(notched), canvas, 'notch');
});

test('safe area does not pull the control out of a letterboxed or narrow canvas', () => {
  const letterboxed = fitCanvas(746, 560);
  const anchor = menuBoardAnchor(letterboxed, { top: 0, left: 0 }, BUTTON);
  assert.ok(anchor.top >= letterboxed.top + MENU_BOARD_INSET);
  const narrow = { left: 200, top: 300, right: 300, bottom: 340 };
  const clamped = menuBoardAnchor(narrow, { top: 500, left: 500 }, { width: 80, height: 30 });
  assert.deepEqual(clamped, { top: 310, left: 220 });
  assertInside(
    { left: clamped.left, top: clamped.top, right: clamped.left + 80, bottom: clamped.top + 30 },
    narrow,
    'clamped',
  );
});

test('side letterbox insets from the canvas left edge', () => {
  const canvas = fitCanvas(844, 390);
  assert.ok(canvas.left > 12);
  const anchor = menuBoardAnchor(canvas, { top: 0, left: 0 }, BUTTON);
  assert.equal(anchor.left, canvas.left + MENU_BOARD_INSET);
  assert.equal(anchor.top, canvas.top + MENU_BOARD_INSET);
  assertInside(buttonBox(anchor), canvas, '844x390');
});

test('canvas frame is skipped until the canvas has a size, and clip matches the result-screen intersection', () => {
  assert.equal(canvasFrame({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }), null);
  const measured = canvasFrame({ left: 0, top: 70.1875, right: 746, bottom: 489.8125, width: 746, height: 419.625 });
  assert.deepEqual(measured, { left: 0, top: 70.1875, right: 746, bottom: 489.8125 });
  const area = { left: 12, top: 12, right: 734, bottom: 548 };
  assert.equal(clipToCanvas(area, null), area);
  assert.deepEqual(clipToCanvas(area, measured), { left: 12, top: 70.1875, right: 734, bottom: 489.8125 });
});

test('menu board follows the canvas rect and releases those listeners on unmount', () => {
  const source = readFileSync(new URL('../src/leaderboard/panel.ts', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/leaderboard/panel.css', import.meta.url), 'utf8');
  const mount = source.slice(source.indexOf('export function mountMenuBoard'));
  assert.match(mount, /menuBoardAnchor\(/);
  assert.match(mount, /canvasFrame\(/);
  assert.match(mount, /observeLayout\(scene, place\)/);
  assert.match(mount, /unwatch\(\)/);
  assert.match(mount, /root\.remove\(\)/);
  assert.match(mount, /clearSafeProbe\(\)/);
  assert.match(source, /scene\.scale\.on\('resize', afterFit\)/);
  assert.match(source, /scene\.scale\.off\('resize', afterFit\)/);
  assert.match(source, /removeEventListener\('resize', afterFit\)/);
  assert.match(source, /removeEventListener\('scroll', afterFit\)/);
  assert.doesNotMatch(source, /window\.addEventListener\('resize'/);
  assert.match(css, /\.cd-menu-board \{ position:fixed; top:max\(12px,env\(safe-area-inset-top\)\); left:max\(12px,env\(safe-area-inset-left\)\); z-index:30; \}/);
  assert.match(css, /\.cd-menu-board \{ min-height:44px; padding:8px 16px; font-size:18px; background:#1a0c1c; border:0; image-rendering:pixelated; border-image:url\('\/assets\/ui\/endscreen\/button_secondary_9slice\.png'\) 16 fill \/ 16px \/ 0 stretch; \}/);
});
