import Phaser from 'phaser';
import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';
import { gameConfig } from './config';
import { isCabinetEmbed } from './device';
import { installFullscreenButton } from './fullscreen';
import { installPixelFit } from './installPixelFit';
import { installOrientationGate } from './orientation';
import { installVampireCursor } from './vampireCursor';
import { gameSettings } from '../data/gameSettings';
import { installAudioDirector } from '../systems/AudioDirector';

if (!isCabinetEmbed() && location.hostname === 'count-dawn.vercel.app') {
  type Consent = { get(): string | null; onChange(fn: () => void): void };
  const consent = () => (window as Window & { dvConsent?: Consent }).dvConsent;
  function connect(): void {
    const api = consent();
    if (!api) return;
    let loaded = false;
    const start = (): void => {
      if (loaded || api.get() !== 'granted') return;
      loaded = true;
      const beforeSend = <T extends { url: string }>(event: T) =>
        api.get() === 'granted' ? { ...event, url: location.origin + location.pathname } : null;
      inject({ beforeSend });
      injectSpeedInsights({ beforeSend });
    };
    api.onChange(start);
    start();
  }
  if (consent()) connect();
  else window.addEventListener('dv-consent-ready', connect, { once: true });
}

// Boot immediately into the original menu. Phaser and AudioDirector retain
// their normal gesture-based audio unlock; there is no HTML entry gate.
const game = new Phaser.Game({
  ...gameConfig,
  callbacks: {
    postBoot: installPixelFit,
    preBoot: (game) => {
      // Signal a working menu, rather than just a constructed engine. Failed
      // preload must leave the itch wrapper's recovery timeout available.
      game.events.once('menu-ready', () => {
        if (isCabinetEmbed()) installCabinetMusicHint(game);
        if (window.parent !== window) window.parent.postMessage('count-dawn:ready', '*');
      });
      game.events.once('boot-load-error', () => {
        const message = document.createElement('div');
        message.id = 'boot-loader';
        message.setAttribute('role', 'alert');
        message.textContent = 'The game could not load. Reload this page to try again.';
        document.getElementById('game-root')?.append(message);
      });
    },
  },
});

installFullscreenButton(game);
gameSettings.install();
installVampireCursor();
installOrientationGate(game);

if (import.meta.env.DEV) {
  (window as unknown as { game: Phaser.Game }).game = game;
}

function installCabinetMusicHint(game: Phaser.Game): void {
  const hint = document.getElementById('cabinet-music-hint');
  if (!hint) return;
  const director = installAudioDirector(game);
  const update = () => {
    const shouldHide = !director.waitingForMusicGesture;
    if (hint.hidden !== shouldHide) hint.hidden = shouldHide;
  };
  // Check asynchronous track load, browser unlock and changes to the mix.
  // The hint never intercepts taps: the existing game gesture handles music.
  update();
  game.events.on(Phaser.Core.Events.POST_STEP, update);
  game.events.once(Phaser.Core.Events.DESTROY, () => {
    game.events.off(Phaser.Core.Events.POST_STEP, update);
    hint.hidden = true;
  });
}

export default game;
