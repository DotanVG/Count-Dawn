# Playgama portal build

A second build of Count Dawn for [Playgama](https://playgama.com/developers),
which ships HTML5 games to many portals through one SDK (Bridge). Linear: DOT-192.

```sh
npm run build:playgama   # -> dist-playgama/ (zip its contents for upload)
```

`npm run build` and `dist/` (Vercel, itch.io, kamario embeds) are unchanged.
Every portal-only switch lives in `src/platform/target.ts` and folds to the
site behaviour in the normal build.

## What the portal build changes

Checked against Playgama's Game Requirements and the Bridge SDK "Required
steps" (read through the Playgama connector on 2026-12-21). Numbers are
Playgama's requirement numbers.

| Requirement | How |
| --- | --- |
| Bridge v2, first script (1.1.1, SDK step 2) | `bridge.playgama.com/v2/stable/playgama-bridge.js` is the first script in `<head>`; `src/platform/playgamaMain.ts` awaits `bridge.initialize()` before importing the game |
| Config next to `index.html` (SDK step 1) | `playgama/playgama-bridge-config.json` is copied into the build; it names the `night_end` interstitial placement |
| Language from Bridge (3.4.1, 3.4.2, SDK step 3) | `platform.language` is read once after init; the game only has English, so anything else falls back to English |
| Saves only through Bridge storage (3.2.1, 3.2.2, SDK step 4) | `src/platform/saveStore.ts` keeps settings, sound balance and the best score in memory on portals (never `localStorage`); they are read from Bridge in one `storage.get` before the game loads and written in one `storage.set` about a second after a change, on tab hide, page close and each night end |
| Best score (3.2.2) | the end screen says "Final score - new best!" or "Final score - best N" in the portal build, saved through Bridge |
| Loading progress and `game_ready` (SDK steps 2 and 6) | the asset loader's progress goes to `bridge.setGameLoadingProgress`; 100 and `game_ready` go out when the main menu is on screen |
| Pause and sound (2.1.6, 3.3.4, 3.3.5, SDK step 5) | game pauses and mutes while an ad shows (also if one is already open at start), or the portal pauses or mutes it; starts muted when `isAudioEnabled` is false; the player's own mute setting comes back after |
| Interstitials timed by Bridge (2.1.2, 2.1.3, SDK step 7) | `showInterstitial('night_end')` on every end screen; no timer of our own |
| Control scheme from `device.type` (1.5.4) | Bridge's device type decides touch or keyboard controls on portals; the site still uses the pointer |
| No keyboard hints on touch screens (1.4.7) | the end screen hint says "Tap" on touch devices (this one also fixes the site) |
| No external analytics or links (1.2.4, 1.2.6) | GA4 loader, cookie banner, social/SEO tags and the hidden credits text with outside links are removed; the Vercel analytics loaders are swapped for no-ops |
| No Esc key (1.5.2) | Esc no longer pauses in this build; P still does, and the on-screen hints say P |
| Leaderboard only via Bridge (1.1.3) | the online leaderboard (our own `/api`) is hidden and runs are not scored online |
| Plain file names (1.3.2) | the unused `assets/RAW/` source art (names with spaces) is left out |
| No emoji in the interface (4.3.2) | removed from the rotate-device screen; the touch buttons (strike, bat dash, Ultimate, pause) get drawn icons (`src/ui/touchIcons.ts`) in place of emoji glyphs |

`scripts/verify-playgama-build.mjs` checks the built folder (Bridge first, the
config present and valid, no GA or Vercel analytics, no outside links, plain
file names, under the 30 MB YouTube Playables / TikTok cap) and runs in CI.

## Not done yet (needs Dotan, a decision, or a game in the Playgama console)

- Creating the game in the console, uploading the archive and every console
  step are Dotan's to approve.
- QA in Playgama's QA tool: the local QA tool needs a browser that can open
  the build, and the archive QA tool needs an uploaded archive.
- Content risk to decide before submitting: requirement 4.1.3 forbids
  "religion, religious figures, or religious attributes". The Priest boss,
  the Cross Captain and the gold cross are exactly that, so moderation may
  send the game back. Options: redraw them as non-religious hunters, or try
  as is.
- Language: English only. That passes (English is required), but portals
  that want other languages will not take it until the text is translated.
- Rewarded ads (for example a revive) and a Bridge leaderboard are optional
  follow-ups.
