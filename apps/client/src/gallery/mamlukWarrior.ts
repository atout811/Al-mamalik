/**
 * Mamluk pass over the Tiny Swords warrior (pack licence allows edits). Keeps the pack's drawing
 * and animation, and per frame: plume → turban around a steel helmet with a gold spike, cross
 * visor → eye slit, straight sword → curved silver sabre with a gold guard, kite shield → round
 * shield in the kingdom colour with a gold rim and boss.
 *
 * Kingdom sheets are palette swaps of the blue sheet, so the parts are found on the blue sheet and
 * the edits are applied to any kingdom's pixels at the same positions.
 */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const OUT = 0x161c2e;
const CREAM = 0xefe1ab;
const SHADE = 0xc8a876;
const WHITE = 0xffffff;
const NAVY = 0x485884;
const BLUE = 0x4697ac;
const BLADE = [0xd4edc2, 0x9cbeaa, 0x688c8a];

const STEEL = [0xf2f5f9, 0xc5cdd8, 0x8e98aa, 0x5d6578] as const;
const SABRE = new Map([
  [0xd4edc2, 0xf6f9fc],
  [0x9cbeaa, 0xc3ccd8],
  [0x688c8a, 0x7b869b],
]);
const GOLD = [0xffeaa3, 0xf0bd4f, 0xb87a2e] as const;
const CLOTH = [0xfffaf0, 0xeadbb9, 0xc4a987] as const;

type Part = 'helmet' | 'plume' | 'shield' | 'sword' | 'body' | 'other';

export function mamlukize(blue: Pixels, kingdom: Pixels, frame = 192): Pixels {
  const { width, height } = blue;
  const out = new Uint8ClampedArray(kingdom.data);
  // The kingdom's own field colours, read where the blue sheet uses its blue and navy.
  const field = { light: 0, dark: 0, outline: OUT };
  for (let i = 0; i < width * height; i++) {
    const c = rgb(blue.data, i);
    if (blue.data[i * 4 + 3] !== 255) continue;
    if (c === BLUE && !field.light) field.light = rgb(kingdom.data, i);
    if (c === NAVY && !field.dark) field.dark = rgb(kingdom.data, i);
    if (c === OUT) field.outline = rgb(kingdom.data, i);
  }
  for (let fy = 0; fy + frame <= height; fy += frame)
    for (let fx = 0; fx + frame <= width; fx += frame) editFrame(blue, out, width, fx, fy, frame, field);
  return { data: out, width, height };
}

function rgb(d: Uint8ClampedArray, i: number) {
  return ((d[i * 4] ?? 0) << 16) | ((d[i * 4 + 1] ?? 0) << 8) | (d[i * 4 + 2] ?? 0);
}

function editFrame(
  blue: Pixels,
  out: Uint8ClampedArray,
  width: number,
  fx: number,
  fy: number,
  size: number,
  field: { light: number; dark: number; outline: number },
) {
  const at = (x: number, y: number) => (fy + y) * width + fx + x;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size;
  const src = (x: number, y: number) => rgb(blue.data, at(x, y));
  const opaque = (x: number, y: number) => inside(x, y) && blue.data[at(x, y) * 4 + 3] === 255;
  const set = (x: number, y: number, c: number) => {
    if (!inside(x, y)) return;
    const i = at(x, y) * 4;
    out[i] = (c >> 16) & 255;
    out[i + 1] = (c >> 8) & 255;
    out[i + 2] = c & 255;
    out[i + 3] = 255;
  };
  const clear = (x: number, y: number) => {
    if (inside(x, y)) out[at(x, y) * 4 + 3] = 0;
  };
  const shown = (x: number, y: number) => inside(x, y) && (out[at(x, y) * 4 + 3] ?? 0) > 0;
  const shownColor = (x: number, y: number) => rgb(out, at(x, y));

  // 1. Components of coloured (non-outline) pixels, 4-connected.
  const label = new Int32Array(size * size).fill(-1);
  const parts: { colors: Set<number>; px: number[]; x0: number; x1: number; y0: number; y1: number }[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!opaque(x, y) || src(x, y) === OUT || label[y * size + x] !== -1) continue;
      const id = parts.length;
      const part = { colors: new Set<number>(), px: [] as number[], x0: x, x1: x, y0: y, y1: y };
      parts.push(part);
      const stack = [y * size + x];
      label[y * size + x] = id;
      while (stack.length) {
        const p = stack.pop() ?? 0;
        const px = p % size,
          py = (p - px) / size;
        part.px.push(p);
        part.colors.add(src(px, py));
        part.x0 = Math.min(part.x0, px);
        part.x1 = Math.max(part.x1, px);
        part.y0 = Math.min(part.y0, py);
        part.y1 = Math.max(part.y1, py);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = px + dx,
            ny = py + dy;
          if (!opaque(nx, ny) || src(nx, ny) === OUT || label[ny * size + nx] !== -1) continue;
          label[ny * size + nx] = id;
          stack.push(ny * size + nx);
        }
      }
    }
  // The helmet touches the blue collar with no outline, so helmet and body come out as one piece;
  // the shield is the other cream-and-blue piece, further left. Split the big piece by colour.
  const warm = (c: number) => c === CREAM || c === SHADE || c === WHITE;
  const cool = (c: number) => c === NAVY || c === BLUE;
  const mixed = parts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => [...p.colors].some(warm) && [...p.colors].some(cool))
    .sort((a, b) => b.p.px.length - a.p.px.length)
    .slice(0, 2);
  if (mixed.length < 2) return;
  const [first, second] = mixed as [(typeof mixed)[0], (typeof mixed)[0]];
  const shieldPart = first.p.x0 < second.p.x0 ? first : second;
  const figure = shieldPart === first ? second : first;
  const shield = shieldPart.p;
  const pk: Part[] = Array<Part>(size * size).fill('other');
  const helmet = { x0: size, x1: -1, y0: size, y1: -1 };
  for (const p of figure.p.px) {
    const x = p % size,
      y = (p - x) / size;
    if (warm(src(x, y))) {
      pk[p] = 'helmet';
      helmet.x0 = Math.min(helmet.x0, x);
      helmet.x1 = Math.max(helmet.x1, x);
      helmet.y0 = Math.min(helmet.y0, y);
      helmet.y1 = Math.max(helmet.y1, y);
    } else pk[p] = 'body';
  }
  // The plume hangs down behind the helmet and joins the collar, so cut it by height.
  for (const p of figure.p.px) {
    const y = Math.floor(p / size);
    if (pk[p] === 'body' && y < helmet.y0 + (helmet.y1 - helmet.y0) * 0.62) pk[p] = 'plume';
  }
  for (const p of shield.px) pk[p] = 'shield';
  parts.forEach((part, i) => {
    if (i === figure.i || i === shieldPart.i) return;
    const kind: Part = BLADE.some((c) => part.colors.has(c))
      ? 'sword'
      : [...part.colors].some(cool) && part.y0 < helmet.y0 + (helmet.y1 - helmet.y0) * 0.3
        ? 'plume'
        : [...part.colors].some(cool)
          ? 'body'
          : 'other';
    for (const p of part.px) pk[p] = kind;
  });
  const kindAt = (x: number, y: number): Part | 'outline' | 'none' => {
    if (!opaque(x, y)) return 'none';
    if (src(x, y) === OUT) return 'outline';
    return pk[y * size + x] ?? 'other';
  };
  // An outline pixel belongs to a removed part when it touches that part and nothing kept.
  const removable = (x: number, y: number, gone: Part) => {
    let touches = false;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const k = kindAt(x + dx, y + dy);
        if (k === gone) touches = true;
        else if (k !== 'none' && k !== 'outline' && (dx === 0 || dy === 0)) return false;
      }
    return touches;
  };

  // 2. Remove the plume and the kite shield (with their own outlines).
  const erased = new Uint8Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = kindAt(x, y);
      if (
        k === 'plume' ||
        k === 'shield' ||
        (k === 'outline' && (removable(x, y, 'plume') || removable(x, y, 'shield')))
      ) {
        clear(x, y);
        erased[y * size + x] = k === 'shield' || (k === 'outline' && removable(x, y, 'shield')) ? 2 : 1;
      }
    }
  // Outlines are often two pixels thick: peel what is left touching only removed pixels.
  for (let pass = 0; pass < 3; pass++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (erased[y * size + x] || kindAt(x, y) !== 'outline') continue;
        let from = 0,
          kept = false;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!inside(x + dx, y + dy)) continue;
            const e = erased[(y + dy) * size + x + dx] ?? 0;
            const k = kindAt(x + dx, y + dy);
            if (e) from = e;
            else if (k !== 'none' && k !== 'outline' && (dx === 0 || dy === 0)) kept = true;
          }
        if (from && !kept) {
          clear(x, y);
          erased[y * size + x] = from;
        }
      }

  // 3. Helmet to steel; drop the cross's vertical bar to leave an eye slit.
  const slitRows = new Map<number, number>();
  for (let y = helmet.y0; y <= helmet.y1; y++)
    for (let x = helmet.x0; x <= helmet.x1; x++)
      if (src(x, y) === OUT && enclosedBy(x, y)) slitRows.set(y, (slitRows.get(y) ?? 0) + 1);
  const slitY = [...slitRows.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
  function enclosedBy(x: number, y: number) {
    let left = false,
      right = false,
      up = false,
      down = false;
    for (let d = 1; d < 12; d++) {
      left ||= pk[y * size + x - d] === 'helmet';
      right ||= pk[y * size + x + d] === 'helmet';
      up ||= pk[(y - d) * size + x] === 'helmet';
      down ||= pk[(y + d) * size + x] === 'helmet';
    }
    return left && right && (up || down);
  }
  const steelOf = (c: number) => (c === WHITE ? STEEL[0] : c === CREAM ? STEEL[1] : STEEL[2]);
  for (let p = 0; p < size * size; p++) {
    if (pk[p] !== 'helmet') continue;
    const x = p % size,
      y = (p - x) / size;
    set(x, y, steelOf(src(x, y)));
  }
  for (let y = helmet.y0; y <= helmet.y1; y++)
    for (let x = helmet.x0; x <= helmet.x1; x++)
      if (src(x, y) === OUT && enclosedBy(x, y) && Math.abs(y - slitY) > 1) set(x, y, STEEL[2]);

  // 4. Shield: round, kingdom field, gold rim and boss. Fill what it no longer hides.
  const cx = (shield.x0 + shield.x1) / 2 + 1,
    cy = (shield.y0 + shield.y1) / 2;
  const r = Math.min(17, (shield.x1 - shield.x0) / 2 + 4);
  const disc = (x: number, y: number) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (erased[y * size + x] !== 2 || disc(x, y) <= r + 1) continue;
      // Hidden helmet or body: continue the colour found on both sides of the row.
      const left = nearest(x, y, -1),
        right = nearest(x, y, 1);
      if (left && right && left === right && left !== 'other')
        set(x, y, left === 'helmet' ? STEEL[2] : field.dark);
    }
  function nearest(x: number, y: number, step: number): Part | undefined {
    for (let d = 1; d < 30; d++) {
      const k = kindAt(x + d * step, y);
      if (k === 'helmet' || k === 'body') return erased[y * size + x + d * step] ? undefined : k;
    }
    return undefined;
  }
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const d = disc(x, y);
      if (d > r + 1) continue;
      if (d > r) {
        set(x, y, field.outline);
        continue;
      }
      const nx = (x + 0.5 - cx) / r,
        ny = (y + 0.5 - cy) / r;
      const light = -0.6 * nx - 0.75 * ny;
      const t = light > 0.45 ? 0 : light < -0.35 ? 2 : 1;
      const q = d / r;
      const ray = Math.abs(Math.sin(Math.atan2(ny, nx) * 4)) < 0.16 && q < 0.74 && q > 0.3;
      let c: number;
      if (q > 0.82) c = GOLD[t];
      else if (q > 0.76) c = field.outline;
      else if (q < 0.18) c = q < 0.09 ? GOLD[0] : GOLD[1];
      else if (q < 0.25) c = GOLD[2];
      else if (ray) c = GOLD[t === 2 ? 2 : 1];
      else c = t === 0 ? field.light : t === 1 ? mixColor(field.light, field.dark, 0.5) : field.dark;
      set(x, y, c);
    }

  // 5. Sabre: recolour the blade to silver, gold guard, and bend it backwards toward the tip.
  const blade: [number, number, number][] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const k = kindAt(x, y);
      if (k === 'sword' && BLADE.includes(src(x, y))) blade.push([x, y, src(x, y)]);
      else if (k === 'outline' && nearBlade(x, y) && !touchesKept(x, y)) blade.push([x, y, OUT]);
      else if (k === 'sword') set(x, y, GOLD[(src(x, y) === NAVY ? 2 : 1) as 1 | 2]);
    }
  function nearBlade(x: number, y: number) {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (opaque(x + dx, y + dy) && BLADE.includes(src(x + dx, y + dy))) return true;
    return false;
  }
  function touchesKept(x: number, y: number) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const k = kindAt(x + dx, y + dy);
      if (k !== 'none' && k !== 'outline' && k !== 'sword' && k !== 'plume' && k !== 'shield') return true;
    }
    return false;
  }
  if (blade.length) {
    const top = Math.min(...blade.map((b) => b[1])),
      bottom = Math.max(...blade.map((b) => b[1]));
    for (const [x, y] of blade) clear(x, y);
    const bend = (y: number) => {
      const t = (bottom - y) / Math.max(1, bottom - top);
      return -Math.round(9 * t * t);
    };
    for (const [x, y, c] of blade) set(x + bend(y), y, c === OUT ? field.outline : (SABRE.get(c) ?? c));
  }

  // 6. Turban around the helmet top, steel dome above it, gold spike.
  const rowSpan = (y: number) => {
    let a = size,
      b = -1;
    for (let x = 0; x < size; x++)
      if (pk[y * size + x] === 'helmet') {
        a = Math.min(a, x);
        b = Math.max(b, x);
      }
    return [a, b] as const;
  };
  const bandTop = helmet.y0 + 7,
    bandBottom = helmet.y0 + 15;
  const [ha, hb] = rowSpan(bandBottom);
  const hcx = Math.round((ha + hb) / 2);
  const half = Math.round((hb - ha) / 2) + 3;
  // A rounded wrap: an ellipse of cloth whose folds bend around the head.
  const drawTurban = () => {
    const tcy = (bandTop + bandBottom) / 2,
      rx = half + 1,
      ry = 6;
    for (let y = Math.floor(tcy - ry - 1); y <= Math.ceil(tcy + ry + 1); y++)
      for (let x = hcx - rx - 1; x <= hcx + rx + 1; x++) {
        const nx = (x + 0.5 - hcx) / rx,
          ny = (y + 0.5 - tcy) / ry;
        const e = nx * nx + ny * ny;
        const outer = ((x + 0.5 - hcx) / (rx + 1)) ** 2 + ((y + 0.5 - tcy) / (ry + 1)) ** 2;
        if (outer > 1) continue;
        if (e > 1) {
          set(x, y, field.outline);
          continue;
        }
        // Folds run diagonally and curve with the head; light from the upper left.
        const wrap = (y - tcy) * 1.6 + (x - hcx) * 0.7 - nx * nx * 5;
        const fold = ((Math.round(wrap) % 8) + 8) % 8;
        const light = -0.45 * nx - 0.85 * ny;
        const base = light > 0.5 ? 0 : light < -0.45 ? 2 : 1;
        set(x, y, fold === 0 ? CLOTH[2] : fold === 1 && base < 2 ? CLOTH[0] : CLOTH[base]);
      }
    // Loose end of the cloth falling at the back of the head.
    for (let i = 0; i < 7; i++) {
      const x = hcx - rx + 1 - Math.round(i * 0.35),
        y = Math.round(tcy) + 2 + i;
      set(x - 1, y, field.outline);
      set(x, y, CLOTH[i < 3 ? 1 : 2]);
      set(x + 1, y, CLOTH[2]);
      set(x + 2, y, field.outline);
    }
    for (let x = hcx - rx - 2; x <= hcx - rx + 3; x++) set(x, Math.round(tcy) + 9, field.outline);
  };
  // Dome: a half ellipse rising out of the turban.
  const domeBase = Math.round((bandTop + bandBottom) / 2) - 2;
  const domeR = half - 2,
    domeH = 12;
  for (let y = domeBase - domeH - 1; y < domeBase; y++)
    for (let x = hcx - domeR - 1; x <= hcx + domeR + 1; x++) {
      const nx = (x + 0.5 - hcx) / domeR,
        ny = (y + 0.5 - domeBase) / domeH;
      const e = nx * nx + ny * ny;
      const outer = ((x + 0.5 - hcx) / (domeR + 1)) ** 2 + ((y + 0.5 - domeBase) / (domeH + 1)) ** 2;
      if (outer > 1) continue;
      if (e > 1) {
        set(x, y, field.outline);
        continue;
      }
      const light = -0.7 * nx - 0.5 * ny;
      const flute = x === hcx || x === hcx - 1;
      set(
        x,
        y,
        flute
          ? x === hcx - 1
            ? STEEL[0]
            : STEEL[2]
          : light > 0.45
            ? STEEL[0]
            : light < -0.2
              ? STEEL[2]
              : STEEL[1],
      );
    }
  const spikeTop = domeBase - domeH - 8;
  for (let y = spikeTop; y < domeBase - domeH; y++) {
    const w = y < spikeTop + 3 ? 1 : 0;
    for (let x = hcx - 2 - w; x <= hcx + 1 + w; x++) {
      const edge = x === hcx - 2 - w || x === hcx + 1 + w || y === spikeTop;
      set(x, y, edge ? field.outline : x < hcx ? GOLD[0] : GOLD[2]);
    }
  }

  drawTurban();

  // 7. Close any coloured pixel left touching transparency with an outline.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!shown(x, y) || (out[at(x, y) * 4 + 3] ?? 0) < 255 || shownColor(x, y) === field.outline) continue;
      if (!erased[y * size + x] && kindAt(x, y) !== 'helmet' && kindAt(x, y) !== 'body') continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        if (inside(x + dx, y + dy) && !shown(x + dx, y + dy)) {
          set(x, y, field.outline);
          break;
        }
    }
}

function mixColor(a: number, b: number, t: number) {
  const c = [16, 8, 0].map((s) => Math.round((1 - t) * ((a >> s) & 255) + t * ((b >> s) & 255)));
  return ((c[0] ?? 0) << 16) | ((c[1] ?? 0) << 8) | (c[2] ?? 0);
}
