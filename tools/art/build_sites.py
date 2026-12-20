"""Build the painted resource-site and date-palm sheets that replace the 2026-12-15 pixel ones.

Run from the repo root with ComfyUI's embedded Python after `node tools/art/gen.mjs tools/art/jobs/sites.json`:
    python tools/art/build_sites.py
Each sheet keeps the replaced one's layout (12 frames of 96x96), opaque mass and feet line, so the scene needs
no new offsets. Output: apps/client/src/season/painted-<name>.png next to the old sheets.
"""
from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from paint import cut, fit, strip, sway  # noqa: E402

RAW = "art-src/premium/raw"
SRC = "apps/client/src/season"
F, N = 96, 12

PICK = {
    "site-farmland": "s-farmland-14", "site-forest": "s-forest-14", "site-quarry": "s-quarry-13",
    "site-iron_mine": "s-iron_mine-12", "site-gold_vein": "s-gold_vein-12", "site-pasture": "s-pasture-14",
    "palm1": "palm1-13", "palm2": "palm2-12",
}


def first_frame(name: str) -> np.ndarray:
    return np.asarray(Image.open(f"{SRC}/{name}.png").convert("RGBA").crop((0, 0, F, F)))[..., 3]


def glint(img: Image.Image, i: int, n: int, warm: bool) -> Image.Image:
    """A slow diagonal shine over the bright metal parts, then a long rest."""
    a = np.asarray(img).astype(np.float32)
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    pos = -0.2 + 2.0 * i / n
    band = np.exp(-(((xx + yy) / (W + H) - pos) ** 2) / 0.003)
    lum = a[..., :3].mean(axis=2)
    if warm:
        mask = np.clip((a[..., 0] - a[..., 2] - 50) / 80, 0, 1) * np.clip((lum - 110) / 60, 0, 1)
    else:
        mask = np.clip((lum - 120) / 80, 0, 1) * 0.6
    add = band * mask * (a[..., 3] / 255)
    out = a.copy()
    out[..., :3] = np.clip(a[..., :3] + add[..., None] * np.array([110, 95, 55]), 0, 255)
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def build(name: str) -> None:
    old = first_frame(name)
    ys, xs = np.where(old > 128)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    mass = float((old > 128).sum())
    spr = cut(f"{RAW}/{PICK[name]}.png", "magenta", keep_parts=1, min_part=0.05)
    frame = fit(spr, F, F, box, 1.0, mass=mass)
    if name.startswith("palm"):
        frames = sway(frame, N, 1.6)
    elif name in ("site-forest", "site-farmland"):
        # Only the crowns or the wheat move; the ground plate stays put.
        rows = np.where(np.asarray(frame)[..., 3].max(axis=1) > 0)[0]
        root = rows[0] + (rows[-1] - rows[0]) * (0.55 if name == "site-forest" else 0.45)
        frames = sway(frame, N, 0.9 if name == "site-forest" else 0.6, root=root)
    elif name in ("site-gold_vein", "site-iron_mine"):
        frames = [glint(frame, i, N, warm=name == "site-gold_vein") for i in range(N)]
    else:
        frames = [frame] * N
    sheet = strip(frames)
    assert sheet.size == (F * N, F), sheet.size
    sheet.save(f"{SRC}/painted-{name}.png", optimize=True)
    print(name, box, int(mass))


if __name__ == "__main__":
    for n in PICK:
        build(n)
