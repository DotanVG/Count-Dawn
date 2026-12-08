# INTEGRATION (Mario): Count Dawn end-screen art

Drop: copy `drop/public/assets/ui/endscreen/` into the repo at `public/assets/ui/endscreen/` (PNGs + manifest.json + PROVENANCE.md). Based on staging d86768e. No pushes done by Pixo.
Layout/behaviour is Steve's (`/workspace/steve/count-dawn/end-screen-spec-v1.md`). These are the assets only; nothing here is placeholder except where noted below.

## Parade sprites (P0)
Keys (suggested; add to `TEXTURES` / `animKey`-style helpers):
| enemy (RunStats key) | file | frames | key |
|---|---|---|---|
| spike, pitchfork, torch, thrower (HunterKind) | `walk_down_<kind>.png` | 4 | `es-walk-<kind>` |
| priest, captain, garlicCaptain, crossCaptain (BossKind) | `walk_down_<kind>.png` | 4 | `es-walk-<kind>` |
```ts
this.load.spritesheet(`es-walk-${k}`, `assets/ui/endscreen/walk_down_${k}.png`, { frameWidth: 64, frameHeight: 64 });
this.anims.create({ key: `es-walk-${k}`, frames: this.anims.generateFrameNumbers(`es-walk-${k}`, { start: 0, end: 3 }), frameRate: 8, repeat: -1 });
// optional idle when it lands: es-stand-<k> = stand_down_<k>.png, 2 frames @2.2
sprite.setOrigin(0.5, 60 / 64);   // pivot = feet (x=32, y=60)
```
- Same frame size and the same feet line for all 8, so one lane code path. Hunters/farmer/priest are native size; the three captains are drawn at about 1.25x inside the cell (untinted). Spec says "Mario can tint": in-game `CAPTAIN_TINT = 0xff9a7a` (multiply, so it goes orange/muddy); do `sprite.setTint(CAPTAIN_TINT)` only if you want game parity.
- Display at an integer scale (`pixelArt: true` is on): 3x in the 1280-wide layout (about 150px tall hunters, 190px captains, 160-px lane fits), 2x for the 844x390 view (spec cap 40px sprite at 0.54 => 1x). No need for a scaled copy.
- Cadence: walk 8 fps (same 4 steps/s as the old 2-frame walk). Lane walk-in 700 ms = about 5-6 frames at 8 fps (loop it); stagger 120 ms per Steve.
- Zero-count lanes: alpha 0.35, stand frame, plaque_zero.
- Priest: frame 2 of `walk_down_priest.png` / `stand_down_priest.png` has the source raised stake pinned to frame 1's resting position (Steve, calmer step). The 4-frame walk is a 1px bob, not a stake-wave.
- Fallback: if a file fails to load, use the existing 2-frame walk (`animKey(char,'walk','down')`).

## 9-slice (Phaser NineSlice) and CSS
Insets are in manifest.json `slice`.
```ts
this.load.image('es-plaque', 'assets/ui/endscreen/plaque_9slice.png');
this.add.nineslice(x, y, 'es-plaque', undefined, 128, 60, 16, 16, 16, 16).setOrigin(0.5, 0);
// panel: width x height free, insets 24;  buttons: insets 16, height 34-48 looks right
```
Phaser NineSlice needs the corner insets <= half of the image: 16 of 48 is fine. For the DOM overlay (Save card, board) use `border-image: url(panel_frame_9slice.png) 24 fill / 24px / 0 stretch; image-rendering: pixelated;` (the `fill` keyword keeps the opaque centre). Buttons: same with `16 fill / 16px`. At 48px source height a button is 48px tall at 1x; for 34px-tall buttons use `border-width:12px` with slice 16 (still crisp, corners downscale by 0.75: if that is not pixel-clean at your scale, keep 48 tall which also meets the 44px tap target).
Plaque inner field: the recess is 30px tall at 60px plaque height (centre row y=30); digits_pixel at 2x = 24x34, fits with 14px top offset (see preview script for exact placement).

## Digits
`digits_pixel.png` (bone) / `digits_pixel_blood.png` (score). 13 frames of 12x17, order `0123456789,.x`. Draw as a sprite row (frame = `'0123456789,.x'.indexOf(ch)`), advance 10px per glyph at 1x (cells overlap their 1px outline), scale 2 for plaque counts, 5 for the score. Punch scale 1.0 to 1.3 to 1.0 from the sprite container, not by re-rendering.

## FX and medals (P2)
`fx_blood_burst_6f.png` 6x64x64, play once at ~14 fps on the score landing, scale 3-4, centred on the score. `rank_medals_1_2_3.png` 3x32x32 (frame 0=gold,1=silver,2=bronze) for leaderboard ranks 1-3; rows 4+ use `#n` text.

## Not delivered / placeholder
- No leaderboard row backgrounds as images: the mock uses flat code fills (normal `#1a0c1c` + 1px `#522135`; player's row `#4a0f1f` + 1px `#ab3453`). Easy in CSS; say if you want a sprite.
- No title banner image; title is text (mock uses Pixelify Sans Bold, OFL, as a stand-in, pending Steve's font decision).
- Mock positions in `preview/` are my guesses, not Steve's final layout.
