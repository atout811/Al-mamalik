"""Builds the Combat V6 body + legs parts (`v6/characters/rig.webp` + `rig.json`) from the `*_idle_0` drawings.

Every walking fighter stands and walks from ONE drawing, cut into a body and two legs that the replay moves
(`replayV6/figureMotionV6.ts`), so the drawing itself never changes between frames. Barq (cavalry) is not cut.

    python apps/client/scripts/build-rig.py <dir with the 2048 px master atlases> [preview.png]   (needs pillow, numpy, scipy)

Polygons are in the 256 px master frame. A leg that the shield hides is replaced by a copy of the other one.
"""
import json
import os
import sys

import numpy as np
from scipy import ndimage
from PIL import Image, ImageChops, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'v6', 'characters')
UNITS = ['sanad', 'haddam', 'sakhr', 'watar', 'shoela', 'balsam']
SRC, CELL = 256, 128

# unit_view: (left leg, right leg)
LEGS = {
    'sanad_front': ([(80, 196), (92, 199), (118, 207), (113, 233), (68, 233), (69, 216), (78, 209)],
                    [(128, 208), (151, 208), (153, 221), (197, 222), (197, 233), (146, 233), (146, 222)]),
    'sanad_back': ([(103, 194), (112, 201), (132, 205), (120, 233), (72, 233), (73, 222), (94, 222), (99, 210)],
                   [(150, 206), (176, 201), (184, 198), (192, 212), (199, 221), (199, 233), (152, 233), (155, 220)]),
    'haddam_front': ([(48, 190), (62, 195), (76, 198), (97, 205), (86, 215), (83, 233), (42, 233), (43, 218), (48, 208)],
                     [(121, 206), (136, 201), (151, 194), (155, 200), (157, 212), (162, 221), (162, 233), (118, 233), (120, 216)]),
    'haddam_back': ([(101, 190), (120, 193), (150, 194), (150, 207), (133, 212), (129, 233), (83, 233), (83, 222), (96, 208)],
                    [(150, 194), (180, 194), (204, 190), (209, 203), (214, 214), (223, 221), (223, 233), (179, 233), (179, 220), (166, 208), (150, 207)]),
    'sakhr_front': ([(54, 199), (66, 205), (80, 210), (90, 213), (83, 222), (81, 234), (42, 234), (43, 223), (52, 213)],
                    [(126, 214), (145, 209), (157, 203), (160, 212), (167, 221), (167, 234), (125, 234), (125, 220)]),
    'sakhr_back': ([(121, 203), (135, 209), (152, 214), (147, 222), (147, 234), (104, 234), (105, 222), (118, 212)],
                   [(178, 214), (198, 209), (207, 205), (209, 214), (214, 221), (214, 234), (177, 234), (178, 222)]),
    'watar_front': ([(80, 192), (100, 197), (126, 200), (112, 212), (106, 222), (106, 233), (69, 233), (69, 222), (75, 208)],
                    [(132, 194), (144, 196), (166, 190), (170, 200), (172, 212), (184, 221), (184, 233), (140, 233), (142, 215)]),
    'watar_back': ([(99, 192), (118, 197), (128, 199), (117, 208), (109, 222), (109, 233), (68, 233), (69, 222), (84, 213), (91, 207), (98, 204)],
                   [(133, 199), (150, 198), (154, 194), (168, 193), (173, 205), (177, 217), (181, 222), (181, 233), (143, 233), (145, 215)]),
    'shoela_front': ([(90, 194), (105, 201), (124, 205), (113, 216), (110, 233), (68, 233), (69, 219), (80, 209)],
                     [(149, 204), (160, 204), (179, 197), (187, 197), (191, 211), (200, 220), (200, 233), (152, 233), (154, 214)]),
    'shoela_back': ([(76, 192), (95, 200), (120, 203), (107, 212), (100, 222), (100, 233), (56, 233), (57, 219), (68, 211), (74, 202)],
                    [(133, 203), (155, 197), (166, 194), (172, 208), (191, 215), (191, 233), (136, 233), (139, 215)]),
    'balsam_front': ([(80, 203), (100, 210), (123, 215), (123, 234), (78, 234), (78, 221)],
                     [(155, 215), (180, 212), (194, 206), (204, 220), (204, 234), (155, 234)]),
    'balsam_back': ([(67, 206), (90, 211), (111, 215), (111, 234), (63, 234), (63, 221)],
                    [(127, 215), (150, 213), (165, 208), (171, 221), (171, 234), (127, 234)]),
}
# Legs mostly hidden by the shield: copy the other one. (source leg, mirrored?, boot centre x)
COPY = {'sanad_front': (1, 0, False, 170), 'sanad_back': (0, 1, True, 96)}
UP = 18  # the leg goes on this far up under the clothes


def mask(poly):
    k = 4
    m = Image.new('L', (SRC * k, SRC * k), 0)
    ImageDraw.Draw(m).polygon([(x * k, y * k) for x, y in poly], fill=255)
    return m.resize((SRC, SRC), Image.BOX)


def cut(im, m):
    out = im.copy()
    out.putalpha(ImageChops.multiply(im.getchannel('A'), m))
    return out


def shifted(im, dx):
    out = Image.new('RGBA', im.size)
    out.paste(im, (dx, 0))
    return out


def tidy(im, y0, size):
    """Drops slivers thinner than `size` px below row `y0`, and everything not joined to the main shape."""
    a = np.asarray(im).copy()
    solid = a[..., 3] > 100
    opened = ndimage.binary_opening(solid, np.ones((size, size)))
    keep = ndimage.binary_dilation(opened, iterations=2)
    keep[:y0] = True
    a[..., 3] = np.where(keep, a[..., 3], 0)
    lab, n = ndimage.label(a[..., 3] > 40)
    if n > 1:
        big = 1 + int(np.argmax(ndimage.sum(a[..., 3] > 40, lab, range(1, n + 1))))
        a[..., 3] = np.where((lab == big) | (lab == 0), a[..., 3], 0)
    return Image.fromarray(a)


def with_top(leg):
    """A leg with a plain straight shin that goes on up under the clothes, so no gap opens when it moves."""
    a = np.asarray(tidy(leg, 0, 9)).copy()
    solid = a[..., 3] > 128
    xs = np.nonzero(solid[212])[0]
    c = int(round(xs.mean()))
    lo, hi = max(int(xs.min()), c - 15), min(int(xs.max()), c + 15)
    a[:211, :lo, 3] = 0
    a[:211, hi + 1:, 3] = 0
    top = int(np.nonzero(solid[:, lo:hi + 1].all(axis=1))[0][0])
    a[top - UP:top + 1, lo:hi + 1] = a[top + 1, lo:hi + 1]
    a[:top - UP] = 0
    return Image.fromarray(a)


def boot(leg):
    box = leg.crop((0, 218, SRC, 234)).getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()
    return (box[0] + box[2]) / 2


def main(src, preview=None):
    sheet = Image.new('RGBA', (CELL * 6, CELL * len(UNITS)))
    frames, legs = {}, {}
    for row, unit in enumerate(UNITS):
        data = json.load(open(os.path.join(src, unit + '.json'), encoding='utf8'))
        atlas = Image.open(os.path.join(src, unit + '.png')).convert('RGBA')
        for vi, view in enumerate(('front', 'back')):
            key = f'{unit}_{view}'
            f = data['frames'][f'{view}_idle_0']['frame']
            im = atlas.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h']))
            ms = [mask(p) for p in LEGS[key]]
            body = tidy(cut(im, ImageChops.invert(ImageChops.lighter(*ms))), 186, 7)
            parts = [cut(im, m) for m in ms]
            if key in COPY:
                to, frm, mirror, cx = COPY[key]
                leg = parts[frm].transpose(Image.FLIP_LEFT_RIGHT) if mirror else parts[frm]
                parts[to] = shifted(leg, round(cx - boot(leg)))
            legs[key] = [round(boot(p) / 2, 1) for p in parts]
            for pi, (name, part) in enumerate((('body', body), ('legL', with_top(parts[0])), ('legR', with_top(parts[1])))):
                x, y = (vi * 3 + pi) * CELL, row * CELL
                sheet.paste(part.resize((CELL, CELL), Image.BOX), (x, y))
                frames[f'{key}_{name}'] = {'frame': {'x': x, 'y': y, 'w': CELL, 'h': CELL}}
    sheet.save(os.path.join(OUT, 'rig.webp'), quality=90, method=6)
    with open(os.path.join(OUT, 'rig.json'), 'w', encoding='utf8', newline='\n') as fh:
        json.dump({'frames': frames, 'meta': {'image': 'rig.webp', 'legs': legs}}, fh, separators=(',', ':'))
        fh.write('\n')
    if preview:
        big = Image.new('RGB', (sheet.width * 2, sheet.height * 2), (110, 140, 80))
        q = sheet.resize(big.size)
        big.paste(q, (0, 0), q)
        for row in range(len(UNITS)):
            for vi in range(2):
                cell = lambda p: big_cell(q, (vi * 3 + p), row)
                x, y = (vi * 3 + 1) * CELL * 2 + 60, row * CELL * 2 - 20
                for p in (1, 2, 0):
                    big.paste(cell(p), (x, y), cell(p))
        big.save(preview)


def big_cell(q, col, row):
    k = CELL * 2
    return q.crop((col * k, row * k, (col + 1) * k, (row + 1) * k))


if __name__ == '__main__':
    main(*sys.argv[1:])
