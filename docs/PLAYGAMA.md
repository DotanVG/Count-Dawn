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

| Playgama self-check item | How |
| --- | --- |
| Bridge loads before the game | `playgama-bridge.js` is the first script; `src/platform/playgamaMain.ts` awaits `bridge.initialize()` before importing the game |
| `game_ready` after the loading screen | sent when the main menu emits `menu-ready`, with `in_game_loading_started` / `stopped` around the load |
| Saves through Bridge storage | settings and sound balance are copied from Bridge storage at boot and written back (only when changed) on tab hide, page close and each night end |
| Interstitials timed by Bridge | `showInterstitial('night_end')` on every game-over screen; Bridge enforces the gap between ads |
| Sound and pause during ads / platform events | game pauses and mutes while an ad shows or the portal pauses or mutes it; the player's own mute setting is restored |
| No external analytics or links | GA4 loader, cookie banner, social/SEO tags and the hidden credits text with outside links are removed; `analytics.js` and `consent.js` are not copied |
| No Esc key | Esc no longer pauses in this build; P still does, and the on-screen hints say P |
| Leaderboard only via Bridge | the online leaderboard (our own `/api`) is hidden and runs are not scored online |
| No emoji in the interface | removed from the rotate-device screen |

`scripts/verify-playgama-build.mjs` checks the built folder (Bridge first, no
GA, no outside links, under the 30 MB YouTube Playables / TikTok cap) and runs
in CI.

## Not done yet (needs a decision or a Playgama account)

- Signing up, accepting Playgama's terms and uploading are Dotan's.
- `playgama-bridge-config.json` (ad delays, leaderboards) is made in Playgama's
  config editor after sign-up; without it Bridge uses its defaults.
- Language: the game is English only. Playgama wants all text translated with
  the language taken from Bridge; English-only may limit which portals accept it.
- Rewarded ads (for example a revive) and a Bridge leaderboard are optional
  follow-ups.
- QA on the Playgama test page against the full self-check list.
