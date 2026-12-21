"""Builds playgama/backdrop.png, the brick wall behind the Playgama build.

The game keeps its 1280x720 picture, so a square or tall window has space
above and below it. Playgama asks that no empty bars show there (rule 1.6.8).
This draws a small, tileable pixel-art brick tile in the castle hall's own
wall colours (sampled from room_bg.jpeg), dimmed so the game stays in front.
CSS repeats it behind the canvas in the Playgama build only.

Run: python3 tools/make_playgama_backdrop.py
"""
import random
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'public/assets/environment/castle/room_bg.jpeg'
OUT = ROOT / 'playgama/backdrop.png'

TILE_W, TILE_H = 64, 32  # two rows of 32x16 bricks, the second row offset
BRICK_W, BRICK_H = 32, 16
DIM = 0.55


def average(image: Image.Image, box: tuple[int, int, int, int]) -> tuple[int, int, int]:
    return image.crop(box).resize((1, 1), Image.BOX).getpixel((0, 0))


def shade(colour: tuple[int, int, int], factor: float) -> tuple[int, int, int]:
    return tuple(max(0, min(255, round(c * factor))) for c in colour)


def main() -> None:
    hall = Image.open(SOURCE).convert('RGB')
    brick = shade(average(hall, (420, 676, 520, 700)), DIM)  # the purple brick under the hall floor
    mortar = shade(brick, 0.55)
    rng = random.Random(1997)
    tile = Image.new('RGB', (TILE_W, TILE_H), mortar)
    draw = ImageDraw.Draw(tile)
    for row in range(TILE_H // BRICK_H):
        offset = (BRICK_W // 2) * (row % 2)
        top = row * BRICK_H
        for col in range(-1, TILE_W // BRICK_W + 1):
            left = col * BRICK_W + offset
            face = shade(brick, rng.uniform(0.88, 1.08))
            for x0 in (left, left + TILE_W, left - TILE_W):  # wrap so the tile repeats seamlessly
                draw.rectangle([x0 + 1, top + 1, x0 + BRICK_W - 2, top + BRICK_H - 2], fill=face)
                draw.line([x0 + 1, top + 1, x0 + BRICK_W - 2, top + 1], fill=shade(face, 1.15))
    OUT.parent.mkdir(exist_ok=True)
    tile.save(OUT, optimize=True)
    print(f'wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size} bytes), brick {brick}, mortar {mortar}')


if __name__ == '__main__':
    main()
