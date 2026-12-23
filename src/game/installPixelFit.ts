import Phaser from 'phaser';
import { COMPACT_HEIGHT, COMPACT_WIDTH, needsCompactPresentation, useCompactPixelFit } from './pixelFit';

/**
 * Phaser retains the 1280x720 world, cameras, DOM overlay bounds, and input.
 * On compact landscape, FIT snaps to an exact 1/2 CSS size. DPR 1 downsamples
 * by two and even DPRs use an integer compositor zoom. Odd DPRs first sample
 * the same 640x360 grid with nearest filtering, then each sample is drawn to
 * the same number of physical pixels. The presentation surface never handles
 * input, and only exists while needed.
 */
export function installPixelFit(game: Phaser.Game): void {
  const source = game.canvas;
  const root = source.parentElement;
  if (!root) return;

  let compact = false;
  let presenter: HTMLCanvasElement | undefined;
  let context: CanvasRenderingContext2D | null = null;
  let drawActive = false;

  function draw(): void {
    if (!context || !presenter) return;
    context.drawImage(source, 0, 0, COMPACT_WIDTH, COMPACT_HEIGHT);
    if (presenter.hidden) {
      presenter.hidden = false;
      source.classList.add('cd-pixel-source');
    }
  }

  function stopPresentation(): void {
    if (drawActive) game.events.off(Phaser.Core.Events.POST_RENDER, draw);
    drawActive = false;
    source.classList.remove('cd-pixel-source');
    presenter?.remove();
    presenter = undefined;
    context = null;
  }

  function resize(): void {
    const dpr = window.devicePixelRatio;
    const enabled = useCompactPixelFit(root!.clientWidth, root!.clientHeight, dpr);
    if (enabled !== compact) {
      compact = enabled;
      game.scale.setSnap(compact ? COMPACT_WIDTH : 0, compact ? COMPACT_HEIGHT : 0);
    }

    if (!compact || !needsCompactPresentation(dpr)) {
      stopPresentation();
      return;
    }

    if (!presenter) {
      const canvas = document.createElement('canvas');
      canvas.className = 'cd-pixel-presenter';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = COMPACT_WIDTH;
      canvas.height = COMPACT_HEIGHT;
      canvas.hidden = true;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      root!.append(canvas);
      presenter = canvas;
      context = ctx;
      drawActive = true;
      game.events.on(Phaser.Core.Events.POST_RENDER, draw);
    }
    presenter.style.left = source.style.marginLeft;
    presenter.style.top = source.style.marginTop;
  }

  game.scale.on(Phaser.Scale.Events.RESIZE, resize);
  game.events.once(Phaser.Core.Events.DESTROY, () => {
    game.scale.off(Phaser.Scale.Events.RESIZE, resize);
    stopPresentation();
  });
  resize();
}
