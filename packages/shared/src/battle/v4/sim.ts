/**
 * Combat V4 simulator (GDD §8 "Combat V4", owner-approved 2026-12-06). Pure and deterministic: the same
 * sides, arena and seed always give the same log. Every squad acts on its own clock (integer ms): it
 * attacks/heals when something is in reach, otherwise it steps one cell along the hidden navigation grid
 * (preferring dry ground over river water). Covers all 4 terrains, fort pieces (wall manning, breakable
 * towers, fences), all 7 units (cavalry charge, catapult siege targeting/min-range), reserves, 4 charged
 * abilities, 3 spatial synergies, rout, and side cohesion/break with pursuit.
 */
import {
  ALL_SIM_UNITS,
  type SimPieceKind,
  type SimSiegeConfig,
  type SimUnit,
  type SimUnitStats,
} from '../../config/battleSim.ts';
import { BATTLE_SIM_V4, type BattleSimV4Config } from '../../config/battleSimV4.ts';
import { createRng } from '../../random.ts';
import { placementProblem, squadMayStandOn } from '../placement.ts';
import { checkFortPieces } from '../sim.ts';
import { fordRow } from '../terrain.ts';
import type {
  SimArena,
  SimLogPiece,
  SimLogSquad,
  SimOrder,
  SimSide,
  SimSideId,
  SimSideSummary,
  SimSynergyId,
  SimUnitCounts,
} from '../types.ts';
import { firstStepTowards, NAV_NEIGHBOURS } from './nav.ts';
import type { SimV4Event, SimV4Log, SimV4Result } from './types.ts';

interface Squad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  readonly order: SimOrder;
  readonly dmgMult: number;
  readonly maxHp: number;
  hp: number;
  /** Logical cell (the destination while a step is under way). */
  x: number;
  y: number;
  /** Formation cell (where a reserve steps in when this squad falls or routs). */
  homeX: number;
  homeY: number;
  /** The cell being left during a step; held until `releaseT` so nobody else enters it. */
  holdFrom: { x: number; y: number; releaseT: number } | null;
  state: 'field' | 'reserve' | 'dead' | 'fled';
  fledMen: number;
  nextT: number;
  /** Seeded tie-break for actions on the same millisecond (lower acts first). */
  priority: number;
  /** Ability charge (0..100). */
  charge: number;
  /** Sliding 1-round window for damage-taken charge cap. */
  dmgChargeWindowT: number;
  dmgChargeInWindow: number;
  /** Sliding 1-round window for adjacent-ally healer feed cap. */
  feedChargeWindowT: number;
  feedChargeInWindow: number;
  /** Timestamp until which Spearman Brace is active. */
  braceUntil: number;
  /** Timestamp until which Archer Volley suppression is active. */
  suppressedUntil: number;
  /** Consecutive dry steps taken since last attack or water entry (Cavalry passive Charge). */
  drySteps: number;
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

interface ReserveEntry {
  readonly side: SimSideId;
  readonly x: number;
  readonly y: number;
  readyT: number;
}

const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const round1 = (v: number): number => Math.round(v * 10) / 10;
const EPS = 1e-9;

function validateSideV4(side: SimSide, who: SimSideId, cfg: BattleSimV4Config): void {
  const base = cfg.base;
  const { cols, rows } = base.board;
  if (side.squads.length > cfg.maxSquadsPerSide)
    throw new RangeError(`${who}: more than ${cfg.maxSquadsPerSide} squads`);
  if (side.squads.filter((sq) => sq.col !== null || sq.row !== null).length > base.maxSquads)
    throw new RangeError(`${who}: more than ${base.maxSquads} squads on the board`);
  const cells = new Set<string>();
  for (const sq of side.squads) {
    const known =
      sq.unit === 'catapult'
        ? base.experiment?.siege !== undefined
        : sq.unit === 'cavalry'
          ? base.cavalry !== undefined
          : (ALL_SIM_UNITS as readonly string[]).includes(sq.unit);
    if (!known) throw new RangeError(`${who}: unknown unit ${String(sq.unit)}`);
    if (!Number.isInteger(sq.size) || sq.size < 1) throw new RangeError(`${who}: bad squad size ${sq.size}`);
    if ((sq.col === null) !== (sq.row === null))
      throw new RangeError(`${who}: col and row must both be null`);
    if (sq.col === null || sq.row === null) continue;
    if (
      !Number.isInteger(sq.col) ||
      sq.col < 0 ||
      sq.col >= cols ||
      !Number.isInteger(sq.row) ||
      sq.row < 0 ||
      sq.row >= rows
    ) {
      throw new RangeError(`${who}: cell ${sq.col},${sq.row} is off the board`);
    }
    const key = `${sq.col},${sq.row}`;
    if (cells.has(key)) throw new RangeError(`${who}: two squads on ${key}`);
    cells.add(key);
  }
  const pieceCells = new Set<string>();
  for (const p of side.fortPieces ?? []) {
    if (who === 'attacker') throw new RangeError('attacker: fort pieces belong to the defender');
    if (!(p.piece in base.pieces)) throw new RangeError(`defender: unknown fort piece ${String(p.piece)}`);
    if (
      !Number.isInteger(p.col) ||
      p.col < 0 ||
      p.col >= cols ||
      !Number.isInteger(p.row) ||
      p.row < 0 ||
      p.row >= rows
    ) {
      throw new RangeError(`defender: fort piece ${p.col},${p.row} is off the board`);
    }
    const key = `${p.col},${p.row}`;
    if (pieceCells.has(key)) throw new RangeError(`defender: two fort pieces on ${key}`);
    pieceCells.add(key);
  }
  const placed = placementProblem(side.squads, side.fortPieces ?? []);
  if (placed === 'wall') throw new RangeError(`${who}: a squad cannot stand on a wall`);
  if (placed === 'tower') throw new RangeError(`${who}: only archers can stand on a tower`);
}

export function simulateBattleV4(
  attacker: SimSide,
  defender: SimSide,
  arena: SimArena,
  seed: string | number,
  cfg: BattleSimV4Config = BATTLE_SIM_V4,
): { result: SimV4Result; log: SimV4Log } {
  const base = cfg.base;
  validateSideV4(attacker, 'attacker', cfg);
  validateSideV4(defender, 'defender', cfg);
  if (attacker.squads.length === 0) throw new RangeError('attacker: no squads');
  if (arena.fortLevel !== undefined) {
    const problem = checkFortPieces(arena.fortLevel, defender.fortPieces, base);
    if (problem) throw new RangeError(`defender: ${problem}`);
  }

  const siege: SimSiegeConfig | undefined = base.experiment?.siege;
  const cav = base.cavalry;
  const ab = base.abilities;
  const syn = base.synergies;
  const cohCfg = cfg.cohesion;
  const rules = base.terrainRules;

  const statsOf = (u: SimUnit): SimUnitStats =>
    u === 'catapult' && siege
      ? siege.stats
      : u === 'cavalry' && cav
        ? cav.stats
        : base.units[u];
  const isCounter = (a: SimUnit, b: SimUnit): boolean =>
    base.multiCounters ? (base.multiCounters[a]?.includes(b) ?? false) : base.counters[a] === b;
  const isMeleeUnit = (u: SimUnit): boolean =>
    u === 'levy' || u === 'swordsman' || u === 'spearman' || u === 'cavalry';
  const minRangeOf = (u: SimUnit): number => (u === 'catapult' && siege ? siege.minRange : 0);

  const rng = createRng(seed);
  const { cols, rows, gap } = base.board;
  const width = cols * 2 + gap;
  const toX = (side: SimSideId, col: number): number =>
    side === 'attacker' ? cols - 1 - col : cols + gap + col;

  // Terrain setup.
  const ford = arena.terrain === 'river' ? fordRow(arena.fordKey, base) : undefined;
  const rocksX = base.experiment?.mountainRocksX;
  const features = base.terrain[arena.terrain].filter(
    (f) =>
      !(f.kind === 'water' && f.x === rules.riverX && f.y === ford) &&
      !(f.kind === 'rock' && rocksX !== undefined && !rocksX.includes(f.x)),
  );
  const featureAt = new Map(features.map((f) => [`${f.x},${f.y}`, f.kind]));
  const treeCells = features.filter((f) => f.kind === 'tree');

  const squads: Squad[] = [];
  const addSide = (side: SimSide, who: SimSideId): void => {
    const mult = who === 'attacker' && side.jointAttack ? base.jointAttackMultiplier : 1;
    for (const input of side.squads) {
      const hp = input.size * statsOf(input.unit).hp;
      const onField = input.col !== null && input.row !== null;
      const x = onField ? toX(who, input.col as number) : -1;
      const y = onField ? (input.row as number) : -1;
      squads.push({
        id: squads.length,
        side: who,
        unit: input.unit,
        size: input.size,
        order: input.order ?? 'auto',
        dmgMult: mult,
        maxHp: hp,
        hp,
        x,
        y,
        homeX: x,
        homeY: y,
        holdFrom: null,
        state: onField ? 'field' : 'reserve',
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
    x: toX('defender', p.col),
    y: p.row,
    hp: base.pieces[p.piece].hp,
  }));
  const pieceAt = (x: number, y: number): Piece | undefined => pieces.find((p) => p.x === x && p.y === y);
  const standing = (p: Piece | undefined): p is Piece => p !== undefined && p.kind !== 'tower' && p.hp > 0;
  const standingTower = (p: Piece | undefined): p is Piece =>
    p !== undefined && p.kind === 'tower' && (base.pieces.tower.hp === 0 || p.hp > 0);
  const mannedWallAt = (side: SimSideId, x: number, y: number): Piece | undefined => {
    if (side !== 'defender') return undefined;
    const p = pieceAt(x - 1, y);
    return standing(p) && base.pieces[p.kind].blocksOwn ? p : undefined;
  };
  const mannedWall = (s: { side: SimSideId; x: number; y: number }): Piece | undefined =>
    mannedWallAt(s.side, s.x, s.y);
  const fightXAt = (side: SimSideId, x: number, y: number): number => (mannedWallAt(side, x, y) ? x - 1 : x);
  const fightX = (s: { side: SimSideId; x: number; y: number }): number => fightXAt(s.side, s.x, s.y);
  const shelterOf = (s: Squad): Piece | undefined => {
    const under = pieceAt(s.x, s.y);
    return standing(under) ? under : mannedWall(s);
  };

  const logSquads: SimLogSquad[] = squads.map((s) => ({
    id: s.id,
    side: s.side,
    unit: s.unit,
    size: s.size,
    x: s.state === 'field' ? s.x : null,
    y: s.state === 'field' ? s.y : null,
  }));
  const logPieces: SimLogPiece[] = pieces.map((p) => ({
    id: p.id,
    kind: p.kind,
    x: p.x,
    y: p.y,
    hp: p.hp,
  }));

  const soldiers = (s: Squad): number => (s.hp <= EPS ? 0 : Math.ceil(s.hp / statsOf(s.unit).hp - EPS));
  const field = (): Squad[] => squads.filter((s) => s.state === 'field');
  const hasField = (side: SimSideId): boolean => squads.some((s) => s.side === side && s.state === 'field');
  const hasAlive = (side: SimSideId): boolean =>
    squads.some((s) => s.side === side && (s.state === 'field' || s.state === 'reserve'));
  const held = (x: number, y: number, except: Squad): boolean =>
    squads.some(
      (o) =>
        o !== except &&
        o.state === 'field' &&
        ((o.x === x && o.y === y) || (o.holdFrom !== null && o.holdFrom.x === x && o.holdFrom.y === y)),
    );
  const passable = (x: number, y: number, who: Squad): boolean => {
    if (x < 0 || x >= width || y < 0 || y >= rows) return false;
    if (featureAt.get(`${x},${y}`) === 'rock') return false;
    if (held(x, y, who)) return false;
    const p = pieceAt(x, y);
    if (standingTower(p) && !squadMayStandOn(who.unit, 'tower')) return false;
    if (
      standing(p) &&
      (who.side === 'attacker' ? base.pieces[p.kind].blocksEnemy : base.pieces[p.kind].blocksOwn)
    )
      return false;
    return true;
  };
  const nearTreeAt = (x: number, y: number): boolean =>
    treeCells.some((t) => dist(x, y, t.x, t.y) <= 1);
  const nearTree = (s: { x: number; y: number }): boolean => nearTreeAt(s.x, s.y);
  const inWaterAt = (x: number, y: number): boolean => featureAt.get(`${x},${y}`) === 'water';
  const inWater = (s: { x: number; y: number }): boolean => inWaterAt(s.x, s.y);
  const highGroundAt = (side: SimSideId, unit: SimUnit, x: number): boolean =>
    arena.terrain === 'mountain' &&
    unit === 'archer' &&
    side === 'defender' &&
    x - (cols + gap) >= rules.highGroundFromCol;
  const highGround = (s: Squad): boolean => highGroundAt(s.side, s.unit, s.x);
  const rangeAt = (s: Squad, x: number, y: number): number => {
    let r = statsOf(s.unit).range;
    if (s.unit === 'archer' && s.side === 'defender' && standingTower(pieceAt(x, y)))
      r += base.tower.rangeBonus;
    if (s.unit === 'archer' && nearTreeAt(x, y)) r += rules.treeArcherRange;
    return r;
  };
  const rangeOf = (s: Squad): number => rangeAt(s, s.x, s.y);

  const arrowCover = (from: Squad, to: Squad): number => {
    let cover = featureAt.get(`${to.x},${to.y}`) === 'tree' ? base.treeArrowCover : 1;
    if (cover === 1 && to.unit === 'archer' && nearTree(to)) cover = rules.treeArcherCover;
    if (to.side === 'defender') {
      const lo = Math.min(from.x, to.x);
      const hi = Math.max(from.x, to.x);
      const manned = mannedWall(to);
      for (const p of pieces) {
        if (standing(p) && p.y === to.y && p.x > lo && p.x < hi && p !== manned)
          cover *= base.pieces[p.kind].arrowCoverBehind;
      }
    }
    return cover;
  };
  const treeCoverAt = (to: Squad): boolean =>
    featureAt.get(`${to.x},${to.y}`) === 'tree' || (to.unit === 'archer' && nearTree(to));

  const holds = (s: Squad): boolean => {
    if (s.order === 'hold') return true;
    if (s.order !== 'auto' || s.side !== 'defender') return false;
    const under = pieceAt(s.x, s.y);
    return standing(under) || standingTower(under) || mannedWall(s) !== undefined;
  };

  const pickOne = <T>(items: T[]): T | undefined => (items.length <= 1 ? items[0] : rng.pick(items));

  const events: SimV4Event[] = [];
  const impacts: Impact[] = [];
  const pendingEntries: ReserveEntry[] = [];
  let impactSeq = 0;
  let now = 0;
  let winner: SimSideId = 'defender';
  let reason: SimV4Result['reason'] = 'timeout';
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
      .reduce(
        (n, s) => n + s.size - (s.state === 'field' || s.state === 'reserve' ? soldiers(s) : 0) - s.fledMen,
        0,
      );
  const prevLost: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  const breached = new Set<number>();
  const wallsCounted = new Set<number>();
  const backX: Record<SimSideId, number> = {
    attacker: toX('attacker', cols - 1),
    defender: toX('defender', cols - 1),
  };

  // Spatial synergy sets and change tracking.
  let phalanxSquads = new Set<number>();
  let guardedSquads = new Set<number>();
  let sanctuarySquads = new Set<number>();
  const prevSynergyKeys: Record<SimSideId, Record<SimSynergyId, string>> = {
    attacker: { phalanx: '', guardedBackline: '', healerSanctuary: '' },
    defender: { phalanx: '', guardedBackline: '', healerSanctuary: '' },
  };

  const refreshSynergies = (): void => {
    if (!syn) return;
    phalanxSquads = new Set<number>();
    guardedSquads = new Set<number>();
    sanctuarySquads = new Set<number>();
    const active = field();
    for (const s of active) {
      if (
        (s.unit === 'spearman' || s.unit === 'swordsman') &&
        active.some(
          (q) =>
            q.side === s.side &&
            q !== s &&
            (q.unit === 'spearman' || q.unit === 'swordsman') &&
            q.x === s.x &&
            Math.abs(q.y - s.y) === 1,
        )
      ) {
        phalanxSquads.add(s.id);
      }
      if (
        (s.unit === 'archer' || s.unit === 'catapult') &&
        !standingTower(pieceAt(s.x, s.y)) &&
        !highGround(s)
      ) {
        const fwd = s.side === 'attacker' ? 1 : -1;
        if (
          active.some(
            (q) =>
              q.side === s.side &&
              (q.unit === 'levy' || q.unit === 'swordsman' || q.unit === 'spearman') &&
              q.x === s.x + fwd &&
              q.y === s.y,
          )
        ) {
          guardedSquads.add(s.id);
        }
      }
      if (s.unit === 'healer') {
        const adj = active.filter(
          (q) => q.side === s.side && q.unit !== 'healer' && Math.abs(q.x - s.x) + Math.abs(q.y - s.y) === 1,
        );
        if (adj.length >= syn.healerSanctuary.minAllies) {
          for (const q of adj) sanctuarySquads.add(q.id);
        }
      }
    }
    const pairs: readonly [SimSynergyId, Set<number>][] = [
      ['phalanx', phalanxSquads],
      ['guardedBackline', guardedSquads],
      ['healerSanctuary', sanctuarySquads],
    ];
    for (const side of ['attacker', 'defender'] as const) {
      for (const [synergy, set] of pairs) {
        const ids = active.filter((q) => q.side === side && set.has(q.id)).map((q) => q.id);
        const key = ids.join(',');
        if (key !== prevSynergyKeys[side][synergy]) {
          prevSynergyKeys[side][synergy] = key;
          events.push({ t: now, kind: 'synergy', side, synergy, squads: ids });
        }
      }
    }
  };

  const setCharge = (s: Squad, next: number): void => {
    if (!ab) return;
    const clamped = Math.max(0, Math.min(ab.maxCharge, next));
    if (clamped === s.charge) return;
    s.charge = clamped;
    events.push({ t: now, kind: 'charge', s: s.id, v: s.charge });
  };
  const addCharge = (s: Squad, delta: number): void => {
    if (!ab || delta <= 0) return;
    setCharge(s, s.charge + delta);
  };

  const queueVacancy = (s: Squad): void => {
    if (squads.some((r) => r.side === s.side && r.state === 'reserve')) {
      pendingEntries.push({ side: s.side, x: s.homeX, y: s.homeY, readyT: now + cfg.reserveEnterMs });
    }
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
      if (s.side !== broken || (s.state !== 'field' && s.state !== 'reserve')) continue;
      const n = soldiers(s);
      s.fledMen = n - Math.round(n * cohCfg.pursuit);
      s.state = 'fled';
      s.holdFrom = null;
    }
    winner = broken === 'attacker' ? 'defender' : 'attacker';
    reason = 'broken';
    durationMs = now;
    return true;
  };

  const kill = (s: Squad): void => {
    s.state = 'dead';
    s.hp = 0;
    s.holdFrom = null;
    events.push({ t: now, kind: 'death', s: s.id });
    queueVacancy(s);
    refreshSynergies();
  };

  const freeCellNear = (who: Squad, x: number, y: number): { x: number; y: number } | undefined => {
    if (passable(x, y, who)) return { x, y };
    let best: { x: number; y: number } | undefined;
    let bestD = Infinity;
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const cx = toX(who.side, col);
        if (!passable(cx, row, who)) continue;
        const d = dist(cx, row, x, y) * 100 + Math.abs(row - y);
        if (d < bestD) {
          bestD = d;
          best = { x: cx, y: row };
        }
      }
    }
    return best;
  };

  const chooseTarget = (
    s: Squad,
  ): { kind: 'squad'; target: Squad } | { kind: 'wall'; piece: Piece } | undefined => {
    const reach = rangeOf(s);
    const minR = minRangeOf(s.unit);
    let options = field().filter((e) => {
      if (e.side === s.side) return false;
      const d = dist(fightX(s), s.y, fightX(e), e.y);
      return d <= reach && d >= minR;
    });

    if (typeof s.order === 'object') {
      const focused = options.filter((e) => e.unit === (s.order as { readonly focus: SimUnit }).focus);
      if (focused.length > 0) options = focused;
    } else if (s.unit === 'catapult') {
      const onTower = options.filter((e) => e.unit === 'archer' && standingTower(pieceAt(e.x, e.y)));
      if (onTower.length > 0) options = onTower;
      else {
        const sheltered = options.filter((e) => standing(shelterOf(e)));
        if (sheltered.length > 0) options = sheltered;
        else if (s.side === 'attacker') {
          const walls = pieces.filter((p) => {
            if (!standing(p)) return false;
            const d = dist(fightX(s), s.y, p.x, p.y);
            return d <= reach && d >= minR;
          });
          if (walls.length > 0) {
            const bestW = Math.min(...walls.map((p) => dist(fightX(s), s.y, p.x, p.y)));
            const picked = pickOne(walls.filter((p) => dist(fightX(s), s.y, p.x, p.y) === bestW));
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
    const best = Math.min(...options.map((e) => dist(fightX(s), s.y, fightX(e), e.y)));
    const closest = options.filter((e) => dist(fightX(s), s.y, fightX(e), e.y) === best);
    const picked = pickOne(closest);
    return picked ? { kind: 'squad', target: picked } : undefined;
  };

  const stepCost = (s: Squad, dx: number, dy: number): number => {
    const m = cfg.timing[s.unit].moveMs;
    return dx !== 0 && dy !== 0 ? Math.round((m * cfg.diagonalPermille) / 1000) : m;
  };

  const startMove = (s: Squad, tx: number, ty: number): void => {
    const wasWet = inWater(s);
    const nowWet = inWaterAt(tx, ty);
    const arriveT = now + stepCost(s, tx - s.x, ty - s.y);
    events.push({ t: now, kind: 'move', s: s.id, from: { x: s.x, y: s.y }, to: { x: tx, y: ty }, arriveT });
    s.holdFrom = { x: s.x, y: s.y, releaseT: arriveT };
    s.x = tx;
    s.y = ty;
    if (nowWet) {
      s.drySteps = 0;
      s.nextT = arriveT + cfg.wadeDelayMs;
      events.push({ t: now, kind: 'wade', s: s.id, x: tx, y: ty, delayMs: cfg.wadeDelayMs });
    } else {
      s.drySteps += 1;
      s.nextT = arriveT;
      if (wasWet) events.push({ t: now, kind: 'dry', s: s.id });
      if (ford !== undefined && tx === rules.riverX && ty === ford)
        events.push({ t: now, kind: 'ford', s: s.id, x: tx, y: ty });
    }
    if (ab) addCharge(s, ab.chargePerAction.move);
    if (!breached.has(s.id)) {
      const foe: SimSideId = s.side === 'attacker' ? 'defender' : 'attacker';
      if (s.side === 'attacker' ? s.x >= backX[foe] : s.x <= backX[foe]) {
        breached.add(s.id);
        coh[foe] -= cohCfg.backColumnLoss;
      }
    }
    refreshSynergies();
  };

  const moveToward = (s: Squad, isGoal: (x: number, y: number) => boolean, greedyTo: Squad[]): boolean => {
    const m = cfg.timing[s.unit].moveMs;
    const step = firstStepTowards(
      {
        width,
        rows,
        blocked: (x, y) => !passable(x, y, s),
        extraCost: (x, y) => (inWaterAt(x, y) ? cfg.wadeDelayMs + 1 : 0),
      },
      s.x,
      s.y,
      isGoal,
      m,
      Math.round((m * cfg.diagonalPermille) / 1000),
    );
    if (step) {
      startMove(s, step.x, step.y);
      return true;
    }
    if (greedyTo.length === 0) return false;
    const near = (x: number, y: number): number => Math.min(...greedyTo.map((e) => dist(x, y, e.x, e.y)));
    const cur = near(s.x, s.y);
    let best: { x: number; y: number; sc: number } | undefined;
    for (const [dx, dy] of NAV_NEIGHBOURS) {
      const nx = s.x + dx;
      const ny = s.y + dy;
      if (!passable(nx, ny, s)) continue;
      const d = near(nx, ny);
      if (d >= cur) continue;
      const sc = d * 10 + (inWaterAt(nx, ny) ? 1 : 0);
      if (!best || sc < best.sc) best = { x: nx, y: ny, sc };
    }
    if (!best) return false;
    startMove(s, best.x, best.y);
    return true;
  };

  const actHealer = (s: Squad): void => {
    const st = statsOf(s.unit);
    const tm = cfg.timing[s.unit];
    if (ab && s.charge >= ab.maxCharge) {
      const mendWounded = field().filter(
        (t) =>
          t.side === s.side &&
          t !== s &&
          t.hp < t.maxHp - EPS &&
          dist(s.x, s.y, t.x, t.y) <= ab.massMend.radius,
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
    const inReach = wounded.filter((a) => dist(s.x, s.y, a.x, a.y) <= st.range);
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
      const goalSet = wounded.length > 0 ? wounded : allies;
      const reach = wounded.length > 0 ? st.range : 1;
      const isGoal = (x: number, y: number): boolean => goalSet.some((a) => dist(x, y, a.x, a.y) <= reach);
      if (!isGoal(s.x, s.y) && moveToward(s, isGoal, goalSet)) return;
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

      if (picked.kind === 'wall') {
        const hitT = now + tm.windupMs + tm.flightMsPerCell * dist(fightX(s), s.y, picked.piece.x, picked.piece.y);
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
      const chargeHit = Boolean(cav && s.unit === 'cavalry' && s.drySteps >= cav.chargeMinSteps);
      if (chargeHit) s.drySteps = 0;

      if (s.unit === 'archer' && ab && s.charge >= ab.maxCharge) {
        setCharge(s, 0);
        const nearPrimary = field().filter(
          (e) => e.side !== s.side && e !== target && dist(target.x, target.y, e.x, e.y) <= ab.volley.secondaryRange,
        );
        const reach = rangeOf(s);
        const pool =
          nearPrimary.length > 0
            ? nearPrimary
            : field().filter(
                (e) =>
                  e.side !== s.side && e !== target && dist(fightX(s), s.y, fightX(e), e.y) <= reach,
              );
        const sec = pickOne(pool);
        const hitT1 = now + tm.windupMs + tm.flightMsPerCell * dist(fightX(s), s.y, fightX(target), target.y);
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
          const hitT2 = now + tm.windupMs + tm.flightMsPerCell * dist(fightX(s), s.y, fightX(sec), sec.y);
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

      if (s.unit === 'swordsman' && ab && s.charge >= ab.maxCharge) {
        setCharge(s, 0);
        const hitT = now + tm.windupMs + tm.flightMsPerCell * dist(fightX(s), s.y, fightX(target), target.y);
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

      const hitT = now + tm.windupMs + tm.flightMsPerCell * dist(fightX(s), s.y, fightX(target), target.y);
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
      const isGoal = (x: number, y: number): boolean =>
        enemies.some((e) => {
          const d = dist(fightXAt(s.side, x, y), y, fightX(e), e.y);
          return d <= rangeAt(s, x, y) && d >= minR;
        });
      if (moveToward(s, isGoal, enemies)) return;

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
      if (dist(h.x, h.y, target.x, target.y) > 1) continue;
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
      standingTower(pieceAt(attacker.x, attacker.y));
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
      chargeHit?: boolean;
      squadDmgFactor?: number;
      skipPieceDmg?: boolean;
      canReflect?: boolean;
      splashMenCap?: number;
    },
  ): void => {
    const guardedMult =
      syn && guardedSquads.has(attacker.id) ? syn.guardedBackline.damageMultiplier : 1;
    const dmgWithSyn = dmgBase * guardedMult;
    const cover = attacker.unit === 'archer' ? arrowCover(attacker, to) : 1;
    const treeCovered = attacker.unit === 'archer' && treeCoverAt(to);
    const rawFull = dmgWithSyn * cover;

    const towerUnder = to.side === 'defender' ? pieceAt(to.x, to.y) : undefined;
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
      ...piecePart,
    });

    if (killed > 0) updateCasualtyCohesion(to.side);
    if (after === 0) kill(to);
    else {
      awardHitCharge(to, landed);
      if (pieceBroke) refreshSynergies();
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
      if (broke) refreshSynergies();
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

    const progress = (q: Squad): number => (q.side === 'attacker' ? q.x : -q.x);
    const flank = s.y !== to.y && field().some((q) => q.side === to.side && progress(q) > progress(to));
    const baseStrike = computeStrikeBase(s, imp.men, to.unit, {
      inWater: imp.inWater,
      highGround: imp.highGround,
      suppressed: imp.suppressed,
      flank,
    });
    const strikeDmg = imp.chargeHit && cav ? baseStrike.dmg * cav.chargeMultiplier : baseStrike.dmg;

    if (imp.ability === 'cleave' && ab) {
      const primaryFactor =
        1 + (ab.cleave.primaryMultiplier - 1) * (Math.min(imp.men, ab.canonicalSquadSize) / Math.max(1, imp.men));
      const adjFoes = field().filter(
        (e) =>
          e.side !== s.side &&
          e !== to &&
          dist(to.x, to.y, e.x, e.y) <= ab.cleave.splashRange,
      );
      const splash = pickOne(adjFoes);
      applySquadStrike(s, imp.men, to, strikeDmg, baseStrike.crit, baseStrike.counter, {
        inWater: imp.inWater,
        highGround: imp.highGround,
        chargeHit: imp.chargeHit,
        squadDmgFactor: primaryFactor,
      });
      if (splash && splash.state === 'field') {
        const splashFlank =
          s.y !== splash.y && field().some((q) => q.side === splash.side && progress(q) > progress(splash));
        const splashStrike = computeStrikeBase(s, imp.men, splash.unit, {
          inWater: imp.inWater,
          highGround: imp.highGround,
          suppressed: imp.suppressed,
          flank: splashFlank,
        });
        applySquadStrike(s, imp.men, splash, splashStrike.dmg, splashStrike.crit, splashStrike.counter, {
          inWater: imp.inWater,
          highGround: imp.highGround,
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
      chargeHit: imp.chargeHit,
    });
  };

  const runEntry = (entry: ReserveEntry): void => {
    const reserve = squads.find((s) => s.side === entry.side && s.state === 'reserve');
    if (!reserve) return;
    const spot = freeCellNear(reserve, entry.x, entry.y);
    if (!spot) {
      pendingEntries.push({ ...entry, readyT: now + cfg.idleMs });
      return;
    }
    reserve.state = 'field';
    reserve.x = reserve.homeX = spot.x;
    reserve.y = reserve.homeY = spot.y;
    reserve.nextT = now;
    events.push({ t: now, kind: 'enter', s: reserve.id, x: spot.x, y: spot.y });
    refreshSynergies();
  };

  const runRoutCheck = (): void => {
    for (const s of squads) {
      if (s.state !== 'field') continue;
      if (soldiers(s) >= s.size * base.luck.routBelow) continue;
      const front = pieceAt(s.x - 1, s.y);
      if (s.side === 'defender' && standing(front) && base.pieces[front.kind].noRout) continue;
      const routChance =
        syn && sanctuarySquads.has(s.id)
          ? base.luck.routChance * syn.healerSanctuary.routMultiplier
          : base.luck.routChance;
      if (!rng.chance(routChance)) continue;
      s.state = 'fled';
      s.fledMen = soldiers(s);
      s.holdFrom = null;
      events.push({ t: now, kind: 'rout', s: s.id, men: s.fledMen });
      coh[s.side] -= cohCfg.routLoss;
      queueVacancy(s);
      refreshSynergies();
    }
  };

  if (!hasAlive('defender')) {
    winner = 'attacker';
    reason = 'undefended';
  } else {
    // A side that placed nobody on the board deploys its reserves to the middle of its front line.
    for (const side of ['attacker', 'defender'] as const) {
      const mine = squads.filter((s) => s.side === side);
      if (mine.length > 0 && mine.every((s) => s.state === 'reserve')) {
        for (let i = 0; i < mine.length; i++) {
          pendingEntries.push({ side, x: toX(side, 0), y: Math.floor(rows / 2), readyT: 0 });
        }
      }
    }

    refreshSynergies();
    let nextCohesionT = cfg.cohesionIntervalMs;
    let nextRoutT = cfg.routCheckMs;

    for (let guard = 0; guard < 1_000_000; guard++) {
      let imp: Impact | undefined;
      for (const i of impacts) if (!imp || i.t < imp.t || (i.t === imp.t && i.seq < imp.seq)) imp = i;
      let entryIdx = -1;
      for (let i = 0; i < pendingEntries.length; i++) {
        const e = pendingEntries[i] as ReserveEntry;
        if (entryIdx < 0 || e.readyT < (pendingEntries[entryIdx] as ReserveEntry).readyT) entryIdx = i;
      }
      let actor: Squad | undefined;
      for (const s of squads) {
        if (s.state !== 'field') continue;
        if (!actor || s.nextT < actor.nextT || (s.nextT === actor.nextT && s.priority < actor.priority))
          actor = s;
      }

      const tImp = imp ? imp.t : Number.MAX_SAFE_INTEGER;
      const tEntry = entryIdx >= 0 ? (pendingEntries[entryIdx] as ReserveEntry).readyT : Number.MAX_SAFE_INTEGER;
      const tAct = actor ? actor.nextT : Number.MAX_SAFE_INTEGER;
      const tNext = Math.min(tImp, tEntry, nextRoutT, nextCohesionT, tAct);

      if (tNext > cfg.maxDurationMs) {
        now = cfg.maxDurationMs;
        durationMs = now;
        break;
      }
      now = tNext;
      for (const s of squads) if (s.holdFrom && s.holdFrom.releaseT <= now) s.holdFrom = null;

      if (imp && tImp === tNext) {
        impacts.splice(impacts.indexOf(imp), 1);
        land(imp);
      } else if (entryIdx >= 0 && tEntry === tNext) {
        const [entry] = pendingEntries.splice(entryIdx, 1);
        if (entry) runEntry(entry);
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

      const a = hasAlive('attacker');
      const d = hasAlive('defender');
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
      const left = s.state === 'field' || s.state === 'reserve' ? soldiers(s) : 0;
      start[s.unit] = (start[s.unit] ?? 0) + s.size;
      remaining[s.unit] = (remaining[s.unit] ?? 0) + left;
      fled[s.unit] = (fled[s.unit] ?? 0) + s.fledMen;
      lost[s.unit] = (lost[s.unit] ?? 0) + s.size - left - s.fledMen;
    }
    return { start, remaining, fled, lost };
  };

  const result: SimV4Result = {
    winner,
    reason,
    rounds: Math.ceil(durationMs / cfg.roundMs),
    durationMs,
    attacker: summarize('attacker'),
    defender: summarize('defender'),
    brokenPieces: pieces.filter((p) => base.pieces[p.kind].hp > 0 && p.hp === 0).map((p) => p.id),
  };
  const log: SimV4Log = {
    sim_version: cfg.simVersion,
    board: { cols, rows, gap },
    terrain: arena.terrain,
    ...(ford !== undefined && { ford }),
    squads: logSquads,
    pieces: logPieces,
    durationMs,
    events,
    summary: result,
  };
  return { result, log };
}
