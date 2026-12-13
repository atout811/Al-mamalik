/** Helpers for Combat V5 tests and sweeps (not part of the public API). */
import type { SimUnit } from '../../config/battleSim.ts';
import { BATTLE_SIM_V5, type BattleSimV5Config } from '../../config/battleSimV5.ts';
import type { SimSideId } from '../types.ts';
import { arenaGridV5, legalDeployCell } from './arena.ts';
import type { SimV5Arena, SimV5FortPieceInput, SimV5Log, SimV5SquadInput } from './types.ts';

export interface Spec {
  readonly unit: SimUnit;
  readonly size: number;
}

/** Fills a band front to back, left to right, on a K-spaced lattice (front = towards the enemy). */
export function layoutSide(
  arena: SimV5Arena,
  side: SimSideId,
  specs: readonly Spec[],
  cfg: BattleSimV5Config = BATTLE_SIM_V5,
  frontInset = 1,
): SimV5SquadInput[] {
  const k = cfg.spacing;
  const zone = arena.zones[side];
  const out: SimV5SquadInput[] = [];
  const placed: { x: number; y: number }[] = [];
  const frontToBack: number[] = [];
  if (side === 'attacker') for (let y = zone.y0 + frontInset; y <= zone.y1; y += k) frontToBack.push(y);
  else for (let y = zone.y1 - frontInset; y >= zone.y0; y -= k) frontToBack.push(y);
  let i = 0;
  for (const y of frontToBack) {
    for (let x = 1; x < arena.width && i < specs.length; x += k) {
      if (!legalDeployCell(arena, side, x, y, cfg)) continue;
      if (placed.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) < k)) continue;
      const spec = specs[i] as Spec;
      out.push({ unit: spec.unit, size: spec.size, x, y });
      placed.push({ x, y });
      i++;
    }
  }
  return out;
}

/** The point reflection of squads through the board centre (swap sides with the same shape). */
export function mirror(arena: SimV5Arena, squads: readonly SimV5SquadInput[]): SimV5SquadInput[] {
  return squads.map((s) => ({ ...s, x: arena.width - 1 - s.x, y: arena.height - 1 - s.y }));
}

/** A mixed army of about `men` soldiers in squads of 15, sorted front (melee) to back (support). */
export function mixedSpecs(men: number, maxSquads = 40): Spec[] {
  const n = Math.max(1, Math.min(maxSquads, Math.round(men / 15)));
  const size = Math.ceil(men / n);
  const cycle: SimUnit[] = ['archer', 'archer', 'healer'];
  const front: SimUnit[] = ['spearman', 'swordsman', 'levy', 'cavalry'];
  const specs: Spec[] = [];
  const melee = Math.round(n * 0.55);
  for (let i = 0; i < melee; i++) specs.push({ unit: front[i % front.length] as SimUnit, size });
  for (let i = 0; i < n - melee; i++) specs.push({ unit: cycle[i % 3] as SimUnit, size });
  return specs;
}

/** The ruleset with luck switched off (every roll 1, no crit, no rout) for exact-number scenarios. */
export function fixedCfg(overrides: Partial<BattleSimV5Config> = {}): BattleSimV5Config {
  return {
    ...BATTLE_SIM_V5,
    base: {
      ...BATTLE_SIM_V5.base,
      luck: { ...BATTLE_SIM_V5.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
    },
    ...overrides,
  };
}

/** A copy of `arena` with rows `y0..y1` (inclusive) replaced by `fill` characters. */
export function paintRows(arena: SimV5Arena, y0: number, y1: number, fill: string): SimV5Arena {
  return {
    ...arena,
    rows: arena.rows.map((r, y) => (y >= y0 && y <= y1 ? r.replace(/[^#]/g, fill) : r)),
  };
}

/** A copy of `arena` with single cells replaced. */
export function paintCells(
  arena: SimV5Arena,
  cells: readonly { x: number; y: number; ch: string }[],
): SimV5Arena {
  const rows = arena.rows.map((r) => r.split(''));
  for (const c of cells) (rows[c.y] as string[])[c.x] = c.ch;
  return { ...arena, rows: rows.map((r) => r.join('')) };
}

/**
 * Replays a V5 log and throws on any illegal step: non-adjacent move, footprint overlap with another squad
 * (including the cell it is leaving), blocked ground, time going backwards, or a squad acting while dead.
 */
export function checkLogV5(log: SimV5Log, cfg: BattleSimV5Config = BATTLE_SIM_V5): void {
  const arena = log.arena;
  const k = log.scale;
  const g = arenaGridV5(arena, cfg);
  const pos = new Map<
    number,
    { x: number; y: number; hold: { x: number; y: number; until: number } | null }
  >();
  for (const s of log.squads) pos.set(s.id, { x: s.x, y: s.y, hold: null });
  const gone = new Set<number>();
  let lastT = 0;
  for (const e of log.events) {
    if (e.t < lastT) throw new Error(`time went backwards at ${e.kind}: ${e.t} < ${lastT}`);
    lastT = e.t;
    for (const p of pos.values()) if (p.hold && p.hold.until <= e.t) p.hold = null;
    if (e.kind === 'death' || e.kind === 'rout') gone.add(e.s);
    if (e.kind === 'break') {
      for (const s of log.squads) if (s.side === e.side) gone.add(s.id);
    }
    if (e.kind !== 'move') continue;
    if (gone.has(e.s)) throw new Error(`squad ${e.s} moved after leaving the field`);
    const me = pos.get(e.s);
    if (!me) throw new Error(`unknown squad ${e.s}`);
    if (me.x !== e.from.x || me.y !== e.from.y) throw new Error(`squad ${e.s} moved from the wrong cell`);
    if (Math.max(Math.abs(e.to.x - e.from.x), Math.abs(e.to.y - e.from.y)) !== 1)
      throw new Error(`squad ${e.s} moved more than one cell`);
    if (e.to.x < 0 || e.to.y < 0 || e.to.x >= arena.width || e.to.y >= arena.height)
      throw new Error('moved off the board');
    if (g.footBlocked[e.to.y * g.w + e.to.x]) throw new Error(`squad ${e.s} entered blocked ground`);
    for (const [id, o] of pos) {
      if (id === e.s || gone.has(id)) continue;
      const hits = (cx: number, cy: number): boolean =>
        Math.max(Math.abs(cx - e.to.x), Math.abs(cy - e.to.y)) < k;
      if (hits(o.x, o.y) || (o.hold && hits(o.hold.x, o.hold.y)))
        throw new Error(`squad ${e.s} overlaps squad ${id} at t=${e.t}`);
    }
    me.hold = { x: e.from.x, y: e.from.y, until: e.arriveT };
    me.x = e.to.x;
    me.y = e.to.y;
  }
}

/** A blank open field (no rocks, edges or features) with the zones of `arena`; for exact-number scenarios. */
export function blankArena(arena: SimV5Arena, terrain: SimV5Arena['terrain'] = arena.terrain): SimV5Arena {
  return { ...arena, terrain, rows: arena.rows.map((r) => '.'.repeat(r.length)), squadCap: 48 };
}

/**
 * A defender deployment behind fort pieces: squads on a lattice starting 3 rows behind the front edge, walls
 * on the front edge in front of three front-row squads, and a tower under the first archer.
 */
export function fortDeployment(
  arena: SimV5Arena,
  specs: readonly Spec[],
  withPieces: boolean,
): { squads: SimV5SquadInput[]; pieces: SimV5FortPieceInput[] } {
  const squads = layoutSide(arena, 'defender', specs, BATTLE_SIM_V5, 3);
  const pieces: SimV5FortPieceInput[] = [];
  if (!withPieces) return { squads, pieces };
  const frontY = Math.max(...squads.map((q) => q.y));
  const row = squads.filter((q) => q.y === frontY);
  for (const i of [
    Math.floor(row.length / 4),
    Math.floor(row.length / 2),
    Math.floor((row.length * 3) / 4),
  ]) {
    const q = row[i];
    const g = arenaGridV5(arena);
    if (q && !g.footBlocked[(frontY + 3) * g.w + q.x]) pieces.push({ piece: 'wall', x: q.x, y: frontY + 3 });
  }
  const archer = squads.find((q) => q.unit === 'archer');
  if (archer) pieces.push({ piece: 'tower', x: archer.x, y: archer.y });
  return { squads, pieces };
}
