# End-of-run screens

`GameOverScene` runs the Phaser `RunDebrief` presentation, then reveals the DOM
Save card from `leaderboard/panel.ts`. The panel retains the existing SaveState,
nickname rules, remembered-name submission and retry handling. The displayed
score and submitted score both come from `scoreStats(summary.stats)`.

Presentation timings and animation rates live in `ui/endScreenConfig.ts`.
All eight lanes remain visible, including dim zero-count lanes. Priest belongs
to the five-lane visual hunter group; its score still uses the boss rules.
The final-night time/blood line is separate from the whole-run survival time.
The latter sums completed-night elapsed seconds and the final-night clock for
display only. No scoring or verification timer consumes that value.

Click/tap/Space/Enter settles to the Save stage in 150ms. Restart is guarded
through presentation and for 400ms after skip. Input focus suppresses hotkeys.
Reduced motion uses stationary two-frame stands, instant counters, no score
shake/flash/burst and 120ms DOM crossfades.

Both renderers share the consent-safe canvas rectangle. At landscape heights
below 310px available space, the eight-lane recap contracts to the left beside
Save; the final-night detail is omitted in that constrained view. Portrait
retains the rotate prompt. Only the leaderboard list scrolls.

Assets are the supplied Pixo v2 pack; see its `INTEGRATION.md` and `PROVENANCE.md`.
No replacement art, reference mocks or QA images are bundled. F1 glow-atlas
pre-baking is intentionally deferred from this UI change.
