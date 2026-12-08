# Provenance: public/assets/ui/endscreen/ (Pixo, 7.12.2026)

All files: PNG, RGBA, **binary alpha (0/255 only, verified)**, nearest-neighbour only, no AA, no tint baked in.
Built by scripts in `/workspace/pixo/cd-endscreen/tools/` (PIL + numpy) from repo `DotanVG/Count-Dawn` @ staging `d86768e`.
Nothing is AI-generated and no external art was used. Everything is either (a) Romi's game art re-used/animated or (b) hand-coded pixel drawing by Pixo using the game's own sampled palette. Fonts: none baked (digits are a hand-coded 5x7 bitmap).

## Cleanup applied to every Romi body frame (walk_down_*, stand_down_*)
Source sheets have soft keyed alpha plus low-alpha halo specks (about 73% of non-transparent pixels in `pilgrim.png` are partial alpha) and green key-spill on dark edges. Each frame: alpha binarised at >=100/255; edge pixels recoloured from nearby solid pixels (removes the green fringe). Body pixels otherwise untouched.

## Walk strips (P0): `walk_down_<type>.png`, 4 frames x 64x64, 8 fps loop, pivot (32,60) = feet
Cycle = source down-row frame A, A bobbed up 1px, frame B, B bobbed up 1px (same 2 poses and same ~4 steps/sec cadence as the in-game 2-frame walk, just smoother). Props sway a few degrees. Weapons use the exact hand offsets / scales / lean from `ArmedHunter.ts` (`CARRY.down`, `WEAPONS`, `HunterLook.handY`) and `GarlicThrower.ts`.
| type | body source | added |
|---|---|---|
| spike | humans/pilgrim.png down f0/f1 | environment/weapons/wooden_spike.png at 0.34, lean 0.3 rad |
| pitchfork | humans/huntress.png | weapons/pitchfork.png at 0.63 |
| torch | humans/pilgrim.png | weapons/torch_1/torch_2.png at 0.40, flame flickers per frame (as in game) |
| thrower | humans/farmer.png | weapons/garlic.png held bulb (game: 0.12 absolute = 0.075 of native) |
| priest | humans/priest.png | nothing added as a prop (stake is part of Romi's sheet). Frame 2 (source down f1) has the raised stake pinned back to frame 1's resting position so the walk is a calmer step, not a stake-wave. Stand frame 2 uses the same pin. |
| captain | humans/pilgrim.png, body NEAREST x1.25 | pitchfork at 0.63*1.25 (game default captain weapon); **untinted** |
| garlicCaptain | humans/farmer.png x1.25 | two garlic bulbs, spread to both hands; untinted |
| crossCaptain | humans/huntress.png x1.25 | `weapons/gold_cross.png` held at 0.26*1.25. **Addition**: in game she carries nothing (held prop hidden) but the cross identifies her; drop it by regenerating if unwanted. Untinted |
Weapon downscale = box filter then each pixel snapped back to a colour that exists in the source prop (no invented colours), then rotated nearest.
`stand_down_<type>.png` (optional, 2 frames, 2.2 fps) = the in-game idle-down pair with the same props, for when the parade halts.
Captain size: the x1.25 nearest upscale repeats every 4th pixel row/column (5 px per 4); this is the only non-1:1 pixel scaling in the pack.

## UI (hand-coded; palette from `room_bg.jpeg` stone/ink/gold frame + `panel.css` wine/crimson)
- `plaque_9slice.png` 48x48, insets 16/16/16/16. `plaque_zero.png` = same with ~50% value and ~65% desaturation.
- `panel_frame_9slice.png` 64x64, insets 24. `button_primary_9slice.png` / `button_secondary_9slice.png` 48x48, insets 16.
  Motif lifted from the castle: near-black ink outline (#181521), stone bevel (#858493/#7f7e8e/#61606e/#4c4855), gold corner studs echoing the painting-frame tips (#c1aa3e), crimson hairline (#742338) inside, wine fill (#1a0c1c / #130b1d).
- `digits_pixel.png` / `digits_pixel_blood.png`: 13 glyphs "0123456789,.x", cell 12x17 (5x7 glyph at 2x + ink outline + 1px drop). Pixo-drawn, no font licence involved.
- `fx_blood_burst_6f.png` 6x64x64: Romi's `environment/blood/splatter_1.png` (core, grows) + `spray.png` (6 radial streaks, rotated nearest), last two frames dissolved with a 4x4 ordered dither (binary alpha).
- `rank_medals_1_2_3.png` 3x32x32: pixel-drawn coins; ribbon in game crimson; numerals engraved 3x5 at 2x.

## Pixo-made vs AI-assisted
All Pixo-made (scripted pixel work). Zero AI-generated pixels.

## Pixelify Sans (title/body font for the end screen)
Steve signed off on Pixelify Sans (OFL) for title and labels. Bundled next to this file:

- `fonts/PixelifySans[wght].ttf` — variable font (weight axis 400–700), fetched 7.12.2026 from the official Google Fonts repo (unmodified).
  Source: https://github.com/google/fonts/raw/main/ofl/pixelifysans/PixelifySans%5Bwght%5D.ttf
  (path in repo: `ofl/pixelifysans/PixelifySans[wght].ttf`)
  Upstream project: https://github.com/eifetx/Pixelify-Sans
- `fonts/PixelifySans-OFL.txt` — the official SIL Open Font License 1.1 text, fetched from
  https://github.com/google/fonts/raw/main/ofl/pixelifysans/OFL.txt
  (same copy also lives at https://scripts.sil.org/OFL).

Copyright 2021 The Pixelify Sans Project Authors. Redistribute the font only with this OFL text (already included). Do not sell the font by itself. Digits in `digits_pixel*.png` remain Pixo's 5x7 bitmap and are not this font.
