"""Pack the royal garden pieces of the bridge river map (made with Codex GPT image, cut to transparent PNGs).

    python tools/art/build_garden.py <folder of cut pieces>
Output: apps/client/src/season/garden.webp with garden.json (piece -> [x, y, w, h]), and landmark-tower-garden.webp.
"""
from __future__ import annotations

import json
import sys

from PIL import Image

OUT = "apps/client/src/season"
PIECES = (
    "grove clump orchard orange cypress cypress2 range range2 peaks peak boulders flowers flowers2 hedge "
    "blossom blossom1 bush arches columns aqueduct gate fountain"
).split()
WIDTH = 1500
GAP = 4

if __name__ == "__main__":
    src = sys.argv[1]
    art = {n: Image.open(f"{src}/{n}.png").convert("RGBA") for n in PIECES}
    frames: dict[str, list[int]] = {}
    x = y = GAP
    row = 0
    for n in sorted(art, key=lambda k: -art[k].height):
        w, h = art[n].size
        if x + w + GAP > WIDTH:
            x, y, row = GAP, y + row + GAP, 0
        frames[n] = [x, y, w, h]
        x += w + GAP
        row = max(row, h)
    sheet = Image.new("RGBA", (WIDTH, y + row + GAP))
    for n, (px, py, _, _) in frames.items():
        sheet.paste(art[n], (px, py))
    sheet.save(f"{OUT}/garden.webp", quality=86, method=6)
    with open(f"{OUT}/garden.json", "w", encoding="utf-8", newline="\n") as f:
        json.dump({n: frames[n] for n in PIECES}, f)
        f.write("\n")
    Image.open(f"{src}/tower.png").convert("RGBA").save(f"{OUT}/landmark-tower-garden.webp", quality=90, method=6)
    print(sheet.size)
