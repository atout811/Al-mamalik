"""Painted battle arenas (one per terrain) for the replay and the formation board.

Run from the repo root with ComfyUI's embedded Python after `node tools/art/gen.mjs tools/art/jobs/arena.json`:
    python tools/art/build_arena.py
Output: apps/client/public/assets/arena/<terrain>.webp (portrait, about 9:19.5; specs in docs/characters/terrain.md).
The middle is calmed a little more (lower contrast) so the 24 fighters always read on top of it.
"""
from __future__ import annotations

import os

import numpy as np
from PIL import Image, ImageFilter

RAW = "art-src/premium/raw"
OUT = "apps/client/public/assets/arena"
# The "-clean" images are FLUX edits of the picked arenas with the stray figures removed (arena-clean.json).
PICK = {"plain": "arena-plain-clean-41", "forest": "arena-forest-clean-41", "mountain": "arena-mountain-clean-41",
        "river": "arena-river-clean-41"}


def despeck(img: Image.Image) -> Image.Image:
    """Remove the tiny figures the model paints despite the prompt: small blobs much darker than the ground
    around them are replaced by the local median (feathered). Big dark shapes (props, shade) are kept."""
    from scipy import ndimage

    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    lum = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    med = ndimage.median_filter(lum, size=25)
    dark = (med - lum) > 16
    lab, n = ndimage.label(dark)
    if n:
        sizes = np.atleast_1d(ndimage.sum(dark, lab, range(1, n + 1)))
        objs = ndimage.find_objects(lab)
        small = np.zeros(n + 1, bool)
        for i, sl in enumerate(objs):
            h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            small[i + 1] = sizes[i] < 1100 and h < 64 and w < 48
        mask = ndimage.binary_dilation(small[lab], iterations=5)
        soft = ndimage.gaussian_filter(mask.astype(np.float32), 2)[..., None]
        fill = np.stack([ndimage.median_filter(rgb[..., c], size=31) for c in range(3)], axis=2)
        rgb = rgb * (1 - soft) + fill * soft
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")


def calm_middle(img: Image.Image) -> Image.Image:
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    H, W = a.shape[:2]
    # A median first wipes the tiny stray figures the model sometimes paints; the blur then softens the grain.
    blur = np.asarray(img.convert("RGB").filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(2)))
    blur = blur.astype(np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # 1 in the middle 70 %, fading out towards the long edges and the top/bottom.
    mx = np.clip(1 - (np.abs(xx - W / 2) / (W * 0.36)) ** 4, 0, 1)
    my = np.clip(1 - (np.abs(yy - H / 2) / (H * 0.42)) ** 4, 0, 1)
    m = (mx * my)[..., None]
    mean = blur.mean(axis=(0, 1), keepdims=True)
    calm = blur * 0.8 + mean * 0.2
    out = a * (1 - m * 0.75) + calm * (m * 0.75)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for t, src in PICK.items():
        img = calm_middle(despeck(Image.open(f"{RAW}/{src}.png")))
        img.save(f"{OUT}/{t}.webp", quality=84, method=6)
        print(t, img.size, os.path.getsize(f"{OUT}/{t}.webp") // 1024, "KB")


if __name__ == "__main__":
    main()
