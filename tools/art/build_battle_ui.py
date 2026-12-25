"""Battle interface art: cuts the magenta ground away from the GPT image parts and writes the game's webp files.
Run: uv run --with pillow --with numpy python tools/art/build_battle_ui.py <parts folder>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "apps/client/public/assets/ui/painted/battle"
(OUT / "skills").mkdir(parents=True, exist_ok=True)


def cut(im):
    a = np.asarray(im.convert("RGB")).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # Magenta has red and blue far above green; nothing in the art does.
    over = np.minimum(r, b) - g
    alpha = np.clip(1 - (over - 24) / 150, 0, 1)
    r = np.where(over > 24, g + 24, r)
    b = np.where(over > 24, g + 24, b)
    return Image.fromarray(np.dstack([r, g, b, alpha * 255]).clip(0, 255).astype(np.uint8), "RGBA")


def trim(im):
    """The first whole object from the left: a stray piece beside it is dropped."""
    solid = np.asarray(im.getchannel("A")) > 40
    cols = np.flatnonzero(solid.any(axis=0))
    gaps = np.flatnonzero(np.diff(cols) > 12)
    right = cols[gaps[0]] if len(gaps) else cols[-1]
    rows = np.flatnonzero(solid[:, cols[0] : right + 1].any(axis=1))
    return im.crop((int(cols[0]), int(rows[0]), int(right) + 1, int(rows[-1]) + 1))


def save(im, name, width):
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(OUT / f"{name}.webp", quality=90, method=6)
    print(name, im.size)


for part, name, width in (
    ("skill_frame", "skill", 288),
    ("clock_plate", "clock", 336),
    ("bar_frame", "bar", 640),
    ("close", "close", 128),
    ("arena_frame", "frame", 640),
):
    save(trim(cut(Image.open(SRC / f"{part}.png"))), name, width)

wood = Image.open(SRC / "wood_panel.png").convert("RGB")
wood = wood.resize((1290, round(wood.height * 1290 / wood.width)), Image.LANCZOS)
wood.crop((0, 0, 1290, 420)).save(OUT / "wood.webp", quality=82, method=6)

sheet = cut(Image.open(SRC / "skill_icons.png"))
cw, ch = sheet.width // 4, sheet.height // 2
units = ("shieldbearer", "halberdier", "cavalry", "swordsman", "archer", "sapper", "hakim")
for i, unit in enumerate(units):
    x, y = i % 4 * cw, i // 4 * ch
    cell = sheet.crop((x, y, x + cw, y + ch))
    cell = cell.crop(cell.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox())
    side = max(cell.size)
    square = Image.new("RGBA", (side, side))
    square.paste(cell, ((side - cell.width) // 2, (side - cell.height) // 2))
    save(square, f"skills/{unit}", 176)
