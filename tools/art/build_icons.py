"""Painted UI icons: the 1–10 pack icons, three resource icons and the four bottom-bar tabs.

Run from the repo root with ComfyUI's embedded Python after `node tools/art/gen.mjs tools/art/jobs/icons.json`:
    python tools/art/build_icons.py
Output: apps/client/public/assets/ui/painted/icons/ (96×96, centred, a little margin). The game scales icons to
the size it needs (`setDisplaySize` / `resourceIcon`), so a larger canvas only makes them sharper.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from paint import cut, fit  # noqa: E402

RAW = "art-src/premium/raw"
OUT = "apps/client/public/assets/ui/painted/icons"
S = 96
# file name → generated image (seed picked by eye)
PICK = {
    "Icon_01.png": "i-hammer-22", "Icon_02.png": "i-wood-22", "Icon_03.png": "i-gold-21", "Icon_04.png": "i-food-22",
    "Icon_05.png": "i-sword-21", "Icon_06.png": "i-shield-21", "Icon_07.png": "i-play-22", "Icon_08.png": "i-back-21",
    "Icon_09.png": "i-close2-23", "Icon_10.png": "i-gear-21",
    "res-stone.png": "i-stone-22", "res-iron.png": "i-iron-22", "res-horses.png": "i-horse-21",
    "nav-map.png": "n-map-22", "nav-armies.png": "n-armies-21", "nav-news.png": "n-news-22", "nav-more.png": "n-more-21",
}


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for name, src in PICK.items():
        img = fit(cut(f"{RAW}/{src}.png"), S, S, (6, 6, S - 6, S - 6), anchor="middle")
        img.save(f"{OUT}/{name}", optimize=True)
        print(name)


if __name__ == "__main__":
    main()
