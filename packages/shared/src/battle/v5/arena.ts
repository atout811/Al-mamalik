/**
 * Combat V5 battlefield: deterministic portrait geometry per (terrain, region key). The same key always gives
 * the same ground; different keys give different irregular edges, rocks, groves, bridges and passes. Most
 * features come in point-symmetric pairs so no side owns the ground by accident; the mountain's high ground,
 * the river's slight lean towards the attacker, and one optional lopsided feature are the only intended
 * asymmetries. The geometry is persisted with each battle (`SimV5Log.arena`), so replays survive template
 * changes; bump `ARENA_V5_VERSION` whenever the generator changes.
 */
import type { SimPieceKind, SimTerrain, SimUnit } from '../../config/battleSim.ts';
import { BATTLE_SIM_V5, type BattleSimV5Config } from '../../config/battleSimV5.ts';
import { createRng, type Rng } from '../../random.ts';
import type { SimSideId } from '../types.ts';
import { V5_CELL, type SimV5Arena, type SimV5FortPieceInput, type SimV5SquadInput } from './types.ts';

export const ARENA_V5_VERSION = 1;

const CODE = { open: 0, blocked: 1, water: 2, bridge: 3, tree: 4, high: 5 } as const;
const CHAR_CODE: Readonly<Record<string, number>> = {
  [V5_CELL.open]: CODE.open,
  [V5_CELL.blocked]: CODE.blocked,
  [V5_CELL.water]: CODE.water,
  [V5_CELL.bridge]: CODE.bridge,
  [V5_CELL.tree]: CODE.tree,
  [V5_CELL.high]: CODE.high,
};

/** Typed lookup tables built once per arena object (the sim and the validator use them). */
export interface ArenaGridV5 {
  readonly w: number;
  readonly h: number;
  /** Cell code per index (`CODE`). */
  readonly kind: Uint8Array;
  /** 1 when a squad centred here would overlap blocked ground or leave the board. */
  readonly footBlocked: Uint8Array;
  /** 1 when a tree cell is within one V4 cell (K fine cells) of here. */
  readonly nearTree: Uint8Array;
  /** Footprint offsets: a squad at x covers x+lo .. x+hi (same for y). */
  readonly lo: number;
  readonly hi: number;
}

export const CELL_CODE_V5 = CODE;

const gridCache = new WeakMap<SimV5Arena, ArenaGridV5>();

export function arenaGridV5(arena: SimV5Arena, cfg: BattleSimV5Config = BATTLE_SIM_V5): ArenaGridV5 {
  const cached = gridCache.get(arena);
  if (cached) return cached;
  const { width: w, height: h } = arena;
  const k = cfg.spacing;
  const lo = -((k - 1) >> 1);
  const hi = k - 1 + lo;
  const kind = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = arena.rows[y] ?? '';
    for (let x = 0; x < w; x++) kind[y * w + x] = CHAR_CODE[row[x] ?? V5_CELL.blocked] ?? CODE.blocked;
  }
  const footBlocked = new Uint8Array(w * h);
  const nearTree = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let bad = x + lo < 0 || x + hi >= w || y + lo < 0 || y + hi >= h;
      for (let dy = lo; !bad && dy <= hi; dy++)
        for (let dx = lo; dx <= hi; dx++) if (kind[(y + dy) * w + x + dx] === CODE.blocked) bad = true;
      footBlocked[y * w + x] = bad ? 1 : 0;
      if (kind[y * w + x] === CODE.tree) {
        for (let dy = -k; dy <= k; dy++)
          for (let dx = -k; dx <= k; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < w && ny >= 0 && ny < h) nearTree[ny * w + nx] = 1;
          }
      }
    }
  }
  const grid = { w, h, kind, footBlocked, nearTree, lo, hi };
  gridCache.set(arena, grid);
  return grid;
}

// ---------------------------------------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------------------------------------

export type PlacementCodeV5 =
  | 'too_many'
  | 'out_of_zone'
  | 'blocked'
  | 'overlap'
  | 'wall'
  | 'tower'
  | 'pieces_not_allowed'
  | 'piece_out_of_zone'
  | 'piece_blocked'
  | 'piece_overlap'
  | 'piece_count'
  | 'fence_front';

export interface PlacementProblemV5 {
  readonly code: PlacementCodeV5;
  readonly what: 'squad' | 'piece';
  /** Index into the squads / pieces array (for `too_many`: the cap). */
  readonly index: number;
}

const cheb = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Whether a squad centre may be deployed at (x, y): in its band, on dry open ground, footprint clear. */
export function legalDeployCell(
  arena: SimV5Arena,
  side: SimSideId,
  x: number,
  y: number,
  cfg: BattleSimV5Config = BATTLE_SIM_V5,
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || x >= arena.width || y < 0 || y >= arena.height) return false;
  const zone = arena.zones[side];
  if (y < zone.y0 || y > zone.y1) return false;
  const g = arenaGridV5(arena, cfg);
  const i = y * g.w + x;
  if (g.footBlocked[i]) return false;
  const kd = g.kind[i];
  return kd !== CODE.water && kd !== CODE.blocked;
}

/** Whether a unit may stand within footprint reach of a piece (no squad on a wall; only archers on a tower). */
export function mayOverlapPiece(unit: SimUnit, piece: SimPieceKind): boolean {
  if (piece === 'wall') return false;
  if (piece === 'tower') return unit === 'archer';
  return true;
}

/**
 * First placement problem of one side's deployment, or null. Checks the squad cap, bands, ground, footprint
 * spacing, walls/towers, and (defender) fort piece counts, positions and the fence-at-the-front rule.
 */
export function placementProblemV5(
  arena: SimV5Arena,
  side: SimSideId,
  squads: readonly Pick<SimV5SquadInput, 'unit' | 'x' | 'y'>[],
  pieces: readonly SimV5FortPieceInput[] = [],
  cfg: BattleSimV5Config = BATTLE_SIM_V5,
): PlacementProblemV5 | null {
  const k = cfg.spacing;
  if (squads.length > arena.squadCap) return { code: 'too_many', what: 'squad', index: arena.squadCap };
  if (side === 'attacker' && pieces.length > 0)
    return { code: 'pieces_not_allowed', what: 'piece', index: 0 };
  const g = arenaGridV5(arena, cfg);
  for (let i = 0; i < squads.length; i++) {
    const s = squads[i] as (typeof squads)[number];
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y))
      return { code: 'out_of_zone', what: 'squad', index: i };
    const zone = arena.zones[side];
    if (s.x < 0 || s.x >= arena.width || s.y < zone.y0 || s.y > zone.y1)
      return { code: 'out_of_zone', what: 'squad', index: i };
    const idx = s.y * g.w + s.x;
    if (g.footBlocked[idx] || g.kind[idx] === CODE.water) return { code: 'blocked', what: 'squad', index: i };
    for (let j = 0; j < i; j++) {
      const o = squads[j] as (typeof squads)[number];
      if (cheb(s.x, s.y, o.x, o.y) < k) return { code: 'overlap', what: 'squad', index: i };
    }
    for (const p of pieces) {
      if (cheb(s.x, s.y, p.x, p.y) < k && !mayOverlapPiece(s.unit, p.piece))
        return { code: p.piece === 'wall' ? 'wall' : 'tower', what: 'squad', index: i };
    }
  }
  const allowance = arena.fortLevel !== undefined ? cfg.base.fortPieces[arena.fortLevel] : undefined;
  if (arena.fortLevel !== undefined && !allowance) return { code: 'piece_count', what: 'piece', index: 0 };
  const used: Partial<Record<SimPieceKind, number>> = {};
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i] as SimV5FortPieceInput;
    const zone = arena.zones.defender;
    if (
      !Number.isInteger(p.x) ||
      !Number.isInteger(p.y) ||
      p.x < 0 ||
      p.x >= arena.width ||
      p.y < zone.y0 ||
      p.y > zone.y1
    )
      return { code: 'piece_out_of_zone', what: 'piece', index: i };
    const idx = p.y * g.w + p.x;
    if (g.footBlocked[idx] || g.kind[idx] === CODE.water)
      return { code: 'piece_blocked', what: 'piece', index: i };
    for (let j = 0; j < i; j++) {
      const o = pieces[j] as SimV5FortPieceInput;
      if (cheb(p.x, p.y, o.x, o.y) < k) return { code: 'piece_overlap', what: 'piece', index: i };
    }
    if (p.piece === 'fence' && p.y < zone.y1 - cfg.arena.fenceFrontRows + 1)
      return { code: 'fence_front', what: 'piece', index: i };
    used[p.piece] = (used[p.piece] ?? 0) + 1;
    if (allowance && (used[p.piece] ?? 0) > (allowance[p.piece] ?? 0))
      return { code: 'piece_count', what: 'piece', index: i };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------------------------------------

export interface BuildArenaOptionsV5 {
  readonly terrain: SimTerrain;
  readonly fortLevel?: number;
  /** Region-stable key (e.g. the region id plus the season id). */
  readonly key: string;
}

type Grid = string[][];

interface Ctx {
  readonly w: number;
  readonly h: number;
  readonly cfg: BattleSimV5Config;
  readonly rng: Rng;
  readonly g: Grid;
  /** Fewer features on retries so connectivity always wins in the end. */
  readonly density: number;
}

function put(c: Ctx, x: number, y: number, ch: string, onlyOpen = true): void {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const row = c.g[y] as string[];
  if (onlyOpen && row[x] !== V5_CELL.open) return;
  row[x] = ch;
}

function rect(c: Ctx, x: number, y: number, w: number, h: number, ch: string): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(c, xx, yy, ch);
}

/** Rectangle plus its point reflection through the board centre. */
function rectPair(c: Ctx, x: number, y: number, w: number, h: number, ch: string): void {
  rect(c, x, y, w, h, ch);
  rect(c, c.w - w - x, c.h - h - y, w, h, ch);
}

function grove(c: Ctx, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1 && (d < 0.55 || c.rng.chance(0.8))) put(c, x, y, V5_CELL.tree);
    }
}

function edges(c: Ctx): void {
  const { w, h, cfg, rng } = c;
  const a = cfg.arena;
  const left: number[] = new Array<number>(h).fill(0);
  const right: number[] = new Array<number>(h).fill(0);
  const half = h >> 1;
  const walk = (out: number[]): void => {
    let v = rng.int(0, 1);
    for (let y = 0; y < half; y++) {
      const r = rng.next();
      if (r < 0.28) v -= 1;
      else if (r > 0.72) v += 1;
      const max = y < a.zoneDepth ? a.edgeInsetZone : a.edgeInsetMiddle;
      v = Math.max(0, Math.min(max, v));
      out[y] = v;
    }
  };
  const l = new Array<number>(h).fill(0);
  const r = new Array<number>(h).fill(0);
  walk(l);
  walk(r);
  for (let y = 0; y < half; y++) {
    // Point reflection: the bottom half is the top half turned around.
    left[y] = l[y] as number;
    right[y] = r[y] as number;
    left[h - 1 - y] = r[y] as number;
    right[h - 1 - y] = l[y] as number;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < (left[y] as number); x++) put(c, x, y, V5_CELL.blocked, false);
    for (let x = 0; x < (right[y] as number); x++) put(c, w - 1 - x, y, V5_CELL.blocked, false);
  }
}

/** Left pass start and the three pass x-ranges (left, middle, right; the right one mirrors the left). */
function passes(c: Ctx): readonly (readonly [number, number])[] {
  const pw = c.cfg.arena.passWidth;
  const x0 = c.rng.int(5, 7);
  const mid = (c.w >> 1) - (pw >> 1);
  return [
    [x0, x0 + pw - 1],
    [mid, mid + pw - 1],
    [c.w - 1 - (x0 + pw - 1), c.w - 1 - x0],
  ];
}

function scatterRocks(c: Ctx, pairs: number, yMin: number, yMax: number): void {
  for (let i = 0; i < pairs; i++) {
    const rw = c.rng.int(1, 3);
    const rh = c.rng.int(1, 2);
    rectPair(c, c.rng.int(3, c.w - 4 - rw), c.rng.int(yMin, yMax - rh), rw, rh, V5_CELL.blocked);
  }
}

function terrainFeatures(c: Ctx, terrain: SimTerrain): void {
  const { rng, cfg, w, h } = c;
  const a = cfg.arena;
  const dens = c.density;
  if (terrain === 'plain') {
    scatterRocks(c, Math.round(rng.int(2, 3) * dens), 3, a.zoneDepth + 6);
    if (dens > 0.5 && rng.chance(0.5)) {
      // One lopsided boulder field in the middle.
      rect(
        c,
        rng.int(5, w - 9),
        rng.int(a.zoneDepth + 2, h - a.zoneDepth - 5),
        rng.int(2, 3),
        2,
        V5_CELL.blocked,
      );
    }
  } else if (terrain === 'forest') {
    const groves = Math.max(1, Math.round(rng.int(2, 3) * dens));
    for (let i = 0; i < groves; i++) {
      const cx = rng.int(5, w - 6);
      const cy = rng.int(3, a.zoneDepth + 8);
      const rx = rng.int(3, 5);
      const ry = rng.int(2, 4);
      grove(c, cx, cy, rx, ry);
      grove(c, w - 1 - cx, h - 1 - cy, rx, ry);
    }
    grove(c, (w >> 1) + rng.int(-3, 2), (h >> 1) + rng.int(-1, 0), rng.int(4, 6), rng.int(2, 3));
    if (dens > 0.5 && rng.chance(0.5))
      grove(c, rng.int(5, w - 6), rng.int(a.zoneDepth + 2, h - a.zoneDepth - 3), 3, 2);
  } else if (terrain === 'mountain') {
    const ridgeTop = (h >> 1) - 2;
    const ps = passes(c);
    for (let y = ridgeTop; y < ridgeTop + 4; y++)
      for (let x = 0; x < w; x++) {
        if (ps.some(([p0, p1]) => x >= p0 && x <= p1)) continue;
        const rim = y === ridgeTop || y === ridgeTop + 3;
        if (rim && rng.chance(0.25)) continue;
        put(c, x, y, V5_CELL.blocked);
      }
    scatterRocks(c, Math.round(rng.int(1, 2) * dens), 3, a.zoneDepth + 4);
    // High ground: every open cell of the defender's rear rows.
    for (let y = 0; y <= a.highGroundMaxY; y++) for (let x = 0; x < w; x++) put(c, x, y, V5_CELL.high);
  } else {
    const ps = passes(c);
    const rows = a.riverRows;
    let off = 0;
    for (let x = 0; x < w; x++) {
      const r = rng.next();
      if (r < 0.2) off -= 1;
      else if (r > 0.8) off += 1;
      off = Math.max(-1, Math.min(1, off));
      const bridge = ps.some(([p0, p1]) => x >= p0 && x <= p1);
      for (let y = a.riverTopY - 1; y <= a.riverTopY + rows; y++) {
        const water = y >= a.riverTopY + off && y < a.riverTopY + off + rows;
        if (water) put(c, x, y, bridge ? V5_CELL.bridge : V5_CELL.water);
      }
    }
    scatterRocks(c, Math.round(rng.int(1, 2) * dens), 3, a.zoneDepth + 4);
  }
}

function zoneArea(arena: SimV5Arena, side: SimSideId, cfg: BattleSimV5Config): number {
  let n = 0;
  const z = arena.zones[side];
  for (let y = z.y0; y <= z.y1; y++)
    for (let x = 0; x < arena.width; x++) if (legalDeployCell(arena, side, x, y, cfg)) n++;
  return n;
}

/** True when both bands' legal cells are mostly connected through passable (open, tree, water, bridge) ground. */
function connected(arena: SimV5Arena, cfg: BattleSimV5Config): boolean {
  const g = arenaGridV5(arena, cfg);
  const { w, h } = g;
  const seen = new Uint8Array(w * h);
  let start = -1;
  for (let y = arena.zones.attacker.y1; y >= arena.zones.attacker.y0 && start < 0; y--)
    for (let x = 0; x < w; x++)
      if (legalDeployCell(arena, 'attacker', x, y, cfg)) {
        start = y * w + x;
        break;
      }
  if (start < 0) return false;
  const stack = [start];
  seen[start] = 1;
  while (stack.length > 0) {
    const u = stack.pop() as number;
    const ux = u % w;
    const uy = (u - ux) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = ux + dx;
        const ny = uy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = ny * w + nx;
        if (seen[v] || g.footBlocked[v]) continue;
        seen[v] = 1;
        stack.push(v);
      }
  }
  for (const side of ['attacker', 'defender'] as const) {
    let total = 0;
    let reached = 0;
    const z = arena.zones[side];
    for (let y = z.y0; y <= z.y1; y++)
      for (let x = 0; x < w; x++)
        if (legalDeployCell(arena, side, x, y, cfg)) {
          total++;
          if (seen[y * w + x]) reached++;
        }
    if (total === 0 || reached < total * 0.9) return false;
  }
  return true;
}

/**
 * The battlefield of a region: same (terrain, key) gives the same arena. Falls back to sparser, then to
 * edge-free ground if a template would cut the map in two, so every key yields a connected arena.
 */
export function buildArenaV5(opts: BuildArenaOptionsV5, cfg: BattleSimV5Config = BATTLE_SIM_V5): SimV5Arena {
  const a = cfg.arena;
  const { width: w, height: h } = a;
  for (let attempt = 0; attempt < 5; attempt++) {
    const rng = createRng(`v5arena|${ARENA_V5_VERSION}|${opts.terrain}|${opts.key}|${attempt}`);
    const g: Grid = Array.from({ length: h }, () => new Array<string>(w).fill(V5_CELL.open));
    const c: Ctx = { w, h, cfg, rng, g, density: attempt === 0 ? 1 : attempt < 3 ? 0.4 : 0 };
    if (attempt < 4) edges(c);
    terrainFeatures(c, opts.terrain);
    const rows = g.map((r) => r.join(''));
    const zones = {
      attacker: { y0: h - a.zoneDepth, y1: h - 1 },
      defender: { y0: 0, y1: a.zoneDepth - 1 },
    };
    const back = Math.max(1, Math.floor(a.zoneDepth * a.breachDepthShare));
    const draft: SimV5Arena = {
      version: ARENA_V5_VERSION,
      key: opts.key,
      terrain: opts.terrain,
      width: w,
      height: h,
      rows,
      zones,
      squadCap: 0,
      breach: { defenderBackY: back - 1, attackerBackY: h - back },
      ...(opts.fortLevel !== undefined && { fortLevel: opts.fortLevel }),
    };
    const area = Math.min(zoneArea(draft, 'attacker', cfg), zoneArea(draft, 'defender', cfg));
    const squadCap = Math.floor((area * a.deployFill) / (cfg.spacing * cfg.spacing));
    const arena: SimV5Arena = { ...draft, squadCap };
    gridCache.delete(draft);
    if (squadCap >= 24 && connected(arena, cfg)) return arena;
    if (attempt === 4) return arena;
  }
  throw new Error('unreachable');
}
