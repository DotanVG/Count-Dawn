# Count and bat animation sheets — DOT-188

2026-12-08. Original character drawings by **Romi**, supplied by Dotan for this
Count-Dawn production task. These assets extend her character; they are not a
replacement design. No AI images, downloaded art, external effects pack, paid
tool, network art API, or third-party sprite source was used.

## Source inventory

Original JPEGs in this repository, at base commit
`284fe0aa6dac90f3bda5f74a9f463a78857b7e40`:

- `public/assets/RAW/count/count-dawn-{down-1,up-1,side-1}.jpeg`
- `public/assets/RAW/count/count-dawn-move-{1..6}.jpeg`
- `public/assets/RAW/count/count-dawn-attack-{1..3}.jpeg`
- `public/assets/RAW/count/bite-lunge.jpeg`, `bite-{1..4}.jpeg`
- `public/assets/RAW/count/look-up-alt.jpeg`
- `public/assets/RAW/count/count-dawn-death-animation/fall-down-{1,2}.jpeg`,
  `fall-down-3-laying-dead.jpeg`
- The same death folder: `dead-burning-{1,2}-alternating.jpeg`,
  `dead-ashes-{1,2}-post-burn-alternating.jpeg`
- `public/assets/RAW/bat/bat{1,2}.jpeg`

The task bundle supplied 27 recovered RGBA native drawings plus its 20-colour
palette. Their unchanged copies are retained in `tools/count_anim_sources/` so
the committed generator works without the external bundle. The native PNGs are
ground truth: 3×3 source blocks become one art pixel, and up-1 uses 9×9 blocks.
The recovery has some 79px edges; the generator places those without stretching.
Source SHA-256 values are recorded beside the inputs in `inventory.json`.

Authorship and the project's existing terms remain in effect; this document
records attribution and the task owner's authorization to derive these assets,
and does not assert a new independent license grant for Romi's art.

## Derivation and toolchain

`python tools/build_count_anim.py` uses only local Python, Pillow and numpy.
No packages were added to the game. Pixel operations are palette snapping,
integer part offsets, isolated arm/foot/head swaps, native-resolution nearest
turns of falling heads, and small hand-authored limb, jaw, cloth, smoke and ash
clusters. Only nearest-neighbour resampling is used, including enlarged previews.
All PNG sprite pixels have alpha 0 or 255. Hidden RGB is zeroed.

Every sheet is one horizontal strip of 96×96 cells. The manifest records exact
counts, rates, loops, direction, priority, pivot and per-sheet derivation.
There are 108 P0 and 24 P1 frames across 24 sheets. All use the supplied 20-colour
palette; **zero additional colours** were introduced.

- Idle: native directional poses with chest expansion, cape sway and wrist settle.
- Side run: all six move keys plus two new passing poses.
- Front/back run: eight new articulated foot/knee/ankle contact, pass and recovery
  poses with opposing hand swing; original directional heads remain throughout.
- Bite: original side jaw poses; front jaw/fang edits and back neck thrust.
  Strike remains zero-based frame 2–3; six frames at 15fps = 400ms.
- Roar/cast: original front attack keys; isolated sleeves/fists recomposed around
  the side/back original heads, with held pose and cloth recovery. Six at 15fps.
- Hurt: three upper-body recoil/compression/recovery poses per direction.
- Death: original fall bodies plus directional heads. Two new recoil/settle poses
  extend the three native falls. Knees fold under the cape to fit the native
  prone body and fixed foot root in one 96px cell without shrinking the art.
- Sunburn: recoil, fall, ignition, low flame, high flame, char, cloth collapse,
  final ash mound. Smoke clusters come from Romi's ash drawings; the mound is a
  small palette-only edit. No repeated burn/ash ping-pong.
- Bat: native bat1/bat2 plus new downstroke/upstroke wing-column offsets; the body
  is registered separately from the changing wing bounding box.
- Transform: original side pose, cape wrap, opaque stepped smoke/cape, native bat.
  Reverse transition reuses the exact reversed cells, four at 24fps = 166.667ms.

Dark ground/shadow debris below the coloured shoes was discarded. Sole outlines
were retained. Small isolated boot fragments from knee recomposition were removed.
Outside contours are closed in the palette's darkest outline colour; original
internal facial and cloth pixels are retained except documented pose edits.
The original top-left highlights are preserved; new clusters use the same roles.

Left is `flipX` of right, including the transform. No identity detail requires
another drawn left sheet. Mirroring also mirrors the original directional light.

## Pivots and integration boundary

- Count: cell-space foot root **(48,88)**, normalized origin `(0.5, 11/12)`.
  All non-transform Count frames have their lowest opaque ground pixel on row 88.
  The run may lift one foot; the other keeps ground contact. Fallen knees are
  recomposed around the same support root. In the final ash cells, row 88 is the
  ash ground line; literal shoes have been consumed.
- Bat/transform: cell-space torso reference **(48,54)**, normalized origin
  `(0.5,0.5625)`. This is the right-idle native garment reference `(38,44)` after
  registration. Bat body references are `(50,35)` in bat1 and `(50,34)` in bat2.
  Geometry is registered on this reference, never on the moving wing bbox.
- When switching from a Count foot-origin sprite to torso-origin bat/transform,
  map the world anchor by **(0,-34)** at scale 1. The canvas itself stays aligned.
  Changing origin without mapping the anchor would create an integration jump.
- The first/last Count cells match right idle frame zero exactly; the bat
  endpoints match bat frame zero exactly. `overview.gif` shows the canvas-aligned
  sequence in place at half speed, with root/torso guides.

Mario owns runtime loading, origin/physics mapping, scale removal and flipX.
This delivery makes no changes under `src/`, and does not replace the existing
`characters/vampire/` or `characters/bat/` textures.

## Reuse decision

Reviewed this repository's existing `tools/build_count_sheets.py`,
`tools/build_bat_sheet.py`, `PROVENANCE.md`, animation registration and asset keys.
The old pipeline's filtered 64px conversion cannot preserve the supplied native
grid or express real front/back runs. Its existing source attribution and state
timings informed the new task-specific generator; no old implementation was
copied. Installed Phaser's README and native sheet/flip facilities need no new
game dependency. Local BeatEmPie-Phaser package/tools inventory and the personal
Count-Dawn checkout's sprite-builder inventory were also inspected: no suitable
native animation-authoring shared package was present. Local Orbital-Breach and
`game-kit/packages/INDEX.md` were absent at the standard sibling path.

Decision: use already-installed Pillow/numpy and these explicitly authorized art
inputs. No sibling source/config/security logic, dependency source, workflow, or
modified vendor package was copied. This is a familiar local pixel-editing task;
no unfamiliar feature or external sprite-authoring framework was introduced.
No shared config changed, so the advisory shared-config drift check is not
applicable. No PR or publication was created at the user's explicit instruction.

## Review evidence

Three headless build/review passes, with native-scale and nearest 4× contact
views on grey and the actual castle floor, plus GIF frame/timing inspection.
The generator's `--check` validates dimensions, palette, alpha, unique/nonblank
cells, no frame-border clipping, closed dark perimeters and row-88 contact.
The external task report lists weaker poses and pending runtime checks. Full
phone/gameplay acceptance belongs to Mario/Sherlock after integration.

Preview art and check results stay outside the repository at
`B:/count-dawn-anim/DOT-188/out/preview/`. Regenerate them with:

```powershell
python tools/build_count_anim.py --preview B:/count-dawn-anim/DOT-188/out/preview
python tools/build_count_anim.py --check
```

## Stage 3 runtime integration (Mario, 2026-12-08)

The manifest now drives Phaser loading and animation registration. Count/bat
textures alone use NEAREST; global pixelArt is disabled so text and painted
backgrounds use their normal filtering. Gameplay drawings use scale 1, foot
origin (0.5,11/12), torso origin (0.5,0.5625), and the -34px pivot conversion.
Cinematic perspective still uses the existing flight scale choreography.
The drawing is separate from the physics carrier: the legacy normal AND bat
world-space circles and their offsets are retained. Attack scale-pop and dash
stretch/lean are disabled on this native drawing, without changing combat clocks.
Two authored 166.7ms transforms are played faster inside the existing 175ms dash
(one third in, one third fly, one third out). Coffin transforms use 166.7ms each.

Reuse review: inspected installed Phaser 4.2.1's README and native sprite,
texture-filter and animation APIs (MIT), this repository's PROVENANCE.md, and
the local BeatEmPie-Phaser and Count-Dawn package/animation inventories under
`B:/Code/Github Clones/DotanVG/`. Orbital-Breach and game-kit/packages/INDEX.md
are absent there. Native Phaser facilities suffice for this familiar integration;
no unfamiliar framework, new dependency, copied sibling source/configuration,
or shared-package proposal is needed. QA reuses host-installed Playwright,
headless Chromium and FFmpeg. No shared configuration inventory entry changed.
Legacy Count/bat PNGs remain as historical assets but are no longer loaded;
the separately attributed CraftPix spell-effects sheet remains in use.

QA media and the stage-3 report live outside the repository in
`C:/Users/dotan/terminals/local-agents/mario-dot188-int/` (media in `qa/`).
Playwright injects its inspection hook into local responses; no production
debug UI or global is introduced.
