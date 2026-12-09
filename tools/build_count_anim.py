"""DOT-188: deterministic native-grid extension of Romi's Count and bat.

Python 3.13 + Pillow + numpy. No GUI, network, random source, font dependency,
runtime edits, filtered resampling, or image generation. Source PNGs are the
supplied recovered natives, not the previous blurred game textures.

    python tools/build_count_anim.py
    python tools/build_count_anim.py --preview B:/count-dawn-anim/DOT-188/out/preview
    python tools/build_count_anim.py --check

All pose geometry is integer art pixels. Cropped part placement, scanline/column
offsets and nearest-neighbour quarter/partial turns preserve the native grid.
RGBA output is always palette-snapped, with binary alpha and zeroed hidden RGB.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
CELL = 96
FEET = (48, 88)
TORSO = (48, 54)
NN = Image.Resampling.NEAREST
SOURCES = ROOT / "tools/count_anim_sources"
SHEETS = ROOT / "public/assets/characters/count/sheets"
PALETTE = [tuple(bytes.fromhex(s[1:])) for s in
           (SOURCES / "palette20.txt").read_text().splitlines() if s.strip()]
PAL = np.asarray(PALETTE, dtype=np.int32)
INK = PALETTE[17] + (255,)
GREEN = PALETTE[2] + (255,)
DARK_GREEN = PALETTE[12] + (255,)
PURPLE = PALETTE[11] + (255,)
DEEP_PURPLE = PALETTE[18] + (255,)
SKIN = PALETTE[1] + (255,)
SHADE = PALETTE[19] + (255,)
WHITE = PALETTE[13] + (255,)


def empty(size=(CELL, CELL)):
    return Image.new("RGBA", size)


def over(dst, src, xy=(0, 0)):
    dst.alpha_composite(src, (int(xy[0]), int(xy[1])))
    return dst


def shift(im, dx=0, dy=0):
    return over(empty(im.size), im, (dx, dy))


def snap(im, outline=False):
    a = np.array(im.convert("RGBA"))
    visible = a[:, :, 3] >= 128
    colors = a[:, :, :3].astype(np.int32)
    a[:, :, :3] = PAL[((colors[:, :, None, :] - PAL) ** 2).sum(-1).argmin(-1)]
    a[:, :, 3] = visible.astype(np.uint8) * 255
    if outline:
        # Close only the outside, retaining internal line work and face pixels.
        p = np.pad(visible, 1)
        edge = visible & ~(p[:-2, 1:-1] & p[2:, 1:-1] &
                           p[1:-1, :-2] & p[1:-1, 2:])
        a[edge, :3] = PAL[17]
    a[~visible] = 0
    return Image.fromarray(a)


def native(name):
    return snap(Image.open(SOURCES / (name + ".png")))


def poly_layer(im, points):
    mask = Image.new("L", im.size)
    ImageDraw.Draw(mask).polygon(points, fill=255)
    a = np.array(im)
    a[np.array(mask) == 0] = 0
    return Image.fromarray(a)


def without(im, layer):
    a = np.array(im)
    a[np.array(layer)[:, :, 3] > 0] = 0
    return Image.fromarray(a)


def clean_fragments(im, minimum=10, protect_smoke=False):
    """Remove isolated boot/ground debris, retaining deliberate flame/smoke.

    Eight-connected analysis also retains one-pixel diagonal finger/ear joins.
    This is local silhouette cleanup, not a blur or morphological expansion.
    """
    a = np.array(im)
    mask = a[:, :, 3] > 0
    seen = np.zeros(mask.shape, dtype=bool)
    h, w = mask.shape
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]:
            continue
        stack, component = [(int(x), int(y))], []
        seen[y, x] = True
        while stack:
            cx, cy = stack.pop()
            component.append((cx, cy))
            for oy in (-1, 0, 1):
                for ox in (-1, 0, 1):
                    nx, ny = cx + ox, cy + oy
                    if 0 <= nx < w and 0 <= ny < h and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((nx, ny))
        if len(component) >= minimum:
            continue
        protected = any(tuple(a[cy, cx, :3]) in (PALETTE[3], PALETTE[16]) or
                        (protect_smoke and cy < 27) for cx, cy in component)
        if not protected:
            for cx, cy in component:
                a[cy, cx] = 0
    return Image.fromarray(a)


def part(im, box):
    out = empty(im.size)
    over(out, im.crop(box), box[:2])
    return out


def warp_rows(im, displacement):
    out = empty(im.size)
    for y in range(im.height):
        dx, dy = displacement(y)
        # Inverse row lookup fills every destination row. Forward scattering
        # would leave a transparent seam at a change in vertical displacement.
        source_y = y - dy
        if 0 <= source_y < im.height:
            over(out, im.crop((0, source_y, im.width, source_y + 1)), (dx, y))
    return out


def warp_columns(im, displacement):
    out = empty(im.size)
    for x in range(im.width):
        dx, dy = displacement(x)
        over(out, im.crop((x, 0, x + 1, im.height)), (x + dx, dy))
    return out


def shoe_mask(im):
    a = np.array(im)
    colors = a[:, :, :3]
    yy = np.indices(a.shape[:2])[0]
    m = np.zeros(a.shape[:2], dtype=bool)
    for i in (5, 9, 15, 10):
        m |= np.all(colors == PAL[i], axis=2)
    return m & (a[:, :, 3] > 0) & (yy > im.height * .60)


def anchored(name):
    """Register source on shoe span, trim JPEG/shadow debris below sole.

    Standing/side drawings retain every body pixel. The darkest line immediately
    below the shoe colour is the sole; extra black ground marks are discarded.
    """
    im = native(name)
    ys, xs = np.nonzero(shoe_mask(im))
    sole = min(im.height - 1, int(ys.max()) + 1)
    cx = int((int(xs.min()) + int(xs.max()) + 1) // 2)
    im = im.crop((0, 0, im.width, sole + 1))
    return over(empty(), im, (48 - cx, 88 - sole))


BASE_NAMES = {"down": "count-dawn-down-1", "up": "count-dawn-up-1",
              "right": "count-dawn-side-1"}


def base(direction):
    return anchored(BASE_NAMES[direction])


def breathe(direction, phase):
    im = base(direction)
    # Feet/head stay in place. Inhalation widens the chest by a native column;
    # cape hem follows a different phase, rather than translating the sprite.
    swell = (0, 1, 1, 0)[phase]
    sway = (0, -1, 1, 2)[phase]
    cape_side = 1 if direction == "up" else -1
    im = warp_rows(im, lambda y: (
        cape_side * sway if 65 <= y <= 79 else
        swell if 51 <= y <= 63 else 0, 0))
    if phase in (1, 2):
        # A short top-left fold highlight changes with chest volume.
        d = ImageDraw.Draw(im)
        x = 43 if direction != "up" else 47
        d.line((x, 57, x + 1, 60 + phase), fill=GREEN, width=1)
    if phase == 3:
        # Wrist/cape settles independently of the breath.
        box = {"down": (29, 52, 41, 63), "up": (65, 51, 78, 62),
               "right": (24, 48, 37, 59)}[direction]
        hand = part(im, box)
        im = without(im, hand)
        over(im, shift(hand, 0, 1))
    return snap(im, True)


def draw_leg(im, root, knee, ankle, shoe, rear=False, facing="down"):
    d = ImageDraw.Draw(im)
    # Two articulated segments; outline first, inner trouser cluster second.
    d.line([root, knee, ankle], fill=INK, width=7 if not rear else 6)
    d.line([(root[0] - 1, root[1]), (knee[0] - 1, knee[1]),
            (ankle[0] - 1, ankle[1])], fill=DARK_GREEN, width=3)
    # Native shoe cutout, never resized. The ankle is 3px above the sole.
    over(im, shoe, (ankle[0] - shoe.width // 2, ankle[1] + 3 - shoe.height + 1))


def shoes(direction):
    # Count's original red/gold shoes, with their original dark soles.
    if direction == "up":
        im = native("count-dawn-up-1")
        return im.crop((30, 71, 45, 75)), im.crop((50, 68, 61, 76))
    im = native("count-dawn-down-1")
    return im.crop((14, 70, 27, 75)), im.crop((43, 70, 58, 75))


def frontal_run(direction, phase):
    im = base(direction)
    # Head and direction remain the native front/back view for all eight poses.
    # Remove old legs and raise the cape hem to expose the new alternating stride.
    a = np.array(im)
    yy = np.indices(a.shape[:2])[0]
    robe = (np.all(a[:, :, :3] == PAL[2], axis=-1) |
            np.all(a[:, :, :3] == PAL[12], axis=-1)) & (a[:, :, 3] > 0)
    p = np.pad(robe, 1)
    near_robe = np.zeros_like(robe)
    for oy in range(3):
        for ox in range(3):
            near_robe |= p[oy:oy+96, ox:ox+96]
    a[(yy >= 75) & ~near_robe] = 0
    a[yy >= 83] = 0
    body = Image.fromarray(a)
    sway = (-1, 0, 1, 2, 1, 0, -1, -2)[phase]
    body = warp_rows(body, lambda y: (round(sway * max(0, y - 53) / 25),
                                            -1 if 68 <= y < 78 else 0))
    # Advance/recover/contact/pass: same foot travels a real 8-pose cycle.
    travel = (-4, -2, 1, 3, 4, 2, -1, -3)
    lift = (0, 1, 4, 6, 6, 4, 1, 0)
    left_dx, right_dx = travel[phase], travel[(phase + 4) % 8]
    left_y, right_y = 88 - lift[phase], 88 - lift[(phase + 4) % 8]
    # At least one contact on row 88; passing foot lifts while planted foot rolls.
    if min(left_y, right_y) > 82 or max(left_y, right_y) < 88:
        if phase < 4:
            left_y = 88
        else:
            right_y = 88
    lx, rx = 39 + left_dx, 57 + right_dx
    # Foot span stays centred on x=48, independent of which leg is airborne.
    shoe_l, shoe_r = shoes(direction)
    extent_l = lx - shoe_l.width // 2
    extent_r = rx - shoe_r.width // 2 + shoe_r.width - 1
    correction = 48 - (extent_l + extent_r + 1) // 2
    lx += correction
    rx += correction
    out = empty()
    draw_leg(out, (44, 72), (lx + 2, 79 - lift[phase] // 2),
             (lx, left_y - 3), shoe_l, left_y < right_y, direction)
    draw_leg(out, (53, 72), (rx - 2, 79 - lift[(phase + 4) % 8] // 2),
             (rx, right_y - 3), shoe_r, right_y < left_y, direction)
    over(out, body)
    # Extract the native exposed arm and swing it about its shoulder.
    box = (25, 53, 42, 65) if direction == "down" else (65, 51, 81, 65)
    arm = part(body, box)
    out = without(out, arm)
    swing = (-2, -3, -1, 1, 3, 2, 0, -1)[phase]
    d = ImageDraw.Draw(out)
    root = (38, 51) if direction == "down" else (65, 51)
    wrist = (36 + swing // 2, 58 + swing) if direction == "down" else (72 + swing // 2, 57 + swing)
    d.line([root, wrist], fill=INK, width=7)
    d.line([root, wrist], fill=PURPLE, width=4)
    over(out, shift(arm, swing // 2, swing))
    # Small opposing fist, drawn from the native hand's skin/outline clusters.
    d = ImageDraw.Draw(out)
    hx = 66 if direction == "down" else 29
    hy = 60 - swing
    d.polygon([(hx - 2, hy - 2), (hx + 2, hy - 3), (hx + 4, hy),
               (hx + 2, hy + 4), (hx - 2, hy + 3)], fill=INK)
    d.rectangle((hx - 1, hy - 1, hx + 1, hy + 2), fill=SHADE)
    d.point((hx - 1, hy - 1), fill=SKIN)
    if direction == "up" and phase in (2, 3, 6, 7):
        # Alternate native back-neck/shoulder detail, not a mirrored front pose.
        alt = anchored("look-up-alt")
        patch = part(alt, (38, 43, 58, 48))
        over(out, patch)
    return snap(out, True)


def side_run():
    src = [anchored(f"count-dawn-move-{i}") for i in range(1, 7)]
    # Two authored passing poses: planted shoe is pinned while knee, arm and hem
    # move between the neighbouring native keys. No duplicate padding frames.
    def passing(im, sign):
        out = warp_rows(im, lambda y: (
            sign if 59 <= y < 76 else 0, -1 if 51 <= y < 70 else 0))
        arm = part(out, (24, 43, 38, 58))
        out = without(out, arm)
        over(out, shift(arm, sign, -1))
        return out
    return [snap(im, True) for im in
            [src[0], passing(src[0], 1), src[1], src[2],
             src[3], passing(src[3], -1), src[4], src[5]]]


def upper_pose(direction, dx=0, dy=0, hem=0):
    im = base(direction)
    lower = part(im, (0, 73, 96, 96))
    upper = part(im, (0, 0, 96, 75))
    upper = warp_rows(upper, lambda y: (
        round(dx * min(1, max(0, 76 - y) / 32)) +
        (hem if 64 < y < 76 else 0), dy if y < 65 else 0))
    out = over(empty(), lower)
    over(out, upper)
    return out


def frontal_bite(direction, phase):
    # Anticipate / draw back / STRIKE / STRIKE / recover / settle.
    # No translation of the shoes; the upper body lunges toward the viewed axis.
    lean = (0, -1, 2, 3, 1, 0)[phase]
    dip = (0, -2, 3, 4, 1, 0)[phase]
    im = upper_pose(direction, lean, dip, (0, 1, -2, -1, 1, -1)[phase])
    d = ImageDraw.Draw(im)
    if direction == "down":
        # Native front face stays intact except the small mouth cluster.
        # Mouth coordinates derive from the registered down-1 chin.
        if phase in (1, 2, 3, 4):
            x, y = 57 + lean, 43 + dip
            width = (0, 5, 8, 9, 5, 0)[phase]
            d.polygon([(x - width // 2, y - 1), (x + width // 2, y - 1),
                       (x + width // 2 - 1, y + 5), (x - width // 2 + 1, y + 5)],
                      fill=INK)
            d.line((x - 2, y, x - 2, y + (3 if phase in (2, 3) else 1)), fill=WHITE)
            d.line((x + 2, y, x + 2, y + (3 if phase in (2, 3) else 1)), fill=WHITE)
            d.point((x, y + 4), fill=SHADE)
        # Hands reach toward prey on strike, then pull back.
        if phase in (2, 3):
            for hx in (36, 69):
                d.polygon([(hx - 3, 62), (hx + 2, 61), (hx + 3, 66),
                           (hx + 1, 69), (hx - 3, 67)], fill=INK)
                d.rectangle((hx - 1, 63, hx + 1, 66), fill=SKIN)
    else:
        # Back-facing bite is an observable neck/head thrust with tucked elbows;
        # never paste a visible front face on the back of his head.
        if phase in (2, 3):
            d.line((44 + lean, 46 + dip, 54 + lean, 46 + dip), fill=SHADE)
            d.line((43 + lean, 48 + dip, 55 + lean, 48 + dip), fill=INK)
            d.line((62, 60, 66, 56 + phase), fill=PURPLE, width=3)
    return snap(im, True)


def side_bite():
    poses = [base("right"), anchored("bite-lunge"), anchored("bite-1"),
             anchored("bite-2"), anchored("bite-3"), anchored("bite-4")]
    # Preserve original faces, jaw and fangs. Source bite-1/2 are frames 2/3.
    return [snap(p, True) for p in poses]


def cast(direction, phase):
    if direction == "down":
        keys = [anchored(f"count-dawn-attack-{i}") for i in (1, 2, 3)]
        # Open, lift, full roar, held roar with cape follow-through, lower, settle.
        poses = [keys[0], keys[1], keys[2],
                 warp_rows(keys[2], lambda y: (1 if 60 < y < 78 else 0, 0)),
                 warp_rows(keys[1], lambda y: (-1 if 60 < y < 78 else 0, 0)),
                 upper_pose("down", 0, 1, 1)]
        return snap(poses[phase], True)
    im = upper_pose(direction, 0, (0, -1, -2, -2, -1, 0)[phase],
                    (0, 1, 2, 1, -1, -1)[phase])
    # Reuse Romi's actual raised arm pixels from front attack-1/2/3; back view
    # shows the sleeve backs, with no eyes/mouth transplanted onto the head.
    original_head = part(im, (20, 0, 72, 46))
    key = native(f"count-dawn-attack-{(1, 2, 3, 3, 2, 1)[phase]}")
    raised = phase in (2, 3)
    left = poly_layer(key, [(7, 5), (17, 5), (37, 32), (31, 39), (7, 22)]) if raised else \
        poly_layer(key, [(8, 25), (24, 27), (36, 35), (31, 44), (8, 44)])
    right = poly_layer(key, [(54, 32), (64, 6), (78, 5), (79, 25), (61, 40)]) if raised else \
        poly_layer(key, [(53, 26), (79, 25), (79, 43), (60, 44), (53, 37)])
    # Remove native idle forearm before attaching the raised limbs.
    box = (62, 47, 82, 64) if direction == "up" else (21, 44, 42, 63)
    im = without(im, part(im, box))
    if direction == "up":
        # Join transplanted sleeves to shoulder, behind the original nape.
        d = ImageDraw.Draw(im)
        d.line([(41, 49), (34, 47)], fill=INK, width=8)
        d.line([(41, 49), (34, 47)], fill=PURPLE, width=5)
        d.line([(55, 48), (64, 47)], fill=INK, width=8)
        d.line([(55, 48), (64, 47)], fill=PURPLE, width=5)
        over(im, left, (5, 13))
        over(im, right, (5, 13))
        d = ImageDraw.Draw(im)
        d.line((43, 46, 54, 46), fill=INK, width=2)
    else:
        # Side: far arm behind shoulder, near arm reaches forward and upward.
        d = ImageDraw.Draw(im)
        d.line([(40, 49), (32, 48)], fill=INK, width=8)
        d.line([(40, 49), (32, 48)], fill=PURPLE, width=5)
        d.line([(48, 49), (61, 48)], fill=INK, width=8)
        d.line([(48, 49), (61, 48)], fill=PURPLE, width=5)
        over(im, left, (0, 13))
        over(im, right, (1, 13 + (1 if phase == 3 else 0)))
        if phase in (2, 3):
            d = ImageDraw.Draw(im)
            d.polygon([(59, 34), (66, 35), (64, 43), (59, 42)], fill=INK)
            d.line((61, 35, 61, 38), fill=WHITE)
    # The native directional head occludes arms passing behind the neck.
    # Composite alpha only, preserving the new raised hands outside its shape.
    over(im, original_head)
    return snap(im, True)


def hurt(direction, phase):
    im = upper_pose(direction, (-3, -5, -1)[phase], (0, 2, 1)[phase],
                    (1, 3, 1)[phase])
    if direction != "up":
        # A squint is a palette-only edit, with no new facial proportions.
        d = ImageDraw.Draw(im)
        if direction == "down":
            d.line((48 + (-3, -5, -1)[phase], 34 + (0, 2, 1)[phase],
                    52 + (-3, -5, -1)[phase], 35 + (0, 2, 1)[phase]), fill=INK)
        else:
            d.line((59 + (-3, -5, -1)[phase], 30 + (0, 2, 1)[phase],
                    63 + (-3, -5, -1)[phase], 31 + (0, 2, 1)[phase]), fill=INK)
    return snap(im, True)


def corpse(direction, key, intermediate=0):
    """Native fall torso + direction-specific head + folded knees at fixed root.

    A straight 77px prone body registered at its far-right shoes would extend
    outside a 96px cell. Fold the knees under the native cape instead; no shrink
    or camera/pivot compensation. This is an intentional authored pose edit.
    """
    im = native(key)
    lying = "laying" in key or "burn" in key or "ashes" in key
    # Remove the far-right native boots; they are recomposed below the cape.
    a = np.array(im)
    yy, xx = np.indices(a.shape[:2])
    boot = (xx >= (65 if lying else 64)) & (yy >= (35 if lying else 46))
    # Keep a one-pixel contour around the robe; clear floating fragments left
    # by the original far-right legs and ground marks along with the boots.
    robe = (np.all(a[:, :, :3] == PAL[2], axis=-1) |
            np.all(a[:, :, :3] == PAL[12], axis=-1)) & (a[:, :, 3] > 0)
    padded = np.pad(robe, 1)
    near_robe = np.zeros_like(robe)
    for oy in range(3):
        for ox in range(3):
            near_robe |= padded[oy:oy+im.height, ox:ox+im.width]
    # Do not erase native flames above the cape.
    fire = np.all(a[:, :, :3] == PAL[3], axis=-1) | np.all(a[:, :, :3] == PAL[16], axis=-1)
    a[boot & ~near_robe & ~fire] = 0
    im = Image.fromarray(a)
    if direction != "right":
        # Cut the native side face; transplant front or back from the corresponding
        # original. Rotation is nearest-neighbour at native resolution, binary alpha.
        head = native(BASE_NAMES[direction])
        if direction == "down":
            # Closed eyelids for a defeated front-facing Count; keep the same
            # native brows, face, ears and mouth before turning the head.
            d = ImageDraw.Draw(head)
            d.line((38, 20, 41, 21), fill=INK, width=2)
            d.line((48, 20, 51, 21), fill=INK, width=2)
        box = (27, 3, 62, 32) if direction == "down" else (20, 3, 54, 30)
        head = head.crop(box).rotate(90 if lying else 56 + intermediate,
                                    resample=NN, expand=True)
        head = head.crop(head.getbbox())
        a = np.array(im)
        # Entire original tilted head, including chin, is removed.
        a[(xx < 33) & (yy < 62)] = 0
        im = Image.fromarray(a)
        d = ImageDraw.Draw(im)
        d.line((28, 44, 39, 44), fill=INK, width=12)
        d.line((28, 44, 39, 44), fill=DEEP_PURPLE, width=8)
        over(im, head, (max(0, 37-head.width), 44-head.height//2))
    if intermediate:
        im = warp_rows(im, lambda y: (1 if y < 49 else 0, 1 if y < 49 else 0))
    out = empty()
    d = ImageDraw.Draw(out)
    d.line([(63, 67), (72, 78), (51, 83)], fill=INK, width=9)
    d.line([(62, 67), (70, 77), (50, 82)], fill=DARK_GREEN, width=5)
    d.line([(57, 67), (64, 76), (43, 82)], fill=INK, width=7)
    # Keep the whole native silhouette in-cell; body settles toward the floor.
    im = clean_fragments(im, protect_smoke="ashes" in key)
    resting_y = min(20, 89-im.getbbox()[3]) if lying else 6
    over(out, im, (9, resting_y))
    sl, sr = shoes("down" if direction == "right" else direction)
    # Soles at y=88; overall foot support is centred at x=48.
    over(out, sl, (34, 89 - sl.height))
    over(out, sr, (48, 89 - sr.height))
    # A little top-left cloth fold joins the bent knee to the native robe.
    d = ImageDraw.Draw(out)
    d.line((58, 75, 67, 78), fill=GREEN, width=2)
    return snap(clean_fragments(out, protect_smoke="ashes" in key), True)


def death(direction):
    return [hurt(direction, 0), corpse(direction, "fall-down-1"),
            corpse(direction, "fall-down-1", 9), corpse(direction, "fall-down-2"),
            corpse(direction, "fall-down-3-laying-dead")]


def bats():
    poses = []
    for phase in range(4):
        name = "bat1" if phase < 2 else "bat2"
        im = native(name)
        # Pin body centre, not the animated wing bbox. The eye/body on bat2 is
        # one native pixel higher. Base wing span is kept at its native 56px.
        src = over(empty(), im, (-2, 19 if name == "bat1" else 20))
        body = poly_layer(src, [(40, 42), (55, 42), (57, 57), (52, 66),
                                (45, 69), (36, 67), (40, 59)])
        wing = without(src, body)
        amplitude = (0, 10, 0, -8)[phase]
        wing = warp_columns(wing, lambda x: (0, round(amplitude *
                            (max(0, 40 - x) / 27 if x < 42 else max(0, x - 54) / 15))))
        over(wing, body)
        poses.append(snap(wing, True))
    return poses


def transforms(bat):
    start = snap(base("right"), True)
    # Whole cape folds inward around the fixed torso; smoke uses Romi's palette,
    # opaque stepped clusters with dark closed edges, not translucent particles.
    wrap = upper_pose("right", -1, 1, 2)
    d = ImageDraw.Draw(wrap)
    d.polygon([(42, 41), (55, 40), (66, 51), (62, 71), (52, 78),
               (37, 72), (30, 58)], fill=INK)
    d.polygon([(41, 44), (52, 43), (62, 52), (59, 66), (51, 74),
               (38, 68), (34, 57)], fill=DARK_GREEN)
    d.line([(38, 48), (47, 56), (56, 58), (59, 65)], fill=PURPLE, width=3)
    # Pinching cape silhouette and two bat ears around the same torso centre.
    smoke = empty()
    d = ImageDraw.Draw(smoke)
    clusters = [(33, 43, 8), (47, 36, 7), (60, 46, 9), (56, 60, 9),
                (41, 67, 8), (29, 56, 6)]
    for x, y, r in clusters:
        d.polygon([(x-r, y-2), (x-r+2, y-r+2), (x+1, y-r),
                   (x+r, y-2), (x+r-2, y+r-2), (x-1, y+r)], fill=INK)
        d.polygon([(x-r+2, y-1), (x-r+4, y-r+3), (x, y-r+2),
                   (x+r-2, y-1), (x+r-3, y+r-4), (x-1, y+r-2)], fill=DEEP_PURPLE)
    over(smoke, poly_layer(bat, [(35, 40), (56, 40), (58, 61), (39, 66)]))
    result = [start, snap(wrap, True), snap(smoke, True), bat.copy()]
    return result, list(reversed([p.copy() for p in result]))


def ash_pile(direction, final=False):
    im = empty()
    d = ImageDraw.Draw(im)
    d.polygon([(30, 87), (34, 83), (41, 84), (45, 81), (51, 83),
               (58, 83), (65, 87), (62, 88), (33, 88)], fill=INK)
    d.line([(34, 86), (41, 85), (45, 83), (50, 85), (58, 85), (61, 87)],
           fill=PALETTE[7] + (255,))
    d.line((39, 86, 53, 86), fill=PALETTE[14] + (255,))
    # Lift actual ash/smoke clusters from Romi's original, rather than noise.
    src = native("dead-ashes-2-post-burn-alternating" if final else
                 "dead-ashes-1-post-burn-alternating")
    a = np.array(src)
    yy, xx = np.indices(a.shape[:2])
    a[(yy > 26) | (xx < 24) | (xx > 67)] = 0
    over(im, Image.fromarray(a), (0 if direction == "right" else 2, 37 if final else 42))
    if not final:
        # Last recognisable cloth fragment collapses before the final ash mound.
        remnant = corpse(direction, "fall-down-3-laying-dead")
        over(im, part(remnant, (26, 74, 65, 84)))
    return snap(im, True)


def sunburn(direction):
    burn1 = corpse(direction, "dead-burning-1-alternating")
    burn2 = corpse(direction, "dead-burning-2-alternating")
    # Distinct ignition: reveal lower flame tongues before the high flame crown.
    ignite = corpse(direction, "fall-down-3-laying-dead")
    fire = np.array(burn1)
    keep = np.all(fire[:, :, :3] == PAL[3], axis=-1) | np.all(fire[:, :, :3] == PAL[16], axis=-1)
    yy = np.indices(keep.shape)[0]
    fire[~keep | (yy < 59)] = 0
    over(ignite, Image.fromarray(fire))
    return [hurt(direction, 1), corpse(direction, "fall-down-1"),
            snap(ignite, True), burn1, burn2,
            corpse(direction, "dead-ashes-1-post-burn-alternating"),
            ash_pile(direction), ash_pile(direction, True)]


def build():
    entries, frames = [], {}

    def add(kind, anim, direction, seq, fps, loop, provenance, priority="P0"):
        filename = ("bat_fly.png" if kind == "bat" else
                    f"count_{anim}.png" if anim.startswith("transform_") else
                    f"count_{anim}_{direction}.png")
        seq = [snap(p, True) for p in seq]
        strip = empty((96 * len(seq), 96))
        for i, p in enumerate(seq):
            over(strip, p, (i * 96, 0))
        strip.save(SHEETS / filename, optimize=False)
        entry = dict(kind=kind, anim=anim, dir=direction, file=filename,
                     frameW=96, frameH=96, frames=len(seq), fps=fps, loop=loop,
                     pivot=list(TORSO if kind == "bat" or anim.startswith("transform_") else FEET),
                     priority=priority, provenance=provenance)
        entries.append(entry)
        frames[filename] = seq

    SHEETS.mkdir(parents=True, exist_ok=True)
    for direction in ("down", "up", "right"):
        source = BASE_NAMES[direction]
        add("count", "idle", direction, [breathe(direction, i) for i in range(4)], 6, True,
            f"Romi {source}; fixed head/feet, chest-column inhalation, independent hem sway and wrist settle.")
        add("count", "run", direction, side_run() if direction == "right" else
            [frontal_run(direction, i) for i in range(8)], 12, True,
            "Romi count-dawn-move-1..6; order 1, passing-1, 2, 3, 4, passing-4, 5, 6; two new arm/knee/hem passing poses."
            if direction == "right" else f"Romi {source}, down-1 shoe clusters" +
            (", look-up-alt back-neck patch, up-1 boots" if direction == "up" else "") +
            "; 8 new alternating articulated knee/ankle/foot contact/pass/recovery poses, opposed arm swing, cape follow-through; native directional head in all frames.")
        add("count", "bite", direction, side_bite() if direction == "right" else
            [frontal_bite(direction, i) for i in range(6)], 15, False,
            "Romi side-1, bite-lunge, bite-1, bite-2, bite-3, bite-4; native jaw/face retained; strike at zero-based 2/3."
            if direction == "right" else f"Romi {source}; upper-body anticipation/thrust/recovery, " +
            ("front jaw opening and two palette-white fangs, hands reach" if direction == "down" else
             "back-neck thrust, elbow tuck, cape sweep; back remains faceless") +
            "; planted original shoes; strike at zero-based 2/3; 6 @15 fps = 400 ms.")
        add("count", "attack", direction, [cast(direction, i) for i in range(6)], 15, False,
            "Romi attack-1..3 front roar + new held cape and recovery poses; six distinct cells, 400 ms."
            if direction == "down" else f"Romi {source} directional head/torso + isolated attack-1..3 sleeves/fists; "
            "raised arms, cape lift and settle; six distinct cells, 400 ms.")
        add("count", "hurt", direction, [hurt(direction, i) for i in range(3)], 12, False,
            f"Romi {source}; 3 upper-body recoil/compression/recovery poses; fixed shoes; palette-only squint except back view.")
        add("count", "death", direction, death(direction), 8, False,
            f"Romi {source}, fall-down-1/2/3, down/up original boots; recoil, fall-1, new fall-1 settle, fall-2, prone; "
            "folded knees keep sole support at (48,88) without shrinking; " +
            ("native side face." if direction == "right" else "native directional head transplanted and nearest-turned onto fall body."))
        add("count", "sunburn", direction, sunburn(direction), 5, False,
            f"Romi {source}, fall-down-1/3, dead-burning-1/2, dead-ashes-1/2; "
            "recoil -> fall -> ignition -> low/high flame -> char -> cloth collapse -> hand-edited ash mound with native smoke clusters; "
            "directional head before combustion; floor reference remains row88 after shoes are consumed.", "P1")
    bat = bats()
    to_bat, from_bat = transforms(bat[0])
    add("count", "transform_to_bat", "right", to_bat, 24, False,
        "Romi side-1 -> manually folded cape -> opaque stepped cape/smoke clusters with bat1 torso -> bat1; "
        "fixed torso (48,54), 166.667ms <=175ms, no new effect colours.")
    add("count", "transform_from_bat", "right", from_bat, 24, False,
        "Exact reverse of transform_to_bat; bat1 -> opaque smoke/cape -> unwrapping cape -> side-1; fixed torso (48,54).")
    add("bat", "bat_fly", "right", bat, 12, True,
        "Romi bat1/bat2 at native span; bat1, new downstroke, bat2, new upstroke using integer wing-column offsets; "
        "body registered independently of moving wing bbox; left uses flipX.")
    (SHEETS / "manifest.json").write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
    return entries, frames


def validate(entries):
    result = {"cell": [96, 96], "palette": ["#" + bytes(c).hex() for c in PALETTE],
              "additionalColours": [], "countPivot": list(FEET), "batTransformPivot": list(TORSO),
              "sheets": [], "errors": []}
    global_colors = set()
    errors = result["errors"]
    for e in entries:
        im = Image.open(SHEETS / e["file"]).convert("RGBA")
        if im.size != (96 * e["frames"], 96):
            errors.append(f"{e['file']}: wrong dimensions")
        info = {"file": e["file"], "frames": [], "durationMs": round(1000 * e["frames"] / e["fps"], 3)}
        hashes = []
        for i in range(e["frames"]):
            a = np.array(im.crop((96*i, 0, 96*(i+1), 96)))
            m = a[:, :, 3] > 0
            colors = set(map(tuple, a[m, :3].tolist()))
            global_colors |= colors
            alpha = np.unique(a[:, :, 3]).tolist()
            if alpha != [0, 255]:
                errors.append(f"{e['file']}:{i}: alpha {alpha}")
            if not colors.issubset(set(PALETTE)):
                errors.append(f"{e['file']}:{i}: outside palette")
            ys, xs = np.nonzero(m)
            if not len(xs):
                errors.append(f"{e['file']}:{i}: blank")
                continue
            if xs.min() == 0 or xs.max() == 95 or ys.min() == 0 or ys.max() == 95:
                errors.append(f"{e['file']}:{i}: touches cell border")
            max_y = int(ys.max())
            standing = e["kind"] == "count" and not e["anim"].startswith("transform_")
            if standing and max_y != 88:
                errors.append(f"{e['file']}:{i}: ground {max_y}, expected88")
            # No fringe: every 4-connected silhouette boundary pixel is ink.
            p = np.pad(m, 1)
            edge = m & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:])
            if not np.all(a[edge, :3] == PAL[17]):
                errors.append(f"{e['file']}:{i}: open perimeter")
            hash_value = hashlib.sha256(a.tobytes()).hexdigest()
            hashes.append(hash_value)
            shoe = shoe_mask(Image.fromarray(a))
            sy, sx = np.nonzero(shoe)
            info["frames"].append(dict(index=i, bbox=[int(xs.min()), int(ys.min()),
                     int(xs.max())+1, max_y+1], groundRow=max_y,
                     shoeColourBottom=int(sy.max()) if len(sy) else None,
                     opaquePixels=int(m.sum()), colours=len(colors), alpha=alpha, sha256=hash_value))
        info["uniqueFrames"] = len(set(hashes))
        if info["uniqueFrames"] != e["frames"]:
            errors.append(f"{e['file']}: duplicate frames")
        result["sheets"].append(info)
    result["coloursUsed"] = len(global_colors)
    result["sheetCount"] = len(entries)
    result["totalFrames"] = sum(e["frames"] for e in entries)
    result["P0Frames"] = sum(e["frames"] for e in entries if e["priority"] == "P0")
    result["P1Frames"] = sum(e["frames"] for e in entries if e["priority"] == "P1")
    return result


def label(im, xy, text, fill=(237, 228, 206)):
    # Pillow's built-in bitmap font: deterministic and no system font lookup.
    ImageDraw.Draw(im).text(xy, text, fill=fill, font=ImageFont.load_default(size=12))


def backgrounds():
    grey = Image.new("RGB", (96, 96), (100, 100, 100))
    castle = Image.open(ROOT / "public/assets/environment/castle/room_bg.jpeg").convert("RGB")
    return grey, castle.crop((575, 500, 671, 596))


def cell_preview(frame, background, scale, guides=False):
    im = background.convert("RGBA")
    if guides:
        d = ImageDraw.Draw(im)
        d.line((0, 89, 95, 89), fill=(130, 145, 140, 255))
        d.line((48, 90, 48, 94), fill=(237, 187, 98, 255))
    over(im, frame)
    return im.convert("RGB").resize((96*scale, 96*scale), NN)


def gif_save(path, seq, durations, loop=True):
    # GIF palettes include background colours; sprite RGBA checks apply to PNGs.
    # A fixed palette reserves all 20 sprite colours, caption/guide colours, and
    # 230 castle colours. Quantize previews without dithering: the source sprite
    # pixels keep their exact RGB values even over the JPEG floor.
    _, castle = backgrounds()
    castle_palette = castle.quantize(colors=230, dither=Image.Dither.NONE).getpalette()[:690]
    reserved = PALETTE + [(100, 100, 100), (35, 35, 41), (237, 228, 206),
                          (130, 145, 140), (237, 187, 98), (70, 210, 200)]
    master = Image.new("P", (16, 16))
    master.putpalette([v for color in reserved for v in color] + castle_palette)
    seq = [im.quantize(palette=master, dither=Image.Dither.NONE) for im in seq]
    if isinstance(durations, int):
        durations = [durations] * len(seq)
    kwargs = dict(save_all=True, append_images=seq[1:], duration=durations,
                  disposal=2, optimize=False)
    if loop:
        kwargs["loop"] = 0
    seq[0].save(path, **kwargs)


def previews(entries, frames, out):
    out.mkdir(parents=True, exist_ok=True)
    grey, castle = backgrounds()
    # Each row shows ALL cells on BOTH backgrounds at 1x and 4x. Long contact is
    # deliberate; per-state crops are also emitted for practical visual review.
    row_h = 28 + 96 * 2 + 8 + 384 * 2 + 12
    contact = Image.new("RGB", (8*384 + 12, len(entries)*row_h + 36), (35, 35, 41))
    label(contact, (8, 8), "DOT-188 / Romi native grid / each row: grey 1x, castle 1x, grey 4x, castle 4x / foot row88")
    for j, e in enumerate(entries):
        seq = frames[e["file"]]
        row = Image.new("RGB", (8*384 + 12, row_h), (35, 35, 41))
        label(row, (6, 6), f"{e['anim']} / {e['dir']} / {len(seq)} frames @ {e['fps']}fps / {e['priority']}")
        for i, frame in enumerate(seq):
            for bg, sy, scale in ((grey, 28, 1), (castle, 124, 1),
                                  (grey, 228, 4), (castle, 612, 4)):
                row.paste(cell_preview(frame, bg, scale, True), (6+i*96*scale, sy))
        contact.paste(row, (0, 36+j*row_h))
        row.save(out / f"review_{e['anim']}_{e['dir']}.png")
        animated = []
        for frame in seq:
            panel = Image.new("RGB", (768, 416), (35, 35, 41))
            label(panel, (8, 8), f"{e['anim']} {e['dir']} / {e['fps']}fps / 4x NEAREST / grey + castle")
            panel.paste(cell_preview(frame, grey, 4, True), (0, 32))
            panel.paste(cell_preview(frame, castle, 4, True), (384, 32))
            animated.append(panel)
        # GIF centisecond timing: cumulative rounding avoids 15fps -> 60ms drift.
        durations = [10*(round((i+1)*100/e['fps'])-round(i*100/e['fps'])) for i in range(len(seq))]
        gif_save(out / f"{e['anim']}_{e['dir']}.gif", animated, durations, e["loop"])
    contact.save(out / "contact_sheet.png")
    sequence = [("idle", 3), ("run", 3), ("bite", 1), ("hurt", 1),
                ("transform_to_bat", 1), ("bat_fly", 4),
                ("transform_from_bat", 1), ("idle", 3)]
    overview, times = [], []
    for anim, cycles in sequence:
        e = next(e for e in entries if e["anim"] == anim and e["dir"] == "right")
        for k in range(cycles):
            for i, frame in enumerate(frames[e["file"]]):
                panel = Image.new("RGB", (768, 440), (35, 35, 41))
                label(panel, (8, 7), f"{anim} / frame {i} / 50% speed / pinned root (48,88), torso (48,54)")
                for x, bg in ((0, grey), (384, castle)):
                    tile = cell_preview(frame, bg, 4, True)
                    panel.paste(tile, (x, 40))
                    d = ImageDraw.Draw(panel)
                    # Guides drawn outside silhouette: gold feet, cyan torso.
                    d.line((x+192-12, 40+54*4, x+192-4, 40+54*4), fill=(70, 210, 200))
                    d.line((x+192+4, 40+54*4, x+192+12, 40+54*4), fill=(70, 210, 200))
                overview.append(panel)
                times.append(10*(round((i+1)*200/e['fps'])-round(i*200/e['fps'])))
    gif_save(out / "overview.gif", overview, times)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", type=Path, default=ROOT.parent / "out/preview")
    parser.add_argument("--check", action="store_true", help="Validate existing sheets without rebuilding")
    args = parser.parse_args()
    if args.check:
        entries = json.loads((SHEETS / "manifest.json").read_text())
    else:
        entries, frames = build()
        previews(entries, frames, args.preview)
    report = validate(entries)
    args.preview.mkdir(parents=True, exist_ok=True)
    (args.preview / "validation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("sheetCount", "totalFrames", "P0Frames", "P1Frames", "coloursUsed", "errors")}, indent=2))
    if report["errors"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
