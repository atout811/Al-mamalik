"""The sandstorm over the castle: cuts the magenta ground away from the GPT image and writes the game's webp file.
Run: uv run --with pillow --with numpy python tools/art/build_storm.py <storm.png>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "apps/client/public/assets/beast/storm.webp"

a = np.asarray(Image.open(sys.argv[1]).convert("RGB")).astype(np.float32)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
# Sand has the least blue of all and the teal glow little red: only the ground has both far above green.
# How much of a pixel is ground, then that much magenta taken back out of it.
ground = np.clip((np.minimum(r, b) - g + 60) / 315, 0, 1)
ground = np.where(np.minimum(r, b) - g < -20, 0, ground)
alpha = 1 - ground
safe = np.maximum(alpha, 0.05)
r, b = (r - 255 * ground) / safe, (b - 255 * ground) / safe
g = g / safe
# What is left of a red or violet cast on the edges goes back to sand.
soft = ground > 0.02
r = np.where(soft, np.minimum(r, g * 1.32 + 6), r)
b = np.where(soft, np.minimum(b, g * 0.72), b)
im = Image.fromarray(np.dstack([r, g, b, alpha * 255]).clip(0, 255).astype(np.uint8), "RGBA")
im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox())
im = im.resize((420, round(im.height * 420 / im.width)), Image.LANCZOS)
im.save(OUT, quality=86, method=6)
print(im.size, OUT.stat().st_size)
