"""Paint the UI kit sheets (panels, buttons, ribbons, bar, round buttons) in the painted Arabian Dawn style.

Run from the repo root with ComfyUI's embedded Python:  python tools/art/build_ui.py
Every sheet keeps the exact nine-patch cells of `apps/client/src/ui/kit/theme.ts` (PATCHES), so no code offsets
change. A whole frame is painted at the patch's natural size (corners + one middle cell) and then cut into the
nine cells, each extruded by 2 px so linear filtering never shows seams.

Look: carved cedar and brass frames, warm parchment with soft mottling, enamel buttons with a lit top and a
dark lip, cloth ribbons with folded tails. Light from the upper left, warm ink outline #3a2210.
"""
from __future__ import annotations

import os

import numpy as np
from PIL import Image
from scipy import ndimage

OUT = "apps/client/public/assets/ui/painted"
INK = np.array([58, 34, 16], np.float32)
RNG = np.random.default_rng(7)


# ------------------------------------------------------------------ fields

def sdf_round_rect(W: int, H: int, x0: float, y0: float, x1: float, y1: float, r: float) -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32) + 0.5
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    hw, hh = (x1 - x0) / 2 - r, (y1 - y0) / 2 - r
    qx, qy = np.abs(xx - cx) - hw, np.abs(yy - cy) - hh
    out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) + np.minimum(np.maximum(qx, qy), 0)
    return out - r


def cover(sdf: np.ndarray) -> np.ndarray:
    return np.clip(0.5 - sdf, 0, 1)


def noise(W: int, H: int, sx: float, sy: float, seed: int) -> np.ndarray:
    r = np.random.default_rng(seed).standard_normal((H, W)).astype(np.float32)
    n = ndimage.gaussian_filter(r, (sy, sx), mode="wrap")
    return n / (np.abs(n).max() + 1e-6)


def bevel(sdf: np.ndarray, width: float) -> np.ndarray:
    """Lambert light from the upper left on a rounded rim `width` px wide inside the shape (0..1, 0.5 flat)."""
    h = np.clip(-sdf / width, 0, 1)
    h = np.sin(h * np.pi / 2)
    gy, gx = np.gradient(ndimage.gaussian_filter(h, 0.8))
    lx, ly = -0.6, -0.8
    lit = -(gx * lx + gy * ly) * width * 0.9
    return np.clip(0.5 + lit, 0, 1)


class Canvas:
    def __init__(self, W: int, H: int):
        self.W, self.H = W, H
        self.rgb = np.zeros((H, W, 3), np.float32)
        self.a = np.zeros((H, W), np.float32)

    def paint(self, color, alpha: np.ndarray) -> None:
        c = np.broadcast_to(np.asarray(color, np.float32), self.rgb.shape) if np.ndim(color) == 1 else color
        a = np.clip(alpha, 0, 1)
        out_a = a + self.a * (1 - a)
        self.rgb = (c * a[..., None] + self.rgb * (self.a * (1 - a))[..., None]) / np.maximum(out_a, 1e-6)[..., None]
        self.a = out_a

    def image(self) -> Image.Image:
        return Image.fromarray(np.dstack([np.clip(self.rgb, 0, 255), self.a * 255]).astype(np.uint8), "RGBA")


def lerp(c0, c1, t):
    t = np.asarray(t, np.float32)[..., None]
    return np.asarray(c0, np.float32) * (1 - t) + np.asarray(c1, np.float32) * t


def hexc(h: int):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float32)


# ------------------------------------------------------------------ painted pieces

def framed_panel(W: int, H: int, *, frame: int, radius: float, fill_top, fill_bot, wood=0x6b3f22, brass=True,
                 fill_noise: float = 10, studs: bool = True, inner_line=True) -> Image.Image:
    """Carved wood frame around a fill, a brass inlay line, studs in the corners, a soft drop at the bottom."""
    cv = Canvas(W, H)
    m = 3  # outer margin for the ink edge and the drop shadow
    # Drop shadow (lower right).
    sh = sdf_round_rect(W, H, m + 2, m + 4, W - m + 1, H - m + 2, radius)
    cv.paint(INK, cover(sh) * 0.35)
    outer = sdf_round_rect(W, H, m, m, W - m, H - m - 2, radius)
    cv.paint(INK, cover(outer))
    wood_sdf = outer + 3
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    grain = noise(W, H, 18, 1.2, 3) * 0.5 + noise(W, H, 1.2, 18, 4) * 0.5
    b = bevel(wood_sdf, frame * 0.7)
    wood_c = lerp(hexc(wood) * 0.62, np.minimum(hexc(wood) * 1.55, 255), b) + grain[..., None] * 14
    cv.paint(wood_c, cover(wood_sdf))
    inner = sdf_round_rect(W, H, m + frame, m + frame, W - m - frame, H - m - 2 - frame, max(2, radius - frame * 0.6))
    if brass:
        ring = np.abs(inner + 2.2) - 1.8
        bb = bevel(inner + 4, 3)
        brass_c = lerp(hexc(0x9a6b1e), hexc(0xffe39a), bb * 0.6 + 0.4 * (1 - yy / H))
        cv.paint(brass_c, cover(ring))
        cv.paint(INK, cover(np.abs(inner + 4.4) - 0.7) * 0.7)
    fill = lerp(hexc(fill_top), hexc(fill_bot), yy / H)
    fill = fill + noise(W, H, 9, 9, 5)[..., None] * fill_noise + noise(W, H, 2, 2, 6)[..., None] * fill_noise * 0.25
    # Inner shade near the frame (the fill sits below the rim).
    rim = np.clip(1 + (inner + 5) / 10, 0, 1)
    fill = fill * (1 - 0.18 * rim[..., None])
    cv.paint(fill, cover(inner + 5))
    if inner_line:
        cv.paint(hexc(0xc79a52), cover(np.abs(inner + 10) - 0.6) * 0.55)
    if studs:
        for sx, sy in [(m + frame / 2 + 1, m + frame / 2 + 1), (W - m - frame / 2 - 1, m + frame / 2 + 1),
                       (m + frame / 2 + 1, H - m - 2 - frame / 2 - 1), (W - m - frame / 2 - 1, H - m - 2 - frame / 2 - 1)]:
            stud(cv, sx, sy, max(2.5, frame * 0.24))
    return cv.image()


def stud(cv: Canvas, x: float, y: float, r: float) -> None:
    yy, xx = np.mgrid[0:cv.H, 0:cv.W].astype(np.float32) + 0.5
    d = np.sqrt((xx - x) ** 2 + (yy - y) ** 2) - r
    cv.paint(INK, cover(d - 1.2))
    t = np.clip(((xx - x) + (yy - y)) / (2 * r) * 0.5 + 0.5, 0, 1)
    cv.paint(lerp(hexc(0xfff0b8), hexc(0x9a6b1e), t), cover(d))


def enamel_button(W: int, H: int, *, radius: float, color: int, pressed: bool) -> Image.Image:
    """Enamel plate in a brass rim; the lip shows below when up and almost vanishes when pressed."""
    cv = Canvas(W, H)
    m = 3
    lip = 3 if pressed else 9
    top = m + (6 if pressed else 0)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    shadow = sdf_round_rect(W, H, m + 2, top + 4, W - m + 1, H - m + 1, radius)
    cv.paint(INK, cover(shadow) * 0.3)
    outer = sdf_round_rect(W, H, m, top, W - m, H - m, radius)
    cv.paint(INK, cover(outer))
    body = outer + 3
    cv.paint(hexc(color) * 0.45, cover(body))  # the lip (darker)
    face = sdf_round_rect(W, H, m + 3, top + 3, W - m - 3, H - m - 3 - lip, max(2, radius - 3))
    rim_b = bevel(face, 7)
    cv.paint(lerp(hexc(0x8a5a14), hexc(0xffe7a0), rim_b), cover(face))
    plate = face + 6
    t = np.clip((yy - top) / max(1, H - lip - top), 0, 1)
    c = lerp(np.minimum(hexc(color) * 1.35 + 20, 255), hexc(color) * 0.78, t)
    c = c + noise(W, H, 6, 6, 9)[..., None] * 6
    cv.paint(c, cover(plate))
    gloss = sdf_round_rect(W, H, m + 12, top + 10, W - m - 12, top + 10 + (H - lip - top) * 0.28, radius * 0.6)
    cv.paint(np.array([255, 255, 255], np.float32), cover(gloss) * (0.16 if pressed else 0.26))
    return cv.image()


def ribbon_row(W: int, H: int, color: int) -> Image.Image:
    """Cloth band with short folded swallow tails tucked behind both ends, gold stitching, lit top edge."""
    cv = Canvas(W, H)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32) + 0.5
    band_t, band_b = H * 0.14, H * 0.8
    inset = 40  # where the band ends; the tails show only outside it
    for side in (0, 1):
        x = xx if side == 0 else (W - xx)
        mid = (band_t + band_b) / 2 + H * 0.06
        half = (band_b - band_t) * 0.36
        notch = np.clip(1 - np.abs(yy - mid) / half, 0, 1) * 16
        inside = (x > 6 + notch) & (x < inset + 12) & (np.abs(yy - mid) < half)
        d = ndimage.distance_transform_edt(inside) - ndimage.distance_transform_edt(~inside)
        cv.paint(INK, np.clip(d + 3, 0, 1))
        shade_t = np.clip((yy - (mid - half)) / (2 * half), 0, 1)
        cv.paint(lerp(hexc(color) * 0.82, hexc(color) * 0.5, shade_t), np.clip(d, 0, 1))
        # Fold shadow where the tail goes under the band.
        cv.paint(INK, np.clip(1 - np.abs(x - inset) / 6, 0, 1) * inside * 0.45)
    band = sdf_round_rect(W, H, inset, band_t, W - inset, band_b, 7)
    cv.paint(INK, cover(band - 2) * 0.25)
    cv.paint(INK, cover(band))
    face = band + 3.5
    t = np.clip((yy - band_t) / (band_b - band_t), 0, 1)
    shade_y = 1.16 - 0.36 * t
    c = np.clip(hexc(color)[None, None, :] * shade_y[..., None] + noise(W, H, 14, 2, 11)[..., None] * 6, 0, 255)
    cv.paint(c, cover(face))
    cv.paint(np.array([255, 255, 255], np.float32), cover(np.abs(yy - (band_t + 7)) - 1.4) * cover(face + 3) * 0.32)
    cv.paint(INK, cover(np.abs(yy - (band_b - 6)) - 1.5) * cover(face + 2) * 0.25)
    stitch = (np.abs(yy - (band_t + 13)) < 1.1) | (np.abs(yy - (band_b - 13)) < 1.1)
    dash = (np.floor(xx / 8) % 2) == 0
    cv.paint(hexc(0xffd877), (stitch & dash).astype(np.float32) * cover(face + 8) * 0.85)
    return cv.image()


def bar_base(W: int, H: int) -> Image.Image:
    cv = Canvas(W, H)
    outer = sdf_round_rect(W, H, 3, 6, W - 3, H - 5, (H - 11) / 2)
    cv.paint(INK, cover(outer))
    cv.paint(lerp(hexc(0x8a5a14), hexc(0xffe7a0), bevel(outer + 3, 5)), cover(outer + 3))
    groove = outer + 8
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    cv.paint(lerp(hexc(0x1b120b), hexc(0x3b2717), (yy - 6) / H), cover(groove))
    return cv.image()


def bar_fill(W: int, H: int) -> Image.Image:
    cv = Canvas(W, H)
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    t = np.clip((yy - 20) / 24, 0, 1)
    c = lerp(hexc(0xff7b5a), hexc(0x9e2a22), t)
    c = c + (np.exp(-((t - 0.2) ** 2) / 0.006) * 60)[..., None]
    cv.paint(np.clip(c, 0, 255), ((yy >= 20) & (yy < 44)).astype(np.float32))
    return cv.image()


def round_button(S: int, color: int, pressed: bool) -> Image.Image:
    cv = Canvas(S, S)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) + 0.5
    c = S / 2
    off = 3 if pressed else 0
    d = np.sqrt((xx - c) ** 2 + (yy - c - off) ** 2)
    R = S / 2 - 6
    cv.paint(INK, cover(np.sqrt((xx - c - 2) ** 2 + (yy - c - 4) ** 2) - R) * 0.35)
    cv.paint(INK, cover(d - R))
    cv.paint(lerp(hexc(0x8a5a14), hexc(0xffe7a0), bevel(d - R + 3, 9)), cover(d - R + 3))
    cv.paint(INK, cover(d - R + 13) * 0.8)
    t = np.clip((yy - (c - R)) / (2 * R), 0, 1)
    base = hexc(color) * (0.8 if pressed else 1)
    cv.paint(lerp(np.minimum(base * 1.4 + 25, 255), base * 0.7, t), cover(d - R + 15))
    g = np.sqrt(((xx - c + R * 0.25) / (R * 0.42)) ** 2 + ((yy - c - off + R * 0.4) / (R * 0.22)) ** 2) - 1
    cv.paint(np.array([255, 255, 255], np.float32), cover(g * 8) * 0.45)
    return cv.image()


# ------------------------------------------------------------------ sheets

def extrude(piece: Image.Image, px: int = 2) -> Image.Image:
    a = np.asarray(piece)
    return Image.fromarray(np.pad(a, ((px, px), (px, px), (0, 0)), mode="edge"), "RGBA")


def nine_sheet(size: tuple[int, int], cols, rows, painted: Image.Image) -> Image.Image:
    """Cut `painted` (natural size = sum of cell sizes) into the cells of a sheet of `size`."""
    sheet = Image.new("RGBA", size, (0, 0, 0, 0))
    py = 0
    for (ry, rh) in rows:
        px = 0
        for (cx, cw) in cols:
            piece = painted.crop((px, py, px + cw, py + rh))
            sheet.alpha_composite(extrude(piece), (cx - 2, ry - 2))
            sheet.alpha_composite(piece, (cx, ry))
            px += cw
        py += rh
    return sheet


def natural(cols, rows) -> tuple[int, int]:
    return sum(c[1] for c in cols), sum(r[1] for r in rows)


def save(img: Image.Image, name: str) -> None:
    os.makedirs(OUT, exist_ok=True)
    img.save(f"{OUT}/{name}", optimize=True)
    print(name, img.size)


PATCHES = {
    "RegularPaper.png": ((320, 320), [(12, 52), (128, 64), (256, 52)], [(20, 44), (128, 64), (256, 45)]),
    "SpecialPaper.png": ((320, 320), [(9, 55), (128, 64), (256, 55)], [(20, 44), (128, 64), (256, 43)]),
    "Banner.png": ((448, 448), [(28, 100), (192, 64), (320, 84)], [(60, 68), (192, 64), (320, 111)]),
    "WoodTable.png": ((448, 448), [(44, 84), (192, 64), (320, 84)], [(43, 85), (192, 64), (320, 103)]),
    "BigBlueButton_Regular.png": ((320, 320), [(19, 45), (128, 64), (256, 45)], [(17, 47), (128, 64), (256, 47)]),
    "BigBlueButton_Pressed.png": ((320, 320), [(14, 50), (128, 64), (256, 50)], [(28, 36), (128, 64), (256, 49)]),
}


def main() -> None:
    parch = dict(fill_top=0xfbf0d6, fill_bot=0xf0dfba)
    for name, (size, cols, rows) in PATCHES.items():
        W, H = natural(cols, rows)
        if name == "RegularPaper.png":
            art = framed_panel(W, H, frame=14, radius=16, wood=0x7a4a26, **parch)
        elif name == "SpecialPaper.png":
            art = framed_panel(W, H, frame=14, radius=16, wood=0x8a5a2e, fill_top=0x4a2c18, fill_bot=0x2e1b10,
                               fill_noise=6, inner_line=True)
        elif name == "Banner.png":
            art = framed_panel(W, H, frame=26, radius=26, wood=0x7a4a26, **parch)
        elif name == "WoodTable.png":
            art = framed_panel(W, H, frame=22, radius=22, wood=0x8a5a2e, fill_top=0x6b4024, fill_bot=0x4a2a17,
                               fill_noise=14, inner_line=False)
        else:
            pressed = "Pressed" in name
            art = enamel_button(W, H, radius=18, color=0x1f8fb3, pressed=pressed)
            save(nine_sheet(size, cols, rows, enamel_button(W, H, radius=18, color=0xb8352e, pressed=pressed)),
                 name.replace("Blue", "Red"))
        save(nine_sheet(size, cols, rows, art), name)
    # Ribbons: 5 colour rows (blue, red, yellow, purple, black) of one-row patches at y = 20 + 128 * row.
    rib_cols = [(30, 98), (192, 64), (320, 97)]
    W = sum(c[1] for c in rib_cols)
    sheet = Image.new("RGBA", (448, 640), (0, 0, 0, 0))
    for i, col in enumerate([0x2a86a8, 0xb8352e, 0xd09a2a, 0x7c4a9a, 0x4a5466]):
        art = ribbon_row(W, 103, col)
        sheet.alpha_composite(nine_sheet((448, 640), rib_cols, [(20 + 128 * i, 103)], art))
    save(sheet, "BigRibbons.png")
    # Bar: base patch cols [(40,24),(128,64),(256,24)] row [(9,51)]; fill band y 20..44 of a 64×64 image.
    bcols = [(40, 24), (128, 64), (256, 24)]
    save(nine_sheet((320, 64), bcols, [(9, 51)], bar_base(sum(c[1] for c in bcols), 51)), "BigBar_Base.png")
    save(bar_fill(64, 64), "BigBar_Fill.png")
    for color, tag in [(0x1f8fb3, "Blue"), (0xb8352e, "Red")]:
        save(round_button(128, color, False), f"Small{tag}RoundButton_Regular.png")
        save(round_button(128, color, True), f"Small{tag}RoundButton_Pressed.png")


if __name__ == "__main__":
    main()
