"""Build the painted map decorations that replace the Tiny Swords ones, frame for frame.

Run from the repo root with ComfyUI's embedded Python after `node tools/art/gen.mjs tools/art/jobs/map.json`:
    python tools/art/build_map.py
Each output keeps the replaced sheet's frame size, frame count and feet line, so the game code needs no new
offsets. Output: apps/client/public/assets/painted/<same relative path as under assets/ts/>.
"""
from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from paint import bob, cut, fit, opaque_box, opaque_mass, shadow, strip, sway  # noqa: E402

RAW = "art-src/premium/raw"
TS = "apps/client/public/assets/ts"
OUT = "apps/client/public/assets/painted"

# Which generated seed to use for each piece (picked by eye from the contact sheets).
PICK = {
    "tree1": "tree1-12", "tree2": "tree2-11", "tree3": "tree3-12", "tree4": "tree4-11",
    "bush1": "bush1-11", "bush2": "bush2-12", "bush3": "bush3-11", "bush4": "bush4-12",
    "rock1": "rock1-12", "rock2": "rock2-12", "rock3": "rock3-11", "rock4": "rock4-11",
    "wrock1": "wrock-11", "wrock2": "wrock-12", "wrock3": "wrock-13", "wrock4": "wrock-14",
    "gold1": "gold-11", "gold2": "gold-12", "gold3": "gold-13", "gold4": "gold-14", "gold5": "gold-15",
    "gold6": "gold-16",
    "sheep": "sheep-11", "sheepGraze": "sheepgraze-11", "tool1": "tool1-11", "tool4": "tool4-11",
    "cloud1": "cloud-11", "cloud2": "cloud-12", "cloud3": "cloud-13", "cloud5": "cloud-14",
}


def raw(name: str, key: str = "magenta") -> Image.Image:
    return cut(f"{RAW}/{PICK[name]}.png", key)


def save(img: Image.Image, rel: str) -> None:
    path = f"{OUT}/{rel}"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)
    print(rel, img.size)


def sheet_like(rel: str, fw: int, fh: int, n: int, frames_of) -> None:
    """Replace a horizontal sheet `rel` (frames fw×fh, n frames) with frames from `frames_of(box)`."""
    global MASS
    box = opaque_box(f"{TS}/{rel}", fw)
    MASS = opaque_mass(f"{TS}/{rel}", fw) * 0.85  # the pack sprites carry a baked shadow
    frames = frames_of(box)
    MASS = None
    assert len(frames) == n, (rel, len(frames), n)
    save(strip(frames), rel)


MASS: float | None = None  # set per sheet by sheet_like / single images


def grounded(sprite: Image.Image, fw: int, fh: int, box, shadow_w: float = 0.7, scale: float = 1.0) -> Image.Image:
    f = fit(sprite, fw, fh, box, scale, mass=MASS)
    b = f.getbbox() or box
    w = (b[2] - b[0]) * shadow_w
    return shadow(f, w, max(6, w * 0.28), (b[0] + b[2]) / 2 + w * 0.08, b[3] - 2)


def set_mass(rel: str) -> None:
    global MASS
    MASS = opaque_mass(f"{TS}/{rel}") * 0.85


def main() -> None:
    # Trees: tall (192×256) and round (192×192), 8 frames of wind sway.
    for n, (fh, name) in enumerate([(256, "tree1"), (256, "tree2"), (192, "tree3"), (192, "tree4")], 1):
        spr = raw(name)
        sheet_like(f"Terrain/Resources/Wood/Trees/Tree{n}.png", 192, fh, 8,
                   lambda box, spr=spr, fh=fh: sway(grounded(spr, 192, fh, box, 0.55), 8, 2.2))
    # Bushes: 128×128, 8 frames.
    for n in range(1, 5):
        spr = raw(f"bush{n}")
        sheet_like(f"Terrain/Decorations/Bushes/Bushe{n}.png", 128, 128, 8,
                   lambda box, spr=spr: sway(grounded(spr, 128, 128, box, 0.8), 8, 1.4))
    # Rocks: single 64×64 images.
    for n in range(1, 5):
        rel = f"Terrain/Decorations/Rocks/Rock{n}.png"
        set_mass(rel)
        save(grounded(raw(f"rock{n}"), 64, 64, opaque_box(f"{TS}/{rel}"), 0.9), rel)
    # Rocks in the water: 64×64 × 16 frames; a soft foam ring breathes around the rock.
    for n in range(1, 5):
        rel = f"Terrain/Decorations/Rocks in the Water/Water Rocks_0{n}.png"
        spr = raw(f"wrock{n}")

        def frames(box, spr=spr):
            rock = fit(spr, 64, 64, box, 0.82, mass=MASS)
            b = rock.getbbox() or box
            out = []
            for i in range(16):
                p = (1 + np.sin(2 * np.pi * i / 16)) / 2
                ring = foam_ring(64, 64, (b[0] + b[2]) / 2, b[3] - 3, (b[2] - b[0]) * (0.62 + 0.1 * p), 0.55 + 0.3 * p)
                ring.alpha_composite(rock)
                out.append(ring)
            return out

        sheet_like(rel, 64, 64, 16, frames)
    # Gold stones: six 128×128 images and the 6-frame shimmer of stone 4.
    for n in range(1, 7):
        rel = f"Terrain/Resources/Gold/Gold Stones/Gold Stone {n}.png"
        set_mass(rel)
        img = grounded(raw(f"gold{n}"), 128, 128, opaque_box(f"{TS}/{rel}"), 0.85)
        save(img, rel)
        if n == 4:
            save(strip([glint(img, i, 6) for i in range(6)]),
                 "Terrain/Resources/Gold/Gold Stones/Gold Stone 4_Highlight.png")
    gold4 = Image.open(f"{OUT}/Terrain/Resources/Gold/Gold Stones/Gold Stone 4.png")
    save(strip([glint(gold4, i, 6, only_glow=True) for i in range(6)]),
         "Terrain/Resources/Gold/Gold Resource/Gold_Resource_Highlight.png")
    # Sheep: idle (6), move (4), graze (12), 128×128, facing right like the pack.
    sheep = raw("sheep")
    graze = raw("sheepGraze") if os.path.exists(f"{RAW}/{PICK['sheepGraze']}.png") else sheep
    sp = "Terrain/Resources/Meat/Sheep"
    sheet_like(f"{sp}/Sheep_Idle.png", 128, 128, 6, lambda box: bob(grounded(sheep, 128, 128, box, 0.75), 6, 0, 0.03))
    sheet_like(f"{sp}/Sheep_Move.png", 128, 128, 4, lambda box: bob(grounded(sheep, 128, 128, box, 0.75), 4, 4, 0.05))
    sheet_like(f"{sp}/Sheep_Grass.png", 128, 128, 12,
               lambda box: [grounded(graze if 3 <= i <= 9 else sheep, 128, 128, box, 0.75) for i in range(12)])
    # Tools (iron): 64×64 icons.
    for n in (1, 4):
        rel = f"Terrain/Resources/Tools/Tool_0{n}.png"
        save(fit(raw(f"tool{n}"), 64, 64, opaque_box(f"{TS}/{rel}"), 1.1, anchor="middle"), rel)
    # Clouds: 576×256 images (keyed off green).
    for n in (1, 2, 3, 5):
        rel = f"Terrain/Decorations/Clouds/Clouds_0{n}.png"
        save(warm_cloud(fit(cut(f"{RAW}/{PICK[f'cloud{n}']}.png", "green"), 576, 256, opaque_box(f"{TS}/{rel}"),
                            0.9, anchor="middle")), rel)


def sea_foam() -> None:
    """Coast foam: 16 frames of 192×192, a soft cream blob with a bubbly rim that swells and settles."""
    rel = "Terrain/Tileset/Water Foam.png"
    from scipy import ndimage
    rng = np.random.default_rng(5)
    base = ndimage.gaussian_filter(rng.standard_normal((192, 192)), 4)
    base /= np.abs(base).max()
    yy, xx = np.mgrid[0:192, 0:192].astype(np.float32)
    frames = []
    for i in range(16):
        p = (1 - np.cos(2 * np.pi * i / 16)) / 2
        d = np.sqrt((xx - 96) ** 2 + (yy - 96) ** 2) / (44 + 8 * p) + base * 0.12
        body = np.clip((1 - d) / 0.12, 0, 1) * 0.55
        rim = np.clip(1 - np.abs(d - 0.98) / 0.07, 0, 1) * (0.75 - 0.25 * p)
        a = np.clip(np.maximum(body, rim), 0, 1)
        im = np.zeros((192, 192, 4), np.uint8)
        im[..., 0], im[..., 1], im[..., 2] = 255, 246, 222
        im[..., 3] = (a * 255).astype(np.uint8)
        frames.append(Image.fromarray(im, "RGBA"))
    save(strip(frames), rel)


def warm_cloud(img: Image.Image) -> Image.Image:
    """Pull the lavender shading towards warm cream so clouds sit in the dawn palette."""
    a = np.asarray(img).astype(np.float32)
    lum = a[..., :3].mean(axis=2, keepdims=True)
    warm = lum * np.array([1.04, 1.0, 0.93]) + np.array([6, 2, -4])
    a[..., :3] = np.clip(a[..., :3] * 0.35 + warm * 0.65, 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def foam_ring(W: int, H: int, cx: float, cy: float, w: float, alpha: float) -> Image.Image:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.sqrt(((xx - cx) / (w / 2)) ** 2 + ((yy - cy) / (w / 5)) ** 2)
    a = np.clip(1 - np.abs(d - 0.85) / 0.3, 0, 1) * alpha
    im = np.zeros((H, W, 4), np.uint8)
    im[..., 0], im[..., 1], im[..., 2] = 255, 246, 222
    im[..., 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(im, "RGBA")


def glint(img: Image.Image, i: int, n: int, only_glow: bool = False) -> Image.Image:
    """A diagonal shine sweeping over the gold (bright warm parts only)."""
    a = np.asarray(img).astype(np.float32)
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    pos = -0.3 + 1.6 * i / max(1, n - 1)
    band = np.exp(-(((xx + yy) / (W + H) - pos) ** 2) / 0.004)
    gold = np.clip((a[..., 0] - a[..., 2] - 40) / 80, 0, 1) * (a[..., 3] / 255)
    add = band * gold
    if only_glow:
        out = np.zeros_like(a)
        out[..., 0], out[..., 1], out[..., 2] = 255, 236, 150
        out[..., 3] = np.clip(add * 220, 0, 255)
        return Image.fromarray(out.astype(np.uint8), "RGBA")
    out = a.copy()
    out[..., :3] = np.clip(a[..., :3] + add[..., None] * np.array([90, 80, 40]), 0, 255)
    return Image.fromarray(out.astype(np.uint8), "RGBA")


if __name__ == "__main__":
    main()
    sea_foam()
