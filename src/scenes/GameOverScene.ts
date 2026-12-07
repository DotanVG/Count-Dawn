import Phaser from 'phaser';
import { SCENES } from '../game/constants';
import { setVampireCursorVisible } from '../game/vampireCursor';
import { getAudioDirector } from '../systems/AudioDirector';
import { mountResult } from '../leaderboard/panel';
import type { RunSummary } from '../types/game';

export class GameOverScene extends Phaser.Scene {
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

    mountResult(this, summary,
      () => this.scene.start(SCENES.game, { autostart: true, showOpening: true }),
      () => this.scene.start(SCENES.game, { autostart: false }));
  }
}
