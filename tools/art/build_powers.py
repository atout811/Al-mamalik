"""The four powers' medallions: cuts a 2x2 sheet on magenta (GPT image through Codex) into the kit's round icons.
Order: storm, dome, reaper, net. Run: uv run --with pillow --with numpy python tools/art/build_powers.py <powers.png>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / "apps/client/public/assets/ui/painted/icons"
SIZE = 128

sheet = Image.open(sys.argv[1]).convert("RGB")
half = sheet.width // 2
for i, name in enumerate(["storm", "dome", "reaper", "net"]):
    x, y = (i % 2) * half, (i // 2) * half
    part = sheet.crop((x, y, x + half, y + half))
    a = np.asarray(part).astype(int)
    solid = np.minimum(a[..., 0], a[..., 2]) - a[..., 1] < 90
    ys, xs = np.where(solid)
    box = [np.percentile(xs, 0.1), np.percentile(ys, 0.1), np.percentile(xs, 99.9), np.percentile(ys, 99.9)]
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    r = min(box[2] - box[0], box[3] - box[1]) / 2 - 3
    # A medallion is round: everything past its rim is ground.
    mask = Image.new("L", (half * 2, half * 2), 0)
    ImageDraw.Draw(mask).ellipse([(cx - r) * 2, (cy - r) * 2, (cx + r) * 2, (cy + r) * 2], fill=255)
    part.putalpha(mask.resize((half, half), Image.LANCZOS))
    im = part.crop([round(v) for v in (cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2)])
    im.resize((SIZE, SIZE), Image.LANCZOS).save(OUT / f"power-{name}.png", optimize=True)
    print(name, im.size)
