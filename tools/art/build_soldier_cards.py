"""Puts the repainted drawings into the character atlases that cards, tokens and old replays use. Same frame names and
places, so only the paint changes. Run after `tools/art/build_soldiers.py`.
Usage: <ComfyUI python> tools/art/build_soldier_cards.py <raw dir> [name ...]
"""
import json, os, re, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from paint import resize

RAW = sys.argv[1]
LIVE = os.path.join(os.path.dirname(__file__), "../../apps/client/public/assets/v6/characters")
for name in sys.argv[2:] or ["sanad", "sakhr", "watar", "barq", "haddam", "shoela", "balsam"]:
    data = json.load(open(f"{LIVE}/{name}.json")); size = data["meta"]["size"]
    sheet = Image.new("RGBA", (size["w"], size["h"]))
    for key, v in data["frames"].items():
        r = v["frame"]; breath = re.match(r"(front|back)_idle_([123])$", key)
        if breath:  # the breath is bent out of the first drawing, two steps at a time
            back = breath[1] == "back"
            im = Image.open(f"{RAW}/frames/{name}/{'ne' if back else 'se'}_idle_{int(breath[2]) * 2}.png")
            if back and name != "shoela": im = im.transpose(Image.FLIP_LEFT_RIGHT)
        else: im = Image.open(f"{RAW}/frames/{name}/{key}.png")
        sheet.paste(resize(im.convert("RGBA"), r["w"], r["h"]), (r["x"], r["y"]))
    sheet.save(f"{LIVE}/{name}.webp", quality=90, method=6)
    print(name, sheet.size)
