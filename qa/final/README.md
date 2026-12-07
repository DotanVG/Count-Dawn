# R3 finishing QA evidence

HOLD: do not merge until CD staging->main ships (Shraga 7.12 03:59)

Captured on 2026-12-07 from application HEAD
`641438d7f1984c1a55950bdeca70e9b76921f0f0`. This finishing change adds only
the harness, evidence and documentation. It changes no game, API, dependency,
deployment, BloodPickup or glow source.

Screenshots and GIFs are not stored in the repo. The 51 PNGs and 12 GIFs live at:

`C:\Users\dotan\terminals\local-agents\mario-cd-r3\qa-artifacts\`

under the original relative paths (`qa/final/*.gif` and `qa/final/frames/**/*.png`).

The harness launches headless Chromium, serves the local production build at
`http://127.0.0.1:4187`, and mocks every `/api/**` request. It exposes the game
object only by intercepting the served bundle response. Controlled stats are
assigned in browser memory before the existing death/summary transition;
neither tracked application source nor `dist` receives a stats/debug injection.
These fixtures verify presentation and navigation, not natural full-game scoring.

## Harness correction

`SceneManager.start` did not shut down the previous owning scene. In addition,
checking `phase === 'menu'` immediately after a queued ScenePlugin restart could
match the old scene before the next update created its replacement. The harness
now uses the owning ScenePlugin and waits for the new scene's `create` event,
then follows the existing intro and death handoff instead of directly calling
`startPlaying` and synthesizing a result in the same frame.

Menu and Restart are exercised with ordinary Playwright clicks while a mocked
submit remains pending. The harness observes the successful request finishing
after navigation and checks that the old result, saving indicator, status and
result marker stay removed. The remembered nickname is cleared for each case.
No application navigation bug or source change was required.

## Completed matrix

All sizes have menu, result, saving, saved, permanent rejection, loading,
All-time, Weekly and row-50 screenshots. Save is inside the viewport and
hit-testable; title/score stay above the card. Normal Close clicks pass with the
fullscreen control hidden. Hebrew nicknames remain text, and the HTML-like
nickname does not execute. All sizes pass remembered auto-save and 401/no-Retry.

| Viewport | PNGs | Additional evidence |
| --- | ---: | --- |
| 1280x720 | 15 | Pending Menu/Restart before and after response; 503/network Retry; 400/no-Retry; board empty/error/Refresh; reduced motion |
| 390x844 | 11 | Hebrew nickname and touch Save; unobstructed Close |
| 844x390 | 13 | Landscape -> portrait -> landscape screenshots and layout assertions |
| 568x320 | 12 | Full consent banner: Save bottom 198px < consent top 209.609375px; 44px control remains hit-testable |

`final-results.json` contains 26 passing evidence records, with no page errors
or unexpected console errors. There are 51 successful PNGs under `qa/final/frames/` in that artifacts folder.

## GIF index

These are state-sequence GIFs assembled from the headless screenshots, with
readable frame holds. They are not real-time screen recordings. No captions
cover the consent banner or other controls. Each GIF was reopened and all
frames decoded; `gif-manifest.json` records sizes, frame counts, durations and
SHA-256 hashes.

The GIFs themselves live in the run folder, not in this repository:

`C:\Users\dotan\terminals\local-agents\mario-cd-r3\qa-artifacts\qa\final\`

| Viewport | Submit success | Permanent failure | Leaderboard |
| --- | --- | --- | --- |
| 1280x720 | `1280x720-save-success.gif` | `1280x720-save-failure.gif` | `1280x720-leaderboard.gif` |
| 390x844 | `390x844-save-success.gif` | `390x844-save-failure.gif` | `390x844-leaderboard.gif` |
| 844x390 | `844x390-save-success.gif` | `844x390-save-failure.gif` | `844x390-leaderboard.gif` |
| 568x320 | `568x320-save-success.gif` | `568x320-save-failure.gif` | `568x320-leaderboard.gif` |

## Reproduce

Reuse the run folder's installed Playwright rather than adding a project
dependency. Playwright is MIT licensed; its README and the installed Phaser
SceneManager/ScenePlugin implementations were consulted. Pillow assembles the
existing PNGs. No sibling implementation, config or security policy was copied;
this is a correction to the existing QA harness, with no package proposal.

After `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build` and `npm test`,
start a hidden preview at the fixed loopback URL. From the worktree, run:

```powershell
node qa/final/final-qa.mjs --output 'C:\Users\dotan\terminals\local-agents\mario-cd-r3\qa\final' --playwright 'C:\Users\dotan\terminals\local-agents\mario-cd-r3\node_modules\playwright\index.mjs'
python qa/final/make-gifs.py --output 'C:\Users\dotan\terminals\local-agents\mario-cd-r3\qa\final'
```

Stop only the preview process started for this run. Current local command logs
are in that output folder; `REPORT.md` in the run folder records the handoff.
The application checks pass: lint, typecheck, production build and all 207 tests.
Lint was also rerun after adding the tracked harness.

NOT TESTED: real devices, iOS Safari/soft keyboards, real Turso, Vercel server
bundle/deployment execution, natural full-game scoring and real third-party
embed cookie policy. Menu/Restart delayed-response edge cases were exercised
at 1280x720; mobile touch/rotation is browser emulation, not hardware testing.
