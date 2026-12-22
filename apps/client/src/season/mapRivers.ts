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
import { mapRoad } from './mapPasses.ts';
import { PixelLayer } from './pixelLayer.ts';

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
  const same = (p: Pt) => (geo.cells[j] ?? []).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05);
  const on = (geo.cells[i] ?? []).filter((p) => {
    // Curved borders are not halfway between the centres: read the shared points themselves.
    if (geo.kingdoms) return same(p);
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
      const [ox, oy] = geo.bridges ? centre : geo.centre;
      const dx = edge[0] - ox;
      const dy = edge[1] - oy;
      const d = Math.hypot(dx, dy) || 1;
      const atSea = geo.bridges
        ? geo.regionAt(edge[0] + (dx / d) * 14, edge[1] + (dy / d) * 14) === null
        : d > geo.coastAt(Math.atan2(dy, dx)) - 3;
      if (atSea)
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
      const hit = crossing(mapRoad(geo, ia, ib, `${a}|${b}`), pts);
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
    ctx.imageSmoothingEnabled = true;
    paintRiver(ctx, river);
    ctx.restore();
  }
}

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Colour by distance to the bank (negative in the water): smooth ramps, no hard steps. */
const BANK_STOPS: readonly (readonly [number, Rgb, number])[] = [
  [-8, rgb('#2c8790'), 1],
  [-4.2, rgb('#3e9fa2'), 1],
  [-2, rgb('#66bcb0'), 1],
  [-0.7, rgb('#c9eee2'), 1],
  [0, rgb('#7a5a37'), 1],
  [1, rgb('#94734a'), 1],
  [2.2, rgb('#d3b983'), 1],
  [3.8, rgb('#ddc590'), 1],
  [5.2, rgb('#b39a60'), 1],
  [6.6, rgb('#679c44'), 1],
  [RIVER.green - 1, rgb('#5e9740'), 0.95],
  [RIVER.green + 4, rgb('#5e9740'), 0],
];
const EARTH: Rgb = rgb('#6b4a30');
const DEEP_SHADE: Rgb = [26, 92, 98];
const FORD: Rgb = [157, 206, 176];
const WHITE_WATER: Rgb = [232, 232, 232];
/** Move the colour in `c` toward `to` by `t` (0–1). */
function toward(c: number[], to: Rgb, t: number) {
  c[0] = (c[0] as number) + (to[0] - (c[0] as number)) * t;
  c[1] = (c[1] as number) + (to[1] - (c[1] as number)) * t;
  c[2] = (c[2] as number) + (to[2] - (c[2] as number)) * t;
}

function ramp(d: number, out: number[]) {
  const s = BANK_STOPS;
  let i = 0;
  while (i < s.length - 2 && d > (s[i + 1] as (typeof s)[number])[0]) i++;
  const [da, ca, aa] = s[i] as (typeof s)[number];
  const [db, cb, ab] = s[i + 1] as (typeof s)[number];
  const t = Math.min(1, Math.max(0, (d - da) / (db - da)));
  const k = t * t * (3 - 2 * t);
  out[0] = ca[0] + (cb[0] - ca[0]) * k;
  out[1] = ca[1] + (cb[1] - ca[1]) * k;
  out[2] = ca[2] + (cb[2] - ca[2]) * k;
  out[3] = aa + (ab - aa) * k;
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
      dist[i] = (dist[i] as number) + (noise(((i % w) + x0) / 7, (Math.floor(i / w) + y0) / 7) - 0.5) * 2.6;
  const fordAt = (x: number, y: number) => {
    let best = 0;
    for (const c of river.crossings) {
      if (c.bridge) continue;
      const dx = x - c.at[0];
      const dy = y - c.at[1];
      const across = Math.abs(dy * Math.cos(c.angle) - dx * Math.sin(c.angle));
      const along = Math.hypot(dx, dy) - c.half - 6;
      best = Math.max(best, Math.min(1, Math.max(0, 1 - Math.max(across - 5, along) / 2.5)));
    }
    return best;
  };
  const layer = new PixelLayer(x0, y0, w, h);
  const data = layer.data;
  const at = (x: number, y: number) => (y < 0 ? 99 : (dist[y * w + x] as number));
  const c: number[] = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = at(x, y);
      if (d >= RIVER.green + 4) continue;
      const gx = x + x0;
      const gy = y + y0;
      ramp(d, c);
      if (d < 0) {
        // The far bank shows its earth face above the water, fading into a darker band.
        const face = Math.max(0, Math.min(1, (at(x, Math.max(0, y - 2)) + 0.8) / 1.2));
        const dark = Math.max(0, Math.min(1, (at(x, Math.max(0, y - 4)) + 0.6) / 1.4)) * 0.35;
        toward(c, DEEP_SHADE, dark);
        toward(c, EARTH, face);
        const ford = fordAt(gx, gy) * 0.75;
        if (ford) toward(c, FORD, ford);
        // Soft ripples: long pale streaks along the current.
        const ripple = Math.max(0, noise(gx / 11, gy / 3.2) - 0.62) * 1.6 * Math.min(1, -d / 2);
        toward(c, WHITE_WATER, ripple * 0.5);
      }
      // Painterly mottling at two sizes, stronger on the land.
      const m = (noise(gx / 4, gy / 4) - 0.5) * (d < 0 ? 10 : 18) + (noise(gx / 15, gy / 15) - 0.5) * 12;
      const i = (y * w + x) * 4;
      data[i] = (c[0] as number) + m;
      data[i + 1] = (c[1] as number) + m;
      data[i + 2] = (c[2] as number) + m * 0.7;
      data[i + 3] = (c[3] as number) * 255;
    }
  layer.stamp(ctx);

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
      [3, -4, 2.2],
      [4, 2, 2],
    ] as const)
      paintRock(ctx, p.x + dx, p.y + dy, r);
  });
}

function paintReeds(ctx: Ctx, x: number, y: number, rng: { next(): number }) {
  ctx.fillStyle = 'rgba(40,74,70,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y + 0.5, 5.5, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    const bx = x - 4 + k * 1.6;
    const tall = 5 + rng.next() * 5;
    const lean = (k - 2.5) * 0.45 + (rng.next() - 0.5);
    ctx.strokeStyle = k % 2 ? '#3f7a36' : '#6fae48';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.quadraticCurveTo(bx + lean * 0.3, y - tall * 0.6, bx + lean, y - tall);
    ctx.stroke();
    if (k % 2) {
      ctx.strokeStyle = '#7a4a26';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx + lean, y - tall);
      ctx.lineTo(bx + lean * 1.15, y - tall - 2.4);
      ctx.stroke();
    }
  }
}

function paintRock(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = 'rgba(38,70,66,0.35)';
  ctx.beginPath();
  ctx.ellipse(x + 0.6, y + r * 0.55, r * 1.15, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7d847a';
  ctx.strokeStyle = '#3a4a46';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#a7aa9c';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.15, y - r * 0.18, r * 0.75, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(236,234,214,0.8)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.4, y - r * 0.4, r * 0.35, r * 0.22, -0.4, 0, Math.PI * 2);
  ctx.fill();
}

function paintField(ctx: Ctx, f: River['fields'][number]) {
  const round = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  ctx.fillStyle = 'rgba(60,40,22,0.35)';
  round(f.x - 0.5, f.y + 0.6, f.w + 1.5, f.h + 1.2, 1.6);
  ctx.fill();
  ctx.fillStyle = '#8a6238';
  ctx.strokeStyle = '#5a3d22';
  ctx.lineWidth = 0.8;
  round(f.x, f.y, f.w, f.h, 1.6);
  ctx.fill();
  ctx.stroke();
  ctx.lineCap = 'round';
  for (let r = 1.6; r < f.h - 0.8; r += 2.4) {
    ctx.strokeStyle = f.ripe ? '#e6c450' : '#86c450';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(f.x + 1.2, f.y + r);
    ctx.lineTo(f.x + f.w - 1.2, f.y + r);
    ctx.stroke();
    ctx.strokeStyle = f.ripe ? 'rgba(160,110,30,0.7)' : 'rgba(60,110,48,0.7)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(f.x + 1.2, f.y + r + 0.8);
    ctx.lineTo(f.x + f.w - 1.2, f.y + r + 0.8);
    ctx.stroke();
  }
}

/** The bridge and the ford's stepping stones: small painted images above the baked roads. */
export function addCrossings(scene: Phaser.Scene, rivers: readonly River[]): Phaser.GameObjects.Image[] {
  const out: Phaser.GameObjects.Image[] = [];
  const S = 3; // drawn at 3x and shown at 1/3 so the edges stay crisp when zoomed in
  for (const r of rivers)
    r.crossings.forEach((c, i) => {
      const reach = c.half + 5;
      const size = Math.ceil(reach * 2 + 14);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size * S;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) return;
      g.scale(S, S);
      g.translate(size / 2, size / 2);
      g.rotate(c.angle);
      if (!c.bridge) {
        for (let u = -c.half + 2; u < c.half - 1; u += 6) {
          g.fillStyle = 'rgba(30,70,72,0.35)';
          g.beginPath();
          g.ellipse(u + 0.4, 1.2, 2.6, 2.2, 0, 0, Math.PI * 2);
          g.fill();
          const st = g.createRadialGradient(u - 0.8, -0.9, 0.3, u, 0, 2.8);
          st.addColorStop(0, '#f1e9cf');
          st.addColorStop(0.6, '#c9bf9e');
          st.addColorStop(1, '#7c7a68');
          g.fillStyle = st;
          g.beginPath();
          g.ellipse(u, 0, 2.4, 2.1, 0, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        // Shadow on the water, then the deck, planks and rails.
        g.fillStyle = 'rgba(24,62,66,0.45)';
        g.beginPath();
        g.roundRect(-reach + 2, -5.5 + 3.5, reach * 2 - 4, 12, 3);
        g.fill();
        g.fillStyle = '#4a3220';
        g.beginPath();
        g.roundRect(-reach, -6.8, reach * 2, 13.6, 2.5);
        g.fill();
        const deck = g.createLinearGradient(0, -5.6, 0, 5.6);
        deck.addColorStop(0, '#d7b679');
        deck.addColorStop(1, '#a9834f');
        g.fillStyle = deck;
        g.fillRect(-reach + 1, -5.6, reach * 2 - 2, 11.2);
        g.strokeStyle = 'rgba(90,60,32,0.55)';
        g.lineWidth = 0.45;
        for (let u = -reach + 4; u < reach - 1; u += 3.2) {
          g.beginPath();
          g.moveTo(u, -5.4);
          g.lineTo(u, 5.4);
          g.stroke();
        }
        for (const v of [-5.6, 4]) {
          const rail = g.createLinearGradient(0, v, 0, v + 1.8);
          rail.addColorStop(0, '#f4e6be');
          rail.addColorStop(1, '#b58f58');
          g.fillStyle = rail;
          g.fillRect(-reach + 1, v, reach * 2 - 2, 1.8);
        }
        g.fillStyle = '#5a3c24';
        for (const u of [-reach + 1.5, reach - 1.5])
          for (const v of [-6, 5.8]) {
            g.beginPath();
            g.arc(u, v, 1.4, 0, Math.PI * 2);
            g.fill();
          }
      }
      const key = `season:crossing:${r.region}:${i}`;
      if (scene.textures.exists(key)) scene.textures.remove(key);
      scene.textures.addCanvas(key, canvas);
      out.push(
        scene.add
          .image(c.at[0], c.at[1], key)
          .setScale(1 / S)
          .setDepth(2.8),
      );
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
      // A soft pale streak, drawn at 3x and shown at 1/3.
      const canvas = document.createElement('canvas');
      canvas.width = 27;
      canvas.height = 9;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (g) {
        const grad = g.createLinearGradient(0, 0, 27, 0);
        grad.addColorStop(0, 'rgba(220,248,240,0)');
        grad.addColorStop(0.6, 'rgba(232,252,246,0.95)');
        grad.addColorStop(1, 'rgba(220,248,240,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.ellipse(13.5, 4.5, 13, 2.6, 0, 0, Math.PI * 2);
        g.fill();
        scene.textures.addCanvas(FLOW_KEY, canvas);
      }
    }
    for (const river of rivers) {
      const count = Math.max(4, Math.round(river.pts.length / 13));
      for (let k = 0; k < count; k++) {
        const img = scene.add
          .image(0, 0, FLOW_KEY)
          .setScale(1 / 3)
          .setDepth(2.6);
        world.add(img);
        this.marks.push({ img, river, phase: k / count, lane: (((k * 37) % 10) / 9 - 0.5) * 1.1 });
      }
    }
    this.place(0, null);
  }

  destroy() {
    for (const m of this.marks) m.img.destroy();
    this.marks.length = 0;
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
