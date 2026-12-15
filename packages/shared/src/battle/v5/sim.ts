/**
 * Combat V5 simulator ("Free-form Warfare", GDD §8). Pure and deterministic: the same sides, arena and seed
 * always give the same log. It is the V4 simulator generalised from formation cells to a fine grid: every V4
 * rule (7 units, counters, 4 charged abilities, 3 synergies, cohesion / break / pursuit, rout, terrain, fort
 * pieces, cavalry charge, catapult siege, independent ms clocks) is kept; only geometry changes.
 *
 * Coordinates: fine cells, x right, y down. The attacker advances towards y = 0 ("forward" = -y), the defender
 * towards +y. Distances are Chebyshev (like V4). A squad is a K x K footprint; no two footprints overlap and a
 * squad cannot stand on blocked ground. Movement runs on a hidden fine grid (A*, see `nav.ts`).
 */
import {
  ALL_SIM_UNITS,
  type SimPieceKind,
  type SimSiegeConfig,
  type SimUnit,
  type SimUnitStats,
} from '../../config/battleSim.ts';
import { BATTLE_SIM_V5, type BattleSimV5Config } from '../../config/battleSimV5.ts';
import { createRng } from '../../random.ts';
import type {
  SimLogPiece,
  SimOrder,
  SimSideId,
  SimSideSummary,
  SimSynergyId,
  SimUnitCounts,
} from '../types.ts';
import { arenaGridV5, CELL_CODE_V5, placementProblemV5 } from './arena.ts';
import { createNavV5 } from './nav.ts';
import type { SimV5Arena, SimV5Event, SimV5Log, SimV5LogSquad, SimV5Result, SimV5Side } from './types.ts';
import { NAV_NEIGHBOURS } from '../v4/nav.ts';

interface Squad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  readonly order: SimOrder;
  readonly dmgMult: number;
  readonly maxHp: number;
  hp: number;
  /** Logical centre (the destination while a step is under way). */
  x: number;
  y: number;
  /** The cell being left during a step; its footprint stays claimed until `releaseT`. */
  holdFrom: { x: number; y: number; releaseT: number } | null;
  state: 'field' | 'dead' | 'fled';
  fledMen: number;
  nextT: number;
  priority: number;
  charge: number;
  dmgChargeWindowT: number;
  dmgChargeInWindow: number;
  feedChargeWindowT: number;
  feedChargeInWindow: number;
  braceUntil: number;
  suppressedUntil: number;
  drySteps: number;
  /** Cached route (cell indices) towards `navTarget`, and how far along it the squad is. */
  path: number[] | null;
  pathPos: number;
  navTarget: number;
  navTx: number;
  navTy: number;
  navAge: number;
}

interface Piece {
  readonly id: number;
  readonly kind: SimPieceKind;
  readonly x: number;
  readonly y: number;
  hp: number;
}

type Impact =
  | {
      readonly kind: 'squad';
      readonly t: number;
      readonly seq: number;
      readonly s: number;
      readonly target: number;
      readonly men: number;
      readonly inWater: boolean;
      readonly highGround: boolean;
      readonly suppressed: boolean;
      readonly chargeHit: boolean;
      readonly ability?: 'cleave' | 'volleyPrimary' | 'volleySecondary';
    }
  | {
      readonly kind: 'wall';
      readonly t: number;
      readonly seq: number;
      readonly s: number;
      readonly piece: number;
      readonly men: number;
      readonly inWater: boolean;
      readonly suppressed: boolean;
    };

interface Point {
  readonly x: number;
  readonly y: number;
}

const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const round1 = (v: number): number => Math.round(v * 10) / 10;
const EPS = 1e-9;

function validateSideV5(side: SimV5Side, who: SimSideId, arena: SimV5Arena, cfg: BattleSimV5Config): void {
  const base = cfg.base;
  for (const sq of side.squads) {
    const known =
      sq.unit === 'catapult'
        ? base.experiment?.siege !== undefined
        : sq.unit === 'cavalry'
          ? base.cavalry !== undefined
          : (ALL_SIM_UNITS as readonly string[]).includes(sq.unit);
    if (!known) throw new RangeError(`${who}: unknown unit ${String(sq.unit)}`);
    if (!Number.isInteger(sq.size) || sq.size < 1) throw new RangeError(`${who}: bad squad size ${sq.size}`);
  }
  for (const p of side.fortPieces ?? []) {
    if (!(p.piece in base.pieces)) throw new RangeError(`${who}: unknown fort piece ${String(p.piece)}`);
  }
  const problem = placementProblemV5(arena, who, side.squads, side.fortPieces ?? [], cfg);
  if (problem) throw new RangeError(`${who}: placement ${problem.code} (${problem.what} ${problem.index})`);
}

export function simulateBattleV5(
  attacker: SimV5Side,
  defender: SimV5Side,
  arena: SimV5Arena,
  seed: string | number,
  cfg: BattleSimV5Config = BATTLE_SIM_V5,
): { result: SimV5Result; log: SimV5Log } {
  const base = cfg.base;
  const K = cfg.scale;
  validateSideV5(attacker, 'attacker', arena, cfg);
  validateSideV5(defender, 'defender', arena, cfg);
  if (attacker.squads.length === 0) throw new RangeError('attacker: no squads');

  const siege: SimSiegeConfig | undefined = base.experiment?.siege;
  const cav = base.cavalry;
  const ab = base.abilities;
  const syn = base.synergies;
  const cohCfg = cfg.cohesion;
  const rules = base.terrainRules;
  const geo = cfg.geometry;

  const statsOf = (u: SimUnit): SimUnitStats =>
    u === 'catapult' && siege ? siege.stats : u === 'cavalry' && cav ? cav.stats : base.units[u];
  const isCounter = (a: SimUnit, b: SimUnit): boolean =>
    base.multiCounters ? (base.multiCounters[a]?.includes(b) ?? false) : base.counters[a] === b;
  const isMeleeUnit = (u: SimUnit): boolean =>
    u === 'levy' || u === 'swordsman' || u === 'spearman' || u === 'cavalry';
  const isInfantry = (u: SimUnit): boolean => u === 'swordsman' || u === 'spearman' || u === 'levy';
  const minRangeOf = (u: SimUnit): number => (u === 'catapult' ? cfg.minRangeCells : 0);

  const rng = createRng(seed);
  const grid = arenaGridV5(arena, cfg);
  const W = grid.w;
  const H = grid.h;
  const kindAt = grid.kind;
  const footBlocked = grid.footBlocked;
  const nearTreeGrid = grid.nearTree;
  const lo = grid.lo;
  const hi = grid.hi;
  const CODE = CELL_CODE_V5;
  /** Progress along the squad's own advance direction (larger = further forward). */
  const progress = (side: SimSideId, y: number): number => (side === 'attacker' ? -y : y);

  const squads: Squad[] = [];
  const addSide = (side: SimV5Side, who: SimSideId): void => {
    const mult = who === 'attacker' && side.jointAttack ? base.jointAttackMultiplier : 1;
    for (const input of side.squads) {
      const hp = input.size * statsOf(input.unit).hp;
      squads.push({
        id: squads.length,
        side: who,
        unit: input.unit,
        size: input.size,
        order: input.order ?? 'auto',
        dmgMult: mult,
        maxHp: hp,
        hp,
        x: input.x,
        y: input.y,
        holdFrom: null,
        state: 'field',
        fledMen: 0,
        nextT: 0,
        priority: 0,
        charge: 0,
        dmgChargeWindowT: -cfg.roundMs,
        dmgChargeInWindow: 0,
        feedChargeWindowT: -cfg.roundMs,
        feedChargeInWindow: 0,
        braceUntil: -1,
        suppressedUntil: -1,
        drySteps: 0,
        path: null,
        pathPos: 0,
        navTarget: -1,
        navTx: 0,
        navTy: 0,
        navAge: 0,
      });
    }
  };
  addSide(attacker, 'attacker');
  addSide(defender, 'defender');
  rng.shuffle(squads.map((s) => s.id)).forEach((id, i) => {
    (squads[id] as Squad).priority = i;
  });

  const pieces: Piece[] = (defender.fortPieces ?? []).map((p, id) => ({
    id,
    kind: p.piece,
    x: p.x,
    y: p.y,
    hp: base.pieces[p.piece].hp,
  }));

  const logSquads: SimV5LogSquad[] = squads.map((s) => ({
    id: s.id,
    side: s.side,
    unit: s.unit,
    size: s.size,
    x: s.x,
    y: s.y,
  }));
  const logPieces: SimLogPiece[] = pieces.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, hp: p.hp }));

  // Occupancy: owner id + 1 of every fine cell inside a squad's footprint (own cell plus the one being left).
  const occ = new Int16Array(W * H);
  const claim = (s: Squad, x: number, y: number): void => {
    for (let dy = lo; dy <= hi; dy++) for (let dx = lo; dx <= hi; dx++) occ[(y + dy) * W + x + dx] = s.id + 1;
  };
  const unclaimOutside = (s: Squad, x: number, y: number, keepX: number, keepY: number): void => {
    for (let dy = lo; dy <= hi; dy++)
      for (let dx = lo; dx <= hi; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx - keepX >= lo && cx - keepX <= hi && cy - keepY >= lo && cy - keepY <= hi) continue;
        const i = cy * W + cx;
        if (occ[i] === s.id + 1) occ[i] = 0;
      }
  };
  const unclaimAll = (s: Squad): void => {
    unclaimOutside(s, s.x, s.y, -1000, -1000);
    if (s.holdFrom) unclaimOutside(s, s.holdFrom.x, s.holdFrom.y, -1000, -1000);
    s.holdFrom = null;
  };
  for (const s of squads) claim(s, s.x, s.y);

  const soldiers = (s: Squad): number => (s.hp <= EPS ? 0 : Math.ceil(s.hp / statsOf(s.unit).hp - EPS));

  // Cached lists of squads on the field (rebuilt after any state change).
  let fieldCache: Squad[] | null = null;
  const field = (): Squad[] => (fieldCache ??= squads.filter((s) => s.state === 'field'));
  const hasField = (side: SimSideId): boolean => squads.some((s) => s.side === side && s.state === 'field');
  const leave = (s: Squad): void => {
    fieldCache = null;
    unclaimAll(s);
  };

  // Fort pieces.
  const standing = (p: Piece | undefined): p is Piece => p !== undefined && p.kind !== 'tower' && p.hp > 0;
  const standingTower = (p: Piece | undefined): p is Piece =>
    p !== undefined && p.kind === 'tower' && (base.pieces.tower.hp === 0 || p.hp > 0);
  /** The fence or tower a squad centred at (x, y) stands on. */
  const underAt = (x: number, y: number): Piece | undefined => {
    let best: Piece | undefined;
    let bestD = geo.onPieceDistance + 1;
    for (const p of pieces) {
      if (p.kind === 'wall') continue;
      const d = dist(x, y, p.x, p.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };
  /** The standing wall a defender squad at (x, y) is manning (wall just ahead of it, lateral overlap). */
  const mannedWallAt = (side: SimSideId, x: number, y: number): Piece | undefined => {
    if (side !== 'defender') return undefined;
    let best: Piece | undefined;
    let bestD = Infinity;
    for (const p of pieces) {
      if (!standing(p) || !base.pieces[p.kind].blocksOwn) continue;
      const ahead = p.y - y;
      if (ahead <= 0 || ahead > geo.wallMannedForward || Math.abs(p.x - x) > geo.wallMannedLateral) continue;
      if (ahead < bestD) {
        bestD = ahead;
        best = p;
      }
    }
    return best;
  };
  const mannedWall = (s: Point & { side: SimSideId }): Piece | undefined => mannedWallAt(s.side, s.x, s.y);
  const fightPointAt = (side: SimSideId, x: number, y: number): Point => {
    const m = mannedWallAt(side, x, y);
    return m ? { x: m.x, y: m.y } : { x, y };
  };
  const fightPoint = (s: Squad): Point => fightPointAt(s.side, s.x, s.y);
  const shelterOf = (s: Squad): Piece | undefined => {
    const under = underAt(s.x, s.y);
    return standing(under) ? under : mannedWall(s);
  };

  const idxOf = (x: number, y: number): number => y * W + x;
  const inWaterAt = (x: number, y: number): boolean => kindAt[idxOf(x, y)] === CODE.water;
  const inWater = (s: Point): boolean => inWaterAt(s.x, s.y);
  const nearTreeAt = (x: number, y: number): boolean => nearTreeGrid[idxOf(x, y)] === 1;
  const onTree = (s: Point): boolean => kindAt[idxOf(s.x, s.y)] === CODE.tree;

  const highGroundAt = (side: SimSideId, unit: SimUnit, x: number, y: number): boolean =>
    arena.terrain === 'mountain' &&
    unit === 'archer' &&
    side === 'defender' &&
    kindAt[idxOf(x, y)] === CODE.high;
  const highGround = (s: Squad): boolean => highGroundAt(s.side, s.unit, s.x, s.y);
  const rangeAt = (s: Squad, x: number, y: number): number => {
    let r = cfg.rangeCells[s.unit];
    if (s.unit === 'archer' && s.side === 'defender' && standingTower(underAt(x, y)))
      r += cfg.towerRangeBonusCells;
    if (s.unit === 'archer' && nearTreeAt(x, y)) r += cfg.treeArcherRangeCells;
    return r;
  };
  const rangeOf = (s: Squad): number => rangeAt(s, s.x, s.y);
  const maxRangeOf = (u: SimUnit): number =>
    cfg.rangeCells[u] + (u === 'archer' ? cfg.towerRangeBonusCells + cfg.treeArcherRangeCells : 0);

  /** True when a squad of `who` centred at (x, y) would overlap ground, another squad or a blocking piece. */
  const passable = (x: number, y: number, who: Squad): boolean => {
    if (x < 0 || x >= W || y < 0 || y >= H) return false;
    if (footBlocked[idxOf(x, y)]) return false;
    for (let dy = lo; dy <= hi; dy++)
      for (let dx = lo; dx <= hi; dx++) {
        const o = occ[(y + dy) * W + x + dx] as number;
        if (o !== 0 && o !== who.id + 1) return false;
      }
    for (const p of pieces) {
      if (dist(x, y, p.x, p.y) >= cfg.spacing) continue;
      if (p.kind === 'tower') {
        if (standingTower(p) && who.unit !== 'archer') return false;
      } else if (
        standing(p) &&
        (who.side === 'attacker' ? base.pieces[p.kind].blocksEnemy : base.pieces[p.kind].blocksOwn)
      ) {
        return false;
      }
    }
    return true;
  };
  /** Same without other squads (used to plan around a temporary jam). */
  const passableStatic = (x: number, y: number, who: Squad): boolean => {
    if (x < 0 || x >= W || y < 0 || y >= H) return false;
    if (footBlocked[idxOf(x, y)]) return false;
    for (const p of pieces) {
      if (dist(x, y, p.x, p.y) >= cfg.spacing) continue;
      if (p.kind === 'tower') {
        if (standingTower(p) && who.unit !== 'archer') return false;
      } else if (
        standing(p) &&
        (who.side === 'attacker' ? base.pieces[p.kind].blocksEnemy : base.pieces[p.kind].blocksOwn)
      ) {
        return false;
      }
    }
    return true;
  };

  /** Arrow multiplier: trees at the target and standing fence / wall pieces on the line towards a defender. */
  const arrowCover = (from: Squad, to: Squad): number => {
    let cover = onTree(to) ? base.treeArrowCover : 1;
    if (cover === 1 && to.unit === 'archer' && nearTreeAt(to.x, to.y)) cover = rules.treeArcherCover;
    if (to.side === 'defender') {
      const manned = mannedWall(to);
      const dyTot = to.y - from.y;
      for (const p of pieces) {
        if (!standing(p) || p === manned) continue;
        const a = p.y - from.y;
        const b = p.y - to.y;
        if (a * b >= 0 || Math.abs(b) <= geo.onPieceDistance) continue;
        const cross = (p.x - from.x) * dyTot - (to.x - from.x) * a;
        if (2 * Math.abs(cross) <= K * Math.abs(dyTot)) cover *= base.pieces[p.kind].arrowCoverBehind;
      }
    }
    return cover;
  };
  const treeCoverAt = (to: Squad): boolean => onTree(to) || (to.unit === 'archer' && nearTreeAt(to.x, to.y));

  const holds = (s: Squad): boolean => {
    if (s.order === 'hold') return true;
    if (s.order !== 'auto' || s.side !== 'defender') return false;
    const under = underAt(s.x, s.y);
    return standing(under) || standingTower(under) || mannedWall(s) !== undefined;
  };

  const pickOne = <T>(items: T[]): T | undefined => (items.length <= 1 ? items[0] : rng.pick(items));

  const events: SimV5Event[] = [];
  const impacts: Impact[] = [];
  let impactSeq = 0;
  let now = 0;
  let winner: SimSideId = 'defender';
  let reason: SimV5Result['reason'] = 'timeout';
  let durationMs = 0;

  // Cohesion state.
  const coh: Record<SimSideId, number> = {
    attacker: cohCfg.start,
    defender: cohCfg.start + cohCfg.wallStart * pieces.filter((p) => p.kind === 'wall').length,
  };
  const startMen: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  for (const s of squads) startMen[s.side] += s.size;
  const lostMen = (side: SimSideId): number =>
    squads
      .filter((s) => s.side === side)
      .reduce((n, s) => n + s.size - (s.state === 'field' ? soldiers(s) : 0) - s.fledMen, 0);
  const prevLost: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  const breached = new Set<number>();
  const wallsCounted = new Set<number>();

  // -------------------------------------------------------------------------------------------------------
  // Spatial synergies, updated incrementally (only squads near a change are recomputed).
  // -------------------------------------------------------------------------------------------------------
  const phalanxFlag = new Uint8Array(squads.length);
  const guardedFlag = new Uint8Array(squads.length);
  const sanctFlag = new Uint8Array(squads.length);
  const phalanxSquads = { has: (id: number): boolean => phalanxFlag[id] === 1 };
  const guardedSquads = { has: (id: number): boolean => guardedFlag[id] === 1 };
  const sanctuarySquads = { has: (id: number): boolean => sanctFlag[id] === 1 };
  const dirty: Record<SimSideId, Record<SimSynergyId, boolean>> = {
    attacker: { phalanx: false, guardedBackline: false, healerSanctuary: false },
    defender: { phalanx: false, guardedBackline: false, healerSanctuary: false },
  };
  const isLine = (u: SimUnit): boolean => u === 'spearman' || u === 'swordsman';
  const synRadius = Math.max(geo.phalanxLateral, geo.guardForward, geo.guardLateral) + 1;

  const computePhalanx = (s: Squad): boolean => {
    if (!isLine(s.unit)) return false;
    for (const q of field()) {
      if (q === s || q.side !== s.side || !isLine(q.unit)) continue;
      if (Math.abs(q.x - s.x) <= geo.phalanxLateral && Math.abs(q.y - s.y) <= geo.phalanxDepth) return true;
    }
    return false;
  };
  const computeGuarded = (s: Squad): boolean => {
    if (s.unit !== 'archer' && s.unit !== 'catapult') return false;
    if (standingTower(underAt(s.x, s.y)) || highGround(s)) return false;
    for (const q of field()) {
      if (q === s || q.side !== s.side) continue;
      if (q.unit !== 'levy' && q.unit !== 'swordsman' && q.unit !== 'spearman') continue;
      const ahead = progress(s.side, q.y) - progress(s.side, s.y);
      if (ahead > 0 && ahead <= geo.guardForward && Math.abs(q.x - s.x) <= geo.guardLateral) return true;
    }
    return false;
  };
  const setFlag = (arr: Uint8Array, s: Squad, v: boolean, syn2: SimSynergyId): void => {
    const nv = v ? 1 : 0;
    if (arr[s.id] === nv) return;
    arr[s.id] = nv;
    dirty[s.side][syn2] = true;
  };
  const recomputeSanctuary = (): void => {
    if (!syn) return;
    const next = new Uint8Array(squads.length);
    for (const h of field()) {
      if (h.unit !== 'healer') continue;
      const adj = field().filter(
        (q) => q.side === h.side && q.unit !== 'healer' && dist(q.x, q.y, h.x, h.y) <= geo.sanctuaryRadius,
      );
      if (adj.length >= syn.healerSanctuary.minAllies) for (const q of adj) next[q.id] = 1;
    }
    for (const s of squads) {
      if (sanctFlag[s.id] !== next[s.id]) {
        sanctFlag[s.id] = next[s.id] as number;
        dirty[s.side].healerSanctuary = true;
      }
    }
  };
  const flushSynergyEvents = (): void => {
    const sets: readonly [SimSynergyId, Uint8Array][] = [
      ['phalanx', phalanxFlag],
      ['guardedBackline', guardedFlag],
      ['healerSanctuary', sanctFlag],
    ];
    for (const side of ['attacker', 'defender'] as const) {
      for (const [synergy, arr] of sets) {
        if (!dirty[side][synergy]) continue;
        dirty[side][synergy] = false;
        const ids = field()
          .filter((q) => q.side === side && arr[q.id] === 1)
          .map((q) => q.id);
        events.push({ t: now, kind: 'synergy', side, synergy, squads: ids });
      }
    }
  };
  /** Recompute everything in the neighbourhood of the given points (and the squads listed). */
  const refreshSynergiesNear = (points: readonly Point[], also?: Squad): void => {
    if (!syn) return;
    for (const q of squads) {
      if (q.state !== 'field') {
        if (phalanxFlag[q.id] === 1) setFlag(phalanxFlag, q, false, 'phalanx');
        if (guardedFlag[q.id] === 1) setFlag(guardedFlag, q, false, 'guardedBackline');
        continue;
      }
      let near = q === also;
      for (let i = 0; !near && i < points.length; i++) {
        const p = points[i] as Point;
        if (dist(q.x, q.y, p.x, p.y) <= synRadius) near = true;
      }
      if (!near) continue;
      setFlag(phalanxFlag, q, computePhalanx(q), 'phalanx');
      setFlag(guardedFlag, q, computeGuarded(q), 'guardedBackline');
    }
    recomputeSanctuary();
    flushSynergyEvents();
  };
  const refreshSynergiesAll = (): void => {
    refreshSynergiesNear(
      field().map((q) => ({ x: q.x, y: q.y })),
      undefined,
    );
  };

  const setCharge = (s: Squad, next: number): void => {
    if (!ab) return;
    const clamped = Math.max(0, Math.min(ab.maxCharge, next));
    if (clamped === s.charge) return;
    s.charge = clamped;
    events.push({ t: now, kind: 'charge', s: s.id, v: round1(s.charge) });
  };
  const addCharge = (s: Squad, delta: number): void => {
    if (!ab || delta <= 0) return;
    setCharge(s, s.charge + delta);
  };

  const updateCasualtyCohesion = (side: SimSideId): void => {
    const cur = lostMen(side);
    if (cur <= prevLost[side] || startMen[side] <= 0) return;
    const dPct = ((cur - prevLost[side]) / startMen[side]) * 100;
    const cumPct = (prevLost[side] / startMen[side]) * 100;
    coh[side] -= cohCfg.casualtyK * dPct * (1 + (cohCfg.casualtyConvex * cumPct) / 100);
    prevLost[side] = cur;
  };

  const markWallBrokenIfNeeded = (p: Piece): void => {
    if (p.kind === 'wall' && p.hp === 0 && !wallsCounted.has(p.id)) {
      wallsCounted.add(p.id);
      coh.defender -= cohCfg.wallBrokenLoss;
    }
  };

  let brokenSide = false;
  const checkCohesionBreak = (): boolean => {
    if (brokenSide) return true;
    if (coh.attacker > 0 && coh.defender > 0) return false;
    brokenSide = true;
    const broken: SimSideId = coh.defender < coh.attacker ? 'defender' : 'attacker';
    for (const side of ['attacker', 'defender'] as const) {
      events.push({ t: now, kind: 'cohesion', side, v: Math.max(0, round1(coh[side])) });
    }
    events.push({ t: now, kind: 'break', side: broken });
    for (const s of squads) {
      if (s.side !== broken || s.state !== 'field') continue;
      const n = soldiers(s);
      s.fledMen = n - Math.round(n * cohCfg.pursuit);
      s.state = 'fled';
      leave(s);
    }
    winner = broken === 'attacker' ? 'defender' : 'attacker';
    reason = 'broken';
    durationMs = now;
    return true;
  };

  const kill = (s: Squad): void => {
    const where = { x: s.x, y: s.y };
    s.state = 'dead';
    s.hp = 0;
    leave(s);
    events.push({ t: now, kind: 'death', s: s.id });
    refreshSynergiesNear([where]);
  };

  const chooseTarget = (
    s: Squad,
  ): { kind: 'squad'; target: Squad } | { kind: 'wall'; piece: Piece } | undefined => {
    const reach = rangeOf(s);
    const minR = minRangeOf(s.unit);
    const me = fightPoint(s);
    const fp = new Map<number, Point>();
    const fpOf = (e: Squad): Point => {
      let v = fp.get(e.id);
      if (!v) {
        v = fightPoint(e);
        fp.set(e.id, v);
      }
      return v;
    };
    let options = field().filter((e) => {
      if (e.side === s.side) return false;
      const q = fpOf(e);
      const d = dist(me.x, me.y, q.x, q.y);
      return d <= reach && d >= minR;
    });

    if (typeof s.order === 'object') {
      const focus = s.order.focus;
      const focused = options.filter((e) => e.unit === focus);
      if (focused.length > 0) options = focused;
    } else if (s.unit === 'catapult') {
      const onTower = options.filter((e) => e.unit === 'archer' && standingTower(underAt(e.x, e.y)));
      if (onTower.length > 0) options = onTower;
      else {
        const sheltered = options.filter((e) => standing(shelterOf(e)));
        if (sheltered.length > 0) options = sheltered;
        else if (s.side === 'attacker') {
          const walls = pieces.filter((p) => {
            if (!standing(p)) return false;
            const d = dist(me.x, me.y, p.x, p.y);
            return d <= reach && d >= minR;
          });
          if (walls.length > 0) {
            const bestW = Math.min(...walls.map((p) => dist(me.x, me.y, p.x, p.y)));
            const picked = pickOne(walls.filter((p) => dist(me.x, me.y, p.x, p.y) === bestW));
            if (picked) return { kind: 'wall', piece: picked };
          }
        }
      }
    } else if (s.unit === 'archer') {
      const prio = siege ? [...base.archerPriority, 'catapult' as const] : base.archerPriority;
      for (const u of prio) {
        const picked = options.filter((e) => e.unit === u);
        if (picked.length > 0) {
          options = picked;
          break;
        }
      }
    }

    if (options.length === 0) return undefined;
    const dOf = (e: Squad): number => {
      const q = fpOf(e);
      return dist(me.x, me.y, q.x, q.y);
    };
    const best = Math.min(...options.map(dOf));
    const closest = options.filter((e) => dOf(e) === best);
    const picked = pickOne(closest);
    return picked ? { kind: 'squad', target: picked } : undefined;
  };

  // -------------------------------------------------------------------------------------------------------
  // Movement
  // -------------------------------------------------------------------------------------------------------
  const nav = createNavV5(W, H);
  const orthOf = (s: Squad): number => cfg.timing[s.unit].moveMs;
  const diagOf = (s: Squad): number => Math.round((orthOf(s) * cfg.diagonalPermille) / 1000);
  const stepCost = (s: Squad, dx: number, dy: number): number =>
    dx !== 0 && dy !== 0 ? diagOf(s) : orthOf(s);

  const startMove = (s: Squad, tx: number, ty: number): void => {
    const wasWet = inWater(s);
    const wasBridge = kindAt[idxOf(s.x, s.y)] === CODE.bridge;
    const nowWet = inWaterAt(tx, ty);
    const arriveT = now + stepCost(s, tx - s.x, ty - s.y);
    events.push({ t: now, kind: 'move', s: s.id, from: { x: s.x, y: s.y }, to: { x: tx, y: ty }, arriveT });
    const from = { x: s.x, y: s.y };
    s.holdFrom = { x: from.x, y: from.y, releaseT: arriveT };
    s.x = tx;
    s.y = ty;
    claim(s, tx, ty);
    if (nowWet) {
      s.drySteps = 0;
      s.nextT = arriveT + cfg.wadeDelayMs;
      if (!wasWet) events.push({ t: now, kind: 'wade', s: s.id, x: tx, y: ty, delayMs: cfg.wadeDelayMs });
    } else {
      s.drySteps += 1;
      s.nextT = arriveT;
      if (wasWet) events.push({ t: now, kind: 'dry', s: s.id });
      if (!wasBridge && kindAt[idxOf(tx, ty)] === CODE.bridge)
        events.push({ t: now, kind: 'ford', s: s.id, x: tx, y: ty });
    }
    if (ab) addCharge(s, ab.chargePerAction.move / K);
    if (!breached.has(s.id)) {
      const foe: SimSideId = s.side === 'attacker' ? 'defender' : 'attacker';
      const reached =
        s.side === 'attacker' ? s.y <= arena.breach.defenderBackY : s.y >= arena.breach.attackerBackY;
      if (reached) {
        breached.add(s.id);
        coh[foe] -= cohCfg.backColumnLoss;
      }
    }
    refreshSynergiesNear([from, { x: tx, y: ty }], s);
  };

  /**
   * Take one step towards the best of `cands` (nearest first, sticky to the current navigation target).
   * `goalAt(x, y, t)` says whether standing at (x, y) is close enough to `t`; `anchor(t)` is where `t` is.
   */
  const approach = <T extends { readonly id: number }>(
    s: Squad,
    cands: T[],
    goalAt: (x: number, y: number, t: T) => boolean,
    anchor: (t: T) => Point,
    maxReach: number,
    targetKey: (t: T) => number = (t) => t.id,
  ): boolean => {
    if (cands.length === 0) return false;
    const key = (t: T): number => {
      const a = anchor(t);
      return dist(s.x, s.y, a.x, a.y) * 1000 + t.id;
    };
    const sorted = [...cands].sort((a, b) => key(a) - key(b));
    const sticky = sorted.findIndex((t) => targetKey(t) === s.navTarget);
    if (sticky > 0) sorted.unshift(...sorted.splice(sticky, 1));

    const tryCount = Math.min(3, sorted.length);
    let jam: { t: T; a: Point; first: number } | undefined;
    for (let i = 0; i < tryCount && !jam; i++) {
      const t = sorted[i] as T;
      const tid = targetKey(t);
      const a = anchor(t);
      // Follow the cached route while it is fresh, clear and still points at the same place.
      if (
        s.path &&
        s.navTarget === tid &&
        s.pathPos < s.path.length &&
        s.navAge < cfg.replanSteps &&
        dist(a.x, a.y, s.navTx, s.navTy) <= K
      ) {
        const c = s.path[s.pathPos] as number;
        const cx = c % W;
        const cy = (c - cx) / W;
        if (dist(cx, cy, s.x, s.y) === 1 && passable(cx, cy, s)) {
          s.pathPos++;
          s.navAge++;
          startMove(s, cx, cy);
          return true;
        }
      }
      const wade = cfg.wadeDelayMs + 1;
      const query = {
        fx: s.x,
        fy: s.y,
        isGoal: (x: number, y: number): boolean => goalAt(x, y, t),
        hx: a.x,
        hy: a.y,
        hReach: maxReach,
        orthCost: orthOf(s),
        diagCost: diagOf(s),
        extraCost: (x: number, y: number): number => (inWaterAt(x, y) ? wade : 0),
      };
      const path = nav.find({
        ...query,
        passable: (x, y) => passable(x, y, s),
        maxNodes: cfg.navMaxNodes,
      });
      if (path && path.length > 0) {
        const c = path[0] as number;
        s.path = path;
        s.pathPos = 1;
        s.navTarget = tid;
        s.navTx = a.x;
        s.navTy = a.y;
        s.navAge = 0;
        startMove(s, c % W, (c - (c % W)) / W);
        return true;
      }
      // No clear route right now: is the target reachable over bare ground (a temporary jam)?
      const bare = nav.find({ ...query, passable: (x, y) => passableStatic(x, y, s) });
      if (bare && bare.length > 0) jam = { t, a, first: bare[0] as number };
    }
    s.path = null;
    s.navTarget = -1;
    if (!jam) return false;

    // Jammed behind friends or foes: sidestep along the bare-ground route, else creep closer greedily.
    const cur = dist(s.x, s.y, jam.a.x, jam.a.y);
    let best: { x: number; y: number; sc: number } | undefined;
    for (const [dx, dy] of NAV_NEIGHBOURS) {
      const nx = s.x + dx;
      const ny = s.y + dy;
      if (!passable(nx, ny, s)) continue;
      const onRoute = idxOf(nx, ny) === jam.first;
      const d = dist(nx, ny, jam.a.x, jam.a.y);
      if (d >= cur && !onRoute) continue;
      const sc = d * 10 + (inWaterAt(nx, ny) ? 1 : 0) + (onRoute ? -5 : 0);
      if (!best || sc < best.sc) best = { x: nx, y: ny, sc };
    }
    if (!best) return false;
    startMove(s, best.x, best.y);
    return true;
  };

  const actHealer = (s: Squad): void => {
    const st = statsOf(s.unit);
    const tm = cfg.timing[s.unit];
    const reachH = cfg.rangeCells[s.unit];
    if (ab && s.charge >= ab.maxCharge) {
      const mendWounded = field().filter(
        (t) =>
          t.side === s.side &&
          t !== s &&
          t.hp < t.maxHp - EPS &&
          dist(s.x, s.y, t.x, t.y) <= cfg.massMendCells,
      );
      if (mendWounded.length > 0) {
        setCharge(s, 0);
        const healedIds: number[] = [];
        const men = soldiers(s);
        for (const t of mendWounded) {
          const sancMult = syn && sanctuarySquads.has(t.id) ? syn.healerSanctuary.healReceivedMultiplier : 1;
          const amount = Math.min(
            t.maxHp - t.hp,
            men * st.heal * (tm.attackMs / cfg.roundMs) * ab.massMend.healMultiplier * sancMult,
          );
          if (amount <= EPS) continue;
          const before = soldiers(t);
          t.hp += amount;
          healedIds.push(t.id);
          events.push({
            t: now,
            kind: 'heal',
            s: s.id,
            target: t.id,
            hp: round1(amount),
            back: soldiers(t) - before,
          });
        }
        if (healedIds.length > 0) {
          const beforeCoh = coh[s.side];
          coh[s.side] = Math.min(ab.massMend.maxCohesion, coh[s.side] + ab.massMend.cohesionGain);
          const cohesionGain = round1(coh[s.side] - beforeCoh);
          events.push({
            t: now,
            kind: 'cast',
            s: s.id,
            ability: 'massMend',
            targets: healedIds,
            ...(cohesionGain > 0 && { cohesionGain }),
          });
          s.nextT = now + tm.attackMs;
          return;
        }
      }
    }

    const wounded = field().filter((a) => a.side === s.side && a !== s && a.hp < a.maxHp - EPS);
    const inReach = wounded.filter((a) => dist(s.x, s.y, a.x, a.y) <= reachH);
    if (inReach.length > 0) {
      const to = inReach.reduce((b, a) => (a.hp / a.maxHp < b.hp / b.maxHp ? a : b));
      const before = soldiers(to);
      const sancMult = syn && sanctuarySquads.has(to.id) ? syn.healerSanctuary.healReceivedMultiplier : 1;
      const amount = Math.min(
        to.maxHp - to.hp,
        soldiers(s) * st.heal * (tm.attackMs / cfg.roundMs) * sancMult,
      );
      to.hp += amount;
      events.push({
        t: now,
        kind: 'heal',
        s: s.id,
        target: to.id,
        hp: round1(amount),
        back: soldiers(to) - before,
      });
      if (ab) addCharge(s, ab.chargePerAction.heal);
      s.nextT = now + tm.attackMs;
      return;
    }

    if (!holds(s)) {
      const allies = field().filter((a) => a.side === s.side && a !== s && a.unit !== 'healer');
      // Nobody wounded yet: march with the nearest infantry, so the healer is in reach when the line is hit.
      // With no infantry left on the field, stay beside any other ally.
      const infantry = allies.filter((a) => isInfantry(a.unit));
      const escorted = infantry.length > 0 ? infantry : allies;
      const goalSet = wounded.length > 0 ? wounded : escorted;
      const reach = wounded.length > 0 ? reachH : K;
      const isGoal = (x: number, y: number, t: Squad): boolean => dist(x, y, t.x, t.y) <= reach;
      if (goalSet.length > 0 && !goalSet.some((t) => isGoal(s.x, s.y, t))) {
        if (approach(s, goalSet, isGoal, (t) => ({ x: t.x, y: t.y }), reach)) return;
      }
    }
    s.nextT = now + cfg.idleMs;
  };

  const act = (s: Squad): void => {
    const st = statsOf(s.unit);
    if (st.attack <= 0) {
      actHealer(s);
      return;
    }
    let castThisAct = false;
    const foeSide: SimSideId = s.side === 'attacker' ? 'defender' : 'attacker';
    if (s.unit === 'spearman' && ab && s.charge >= ab.maxCharge && hasField(foeSide)) {
      setCharge(s, 0);
      s.braceUntil = now + cfg.braceDurationMs;
      castThisAct = true;
      events.push({ t: now, kind: 'cast', s: s.id, ability: 'brace', targets: [s.id] });
    }

    const tm = cfg.timing[s.unit];
    const picked = chooseTarget(s);
    if (picked) {
      const men = soldiers(s);
      const wet = inWater(s);
      const high = highGround(s);
      const suppressed = ab !== undefined && now < s.suppressedUntil;
      const me = fightPoint(s);

      if (picked.kind === 'wall') {
        const hitT =
          now + tm.windupMs + tm.flightMsPerCell * dist(me.x, me.y, picked.piece.x, picked.piece.y);
        impacts.push({
          kind: 'wall',
          t: hitT,
          seq: impactSeq++,
          s: s.id,
          piece: picked.piece.id,
          men,
          inWater: wet,
          suppressed,
        });
        if (ab && !castThisAct) addCharge(s, ab.chargePerAction.wall);
        s.nextT = now + tm.attackMs;
        return;
      }

      const target = picked.target;
      const tp = fightPoint(target);
      const chargeHit = Boolean(cav && s.unit === 'cavalry' && s.drySteps >= cfg.chargeMinSteps);
      if (chargeHit) s.drySteps = 0;

      if (s.unit === 'archer' && ab && s.charge >= ab.maxCharge) {
        setCharge(s, 0);
        const nearPrimary = field().filter(
          (e) =>
            e.side !== s.side &&
            e !== target &&
            dist(target.x, target.y, e.x, e.y) <= cfg.volleySecondaryCells,
        );
        const reach = rangeOf(s);
        const pool =
          nearPrimary.length > 0
            ? nearPrimary
            : field().filter((e) => {
                if (e.side === s.side || e === target) return false;
                const q = fightPoint(e);
                return dist(me.x, me.y, q.x, q.y) <= reach;
              });
        const sec = pickOne(pool);
        const hitT1 = now + tm.windupMs + tm.flightMsPerCell * dist(me.x, me.y, tp.x, tp.y);
        events.push({ t: now, kind: 'attack', s: s.id, target: target.id, hitT: hitT1 });
        impacts.push({
          kind: 'squad',
          t: hitT1,
          seq: impactSeq++,
          s: s.id,
          target: target.id,
          men,
          inWater: wet,
          highGround: high,
          suppressed,
          chargeHit: false,
          ability: 'volleyPrimary',
        });
        if (sec) {
          const sp = fightPoint(sec);
          const hitT2 = now + tm.windupMs + tm.flightMsPerCell * dist(me.x, me.y, sp.x, sp.y);
          events.push({ t: now, kind: 'attack', s: s.id, target: sec.id, hitT: hitT2 });
          impacts.push({
            kind: 'squad',
            t: hitT2,
            seq: impactSeq++,
            s: s.id,
            target: sec.id,
            men,
            inWater: wet,
            highGround: high,
            suppressed,
            chargeHit: false,
            ability: 'volleySecondary',
          });
        }
        events.push({
          t: now,
          kind: 'cast',
          s: s.id,
          ability: 'volley',
          targets: sec ? [target.id, sec.id] : [target.id],
        });
        s.nextT = now + tm.attackMs;
        return;
      }

      const hitT = now + tm.windupMs + tm.flightMsPerCell * dist(me.x, me.y, tp.x, tp.y);
      if (s.unit === 'swordsman' && ab && s.charge >= ab.maxCharge) {
        setCharge(s, 0);
        events.push({ t: now, kind: 'attack', s: s.id, target: target.id, hitT });
        impacts.push({
          kind: 'squad',
          t: hitT,
          seq: impactSeq++,
          s: s.id,
          target: target.id,
          men,
          inWater: wet,
          highGround: high,
          suppressed,
          chargeHit,
          ability: 'cleave',
        });
        s.nextT = now + tm.attackMs;
        return;
      }

      events.push({ t: now, kind: 'attack', s: s.id, target: target.id, hitT });
      impacts.push({
        kind: 'squad',
        t: hitT,
        seq: impactSeq++,
        s: s.id,
        target: target.id,
        men,
        inWater: wet,
        highGround: high,
        suppressed,
        chargeHit,
      });
      if (ab && !castThisAct) addCharge(s, ab.chargePerAction.attack);
      s.nextT = now + tm.attackMs;
      return;
    }

    if (!holds(s)) {
      const enemies = field().filter((e) => e.side !== s.side);
      const minR = minRangeOf(s.unit);
      const anchors = new Map<number, Point>();
      const anchor = (e: Squad): Point => {
        let v = anchors.get(e.id);
        if (!v) {
          v = fightPoint(e);
          anchors.set(e.id, v);
        }
        return v;
      };
      const goalAt = (x: number, y: number, e: Squad): boolean => {
        const p = fightPointAt(s.side, x, y);
        const q = anchor(e);
        const d = dist(p.x, p.y, q.x, q.y);
        return d <= rangeAt(s, x, y) && d >= minR;
      };
      if (approach(s, enemies, goalAt, anchor, maxRangeOf(s.unit))) return;

      // Blocked: attacker strikes the closest standing wall or fence in reach.
      if (s.side === 'attacker') {
        const reach = rangeOf(s);
        const walls = pieces.filter((p) => {
          if (!standing(p)) return false;
          const d = dist(s.x, s.y, p.x, p.y);
          return d <= reach && d >= minR;
        });
        if (walls.length > 0) {
          const bestW = Math.min(...walls.map((p) => dist(s.x, s.y, p.x, p.y)));
          const piece = pickOne(walls.filter((p) => dist(s.x, s.y, p.x, p.y) === bestW));
          if (piece) {
            const hitT = now + tm.windupMs + tm.flightMsPerCell * dist(s.x, s.y, piece.x, piece.y);
            impacts.push({
              kind: 'wall',
              t: hitT,
              seq: impactSeq++,
              s: s.id,
              piece: piece.id,
              men: soldiers(s),
              inWater: inWater(s),
              suppressed: ab !== undefined && now < s.suppressedUntil,
            });
            if (ab && !castThisAct) addCharge(s, ab.chargePerAction.wall);
            s.nextT = now + tm.attackMs;
            return;
          }
        }
        // Not in reach of a wall yet: walk up to the nearest blocking enemy wall so we can break it.
        const blockingWalls = pieces.filter((p) => standing(p) && base.pieces[p.kind].blocksEnemy);
        if (blockingWalls.length > 0) {
          const wallGoal = (x: number, y: number, p: Piece): boolean => {
            const d = dist(x, y, p.x, p.y);
            return d <= rangeAt(s, x, y) && d >= minR;
          };
          if (
            approach(
              s,
              blockingWalls,
              wallGoal,
              (p) => ({ x: p.x, y: p.y }),
              maxRangeOf(s.unit),
              (p) => -2 - p.id,
            )
          ) {
            return;
          }
        }
      }
    }
    s.nextT = now + cfg.idleMs;
  };

  const awardHitCharge = (target: Squad, landed: number): void => {
    if (!ab || landed <= 0) return;
    if (target.state === 'field' && target.hp > EPS) {
      if (now - target.dmgChargeWindowT >= cfg.roundMs) {
        target.dmgChargeWindowT = now;
        target.dmgChargeInWindow = 0;
      }
      const canonicalMaxHp = ab.canonicalSquadSize * statsOf(target.unit).hp;
      const rawGain = Math.round((landed / canonicalMaxHp) * ab.damageChargeScale);
      const room = Math.max(0, ab.damageChargeCapPerRound - target.dmgChargeInWindow);
      const gain = Math.min(room, rawGain);
      if (gain > 0) {
        target.dmgChargeInWindow += gain;
        addCharge(target, gain);
      }
    }
    for (const h of field()) {
      if (h.side !== target.side || h.unit !== 'healer' || h.hp <= EPS) continue;
      if (dist(h.x, h.y, target.x, target.y) > geo.healerFeedRadius) continue;
      if (now - h.feedChargeWindowT >= cfg.roundMs) {
        h.feedChargeWindowT = now;
        h.feedChargeInWindow = 0;
      }
      const room = Math.max(0, ab.healerFeedCapPerRound - h.feedChargeInWindow);
      const gain = Math.min(room, ab.chargePerAction.adjacentAllyHit);
      if (gain > 0) {
        h.feedChargeInWindow += gain;
        addCharge(h, gain);
      }
    }
  };

  const computeStrikeBase = (
    attacker: Squad,
    men: number,
    targetUnit: SimUnit | null,
    opts: { inWater: boolean; highGround: boolean; suppressed: boolean; flank: boolean },
  ): { dmg: number; crit: boolean; counter: boolean } => {
    const st = statsOf(attacker.unit);
    const counter = targetUnit !== null && isCounter(attacker.unit, targetUnit);
    const tower =
      attacker.unit === 'archer' &&
      attacker.side === 'defender' &&
      standingTower(underAt(attacker.x, attacker.y));
    const roll = base.luck.rollMin + (base.luck.rollMax - base.luck.rollMin) * rng.next();
    const crit = rng.chance(base.luck.critChance);
    const dmg =
      (opts.inWater ? rules.waterDamage : 1) *
      (opts.highGround ? rules.highGroundDamage : 1) *
      (opts.suppressed && ab ? ab.volley.suppressionMultiplier : 1) *
      (opts.flank ? cohCfg.flankMultiplier : 1) *
      men *
      st.attack *
      (cfg.timing[attacker.unit].attackMs / cfg.roundMs) *
      (counter ? base.counterMultiplier : 1) *
      (tower ? base.tower.damageMultiplier : 1) *
      attacker.dmgMult *
      roll *
      (crit ? base.luck.critMultiplier : 1);
    return { dmg, crit, counter };
  };

  /** Flank: a lateral strike on a squad that has a friend clearly ahead of it nearby. */
  const isFlank = (s: Squad, to: Squad): boolean => {
    if (Math.abs(s.x - to.x) <= geo.flankLateral) return false;
    const mine = progress(to.side, to.y);
    return field().some(
      (q) =>
        q.side === to.side &&
        q !== to &&
        progress(q.side, q.y) - mine >= geo.flankAhead &&
        Math.abs(q.x - to.x) <= geo.flankNear,
    );
  };

  const applySquadStrike = (
    attacker: Squad,
    men: number,
    to: Squad,
    dmgBase: number,
    crit: boolean,
    counter: boolean,
    opts: {
      inWater: boolean;
      highGround: boolean;
      flank: boolean;
      chargeHit?: boolean;
      squadDmgFactor?: number;
      skipPieceDmg?: boolean;
      canReflect?: boolean;
      splashMenCap?: number;
    },
  ): void => {
    const guardedMult = syn && guardedSquads.has(attacker.id) ? syn.guardedBackline.damageMultiplier : 1;
    const dmgWithSyn = dmgBase * guardedMult;
    const cover = attacker.unit === 'archer' ? arrowCover(attacker, to) : 1;
    const treeCovered = attacker.unit === 'archer' && treeCoverAt(to);
    const rawFull = dmgWithSyn * cover;

    const towerUnder = to.side === 'defender' ? underAt(to.x, to.y) : undefined;
    const breakableTower =
      towerUnder && standingTower(towerUnder) && towerUnder.hp > 0 ? towerUnder : undefined;
    const siegeSquadFactor =
      attacker.unit === 'catapult' && siege
        ? breakableTower
          ? 1
          : standingTower(towerUnder)
            ? siege.stats.siege
            : siege.squadFactor
        : 1;
    const menScale =
      opts.splashMenCap !== undefined ? Math.min(men, opts.splashMenCap) / Math.max(1, men) : 1;
    const raw = rawFull * siegeSquadFactor * menScale * (opts.squadDmgFactor ?? 1);

    const under = shelterOf(to);
    const shieldPiece = standing(under) ? under : breakableTower;
    let piecePart: { piece: number; pieceDmg: number; broken?: true } | undefined;
    let toSquad = raw;
    let pieceBroke = false;
    if (to.side === 'defender' && shieldPiece) {
      const pStats = base.pieces[shieldPiece.kind];
      if (!opts.skipPieceDmg) {
        const pieceHit = Math.max(1, Math.round(rawFull * menScale * statsOf(attacker.unit).siege));
        const pBefore = shieldPiece.hp;
        shieldPiece.hp = Math.max(0, pBefore - pieceHit);
        pieceBroke = pBefore > 0 && shieldPiece.hp === 0;
        if (pieceBroke) markWallBrokenIfNeeded(shieldPiece);
        piecePart = {
          piece: shieldPiece.id,
          pieceDmg: pBefore - shieldPiece.hp,
          ...(pieceBroke && { broken: true as const }),
        };
      }
      toSquad = raw * pStats.bleed;
    }
    if (syn && phalanxSquads.has(to.id)) toSquad *= syn.phalanx.incomingMultiplier;
    const targetBracing = ab !== undefined && now < to.braceUntil;
    if (ab && targetBracing) toSquad *= ab.brace.incomingMultiplier;

    const before = soldiers(to);
    const landed = Math.min(to.hp, toSquad);
    to.hp -= landed;
    if (to.hp <= EPS) to.hp = 0;
    const after = soldiers(to);
    const killed = before - after;

    events.push({
      t: now,
      kind: 'hit',
      s: attacker.id,
      target: to.id,
      dmg: round1(landed),
      killed,
      ...(crit && { crit: true as const }),
      ...(counter && { counter: true as const }),
      ...(treeCovered && { cover: true as const }),
      ...(opts.highGround && attacker.unit === 'archer' && { high: true as const }),
      ...(opts.inWater && { wet: true as const }),
      ...(opts.chargeHit && { charge: true as const }),
      ...(opts.flank && { flank: true as const }),
      ...piecePart,
    });

    if (killed > 0) updateCasualtyCohesion(to.side);
    if (after === 0) kill(to);
    else {
      awardHitCharge(to, landed);
      if (pieceBroke) refreshSynergiesAll();
    }

    if (
      ab &&
      targetBracing &&
      opts.canReflect !== false &&
      isMeleeUnit(attacker.unit) &&
      attacker.state === 'field' &&
      attacker.hp > EPS
    ) {
      const maxReflect =
        ab.brace.reflectCapMen *
        statsOf(to.unit).attack *
        (cfg.timing[to.unit].attackMs / cfg.roundMs) *
        (isCounter(to.unit, attacker.unit) ? base.counterMultiplier : 1);
      const refDmg = Math.min(attacker.hp, maxReflect, landed * ab.brace.reflectShare);
      if (refDmg > EPS) {
        const attBefore = soldiers(attacker);
        attacker.hp -= refDmg;
        if (attacker.hp <= EPS) attacker.hp = 0;
        const attAfter = soldiers(attacker);
        const attKilled = attBefore - attAfter;
        events.push({
          t: now,
          kind: 'hit',
          s: to.id,
          target: attacker.id,
          dmg: round1(refDmg),
          killed: attKilled,
        });
        if (attKilled > 0) updateCasualtyCohesion(attacker.side);
        if (attAfter === 0) kill(attacker);
        else awardHitCharge(attacker, refDmg);
      }
    }
  };

  const land = (imp: Impact): void => {
    const s = squads[imp.s] as Squad;
    if (imp.kind === 'wall') {
      const p = pieces[imp.piece];
      if (!p || p.hp <= 0) return;
      const baseStrike = computeStrikeBase(s, imp.men, null, {
        inWater: imp.inWater,
        highGround: false,
        suppressed: imp.suppressed,
        flank: false,
      });
      const guardedMult = syn && guardedSquads.has(s.id) ? syn.guardedBackline.damageMultiplier : 1;
      const landed = Math.max(1, Math.round(baseStrike.dmg * guardedMult * statsOf(s.unit).siege));
      const before = p.hp;
      p.hp = Math.max(0, before - landed);
      const broke = before > 0 && p.hp === 0;
      if (broke) markWallBrokenIfNeeded(p);
      events.push({
        t: now,
        kind: 'wall',
        s: s.id,
        piece: p.id,
        dmg: before - p.hp,
        ...(baseStrike.crit && { crit: true as const }),
        ...(broke && { broken: true as const }),
      });
      if (broke) refreshSynergiesAll();
      return;
    }

    const to = squads[imp.target] as Squad;
    if (to.state !== 'field') {
      events.push({ t: now, kind: 'hit', s: s.id, target: to.id, dmg: 0, killed: 0 });
      if (imp.ability === 'cleave') {
        events.push({ t: now, kind: 'cast', s: s.id, ability: 'cleave', targets: [to.id] });
      }
      return;
    }

    const flank = isFlank(s, to);
    const baseStrike = computeStrikeBase(s, imp.men, to.unit, {
      inWater: imp.inWater,
      highGround: imp.highGround,
      suppressed: imp.suppressed,
      flank,
    });
    const strikeDmg = imp.chargeHit && cav ? baseStrike.dmg * cav.chargeMultiplier : baseStrike.dmg;

    if (imp.ability === 'cleave' && ab) {
      const primaryFactor =
        1 +
        (ab.cleave.primaryMultiplier - 1) * (Math.min(imp.men, ab.canonicalSquadSize) / Math.max(1, imp.men));
      const adjFoes = field().filter(
        (e) => e.side !== s.side && e !== to && dist(to.x, to.y, e.x, e.y) <= cfg.cleaveSplashCells,
      );
      const splash = pickOne(adjFoes);
      applySquadStrike(s, imp.men, to, strikeDmg, baseStrike.crit, baseStrike.counter, {
        inWater: imp.inWater,
        highGround: imp.highGround,
        flank,
        chargeHit: imp.chargeHit,
        squadDmgFactor: primaryFactor,
      });
      if (splash && splash.state === 'field') {
        const splashFlank = isFlank(s, splash);
        const splashStrike = computeStrikeBase(s, imp.men, splash.unit, {
          inWater: imp.inWater,
          highGround: imp.highGround,
          suppressed: imp.suppressed,
          flank: splashFlank,
        });
        applySquadStrike(s, imp.men, splash, splashStrike.dmg, splashStrike.crit, splashStrike.counter, {
          inWater: imp.inWater,
          highGround: imp.highGround,
          flank: splashFlank,
          squadDmgFactor: ab.cleave.splashMultiplier,
          splashMenCap: ab.cleave.splashCapMen,
          skipPieceDmg: true,
          canReflect: false,
        });
      }
      events.push({
        t: now,
        kind: 'cast',
        s: s.id,
        ability: 'cleave',
        targets: splash ? [to.id, splash.id] : [to.id],
      });
      return;
    }

    if ((imp.ability === 'volleyPrimary' || imp.ability === 'volleySecondary') && ab) {
      const factor =
        imp.ability === 'volleyPrimary' ? ab.volley.primaryMultiplier : ab.volley.secondaryMultiplier;
      applySquadStrike(s, imp.men, to, strikeDmg, baseStrike.crit, baseStrike.counter, {
        inWater: imp.inWater,
        highGround: imp.highGround,
        flank,
        squadDmgFactor: factor,
        canReflect: false,
      });
      if (to.state === 'field') {
        to.suppressedUntil = Math.max(to.suppressedUntil, now + cfg.suppressDurationMs);
      }
      return;
    }

    applySquadStrike(s, imp.men, to, strikeDmg, baseStrike.crit, baseStrike.counter, {
      inWater: imp.inWater,
      highGround: imp.highGround,
      flank,
      chargeHit: imp.chargeHit,
    });
  };

  const runRoutCheck = (): void => {
    for (const s of squads) {
      if (s.state !== 'field') continue;
      if (soldiers(s) >= s.size * base.luck.routBelow) continue;
      const wall = mannedWall(s);
      if (s.side === 'defender' && standing(wall) && base.pieces[wall.kind].noRout) continue;
      const routChance =
        syn && sanctuarySquads.has(s.id)
          ? base.luck.routChance * syn.healerSanctuary.routMultiplier
          : base.luck.routChance;
      if (!rng.chance(routChance)) continue;
      const where = { x: s.x, y: s.y };
      s.state = 'fled';
      s.fledMen = soldiers(s);
      leave(s);
      events.push({ t: now, kind: 'rout', s: s.id, men: s.fledMen });
      coh[s.side] -= cohCfg.routLoss;
      refreshSynergiesNear([where]);
    }
  };

  if (!hasField('defender')) {
    winner = 'attacker';
    reason = 'undefended';
  } else {
    refreshSynergiesAll();
    let nextCohesionT = cfg.cohesionIntervalMs;
    let nextRoutT = cfg.routCheckMs;

    for (let guard = 0; guard < 2_000_000; guard++) {
      let imp: Impact | undefined;
      for (const i of impacts) if (!imp || i.t < imp.t || (i.t === imp.t && i.seq < imp.seq)) imp = i;
      let actor: Squad | undefined;
      for (const s of squads) {
        if (s.state !== 'field') continue;
        if (!actor || s.nextT < actor.nextT || (s.nextT === actor.nextT && s.priority < actor.priority))
          actor = s;
      }

      const tImp = imp ? imp.t : Number.MAX_SAFE_INTEGER;
      const tAct = actor ? actor.nextT : Number.MAX_SAFE_INTEGER;
      const tNext = Math.min(tImp, nextRoutT, nextCohesionT, tAct);

      if (tNext > cfg.maxDurationMs) {
        now = cfg.maxDurationMs;
        durationMs = now;
        break;
      }
      now = tNext;
      for (const s of squads) {
        if (s.holdFrom && s.holdFrom.releaseT <= now) {
          unclaimOutside(s, s.holdFrom.x, s.holdFrom.y, s.x, s.y);
          s.holdFrom = null;
        }
      }

      if (imp && tImp === tNext) {
        impacts.splice(impacts.indexOf(imp), 1);
        land(imp);
      } else if (nextRoutT === tNext) {
        nextRoutT += cfg.routCheckMs;
        runRoutCheck();
      } else if (nextCohesionT === tNext) {
        nextCohesionT += cfg.cohesionIntervalMs;
        for (const side of ['attacker', 'defender'] as const) {
          events.push({ t: now, kind: 'cohesion', side, v: Math.max(0, round1(coh[side])) });
        }
      } else if (actor) {
        act(actor);
      }

      if (checkCohesionBreak()) break;

      const a = hasField('attacker');
      const d = hasField('defender');
      if (!a || !d) {
        winner = d || !a ? 'defender' : 'attacker';
        reason = 'wiped';
        durationMs = now;
        break;
      }
    }
    durationMs = now;
  }
  events.push({ t: durationMs, kind: 'end', winner, reason });

  const summarize = (side: SimSideId): SimSideSummary => {
    const empty = (): SimUnitCounts =>
      Object.fromEntries(ALL_SIM_UNITS.map((u) => [u, 0])) as unknown as SimUnitCounts;
    const start = empty();
    const remaining = empty();
    const fled = empty();
    const lost = empty();
    for (const s of squads) {
      if (s.side !== side) continue;
      const left = s.state === 'field' ? soldiers(s) : 0;
      start[s.unit] = (start[s.unit] ?? 0) + s.size;
      remaining[s.unit] = (remaining[s.unit] ?? 0) + left;
      fled[s.unit] = (fled[s.unit] ?? 0) + s.fledMen;
      lost[s.unit] = (lost[s.unit] ?? 0) + s.size - left - s.fledMen;
    }
    return { start, remaining, fled, lost };
  };

  const result: SimV5Result = {
    winner,
    reason,
    rounds: Math.ceil(durationMs / cfg.roundMs),
    durationMs,
    attacker: summarize('attacker'),
    defender: summarize('defender'),
    brokenPieces: pieces.filter((p) => base.pieces[p.kind].hp > 0 && p.hp === 0).map((p) => p.id),
  };
  const log: SimV5Log = {
    sim_version: cfg.simVersion,
    scale: K,
    arena,
    squads: logSquads,
    pieces: logPieces,
    durationMs,
    events,
    summary: result,
  };
  return { result, log };
}
