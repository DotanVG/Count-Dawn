# Audit: existing CD enemy sprites (staging d86768e), Pixo 7.12

Sheets `public/assets/characters/humans/{pilgrim,huntress,farmer,priest}.png`: 128x256, 64x64 frames, 2 frames x 4 dirs (down/up/left/right). One sheet serves idle/walk/run/attack/hurt/death at different rates (`animations.ts`). No bespoke walk, attack or death frames for any enemy.
Measured solid content (alpha>=100), down row, per frame: pilgrim 17x32, huntress 18x29, farmer 16x29, priest 20x39 (f0) / 32x39 (f1, stake swings out). Feet sit on row 47 (priest 51) of the 64 cell, so the pivot is not at the cell bottom; all my strips re-register feet to row 60.
| type | body | weapon/prop | in-game scale | walk-down frames today | gaps |
|---|---|---|---|---|---|
| spike | pilgrim or huntress (random) | spike prop, runtime-attached | 1.6 | 2 (leg swap only) | prop is a separate image, no baked version; pose identical A/B except legs |
| pitchfork | same | pitchfork prop | 1.6 | 2 | same |
| torch | same | torch_1/2 (flame flicker in code) | 1.6 | 2 | same |
| thrower | farmer | garlic held prop (fixed 0.12 absolute) | 1.6 | 2 | ok |
| priest | priest | stake is painted into the sheet | 2.05 | 2, but f1 is a stake-raised pose (wide), so a walk reads as stake-waving rather than stepping | no true walk; also widest silhouette |
| captain | pilgrim + pitchfork | pitchfork | 2.25 | 2 | same sprite as pilgrim hunter, only scale and tint 0xff9a7a (multiply, muddy orange) |
| garlicCaptain | farmer x2 bulbs | garlic | 2.25 | 2 | same |
| crossCaptain | huntress | gold cross is thrown, nothing held | 2.25 | 2 | no held prop; in the pack I added a held cross for identification |
Other findings:
1. Source alpha is soft: ~73% of non-transparent pixels in pilgrim.png have 0<alpha<255 (keying halo) and dark edges carry green spill. Needed cleanup (alpha threshold + edge recolour) to meet "no AA". Same for the other three sheets (not measured one by one).
2. Scale mismatch: hunters are ~30px tall in a 64 cell and are drawn at non-integer 1.6x/2.05x/2.25x with pixelArt on, so pixel sizes differ between types on screen (1.6 vs 2.25). The parade uses integer scales (3x for all) with captains pre-enlarged 1.25x; in game the captain ratio is 1.4x of hunters.
3. Bat is the player's form, not an enemy; skipped. No other enemy types exist in `HunterKind`/`BossKind` (8 total, all covered).
4. Weapons are runtime props: any export or HUD icon of a hunter has to recomposite them; the parade strips are the first baked version.
5. Hit/death for enemies are runtime effects (white flash, corpse sprite tween), no frames; so no death/bow frame was made for the parade (not cheap, not requested).

## Style questions for Steve (answered 7.12)
1. Captains untinted: RESOLVED (Steve) — untinted OK.
2. crossCaptain gold cross: RESOLVED (Steve) — keep.
3. Fixed lane bodies: RESOLVED (Steve) — keep pilgrim for spike/torch, huntress for pitchfork.
4. Display font: RESOLVED (Steve) — Pixelify Sans OFL is OK. Font + official OFL.txt are in drop/.../fonts/.
5. Priest walk: RESOLVED (Steve) — pin stake in frame 2 to frame 1's position. Done in walk_down_priest.png and stand_down_priest.png.
