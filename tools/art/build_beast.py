"""Scorpion trial art: cuts the green ground away from the GPT image parts and writes the game's webp files.
Run: uv run --with pillow --with numpy python tools/art/build_beast.py <parts folder> <arena.png>
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / "apps/client/public/assets/beast"
OUT.mkdir(parents=True, exist_ok=True)


def cut(im):
    a = np.asarray(im.convert("RGB")).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # Turquoise has as much blue as green, so only green above both others is ground.
    over = g - np.maximum(r, b)
    alpha = np.clip(1 - (over - 30) / 90, 0, 1)
    g = np.where(over > 0, np.minimum(g, np.maximum(r, b) + 6), g)
    rgba = np.dstack([r, g, b, alpha * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def trim(im):
    solid = im.getchannel("A").point(lambda v: 255 if v > 24 else 0)
    return im.crop(solid.getbbox())


def save(im, name, width):
    h = round(im.height * width / im.width)
    im = im.resize((width, h), Image.LANCZOS)
    im.save(OUT / f"{name}.webp", quality=88, method=6)
    print(name, im.size)
    return im


body, rage = (cut(Image.open(SRC / f"{n}.png")) for n in ("body", "body_rage"))
save(trim(body), "body", 640)
save(trim(rage), "rage", 640)
for n in ("claw_left", "claw_right"):
    save(trim(cut(Image.open(SRC / f"{n}.png"))), n, 260)
tail = cut(Image.open(SRC / "tail.png"))
save(trim(tail.crop((0, 0, tail.width // 2, tail.height))), "segment", 128)
save(trim(tail.crop((tail.width // 2, 0, tail.width, tail.height))), "stinger", 120)
save(trim(cut(Image.open(SRC / "baby.png"))), "baby", 96)
if len(sys.argv) > 2:
    im = Image.open(sys.argv[2]).convert("RGB")
    w = min(im.width, round(im.height * 400 / 540))
    h = round(w * 540 / 400)
    left = (im.width - w) // 2
    im = im.crop((left, 0, left + w, h)).resize((800, 1080), Image.LANCZOS)
    im.save(OUT / "arena.webp", quality=84, method=6)
    print("arena", im.size)


# The whole scorpion at rest, for the board and the first screen. Same places as `beastLayer.ts`, 3 px a field unit.
def pose(name, body_name):
    k, w, h = 3, 260, 260
    ox, oy = 200 - w / 2, 0
    im = Image.new("RGBA", (w * k, h * k))

    def put(part, cx, cy, width, turn=0, pivot=(0.5, 0.5)):
        p = Image.open(OUT / f"{part}.webp").convert("RGBA")
        p = p.resize((round(width * k), round(width * k * p.height / p.width)), Image.LANCZOS)
        px, py = pivot[0] * p.width, pivot[1] * p.height
        big = Image.new("RGBA", (p.width * 4, p.height * 4))
        big.paste(p, (round(p.width * 2 - px), round(p.height * 2 - py)))
        big = big.rotate(-turn, Image.BICUBIC)
        im.alpha_composite(big.crop(big.getbbox()), tuple(max(0, round(v)) for v in (
            (cx - ox) * k - p.width * 2 + big.getbbox()[0], (cy - oy) * k - p.height * 2 + big.getbbox()[1])))

    P = [(200, 74), (236, -20), (306, 6), (296, 74)]
    at = lambda t: tuple((1 - t) ** 3 * P[0][i] + 3 * (1 - t) ** 2 * t * P[1][i] + 3 * (1 - t) * t * t * P[2][i] + t ** 3 * P[3][i] for i in (0, 1))
    fine = np.array([at(i / 48) for i in range(49)])
    run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(fine, axis=0).T))])
    even = [tuple(np.interp(run[-1] * i / 14, run, fine[:, j]) for j in (0, 1)) for i in range(15)]
    for s in range(14):
        (x, y), (nx, ny) = even[s], even[s + 1]
        put("segment", x, y, 30 - 12 * s / 14, float(np.degrees(np.arctan2(ny - y, nx - x))) + 90)
    put("stinger", *at(1), 19, 0, (0.5, 0.1))
    put(body_name, 200, 118, 200)
    put("claw_left", 146, 142, 72, 0, (0.6, 0.08))
    put("claw_right", 254, 140, 66, 0, (0.17, 0.1))
    im.save(OUT / f"{name}.webp", quality=88, method=6)


pose("pose", "body")
pose("pose_rage", "rage")
