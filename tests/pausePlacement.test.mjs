import test from 'node:test';
import assert from 'node:assert/strict';
import { PAUSE_BUTTON, pauseButtonY } from '../src/ui/pausePlacement.ts';

/** Phaser FIT + CENTER_BOTH canvas, and index.html's 48px button 16px from the top-right corner. */
function screen(width, height) {
  const scale = Math.min(width / 1280, height / 720);
  return {
    scale,
    canvas: { left: (width - 1280 * scale) / 2, top: (height - 720 * scale) / 2, width: 1280 * scale },
    button: { left: width - 64, right: width - 16, top: 16, bottom: 64 },
  };
}

test('the pause button never touches the fullscreen button and stays above the Ultimate button', () => {
  for (const [width, height] of [[568, 320], [640, 304], [640, 360], [667, 331], [667, 375], [740, 360], [844, 390], [1024, 768], [1920, 1080]]) {
    const { scale, canvas, button } = screen(width, height);
    const y = pauseButtonY(canvas, button);
    const cx = canvas.left + PAUSE_BUTTON.x * scale, cy = canvas.top + y * scale, r = PAUSE_BUTTON.radius * scale;
    const apart = cx + r < button.left || cy - r > button.bottom;
    assert.ok(apart, `${width}x${height}: overlap at y ${y}`);
    assert.ok(y + PAUSE_BUTTON.radius < 408, `${width}x${height}: reaches the Ultimate button`);
  }
});

test('the pause button keeps its place when there is room or no fullscreen button', () => {
  const wide = screen(844, 390), small = screen(568, 320);
  assert.equal(pauseButtonY(wide.canvas, wide.button), PAUSE_BUTTON.y);
  assert.equal(pauseButtonY(small.canvas, null), PAUSE_BUTTON.y);
  assert.ok(pauseButtonY(small.canvas, small.button) > PAUSE_BUTTON.y);
});
