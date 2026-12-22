"""Cut the castle and the tower of a landmark season from their generated images.

Run from the repo root with ComfyUI's embedded Python after `node tools/art/gen.mjs tools/art/jobs/landmarks.json`:
    python tools/art/build_landmarks.py
Output: apps/client/src/season/landmark-<kind>.png, cropped to the building, feet on the bottom edge.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
from paint import cut, resize  # noqa: E402

RAW = "art-src/premium/raw"
OUT = "apps/client/src/season"
# kind → (generated image picked by eye, output height)
PICK = {"castle": ("l-castle-31", 256), "tower": ("l-tower-32", 232)}


def background(path: str) -> float:
    """How strong this image's magenta is (the model often paints a duller one), read from its top corners."""
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    c = np.concatenate([a[:60, :60].reshape(-1, 3), a[:60, -60:].reshape(-1, 3)])
    return float(np.median(np.minimum(c[:, 0], c[:, 2]) - c[:, 1]))


if __name__ == "__main__":
    for kind, (raw, h) in PICK.items():
        path = f"{RAW}/{raw}.png"
        bg = background(path)
        img = cut(path, lo=bg * 0.2, hi=bg * 0.6)
        resize(img, round(img.width * h / img.height), h).save(f"{OUT}/landmark-{kind}.png", optimize=True)
        print(kind, img.size)
