// Vite replaces __CD_TARGET__ at build time (see vite.config.ts). Node tests
// never define it, so the typeof guard keeps every module importable there.
declare const __CD_TARGET__: string | undefined;

/**
 * True only in the Playgama build (`npm run build:playgama`). The normal
 * Vercel/itch build folds this to `false`, so Playgama-only branches vanish
 * from the site bundle.
 */
export const IS_PLAYGAMA = typeof __CD_TARGET__ !== 'undefined' && __CD_TARGET__ === 'playgama';

/** The online leaderboard needs our own /api server, which portals do not host. */
export const ONLINE_LEADERBOARD = !IS_PLAYGAMA;

/** Playgama's checklist forbids the Esc key (portals use it to leave fullscreen). P still pauses. */
export const ESC_PAUSES = !IS_PLAYGAMA;

/** Portals get a best score kept on the device (Bridge storage) in place of the online board. */
export const LOCAL_BEST_SCORE = IS_PLAYGAMA;

/** Portals reject emoji used as icons (Playgama 4.3.2), so touch buttons get drawn icons there. */
export const DRAWN_TOUCH_ICONS = IS_PLAYGAMA;
