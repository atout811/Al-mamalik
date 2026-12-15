/**
 * River regions on the season map (docs/decisions.md 2026-12-15 "River regions on the map"): a winding river
 * with earth and sand banks, reeds, a green strip and small fields, kept inside its own region so the land type
 * (and so the battle arena) reads at a glance. It runs below the house and slots, joins the river of a
 * neighbouring river region at their shared border, opens into the sea on the coast and thins out elsewhere.
 * Roads cross it on one bridge; other crossings are shallow fords.
 *
 * `planRivers` is pure. The river is painted once into the ground texture; only the bridges and a few small
 * drifting wave marks are live images.
 */
import type Phaser from 'phaser';
import { createRng } from '@mamalik/shared';
import { inset, pointInPolygon, type Pt, type SeasonGeometry } from './mapGeometry.ts';
import { roadCurve } from './marchView.ts';

const RIVER = {
  /** Half-width of the water, in world units. */
  half: 9,
  /** Half-width at a border shared with another river region (both sides use it, so they line up). */
  joint: 7,
  /** Half-width where a river thins out inside its region. */
  tip: 2.2,
  /** How far below the centre the river runs (the slots stand at 36). */
  dip: 60,
  /** Green strip beyond the sand. */
  green: 10,
};
/** Neighbours joined only when their border is to the side: higher up, the river would run through the sites. */
const JOIN_MAX_SIN = 0.66;
const FLOW_KEY = 'season:river-flow';

export interface RiverPoint {
  readonly x: number;
  readonly y: number;
  /** Half-width of the water here. */
  readonly half: number;
}
export interface RiverCrossing {
  readonly at: Pt;
  /** Heading of the road. */
  readonly angle: number;
  /** Half-length of the crossing along the road. */
  readonly half: number;
  readonly bridge: boolean;
}
type EndKind = 'joint' | 'sea' | 'tip';
export interface River {
  readonly region: number;
  readonly pts: readonly RiverPoint[];
  readonly ends: readonly [EndKind, EndKind];
  readonly crossings: readonly RiverCrossing[];
  readonly fields: readonly { x: number; y: number; w: number; h: number; ripe: boolean }[];
}

const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const RAD = Math.PI / 180;

/** Catmull-Rom curve through the control points, about one point every `step` units. */
function curve(ctrl: readonly Pt[], step = 1.5): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < ctrl.length; i++) {
    const b = ctrl[i] as Pt;
    const c = ctrl[i + 1] as Pt;
    const a = ctrl[i - 1] ?? b;
    const d = ctrl[i + 2] ?? c;
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    const at = (k: 0 | 1, t: number) =>
      0.5 *
      (2 * b[k] +
        (c[k] - a[k]) * t +
        (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
        (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
    for (let s = 0; s < n; s++) out.push([at(0, s / n), at(1, s / n)]);
  }
  out.push(ctrl[ctrl.length - 1] as Pt);
  return out;
}

/** The point of the cell's outline nearest to the heading `angle` from its centre. */
function edgeAt(cell: readonly Pt[], [cx, cy]: Pt, angle: number): Pt {
  let best = cell[0] as Pt;
  let top = -Infinity;
  for (const p of cell) {
    const score = Math.cos(Math.atan2(p[1] - cy, p[0] - cx) - angle);
    if (score > top) {
      top = score;
      best = p;
    }
  }
  return best;
}

/**
 * Where the rivers of two touching territories meet: low on their shared border, clear of the sites above and of
 * the road through its middle. Null when they do not touch (or barely).
 */
function sharedBorder(geo: SeasonGeometry, i: number, j: number): Pt | null {
  const a = geo.centres[i] as Pt;
  const b = geo.centres[j] as Pt;
  const on = (geo.cells[i] ?? []).filter((p) => {
    const own = Math.hypot(p[0] - a[0], p[1] - a[1]);
    return (
      Math.abs(own - Math.hypot(p[0] - b[0], p[1] - b[1])) < 0.5 &&
      !geo.centres.some((c, k) => k !== i && k !== j && Math.hypot(p[0] - c[0], p[1] - c[1]) < own - 0.5)
    );
  });
  let far: [Pt, Pt] | null = null;
  let len = 24;
  for (const p of on)
    for (const q of on) {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d > len) {
        len = d;
        far = [p, q];
      }
    }
  if (!far) return null;
  const [low, high] = far[0][1] > far[1][1] ? far : [far[1], far[0]];
  return mix(low, high, 0.27);
}

interface RiverRegion {
  readonly id: string;
  readonly terrain: string | null;
}

export function planRivers(
  geo: SeasonGeometry,
  regions: readonly RiverRegion[],
  roads: readonly (readonly [string, string])[],
): River[] {
  const wet = regions.flatMap((r, i) =>
    r.terrain === 'river' && (geo.cells[i]?.length ?? 0) >= 3 && geo.centres[i] ? [i] : [],
  );
  // Pair up neighbouring river regions, flattest borders first; each river has one left and one right end.
  const joints = new Map<string, { at: Pt; other: Pt }>();
  const pairs: { i: number; j: number; at: Pt; sin: number }[] = [];
  for (const i of wet)
    for (const j of wet) {
      if (j <= i) continue;
      const a = geo.centres[i] as Pt;
      const b = geo.centres[j] as Pt;
      const sin = Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      const at = sin <= JOIN_MAX_SIN ? sharedBorder(geo, i, j) : null;
      if (at) pairs.push({ i, j, at, sin });
    }
  pairs.sort((p, q) => p.sin - q.sin || p.i - q.i || p.j - q.j);
  for (const { i, j, at } of pairs) {
    const a = geo.centres[i] as Pt;
    const b = geo.centres[j] as Pt;
    const keyI = `${i}:${b[0] > a[0] ? 'r' : 'l'}`;
    const keyJ = `${j}:${b[0] > a[0] ? 'l' : 'r'}`;
    if (joints.has(keyI) || joints.has(keyJ)) continue;
    joints.set(keyI, { at, other: b });
    joints.set(keyJ, { at, other: a });
  }

  const index = new Map(regions.map((r, i) => [r.id, i]));
  return wet.map((i): River => {
    const cell = geo.cells[i] as readonly Pt[];
    const centre = geo.centres[i] as Pt;
    const [cx, cy] = centre;
    const rng = createRng(`${(regions[i] as RiverRegion).id}:river`);
    const room = inset(cell, centre, 0.9);
    // A shallow region gets a lower, narrower river, so the slots stay on dry land.
    const south = edgeAt(cell, centre, Math.PI / 2)[1] - cy;
    const dip = Math.min(RIVER.dip, south * 0.84);
    const wide = Math.max(5, Math.min(RIVER.half, dip - 44));
    const keepIn = (p: Pt): Pt => {
      let q = p;
      for (let t = 0.1; t < 1 && !pointInPolygon(q, room); t += 0.1) q = mix(p, [cx, cy + dip], t);
      return q;
    };
    /** Control points of one side, from the far end inwards. */
    const side = (dir: -1 | 1): { pts: Pt[]; kind: EndKind } => {
      const heading = (deg: number) => (dir > 0 ? deg : 180 - deg) * RAD;
      const hug = (deg: number) => mix(centre, edgeAt(cell, centre, heading(deg)), 0.84);
      const joint = joints.get(`${i}:${dir > 0 ? 'r' : 'l'}`);
      if (joint) {
        const [jx, jy] = joint.at;
        const l = Math.hypot(joint.other[0] - cx, joint.other[1] - cy) || 1;
        const out: Pt = [(joint.other[0] - cx) / l, (joint.other[1] - cy) / l];
        const pts: Pt[] = [
          [jx + out[0] * 12, jy + out[1] * 12],
          [jx, jy],
          [jx - out[0] * 9, jy - out[1] * 9],
        ];
        // Follow the border down past the sites before turning under the house.
        const deg = Math.atan2(jy - cy, Math.abs(jx - cx)) / RAD;
        for (const d of [0, 24]) if (d > deg + 16) pts.push(hug(d));
        return { pts, kind: 'joint' };
      }
      const deg = 22 + rng.next() * 10;
      const edge = edgeAt(cell, centre, heading(deg));
      const dx = edge[0] - geo.centre[0];
      const dy = edge[1] - geo.centre[1];
      const d = Math.hypot(dx, dy) || 1;
      if (d > geo.coastAt(Math.atan2(dy, dx)) - 3)
        return {
          pts: [[edge[0] + (dx / d) * 16, edge[1] + (dy / d) * 16], mix(centre, edge, 0.9)],
          kind: 'sea',
        };
      return { pts: [mix(centre, edge, 0.88)], kind: 'tip' };
    };
    const left = side(-1);
    const right = side(1);
    const lift = () => 0.95 + rng.next() * 0.1;
    const line = curve([
      ...left.pts,
      keepIn([cx - 38, cy + dip * lift()]),
      keepIn([cx + (rng.next() - 0.5) * 14, cy + dip * (0.93 + rng.next() * 0.05)]),
      keepIn([cx + 38, cy + dip * lift()]),
      ...right.pts.slice().reverse(),
    ]);
    const n = line.length - 1;
    const endHalf: Record<EndKind, number> = { joint: RIVER.joint, sea: RIVER.half + 5, tip: RIVER.tip };
    const pts = line.map(([x, y], k): RiverPoint => {
      const body = wide + Math.sin(k * 0.07 + i) * 0.9;
      // Ease from the end's width to the body over the first and last ~36 units.
      const ease = (steps: number, from: number) => {
        const t = Math.min(1, steps / 24);
        return from + (body - from) * t * t * (3 - 2 * t);
      };
      const l = ease(k, endHalf[left.kind]);
      const r = ease(n - k, endHalf[right.kind]);
      return { x, y, half: k < n / 2 ? l : r };
    });

    const found: Omit<RiverCrossing, 'bridge'>[] = [];
    for (const [a, b] of roads) {
      const ia = index.get(a);
      const ib = index.get(b);
      if (ia === undefined || ib === undefined || (ia !== i && ib !== i)) continue;
      const hit = crossing(roadCurve(geo.centres[ia] as Pt, geo.centres[ib] as Pt, `${a}|${b}`), pts);
      if (hit && pointInPolygon(hit.at, inset(cell, centre, 0.93))) found.push(hit);
    }
    // The steepest crossing near the middle gets the bridge.
    found.sort((p, q) => Math.abs(Math.cos(p.angle)) - Math.abs(Math.cos(q.angle)));
    const crossings = found.map((c, k) => ({ ...c, bridge: k === 0 }));

    // Small fields where a whole plot fits between the river and the border.
    const fields: { x: number; y: number; w: number; h: number; ripe: boolean }[] = [];
    const land = inset(cell, centre, 0.92);
    const start = Math.floor(rng.next() * pts.length);
    for (let s = 0; s < pts.length && fields.length < 2; s += 4) {
      const p = pts[(start + s) % pts.length] as RiverPoint;
      for (const [w, h] of [
        [22, 13],
        [16, 10],
      ] as const) {
        const x = Math.round(p.x - w / 2);
        const y = Math.round(p.y + p.half + 7);
        const corners: Pt[] = [
          [x, y],
          [x + w, y],
          [x, y + h],
          [x + w, y + h],
        ];
        const fits =
          corners.every((c) => pointInPolygon(c, land)) &&
          pts.every(
            (q) =>
              Math.hypot(Math.max(x - q.x, 0, q.x - x - w), Math.max(y - q.y, 0, q.y - y - h)) > q.half + 4,
          ) &&
          crossings.every((c) => Math.hypot(c.at[0] - x - w / 2, c.at[1] - y - h / 2) > c.half + w / 2) &&
          fields.every((f) => Math.abs(f.x - x) > 30);
        if (!fits) continue;
        fields.push({ x, y, w, h, ripe: fields.length === 0 });
        break;
      }
    }
    return { region: i, pts, ends: [left.kind, right.kind], crossings, fields };
  });
}

/** Where a road first meets the river. */
function crossing(road: readonly Pt[], pts: readonly RiverPoint[]): Omit<RiverCrossing, 'bridge'> | null {
  for (let i = 0; i + 1 < road.length; i++) {
    const [ax, ay] = road[i] as Pt;
    const [bx, by] = road[i + 1] as Pt;
    for (let k = 0; k + 1 < pts.length; k++) {
      const p = pts[k] as RiverPoint;
      const q = pts[k + 1] as RiverPoint;
      const d = (bx - ax) * (q.y - p.y) - (by - ay) * (q.x - p.x);
      if (!d) continue;
      const t = ((p.x - ax) * (q.y - p.y) - (p.y - ay) * (q.x - p.x)) / d;
      const u = ((p.x - ax) * (by - ay) - (p.y - ay) * (bx - ax)) / d;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const angle = Math.atan2(by - ay, bx - ax);
      const slant = Math.abs(Math.sin(angle - Math.atan2(q.y - p.y, q.x - p.x)));
      return { at: [ax + (bx - ax) * t, ay + (by - ay) * t], angle, half: p.half / Math.max(0.6, slant) };
    }
  }
  return null;
}

/** Distance from a point to the nearest water of these rivers (negative inside it). */
export function waterDistance([x, y]: Pt, rivers: readonly River[]): number {
  let best = Infinity;
  for (const r of rivers) for (const p of r.pts) best = Math.min(best, Math.hypot(p.x - x, p.y - y) - p.half);
  return best;
}

// ------------------------------------------------------------------ painting

type Ctx = CanvasRenderingContext2D;

const hash = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise = (x: number, y: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi);
  const v = s(y - yi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(hash(xi, yi), hash(xi + 1, yi), u), l(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};
const dot = (c: Ctx, colour: string, x: number, y: number, w = 1, h = 1) => {
  c.fillStyle = colour;
  c.fillRect(Math.round(x), Math.round(y), w, h);
};

/** Paint every river into the ground canvas (world units; the caller has clipped to the land). */
export function paintRivers(ctx: Ctx, geo: SeasonGeometry, rivers: readonly River[]) {
  for (const river of rivers) {
    const cell = geo.cells[river.region] as readonly Pt[];
    ctx.save();
    ctx.beginPath();
    cell.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    // The mouth also cuts through the bushy rim outside the coast line. Wind it like the cell, so they add up.
    const area = cell.reduce((s, [x, y], i) => {
      const [nx, ny] = cell[(i + 1) % cell.length] as Pt;
      return s + x * ny - nx * y;
    }, 0);
    river.ends.forEach((kind, e) => {
      if (kind !== 'sea') return;
      const p = river.pts[e ? river.pts.length - 1 : 0] as RiverPoint;
      ctx.moveTo(p.x + 24, p.y);
      ctx.arc(p.x, p.y, 24, 0, Math.PI * 2, area < 0);
    });
    ctx.clip('nonzero');
    ctx.imageSmoothingEnabled = false;
    paintRiver(ctx, river);
    ctx.restore();
  }
}

function paintRiver(ctx: Ctx, river: River) {
  const pad = RIVER.green + 14;
  const x0 = Math.floor(Math.min(...river.pts.map((p) => p.x - p.half))) - pad;
  const y0 = Math.floor(Math.min(...river.pts.map((p) => p.y - p.half))) - pad;
  const w = Math.ceil(Math.max(...river.pts.map((p) => p.x + p.half))) + pad - x0;
  const h = Math.ceil(Math.max(...river.pts.map((p) => p.y + p.half))) + pad - y0;
  // Distance to the bank for every pixel: negative in the water.
  const dist = new Float32Array(w * h).fill(99);
  for (const p of river.pts) {
    const r = p.half + pad;
    for (let y = Math.max(0, Math.floor(p.y - y0 - r)); y <= Math.min(h - 1, p.y - y0 + r); y++)
      for (let x = Math.max(0, Math.floor(p.x - x0 - r)); x <= Math.min(w - 1, p.x - x0 + r); x++) {
        const d = Math.hypot(x + x0 - p.x, y + y0 - p.y) - p.half;
        if (d < (dist[y * w + x] as number)) dist[y * w + x] = d;
      }
  }
  for (let i = 0; i < dist.length; i++)
    if ((dist[i] as number) < 99)
      dist[i] = (dist[i] as number) + (noise(((i % w) + x0) / 6, (Math.floor(i / w) + y0) / 6) - 0.5) * 3.2;
  const onFord = (x: number, y: number) =>
    river.crossings.some((c) => {
      if (c.bridge) return false;
      const dx = x - c.at[0];
      const dy = y - c.at[1];
      return (
        Math.abs(dy * Math.cos(c.angle) - dx * Math.sin(c.angle)) < 6.5 && Math.hypot(dx, dy) < c.half + 8
      );
    });
  const layer = document.createElement('canvas');
  layer.width = w;
  layer.height = h;
  const c = layer.getContext('2d');
  if (!c) return;
  const at = (x: number, y: number) => (y < 0 ? 99 : (dist[y * w + x] as number));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = at(x, y);
      const gx = x + x0;
      const gy = y + y0;
      const n = noise(gx / 9, gy / 5);
      let colour: string | null = null;
      if (d < 0) {
        // The far bank shows its earth face above the water.
        if (at(x, y - 1) >= 0 || at(x, y - 2) >= 0) colour = '#6b4a30';
        else if (at(x, y - 3) >= 0) colour = '#2b6f74';
        else if (onFord(gx, gy)) colour = hash(gx >> 1, gy >> 1) > 0.8 ? '#dcf8f0' : '#9dceb0';
        else if (d > -1.3) colour = n > 0.42 ? '#dcf8f0' : '#8fd6c8';
        else if (d > -3.4) colour = '#65bdb0';
        else if (d > n * 2 - 7) colour = '#47aba9';
        else colour = '#3a979b';
      } else if (d < 1.2) colour = '#7d5c38';
      else if (d < 3.4 + n * 1.6) colour = hash(gx, gy) > 0.86 ? '#c6a873' : '#dbc28d';
      else if (d < 4.6 + n * 1.6) colour = '#b49a5e';
      else if (d < RIVER.green + n * 8)
        colour = hash(gx, gy) > 0.9 ? '#6fa548' : n > 0.55 ? '#558c3c' : '#5e9740';
      if (colour) dot(c, colour, x, y);
    }
  ctx.drawImage(layer, x0, y0);

  for (const f of river.fields) paintField(ctx, f);
  const rng = createRng(`${river.region}:reeds`);
  const busy = (x: number, y: number) =>
    river.crossings.some((k) => Math.hypot(k.at[0] - x, k.at[1] - y) < k.half + 10);
  for (let k = 12; k < river.pts.length - 8; k += 17) {
    const p = river.pts[k] as RiverPoint;
    const q = river.pts[k + 3] as RiverPoint;
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const s = (rng.next() < 0.5 ? 1 : -1) * (p.half + 1);
    const x = p.x - ((q.y - p.y) / l) * s;
    const y = p.y + ((q.x - p.x) / l) * s;
    if (!busy(x, y)) paintReeds(ctx, x, y, rng);
  }
  river.ends.forEach((kind, e) => {
    if (kind !== 'tip') return;
    const p = river.pts[e ? river.pts.length - 2 : 1] as RiverPoint;
    for (const [dx, dy, r] of [
      [-4, -3, 3],
      [3, -4, 2],
      [4, 2, 2],
    ] as const)
      paintRock(ctx, p.x + dx, p.y + dy, r);
  });
}

function paintReeds(ctx: Ctx, x: number, y: number, rng: { next(): number }) {
  dot(ctx, 'rgba(47,79,75,0.4)', x - 4, y, 9, 2);
  for (let k = 0; k < 5; k++) {
    const tall = 5 + Math.floor(rng.next() * 5);
    dot(ctx, k % 2 ? '#3f7a36' : '#6aa544', x - 4 + k * 2, y - tall, 1, tall);
    if (k % 2) dot(ctx, '#7a4a26', x - 4 + k * 2, y - tall - 3, 1, 3);
  }
}

function paintRock(ctx: Ctx, x: number, y: number, r: number) {
  dot(ctx, '#2f4f4b', x - r, y - r + 1, r * 2 + 1, r * 2 - 1);
  dot(ctx, '#2f4f4b', x - r + 1, y - r, r * 2 - 1, r * 2 + 1);
  dot(ctx, '#8a8f88', x - r + 1, y - r + 1, r * 2 - 1, r * 2 - 1);
  dot(ctx, '#bfc2b4', x - r + 1, y - r + 1, r, r - 1);
}

function paintField(ctx: Ctx, f: River['fields'][number]) {
  dot(ctx, '#4b3420', f.x - 1, f.y - 1, f.w + 2, f.h + 2);
  dot(ctx, '#8a6238', f.x, f.y, f.w, f.h);
  for (let r = 1; r < f.h - 1; r += 3)
    for (let k = 1; k < f.w - 1; k += 2) {
      dot(ctx, f.ripe ? '#e3bf4a' : '#7fbf4a', f.x + k, f.y + r);
      dot(ctx, f.ripe ? '#b88a2c' : '#4c8238', f.x + k, f.y + r + 1);
    }
}

/** The bridge and the ford's stepping stones: small images above the baked roads. */
export function addCrossings(scene: Phaser.Scene, rivers: readonly River[]): Phaser.GameObjects.Image[] {
  const out: Phaser.GameObjects.Image[] = [];
  for (const r of rivers)
    r.crossings.forEach((c, i) => {
      const reach = c.half + 5;
      const size = Math.ceil(reach * 2 + 14);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const g = canvas.getContext('2d');
      if (!g) return;
      const cos = Math.cos(c.angle);
      const sin = Math.sin(c.angle);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const dx = x + 0.5 - size / 2;
          const dy = y + 0.5 - size / 2;
          // Along and across the road.
          const u = dx * cos + dy * sin;
          const v = Math.abs(dy * cos - dx * sin);
          if (!c.bridge) {
            const m = ((u % 6) + 6) % 6;
            if (Math.abs(u) < c.half && v < 3 && m < 4.4)
              dot(g, v > 2 || m > 3.6 ? '#6f7365' : '#e0d6b7', x, y);
            continue;
          }
          const su = dx * cos + (dy - 4) * sin;
          const sv = Math.abs((dy - 4) * cos - dx * sin);
          if (Math.abs(su) < reach - 3 && sv < 6.5) dot(g, 'rgba(32,70,74,0.55)', x, y);
          if (Math.abs(u) > reach || v > 6.8) continue;
          const plank = ((u % 4) + 4) % 4 < 1 ? '#a07c4c' : '#c9a66c';
          const rail = Math.abs(u) > reach - 3.5 ? '#f2e4bd' : '#d9c08a';
          dot(g, v > 5.8 || Math.abs(u) > reach - 1 ? '#4a3220' : v > 3.8 ? rail : plank, x, y);
        }
      const key = `season:crossing:${r.region}:${i}`;
      if (scene.textures.exists(key)) scene.textures.remove(key);
      scene.textures.addCanvas(key, canvas);
      out.push(scene.add.image(c.at[0], c.at[1], key).setDepth(2.8));
    });
  return out;
}

/** Small pale wave marks drifting down each river. Hidden with reduced motion (the painted water stays). */
export class RiverFlow {
  private readonly marks: {
    img: Phaser.GameObjects.Image;
    river: River;
    phase: number;
    lane: number;
  }[] = [];
  private motionOn = true;
  private paused = false;

  constructor(scene: Phaser.Scene, world: Phaser.GameObjects.Layer, rivers: readonly River[]) {
    if (!rivers.length) return;
    if (!scene.textures.exists(FLOW_KEY)) {
      const canvas = document.createElement('canvas');
      canvas.width = 8;
      canvas.height = 2;
      const g = canvas.getContext('2d');
      if (g) {
        dot(g, '#dcf8f0', 2, 0, 5, 1);
        dot(g, '#8fd6c8', 0, 1, 5, 1);
      }
      scene.textures.addCanvas(FLOW_KEY, canvas);
    }
    for (const river of rivers) {
      const count = Math.max(4, Math.round(river.pts.length / 13));
      for (let k = 0; k < count; k++) {
        const img = scene.add.image(0, 0, FLOW_KEY).setDepth(2.6);
        world.add(img);
        this.marks.push({ img, river, phase: k / count, lane: (((k * 37) % 10) / 9 - 0.5) * 1.1 });
      }
    }
    this.place(0, null);
  }

  setMotion(on: boolean) {
    this.motionOn = on;
    for (const m of this.marks) m.img.setVisible(on);
  }

  setAmbientPaused(paused: boolean) {
    this.paused = paused;
  }

  tick(time: number, view: Phaser.Geom.Rectangle) {
    if (this.motionOn && !this.paused) this.place(time, view);
  }

  private place(time: number, view: Phaser.Geom.Rectangle | null) {
    for (const { img, river, phase, lane } of this.marks) {
      const mid = river.pts[river.pts.length >> 1] as RiverPoint;
      if (
        view &&
        (mid.x < view.x - 120 ||
          mid.x > view.right + 120 ||
          mid.y < view.y - 120 ||
          mid.y > view.bottom + 120)
      )
        continue;
      const n = river.pts.length;
      // About 9 world units a second, whatever the river's length.
      const t = (phase + (time / 1000) * (6 / n)) % 1;
      const k = Math.min(n - 4, Math.floor(t * (n - 3)));
      const p = river.pts[k] as RiverPoint;
      const q = river.pts[k + 3] as RiverPoint;
      const f = t * (n - 3) - k;
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const off = lane * Math.max(0, p.half - 3);
      img
        .setPosition(
          p.x + ((q.x - p.x) / 3) * f - ((q.y - p.y) / l) * off,
          p.y + ((q.y - p.y) / 3) * f + ((q.x - p.x) / l) * off,
        )
        .setRotation(Math.atan2(q.y - p.y, q.x - p.x))
        .setAlpha(p.half < 5 ? 0 : 0.85 * Math.min(1, t * 8, (1 - t) * 8));
    }
  }
}
