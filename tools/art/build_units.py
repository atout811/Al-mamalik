"""Painted map worker (replaces the pack's Pawn idle / run / hammer sheets in every faction colour).

Run from the repo root with ComfyUI's embedded Python after the `edits.json` jobs:  python tools/art/build_units.py
The blue tunic is hue-shifted into each faction colour; frame size (192), frame counts and feet line match the
pack sheets, so `unitTexture(f, 'pawn', ...)` keeps working unchanged.
"""
from __future__ import annotations

import colorsys
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from paint import bob, cut, fit, opaque_box, opaque_mass, shadow, strip  # noqa: E402

RAW = "art-src/premium/raw"
TS = "apps/client/public/assets/ts/Units"
OUT = "apps/client/public/assets/painted/Units"
PICK = {"idle": "worker-12", "walk": "workerwalk-11", "raise": "workerhammer-11", "strike": "workerstrike-11"}
# Target tunic colour per faction (the player colours of FACTION_HEX in ui/tsAssets.ts).
FACTIONS = {"Blue": 0x3f8fb0, "Red": 0xc9554a, "Yellow": 0xc9b23a, "Purple": 0x9b6bb0, "Black": 0x56677c}


def recolor(img: Image.Image, target: int) -> Image.Image:
    a = np.asarray(img).astype(np.float32) / 255
    rgb = a[..., :3]
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    blue = (b > r + 0.08) & (b >= g) & (sat > 0.25)
    th, ts, tv = colorsys.rgb_to_hsv(((target >> 16) & 255) / 255, ((target >> 8) & 255) / 255, (target & 255) / 255)
    out = rgb.copy()
    ys, xs = np.nonzero(blue)
    for y, x in zip(ys, xs):
        h, s, v = colorsys.rgb_to_hsv(*rgb[y, x])
        if ts < 0.35:  # the neutral bandits: a dark slate tunic
            nr, ng, nb = colorsys.hsv_to_rgb(th, s * 0.3, v * 0.62)
        else:
            nr, ng, nb = colorsys.hsv_to_rgb(th, s, v)
        out[y, x] = (nr, ng, nb)
    a[..., :3] = out
    return Image.fromarray((a * 255).astype(np.uint8), "RGBA")


def main() -> None:
    ref = f"{TS}/Blue Units/Pawn/Pawn_Idle.png"
    box = opaque_box(ref, 192)
    mass = opaque_mass(ref, 192) * 0.95
    poses = {k: cut(f"{RAW}/{v}.png") for k, v in PICK.items()}
    # Same height for every pose: scale by the idle pose, then reuse that scale.
    idle_h = poses["idle"].height

    def framed(name: str) -> Image.Image:
        spr = poses[name]
        s0 = (mass / float((np.asarray(poses["idle"])[..., 3] > 128).sum())) ** 0.5
        w, h = round(spr.width * s0 * (idle_h / idle_h)), round(spr.height * s0)
        f = fit(spr, 192, 192, (96 - w // 2, box[3] - h, 96 + w // 2 + 1, box[3]))
        b = f.getbbox() or box
        return shadow(f, 40, 12, 98, box[3] - 2, 0.3)

    base = {k: framed(k) for k in poses}
    sheets = {
        "Pawn_Idle": bob(base["idle"], 8, 1.5, 0.02),
        "Pawn_Run": [base["walk"] if i % 2 == 0 else base["idle"] for i in range(6)],
        "Pawn_Interact Hammer": [base["raise"], base["strike"], base["strike"]],
    }
    # A small hop on the run frames so walking reads at map scale.
    sheets["Pawn_Run"] = [bob(f, 2, 3)[i % 2] for i, f in enumerate(sheets["Pawn_Run"])]
    for fac, col in FACTIONS.items():
        for name, frames in sheets.items():
            img = strip(frames)
            if fac != "Blue":
                img = recolor(img, col)
            path = f"{OUT}/{fac} Units/Pawn/{name}.png"
            os.makedirs(os.path.dirname(path), exist_ok=True)
            img.save(path, optimize=True)
            print(path, img.size)


if __name__ == "__main__":
    main()
