"""Contact sheet: python board.py out.png size img1 img2 ... (each scaled to size×size, 4 per row)."""
import sys
from PIL import Image
out, size, *files = sys.argv[1:]
size = int(size); n = len(files); cols = min(4, n); rows = (n + cols - 1) // cols
b = Image.new('RGB', (cols * size, rows * size), (40, 40, 40))
for i, f in enumerate(files):
    im = Image.open(f).convert('RGBA'); im.thumbnail((size, size))
    bg = Image.new('RGBA', (size, size), (90, 130, 70, 255)); bg.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    b.paste(bg.convert('RGB'), ((i % cols) * size, (i // cols) * size))
b.save(out)
