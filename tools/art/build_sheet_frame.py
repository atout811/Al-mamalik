"""Build the big sheet frame (Banner.png) from the carved brass frame of WoodTable.png, over parchment.

Run from the repo root:  python tools/art/build_sheet_frame.py
The cells are the ones of WoodTable.png, so `banner` and `table` share offsets in `apps/client/src/ui/kit/theme.ts`.
The dark wood inside the frame is found by a flood fill from the middle and replaced with warm parchment.
Run it after `build_ui.py`, which still paints the older plain frame into the same file.
"""
from __future__ import annotations

import numpy as np
from PIL import Image
from scipy import ndimage

from build_ui import OUT, PATCHES, nine_sheet, save

RIM_X, RIM_Y = 19, 22  # width of the straight frame band at the sides and at top and bottom, in source px
CORNER = 46  # side of the square that holds a corner ornament
SIZE, COLS, ROWS = PATCHES["WoodTable.png"]


def main() -> None:
    sheet = Image.open(f"{OUT}/WoodTable.png").convert("RGBA")
    W, H = sum(c[1] for c in COLS), sum(r[1] for r in ROWS)
    whole = Image.new("RGBA", (W, H))
    y = 0
    for ry, rh in ROWS:
        x = 0
        for cx, cw in COLS:
            whole.paste(sheet.crop((cx, ry, cx + cw, ry + rh)), (x, y))
            x += cw
        y += rh
    px = np.asarray(whole).astype(np.float32)
    rgb, a = px[..., :3], px[..., 3] / 255

    # Dark wood: dim and joined to the middle of the panel. The ornament's own dark lines stay.
    dim = (rgb.max(axis=2) < 84) & (a > 0.9)
    dim = ndimage.binary_opening(dim, iterations=1)
    labels, _ = ndimage.label(dim)
    inside = labels == labels[H // 2, W // 2]
    inside = ndimage.binary_fill_holes(inside)
    # Along the straight sides the inner edge is a clean line; only the corner ornaments keep the found shape.
    yy, xx = np.mgrid[0:H, 0:W]
    left, right, top, bottom = xx, W - 1 - xx, yy, H - 1 - yy
    clean = (left >= RIM_X) & (right >= RIM_X) & (top >= RIM_Y) & (bottom >= RIM_Y)
    corner = (np.minimum(left, right) < CORNER) & (np.minimum(top, bottom) < CORNER)
    inside = np.where(corner, inside & clean, clean)
    soft = np.clip(ndimage.gaussian_filter(inside.astype(np.float32), 0.7), 0, 1)

    paper = np.array([244, 232, 203], np.float32) * np.ones((H, W, 1), np.float32)
    # The parchment lies under the rim: a short warm shade along it.
    depth = ndimage.distance_transform_edt(inside)
    shade = np.exp(-depth / 4.0)[..., None]
    paper = paper * (1 - 0.55 * shade) + np.array([92, 56, 26], np.float32) * 0.55 * shade

    out = rgb * (1 - soft[..., None]) + paper * soft[..., None]
    art = Image.fromarray(np.dstack([np.clip(out, 0, 255), a * 255]).astype(np.uint8), "RGBA")
    save(nine_sheet(SIZE, COLS, ROWS, art), "Banner.png")


if __name__ == "__main__":
    main()
