"""Assemble painted nine-patches like ui/kit/patch.ts does, for a quick look: python tools/art/preview_ui.py out.png"""
import sys
sys.path.insert(0, 'tools/art')
from PIL import Image
from build_ui import PATCHES, OUT

def patch(name, cols, rows, w, h, art=0.5, src=None):
    sheet = Image.open(f"{OUT}/{src or name}").convert('RGBA')
    W = max(round(w / art), cols[0][1] + cols[2][1] + 1); H = max(round(h / art), rows[0][1] + rows[-1][1] + 1)
    if len(rows) == 1: H = rows[0][1]
    cw = [cols[0][1], W - cols[0][1] - cols[2][1], cols[2][1]]
    rh = [rows[0][1]] if len(rows) == 1 else [rows[0][1], H - rows[0][1] - rows[2][1], rows[2][1]]
    out = Image.new('RGBA', (W, sum(rh)))
    y = 0
    for r, (ry, rhh) in enumerate(rows):
        x = 0
        for c, (cx, cww) in enumerate(cols):
            piece = sheet.crop((cx, ry, cx + cww, ry + rhh)).resize((cw[c], rh[r]), Image.BILINEAR)
            out.alpha_composite(piece, (x, y)); x += cw[c]
        y += rh[r]
    return out.resize((round(out.width * art), round(out.height * art)), Image.LANCZOS)

bg = Image.new('RGBA', (420, 760), (110, 150, 80, 255))
P = PATCHES
bg.alpha_composite(patch('WoodTable.png', P['WoodTable.png'][1], P['WoodTable.png'][2], 410, 60), (5, 5))
bg.alpha_composite(patch('RegularPaper.png', *P['RegularPaper.png'][1:], 390, 520), (15, 80))
rib = [(30, 98), (192, 64), (320, 97)]
for i in range(2):
    bg.alpha_composite(patch('BigRibbons.png', rib, [(20 + 128 * i, 103)], 300, 0), (60, 90 + i * 60))
bg.alpha_composite(patch('BigBlueButton_Regular.png', *P['BigBlueButton_Regular.png'][1:], 160, 52), (40, 230))
bg.alpha_composite(patch('BigBlueButton_Pressed.png', *P['BigBlueButton_Pressed.png'][1:], 160, 52), (220, 230))
bg.alpha_composite(patch('BigRedButton_Regular.png', *P['BigBlueButton_Regular.png'][1:], 120, 44, src='BigRedButton_Regular.png'), (40, 300))
bg.alpha_composite(patch('SpecialPaper.png', *P['SpecialPaper.png'][1:], 160, 50), (200, 300))
bg.alpha_composite(patch('RegularPaper.png', *P['RegularPaper.png'][1:], 350, 70), (35, 370))
bg.alpha_composite(patch('BigBar_Base.png', [(40, 24), (128, 64), (256, 24)], [(9, 51)], 330, 0, art=1), (40, 460))
fill = Image.open(f"{OUT}/BigBar_Fill.png").crop((0, 20, 64, 44)).resize((180, 24))
bg.alpha_composite(fill, (60, 474))
rb = Image.open(f"{OUT}/SmallBlueRoundButton_Regular.png").resize((56, 56), Image.LANCZOS); bg.alpha_composite(rb, (40, 530))
rb = Image.open(f"{OUT}/SmallRedRoundButton_Pressed.png").resize((56, 56), Image.LANCZOS); bg.alpha_composite(rb, (110, 530))
bg.alpha_composite(patch('Banner.png', *P['Banner.png'][1:], 380, 120), (20, 620))
bg.save(sys.argv[1])
