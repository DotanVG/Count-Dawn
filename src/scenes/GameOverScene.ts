import Phaser from 'phaser';
import { SCENES } from '../game/constants';
import { setVampireCursorVisible } from '../game/vampireCursor';
import { getAudioDirector } from '../systems/AudioDirector';
import { mountResult } from '../leaderboard/panel';
import type { RunSummary } from '../types/game';
import { RunDebrief } from '../ui/RunDebrief';
import { END_SCREEN } from '../ui/endScreenConfig';
import { notifyRunEnded } from '../platform/runHooks';

export class GameOverScene extends Phaser.Scene {
  private debrief!: RunDebrief;
  constructor() {
    super(SCENES.gameOver);
  }

  create(summary: RunSummary): void {
    setVampireCursorVisible(true);
    // GameScene already handed the music back at the moment the run ended,
    // so this is a no-op in the normal flow — it is here so the screen is
    // never reached with the Level Music still running underneath.
    const audio = getAudioDirector(this);
    audio.playMainTitle();
    audio.enterMenuMode();
    notifyRunEnded();

    this.debrief = new RunDebrief(this, summary, (immediate) => result.reveal(immediate));
    let exiting = false;
    const leave = (restart: boolean) => {
      if (exiting) return;
      exiting = true;
      this.debrief.beginExit();
      const duration = this.debrief.reducedMotion ? END_SCREEN.crossfadeMs : END_SCREEN.exitMs;
      for (const root of document.querySelectorAll<HTMLElement>('#cd-result,#cd-board')) {
        root.style.setProperty('--cd-exit-ms', `${duration}ms`); root.classList.add('cd-exiting');
      }
      this.cameras.main.fadeOut(duration, 13, 7, 22);
      this.time.delayedCall(duration, () => this.scene.start(SCENES.game,
        restart ? { autostart: true, showOpening: true } : { autostart: false }));
    };
    const result = mountResult(this, summary,
      () => leave(true),
      () => leave(false), {
        ready: false,
        canRestart: () => this.debrief.canRestart,
        onLayout: area => this.debrief.setArea(area),
        onBoard: open => this.debrief.setBoard(open),
      });
    const focused = () => document.activeElement instanceof HTMLInputElement
      || document.activeElement instanceof HTMLTextAreaElement
      || document.activeElement instanceof HTMLButtonElement
      || !!document.querySelector('#cd-board');
    this.cameras.main.fadeIn(this.debrief.reducedMotion ? END_SCREEN.crossfadeMs : END_SCREEN.enterMs, 13, 7, 22);
    const skip = () => { if (!focused() && !exiting) {
      if (this.debrief.finished) result.reveal(true);
      else this.debrief.skip();
    } };
    this.input.on('pointerdown', skip);
    const keydown = (event: KeyboardEvent) => {
      if (focused() || event.repeat || exiting) return;
      if (event.code === 'Space' || event.code === 'Enter') { event.preventDefault(); skip(); }
      if (event.code === 'KeyR' && this.debrief.canRestart) leave(true);
      if (event.code === 'KeyM' && document.querySelector('#cd-result[data-complete="true"]')) leave(false);
    };
    window.addEventListener('keydown', keydown);
    this.events.once('shutdown', () => { window.removeEventListener('keydown', keydown); this.input.off('pointerdown', skip); });
    // Font loading is asynchronous; refresh Phaser's cached text after it lands.
    void document.fonts.load('700 48px "Pixelify Sans"').then(() => {
      if (this.scene.isActive()) this.debrief.refreshFont();
    });
  }
}
