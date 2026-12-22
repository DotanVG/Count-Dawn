import type Phaser from 'phaser';
import { SCENES } from './constants.ts';
import { platformSaysTouch } from '../platform/deviceType.ts';

/**
 * Landscape-only gate for touch devices. The visible "rotate your device"
 * overlay is a pure-CSS DOM layer in index.html (shown by an
 * `orientation: portrait` + `pointer: coarse` media query), so it is large
 * and crisp regardless of how the Phaser canvas is letterboxed. This module
 * is only the coordination layer: while a touch device is in portrait it
 * pauses an in-progress GameScene, which lets AudioDirector apply the same
 * quiet-music/frozen-SFX policy as the pause menu. Returning to landscape
 * resumes exactly that auto-paused scene (a user-opened PauseScene is left
 * untouched).
 * Desktop (fine pointer) never trips it.
 */
export function installOrientationGate(game: Phaser.Game): void {
  const coarsePointerQuery = window.matchMedia('(pointer: coarse)');
  let autoPausedGame = false;

  const sync = (): void => {
    // On a portal, Bridge's device type decides: a desktop in a tall or square
    // window is never asked to rotate (Playgama 1.5.4, 1.6.8).
    const touch = platformSaysTouch() ?? coarsePointerQuery.matches;
    const active = touch && window.innerHeight > window.innerWidth;

    if (active) {
      if (game.scene.isActive(SCENES.game) && !game.scene.isPaused(SCENES.game)) {
        game.scene.pause(SCENES.game);
        autoPausedGame = true;
      }
    } else {
      if (autoPausedGame) {
        game.scene.resume(SCENES.game);
        autoPausedGame = false;
      }
    }
  };

  // Coalesce the resize/orientation event bursts phones fire while rotating.
  let timer: number | null = null;
  const queueSync = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      sync();
      game.scale.refresh();
    }, 40);
  };

  // Also check after scene creation: a cold preload may outlast the initial timer.
  game.events.once('ready', () => {
    game.scene.getScene(SCENES.game).events.on('create', sync);
    sync();
  });
  game.scale.on('resize', sync);
  coarsePointerQuery.addEventListener('change', queueSync);
  window.addEventListener('resize', queueSync);
  window.addEventListener('orientationchange', queueSync);
  window.screen.orientation?.addEventListener('change', queueSync);

  queueSync();
}
