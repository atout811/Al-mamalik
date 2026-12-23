"""Builds the smooth battle soldiers: five directions (n, ne, e, se, s; the client mirrors the rest) and five clips.

Usage: <ComfyUI python> tools/art/build_soldiers.py <raw dir> <name> [name ...]
Raw dir: from/, painted/ (walk sheets), clips-from/, clips/ (the other clips), stills/ and edits/ (one drawing per pose
for the directions n, e and s), picks.json (which seed of each). Needs `tools/art/tween.py`.
The order of the cells is fixed; `soldierCell` in `apps/client/src/replayV6/soldierArt.ts` must match it.
"""
import json, math, os, sys
import numpy as np, torch
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from paint import cut, resize
from tween import DEV, between, grid, image, tens
import torch.nn.functional as F

RAW, NAMES = sys.argv[1], sys.argv[2:]
HERE = os.path.join(os.path.dirname(__file__), "../..")
LIVE = f"{HERE}/apps/client/public/assets/v6"
PICK = json.load(open(f"{RAW}/picks.json"))
INDEX = json.load(open(f"{RAW}/clips-from/index.json"))
WORK, CELL, COLS, FEET, FAR = 192, 64, 16, 0.90625, 0.07
COUNT = {"idle": 8, "walk": 12, "attack": 10, "hit": 5, "fall": 8}

def clean(path):
    """The cut-out, kept beside the raw art so a rebuild is quick."""
    out = f"{RAW}/cut/{os.path.basename(os.path.dirname(path))}-{os.path.basename(path)}"
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(path):
        os.makedirs(f"{RAW}/cut", exist_ok=True)
        cut(path, keep_parts=9, min_part=0.02, crop=False).save(out)
    return Image.open(out).convert("RGBA")

def box(im):
    y, x = np.nonzero(np.asarray(im.getchannel("A")) > 128)
    return x.mean(), y.min(), y.max(), x.min(), x.max()

def place(im, k, ox, oy, tx, ty):
    """Scale by k and put the point (ox, oy) of the drawing at (tx, ty) of a work cell."""
    im = resize(im, max(1, round(im.width * k)), max(1, round(im.height * k)))
    c = Image.new("RGBA", (WORK, WORK)); c.paste(im, (round(tx - ox * k), round(ty - oy * k)))
    return c

def cells(new, old, n):
    """Painted cells moved back onto the feet and centre of the frames they were painted from."""
    out = []
    for i in range(n):
        at = (i % 3 * 416, i // 3 * 416, i % 3 * 416 + 416, i // 3 * 416 + 416)
        a, b = new.crop(at), old.crop(at)
        (ax, at_, ab, *_), (bx, bt, bb, *_) = box(a), box(b)
        fix = min(1.08, max(0.92, (bb - bt) / (ab - at_))); k = WORK / 400
        out.append(place(a, k * fix, ax, ab, (bx - 8) * k, (bb - 8) * k))
    return out

def keys(name):
    """Every key drawing: {dir: {clip: [images]}} and the repainted single frames under their old names."""
    raw = {}
    for v in ("front", "back"):
        nm = f"{name}-{v}_walk"
        got = cells(clean(f"{RAW}/painted/{nm}-{PICK.get(nm, 1)}.png"), clean(f"{RAW}/from/{nm}.png"), 6)
        raw.update({f"{v}_walk_{i}": g for i, g in enumerate(got)})
    for sheet, names in INDEX.items():
        if sheet.split("-")[0] != name: continue
        got = cells(clean(f"{RAW}/clips/{sheet}-{PICK.get(sheet, 1)}.png"), clean(f"{RAW}/clips-from/{sheet}.png"), len(names))
        raw.update(zip(names, got))
    out = {}
    for v, d in (("front", "se"), ("back", "ne")):
        def of(clip): return [raw[k] for k in sorted(raw) if k.startswith(f"{v}_{clip}_")]
        out[d] = {"idle": of("idle"), "walk": of("walk"), "attack": of("attack"), "hit": of("hit"), "fall": of("death")}
        if d == "ne" and name != "shoela":  # the back drawings face left, except Shoela's
            out[d] = {c: [i.transpose(Image.FLIP_LEFT_RIGHT) for i in ims] for c, ims in out[d].items()}
    _, top, bottom, *_ = box(raw["front_idle_0"]); tall = bottom - top
    for v, d in (("side", "e"), ("south", "s"), ("north", "n")):
        key = f"{name}-{v}"
        still = clean(f"{RAW}/stills/{key}-{PICK[key]}.png"); sx, st, sb, *_ = box(still)
        # a horse seen end-on is as tall as from the side; the weapon must not decide the size
        k = tall / (sb - st) * (1.06 if name == "sakhr" and v != "side" else 1)
        def pose(p, centre=False):
            im = clean(f"{RAW}/edits/{key}-{p}-{PICK.get(f'{key}-{p}', 1)}.png"); x, _, b, *_ = box(im)
            return place(im, k, x if centre else sx, b, WORK / 2, WORK * FEET)
        s = place(still, k, sx, sb, WORK / 2, WORK * FEET)
        # end-on views march out of the standing drawing (`march`)
        a, b = (pose("stepA", True), pose("stepB", True)) if v == "side" else (s, s)
        walk = [s] if v != "side" else [a, b] if name == "barq" else [a, s, b, s]
        out[d] = {"idle": [s], "walk": walk, "attack": [pose("wind"), pose("blow")], "hit": [pose("hit")], "fall": [pose("kneel"), pose("lie")]}
    return out, raw

def breathe(im):
    """A calm breath: the body rises a little from the feet and leans a hair, looping."""
    t = tens(im)[None]; g = grid(1, WORK); up = (FEET * 2 - 1 - g[..., 1]).clamp(0, 2)
    out = []
    for i in range(COUNT["idle"]):
        p = i / COUNT["idle"] * 2 * math.pi
        w = g.clone(); w[..., 1] += up * 0.014 * math.sin(p); w[..., 0] += up ** 2 * 0.006 * math.sin(p - 0.9)
        out.append(F.grid_sample(t, w, align_corners=False)[0])
    return out

def slide(a, b, f):
    """For poses too far apart to join: the nearer drawing, carried part of the way to the other one's place."""
    near, far, t = (a, b, f) if f < 0.5 else (b, a, 1 - f)
    (x, y0, y1, *_), (u, v0, v1, *_) = box(near), box(far)
    k = 1 + ((v1 - v0) / max(1, y1 - y0) - 1) * t * 0.35
    k = min(1.12, max(0.8, k)); im = resize(near, WORK, round(WORK * k)); c = Image.new("RGBA", (WORK, WORK))
    c.paste(im, (round((u - x) * t * 0.6), round(y1 - y1 * k))); return c

def march(im, p, horse):
    """One moment of marching seen end-on, bent out of the standing drawing: the boots lift in turn, the body rises as
    the legs pass and rolls towards the standing leg."""
    t = tens(im)[None]; g = grid(1, WORK); w = g.clone(); x, y = g[..., 0], g[..., 1]
    foot = FEET * 2 - 1; up = (foot - y).clamp(0, 2); turn = p * 2 * math.pi
    leg = ((y - (foot - 0.34)) / 0.26).clamp(0, 1); leg = leg * leg * (3 - 2 * leg)
    for side, lift in ((-1, max(0, math.sin(turn))), (1, max(0, -math.sin(turn)))):
        near = ((side * x + 0.02) / 0.05).clamp(0, 1) * ((0.62 - side * x) / 0.12).clamp(0, 1)
        w[..., 1] += leg * near * lift ** 0.8 * (0.17 if horse else 0.15)
    w[..., 1] += up * (0.03 if horse else 0.022) * (abs(math.sin(turn)) - 0.5)
    w[..., 0] += up * (0.03 if horse else 0.045) * math.sin(turn)
    return F.grid_sample(t, w, align_corners=False)[0]

def plan(clip, n, contact, end_on=False):
    """Positions along the chain of keys for each frame of a clip."""
    if clip == "walk": return [i * n / COUNT["walk"] for i in range(COUNT["walk"])]
    if clip == "attack":  # chain: idle, keys..., idle; the blow is held for two frames
        c, e = contact + 1, n + 1
        return [*np.linspace(0.45, c, 5)[:4], c, c, *np.linspace(c, e, 5)[1:]]
    if clip == "hit": return [0.5, 1, *([1, 1.4, 1.75] if n == 1 else [1.6, 2, 2.55])]
    return [0.45, 1, 1, 1.5, 2, 2, 2, 2] if n == 2 else [*np.linspace(0.6, n, 6), n, n]

def build(name):
    art, raw = keys(name); meta = json.load(open(f"{LIVE}/characters/{name}.json"))["meta"]["clips"]
    names, want = [], []
    done = {}
    for d in ("n", "ne", "e", "se", "s"):
        view = "back" if d in ("n", "ne") else "front"; idle = art[d]["idle"][0]
        for i, t in enumerate(breathe(idle)): done[f"{d}_idle_{i}"] = t
        for clip in ("walk", "attack", "hit", "fall"):
            ks = art[d][clip]; loop = clip == "walk"
            chain = ks + ks[:1] if loop else [idle, *ks, idle]
            contact = (meta[f"{view}_attack"].get("contactFrame", 2) if len(ks) > 2 else 1) if clip == "attack" else 0
            for i, p in enumerate(plan(clip, len(ks), contact)):
                j = min(int(p + 1e-6), len(chain) - 1); f = p - j; nm = f"{d}_{clip}_{i}"
                if f < 0.04: done[nm] = tens(chain[j])
                elif f > 0.96: done[nm] = tens(chain[j + 1])
                else: want.append((nm, chain[j], chain[j + 1], f))
    # fit every different pair once, in batches
    pairs = {}
    for nm, a, b, f in want: pairs.setdefault((id(a), id(b)), (a, b, []))[2].append((nm, f))
    items = list(pairs.values()); log = []
    for s in range(0, len(items), 24):
        part = items[s:s + 24]; ts = sorted({f for *_, l in part for _, f in l})
        A, B = (torch.stack([tens(p[i]) for p in part]) for i in (0, 1))
        mid, miss = between(A, B, ts)
        for q, (*_, l) in enumerate(part):
            log.append((round(miss[q], 3), l[0][0]))
            for nm, f in l:
                if miss[q] > FAR:
                    done[nm] = tens(slide(*part[q][:2], f)); continue
                t = mid[ts.index(f)][q]; a = t[3:].clamp(1e-4, 1)
                hard = ((a - 0.3) / 0.4).clamp(0, 1)  # drops the faint double of a limb that moved too far
                done[nm] = torch.cat([t[:3] / a * hard, hard])
    for d in ("n", "s"):
        for i in range(COUNT["walk"]): done[f"{d}_walk_{i}"] = march(art[d]["idle"][0], i / COUNT["walk"], name == "barq")
    print(sorted(log, reverse=True)[:40], flush=True) if os.environ.get("LOG") else None
    order = [f"{d}_{c}_{i}" for d in ("n", "ne", "e", "se", "s") for c in COUNT for i in range(COUNT[c])]
    sheet = Image.new("RGBA", (COLS * CELL, -(-len(order) // COLS) * CELL))
    for i, nm in enumerate(order):
        at = (i % COLS * CELL, i // COLS * CELL)
        sheet.paste(resize(image(done[nm]), CELL, CELL), at)
    os.makedirs(f"{LIVE}/soldiers", exist_ok=True)
    sheet.save(f"{LIVE}/soldiers/{name}.webp", quality=88, method=6)
    os.makedirs(f"{RAW}/frames/{name}", exist_ok=True)
    for nm, t in done.items(): image(t).save(f"{RAW}/frames/{name}/{nm}.png", compress_level=1)
    for nm, im in raw.items(): im.save(f"{RAW}/frames/{name}/{nm}.png", compress_level=1)
    print(name, sheet.size, len(order), flush=True)

if __name__ == "__main__":
    for n in NAMES: build(n)
