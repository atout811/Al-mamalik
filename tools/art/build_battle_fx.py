"""Cuts the two painted battle-effect sheets into the one picture the replay loads.

art-src/battle-fx/{effects,shots}.png (4x4 cells on flat green, GPT Image through Codex, prompts beside them)
-> apps/client/public/assets/v6/battle-fx.webp: 32 cells of 256 px, eight in a row, in the order of CELLS in
apps/client/src/replayV6/ranksFx.ts, then 12 turns of the sand pit (256x160).
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'art-src/battle-fx'
OUT = ROOT / 'apps/client/public/assets/v6/battle-fx.webp'
CELL, PIT_H, TURNS, FILL = 256, 160, 12, 240
# Drawings that stand on the ground touch the bottom of their cell.
FOOT = {0, 1, 2, 4, 9, 15, 19, 27}
PIT = 8
# Drawings no longer used make room for the same arrow with the attacker's teal feathers (cell to fill: copy of).
TEAL = {20: 16, 24: 19}


def keyed(path: Path) -> Image.Image:
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    spare = a[..., 1] - np.maximum(a[..., 0], a[..., 2])
    alpha = np.clip(1 - (spare - 10) / 110, 0, 1) * 255
    a[..., 1] = np.where(spare > 10, np.maximum(a[..., 0], a[..., 2]), a[..., 1])
    return Image.fromarray(np.dstack([a, alpha]).round().astype('uint8'), 'RGBA')


def teal(cell: Image.Image) -> Image.Image:
    """Turns the red feathers teal; wood, steel and earth stay as painted."""
    a = np.asarray(cell).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    red = np.clip((r - 1.9 * np.maximum(g, b)) / 40, 0, 1)[..., None]
    swapped = np.dstack([g * 0.75, r * 0.74, r * 0.7])
    a[..., :3] = a[..., :3] * (1 - red) + swapped * red
    return Image.fromarray(a.round().astype('uint8'), 'RGBA')


def shrink(img: Image.Image, size: tuple[int, int]) -> Image.Image:
    """Resizes with colour weighted by alpha, so no green or black creeps into the edges."""
    return img.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')


def main() -> None:
    out = Image.new('RGBA', (8 * CELL, 4 * CELL + 2 * PIT_H))
    for s, name in enumerate(('effects', 'shots')):
        sheet = keyed(SRC / f'{name}.png')
        w, h = sheet.width / 4, sheet.height / 4
        for k in range(16):
            x, y = k % 4 * w, k // 4 * h
            cell = sheet.crop((round(x), round(y), round(x + w), round(y + h)))
            cell = cell.crop(cell.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox())
            f = min(FILL / cell.width, FILL / cell.height)
            cell = shrink(cell, (max(1, round(cell.width * f)), max(1, round(cell.height * f))))
            i = s * 16 + k
            top = CELL - 10 - cell.height if i in FOOT else (CELL - cell.height) // 2
            out.paste(cell, (i % 8 * CELL + (CELL - cell.width) // 2, i // 8 * CELL + top))
            if i == PIT:
                # Stretch the oval round, turn it, press it flat again.
                disc = Image.new('RGBA', (CELL, CELL))
                disc.paste(shrink(cell, (FILL, FILL)), (8, 8))
                for t in range(TURNS):
                    flat = shrink(disc.rotate(t * 360 / TURNS, Image.BICUBIC), (CELL, PIT_H - 6))
                    out.paste(flat, (t % 8 * CELL, 4 * CELL + t // 8 * PIT_H + 3))
    for to, of in TEAL.items():
        box = (of % 8 * CELL, of // 8 * CELL, (of % 8 + 1) * CELL, (of // 8 + 1) * CELL)
        out.paste(teal(out.crop(box)), (to % 8 * CELL, to // 8 * CELL))
    out.save(OUT, quality=80, method=6)
    print(OUT.name, out.size, OUT.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
