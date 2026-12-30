"""Map effects cut from our own painted battle sheet: three small fires, two puffs of dust, the soft ground shadow and the sea tile.

apps/client/public/assets/v6/battle-fx.webp (see build_battle_fx.py) -> apps/client/public/assets/painted/fx/*.webp
Usage: python tools/art/build_map_fx.py [folder for a preview]
"""
import sys
from math import pi, sin
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHEET = Image.open(ROOT / 'apps/client/public/assets/v6/battle-fx.webp').convert('RGBA')
OUT = ROOT / 'apps/client/public/assets/painted/fx'
CELL, F = 256, 64
# name: (cell in the battle sheet, frames, height of the flame in px, foot line)
FIRES = {'fire1': (0, 8, 44, 56), 'fire2': (0, 10, 40, 56), 'fire3': (2, 12, 30, 56)}
DUSTS = {'dust1': (5, 8), 'dust2': (4, 10)}


def drawing(cell: int) -> Image.Image:
    x, y = cell % 8 * CELL, cell // 8 * CELL
    c = SHEET.crop((x, y, x + CELL, y + CELL))
    return c.crop(c.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox())


def resized(img: Image.Image, w: float, h: float) -> Image.Image:
    """Colour weighted by alpha, so the edges stay clean."""
    return img.convert('RGBa').resize((max(1, round(w)), max(1, round(h))), Image.LANCZOS).convert('RGBA')


def sway(img: Image.Image, t: float) -> Image.Image:
    """Bends the flame sideways, more toward its tip; the foot stays still."""
    a = np.asarray(img.convert('RGBa'))
    out = np.zeros_like(a)
    h = a.shape[0]
    for y in range(h):
        up = 1 - y / h
        d = round(up * img.width * 0.10 * sin(2 * pi * (t - up * 0.9)))
        out[y] = np.roll(a[y], d, axis=0)
    return Image.fromarray(out, 'RGBa').convert('RGBA')


def fire(cell: int, frames: int, tall: float, foot: int, phase: float) -> Image.Image:
    src = drawing(cell)
    pad = Image.new('RGBA', (round(src.width * 1.3), src.height))
    pad.paste(src, ((pad.width - src.width) // 2, 0))
    sheet = Image.new('RGBA', (F * frames, F))
    for k in range(frames):
        t = k / frames + phase
        h = tall * (1 + 0.10 * sin(2 * pi * t))
        pic = resized(sway(pad, t), pad.width * tall / pad.height * (1 - 0.05 * sin(2 * pi * t)), h)
        sheet.alpha_composite(pic, (k * F + (F - pic.width) // 2, foot - pic.height))
    return sheet


def dust(cell: int, frames: int) -> Image.Image:
    src = drawing(cell)
    sheet = Image.new('RGBA', (F * frames, F))
    for k in range(frames):
        t = (k + 0.5) / frames
        w = 58 * (0.35 + 0.65 * (1 - (1 - t) ** 2))
        pic = resized(src, w, w * src.height / src.width)
        pic.putalpha(pic.getchannel('A').point(lambda v, a=min(1, 2 * (1 - t)): round(v * a)))
        sheet.alpha_composite(pic, (k * F + (F - pic.width) // 2, max(0, 50 - pic.height)))
    return sheet


def shadow() -> Image.Image:
    """A faint dark disc in a 192 px frame with a soft rim: scaled and faded further by the scenes."""
    y, x = np.mgrid[0:192, 0:192] - 95.5
    a = np.clip((52 - np.hypot(x, y)) / 26, 0, 1)
    a = a * a * (3 - 2 * a) * 96
    ink = np.full((192, 192, 3), (24, 16, 32))
    return Image.fromarray(np.dstack([ink, a]).round().astype('uint8'), 'RGBA')


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    made = {n: fire(*v, phase=i / 3) for i, (n, v) in enumerate(FIRES.items())}
    made |= {n: dust(*v) for n, v in DUSTS.items()}
    made |= {'shadow': shadow(), 'water': Image.new('RGB', (64, 64), (71, 171, 169))}
    for name, img in made.items():
        img.save(OUT / f'{name}.webp', quality=88, method=6, lossless=name == 'water')
    if len(sys.argv) > 1:
        board = Image.new('RGB', (800, 64 * 5 + 200), (120, 170, 80))
        for i, n in enumerate([*FIRES, *DUSTS]):
            board.paste(made[n], (0, i * 64), made[n])
        board.paste(made['shadow'], (0, 325), made['shadow'])
        board.save(Path(sys.argv[1]) / 'map-fx.png')


if __name__ == '__main__':
    main()
