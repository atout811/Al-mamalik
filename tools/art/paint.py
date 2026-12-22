"""Shared helpers for the painted asset pipeline (run with ComfyUI's embedded Python: Pillow, numpy, scipy).

cut()    keys a generated image off its flat magenta or green background (soft, un-blended edges) and trims it.
fit()    places a cut sprite inside a frame at the opaque box of the sprite it replaces (same feet line).
sway()   wind sway frames for plants (top moves, roots fixed).
bob()    breathing / hopping frames for creatures.
shadow() a soft warm contact ellipse under an object, offset to the lower right (light from the upper left).
"""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

KEYS = {"magenta": (255, 0, 255), "green": (0, 255, 0)}
INK = (58, 34, 16)  # #3a2210, the shared outline colour


def _keyness(a: np.ndarray, key: str) -> np.ndarray:
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    if key == "magenta":
        return np.minimum(r, b) - g  # high on magenta, low on everything a sprite is made of
    return g - np.maximum(r, b)


def cut(path: str, key: str = "magenta", lo: float = 40, hi: float = 150, keep_parts: int = 1,
        min_part: float = 0.02, crop: bool = True) -> Image.Image:
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(np.float32)
    k = _keyness(a, key)
    alpha = np.clip((hi - k) / (hi - lo), 0, 1)
    # Un-blend the key colour from half-covered edge pixels: c = (c_obs - (1 - a) * key) / a.
    kc = np.array(KEYS[key], np.float32)
    safe = np.maximum(alpha, 1e-3)[..., None]
    rgb = np.clip((a - (1 - alpha[..., None]) * kc) / safe, 0, 255)
    # Leftover spill on solid pixels.
    if key == "magenta":
        cap = rgb[..., 1] + 25
        rgb[..., 0] = np.where(alpha < 1, np.minimum(rgb[..., 0], np.maximum(cap, rgb[..., 0] * alpha)), rgb[..., 0])
        rgb[..., 2] = np.where(alpha < 1, np.minimum(rgb[..., 2], np.maximum(cap, rgb[..., 2] * alpha)), rgb[..., 2])
    else:
        cap = np.maximum(rgb[..., 0], rgb[..., 2]) + 20
        rgb[..., 1] = np.minimum(rgb[..., 1], cap)
    # Drop specks: keep the largest connected parts.
    solid = alpha > 0.5
    lab, n = ndimage.label(solid)
    if n >= 1:
        sizes = np.atleast_1d(ndimage.sum(solid, lab, range(1, n + 1)))
        order = np.argsort(sizes)[::-1]
        keep = np.zeros(n + 1, bool)
        for i in order[:keep_parts]:
            keep[i + 1] = True
        for i in order[keep_parts:]:
            if sizes[i] >= min_part * sizes[order[0]]:
                keep[i + 1] = True
        grown = ndimage.binary_dilation(keep[lab], iterations=3)
        alpha = np.where(grown, alpha, 0)
    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")
    if not crop:
        return out
    box = out.getbbox()
    return out.crop(box) if box else out


def resize(img: Image.Image, w: int, h: int) -> Image.Image:
    """Premultiplied resize so dark fringes do not appear at soft edges."""
    a = np.asarray(img.convert("RGBA")).astype(np.float32) / 255
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    big = Image.fromarray((pm * 255).astype(np.uint8), "RGBA").resize((max(1, w), max(1, h)), Image.LANCZOS)
    b = np.asarray(big).astype(np.float32) / 255
    al = b[..., 3:4]
    b[..., :3] = np.where(al > 1e-3, b[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(b, 0, 1) * 255).astype(np.uint8), "RGBA")


def fit(sprite: Image.Image, fw: int, fh: int, box: tuple[int, int, int, int], scale: float = 1.0,
        anchor: str = "bottom", mass: float | None = None) -> Image.Image:
    """Scale `sprite` to fit `box` (x0, y0, x1, y1) of a fw×fh frame, centred, feet on the box bottom."""
    bw, bh = (box[2] - box[0]) * scale, (box[3] - box[1]) * scale
    # Same visual mass as the replaced sprite: match the box area, but never leave the frame.
    s = (bw * bh / (sprite.width * sprite.height)) ** 0.5
    if mass:
        own = float((np.asarray(sprite)[..., 3] > 128).sum())
        s = (mass * scale * scale / max(1.0, own)) ** 0.5
    s = min(s, (fw - 4) / sprite.width, (box[3] - 2) / sprite.height if anchor == "bottom" else (fh - 4) / sprite.height)
    w, h = max(1, round(sprite.width * s)), max(1, round(sprite.height * s))
    small = resize(sprite, w, h)
    frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    cx = (box[0] + box[2]) / 2
    y = box[3] - h if anchor == "bottom" else round((box[1] + box[3]) / 2 - h / 2)
    frame.alpha_composite(small, (round(cx - w / 2), int(y)))
    return frame


def shadow(frame: Image.Image, w: float, h: float, cx: float, cy: float, alpha: float = 0.28) -> Image.Image:
    """Return frame with a soft warm ellipse drawn underneath it."""
    W, H = frame.size
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = ((xx - cx) / (w / 2)) ** 2 + ((yy - cy) / (h / 2)) ** 2
    a = np.clip(1 - d, 0, 1) ** 1.4 * alpha
    sh = np.zeros((H, W, 4), np.uint8)
    sh[..., 0], sh[..., 1], sh[..., 2] = INK
    sh[..., 3] = (a * 255).astype(np.uint8)
    base = Image.fromarray(sh, "RGBA")
    base.alpha_composite(frame)
    return base


def _shift_rows(img: Image.Image, shifts: np.ndarray) -> Image.Image:
    a = np.asarray(img).astype(np.float32) / 255
    pm = a.copy()
    pm[..., :3] *= pm[..., 3:4]
    out = np.zeros_like(pm)
    W = pm.shape[1]
    xs = np.arange(W, dtype=np.float32)
    for y, s in enumerate(shifts):
        if abs(s) < 1e-3:
            out[y] = pm[y]
            continue
        src = xs - s
        for c in range(4):
            out[y, :, c] = np.interp(src, xs, pm[y, :, c], left=0, right=0)
    al = out[..., 3:4]
    out[..., :3] = np.where(al > 1e-3, out[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA")


def sway(frame: Image.Image, n: int, amp: float, root: float | None = None) -> list[Image.Image]:
    """n frames of wind sway: rows above the root shift sideways, growing toward the top."""
    a = np.asarray(frame)[..., 3]
    rows = np.where(a.max(axis=1) > 0)[0]
    if not len(rows):
        return [frame] * n
    top, bottom = rows[0], rows[-1]
    root = bottom if root is None else root
    H = frame.height
    t = np.clip((root - np.arange(H)) / max(1, root - top), 0, 1) ** 1.6
    out = []
    for i in range(n):
        p = np.sin(2 * np.pi * i / n)
        out.append(_shift_rows(frame, t * amp * p))
    return out


def bob(frame: Image.Image, n: int, lift: float, squash: float = 0.0) -> list[Image.Image]:
    """n frames: the object rises `lift` px (and squashes a little at the bottom of the hop)."""
    W, H = frame.size
    box = frame.getbbox()
    out = []
    for i in range(n):
        p = (1 - np.cos(2 * np.pi * i / n)) / 2  # 0 → 1 → 0
        f = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sy = 1 - squash * (1 - p)
        sx = 1 + squash * 0.6 * (1 - p)
        if box and (sy != 1 or sx != 1):
            spr = frame.crop(box)
            w, h = round(spr.width * sx), round(spr.height * sy)
            spr = resize(spr, w, h)
            x = round((box[0] + box[2]) / 2 - w / 2)
            y = round(box[3] - h - lift * p)
            f.alpha_composite(spr, (x, max(0, y)))
        else:
            f.alpha_composite(frame, (0, -round(lift * p)) if lift * p >= 0 else (0, 0))
        out.append(f)
    return out


def strip(frames: list[Image.Image]) -> Image.Image:
    W, H = frames[0].size
    s = Image.new("RGBA", (W * len(frames), H), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        s.alpha_composite(f, (i * W, 0))
    return s


def opaque_box(path: str, frame_w: int | None = None) -> tuple[int, int, int, int]:
    """Union opaque box of every frame of a sheet (or the whole image)."""
    im = Image.open(path).convert("RGBA")
    if not frame_w or frame_w >= im.width:
        return im.getbbox()
    boxes = [im.crop((i, 0, i + frame_w, im.height)).getbbox() for i in range(0, im.width, frame_w)]
    boxes = [b for b in boxes if b]
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def opaque_mass(path: str, frame_w: int | None = None) -> float:
    """Opaque pixel count of the first frame (how much ground the replaced sprite covers)."""
    im = Image.open(path).convert("RGBA")
    if frame_w and frame_w < im.width:
        im = im.crop((0, 0, frame_w, im.height))
    return float((np.asarray(im)[..., 3] > 128).sum())


def soften(img: Image.Image, r: float = 0.6) -> Image.Image:
    return img.filter(ImageFilter.GaussianBlur(r))
