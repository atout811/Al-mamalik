/**
 * Auto-chess battle simulator v2 (GDD §8). Pure and deterministic: the same sides, arena and seed always give
 * the same log. All luck comes from the seed; all numbers come from `config/battleSim.ts`.
 *
 * A round:
 *   1. reserves step into the cells of squads that fell last round;
 *   2. every squad acts once, in a fixed order (attackers and defenders taking turns): a healer heals a
 *      wounded neighbour or walks to its friends; anyone else strikes a target in reach, or steps one cell
 *      towards the nearest enemy, or (when blocked) strikes the fence or wall in its way;
 *   3. strikes and heals land together, sized by the soldiers each squad had when the round began;
 *   4. dead squads leave; squads under the rout line may run;
 *   5. a side with no squads left loses. After the last round the defender holds.
 */
import {
  BATTLE_SIM,
  COHESION as COHESION_BASE,
  COMBAT_V2_UNITS,
  EFFECTIVE_STRENGTH,
  ALL_SIM_UNITS,
  SIM_UNITS,
  type BattleSimConfig,
  type SimPieceKind,
  type SimAnyUnit,
  type SimSiegeConfig,
  type SimUnit,
  type SimUnitStats,
} from '../config/battleSim.ts';
import { createRng, type Rng } from '../random.ts';
import { placementProblem, squadMayStandOn } from './placement.ts';
import { fordRow } from './terrain.ts';
import type {
  SimArena,
  SimEvent,
  SimLog,
  SimLogPiece,
  SimLogSquad,
  SimOrder,
  SimResult,
  SimSide,
  SimSideId,
  SimSideSummary,
  SimSynergyId,
  SimUnitCounts,
} from './types.ts';

interface Squad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimAnyUnit;
  readonly size: number;
  readonly maxHp: number;
  readonly order: SimOrder;
  readonly damageMultiplier: number;
  hp: number;
  x: number;
  y: number;
  /** Formation cell (where a reserve steps in when this squad falls). */
  homeX: number;
  homeY: number;
  state: 'reserve' | 'field' | 'dead' | 'fled';
  fledMen: number;
  /** Moves still lost to water. */
  delay: number;
  /** M1: the round in which this squad deals suppressed damage. */
  suppressedRound: number;
  /** Combat V3: ability charge (0..100). */
  charge: number;
  roundDmgCharge: number;
  roundFeedCharge: number;
  bracingThisRound: boolean;
  /** Combat V3: steps moved this round / previous round (for cavalry passive Charge). */
  movedStepsThisRound: number;
  movedStepsPrevRound: number;
}

interface Piece {
  readonly id: number;
  readonly kind: SimPieceKind;
  readonly x: number;
  readonly y: number;
  hp: number;
}

type Action =
  | { kind: 'hit'; s: Squad; to: Squad }
  | { kind: 'wall'; s: Squad; piece: Piece }
  | { kind: 'heal'; s: Squad; to: Squad };

const dist = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** Per-unit counts; `catapult` enters in V2 (`simVersion` 5) and `cavalry` enters in V3 (`simVersion` 6). */
const emptyCounts = (cfg: BattleSimConfig): SimUnitCounts =>
  Object.fromEntries(
    (cfg.cavalry ? ALL_SIM_UNITS : cfg.experiment?.siege ? COMBAT_V2_UNITS : SIM_UNITS).map((u) => [u, 0]),
  ) as unknown as SimUnitCounts;

/** Checks a defender's fort pieces against a fort level. Returns the problem, or null when fine. */
export function checkFortPieces(
  level: number,
  pieces: SimSide['fortPieces'] = [],
  cfg: BattleSimConfig = BATTLE_SIM,
): string | null {
  const allowance = cfg.fortPieces[level];
  if (!allowance) return `unknown fort level ${level}`;
  const used: Partial<Record<SimPieceKind, number>> = {};
  for (const p of pieces) {
    used[p.piece] = (used[p.piece] ?? 0) + 1;
    if ((used[p.piece] ?? 0) > (allowance[p.piece] ?? 0))
      return `too many ${p.piece} pieces for fort level ${level}`;
    if (p.piece === 'fence' && p.col !== 0) return 'a fence goes on the front line (col 0)';
  }
  return null;
}

function validateSide(side: SimSide, who: SimSideId, cfg: BattleSimConfig): void {
  const { cols, rows } = cfg.board;
  if (side.squads.length > cfg.maxSquads) throw new RangeError(`${who}: more than ${cfg.maxSquads} squads`);
  const cells = new Set<string>();
  for (const sq of side.squads) {
    const known =
      sq.unit === 'catapult'
        ? cfg.experiment?.siege !== undefined
        : sq.unit === 'cavalry'
          ? cfg.cavalry !== undefined
          : (SIM_UNITS as readonly SimUnit[]).includes(sq.unit);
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
    if (!(p.piece in cfg.pieces)) throw new RangeError(`defender: unknown fort piece ${String(p.piece)}`);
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
  // Only archers stand on a tower; nobody stands on a wall.
  const placed = placementProblem(side.squads, side.fortPieces ?? []);
  if (placed === 'wall') throw new RangeError(`${who}: a squad cannot stand on a wall`);
  if (placed === 'tower') throw new RangeError(`${who}: only archers can stand on a tower`);
}

export function simulateBattle(
  attacker: SimSide,
  defender: SimSide,
  arena: SimArena,
  seed: string | number,
  cfg: BattleSimConfig = BATTLE_SIM,
): { result: SimResult; log: SimLog; diagnostics?: { skippedAttacks: Record<SimSideId, number> } } {
  validateSide(attacker, 'attacker', cfg);
  validateSide(defender, 'defender', cfg);
  if (attacker.squads.length === 0) throw new RangeError('attacker: no squads');
  if (arena.fortLevel !== undefined) {
    const problem = checkFortPieces(arena.fortLevel, defender.fortPieces, cfg);
    if (problem) throw new RangeError(`defender: ${problem}`);
  }

  const COHESION = { ...COHESION_BASE, ...cfg.experiment?.cohesionParams };
  const siege: SimSiegeConfig | undefined = cfg.experiment?.siege;
  const cav = cfg.cavalry;
  const ab = cfg.abilities;
  const syn = cfg.synergies;
  /** Stats of a unit; catapult exists behind `experiment.siege` and cavalry behind `cfg.cavalry`. */
  const statsOf = (u: SimAnyUnit): SimUnitStats =>
    u === 'catapult' ? (siege as SimSiegeConfig).stats : u === 'cavalry' && cav ? cav.stats : cfg.units[u];
  const counterOf = (u: SimAnyUnit): SimUnit | undefined => (u === 'catapult' ? undefined : cfg.counters[u]);
  const isCounter = (attackerUnit: SimAnyUnit, targetUnit: SimAnyUnit | null): boolean => {
    if (targetUnit === null) return false;
    if (cfg.multiCounters) return cfg.multiCounters[attackerUnit]?.includes(targetUnit) ?? false;
    return counterOf(attackerUnit) === targetUnit;
  };
  const isMeleeUnit = (u: SimAnyUnit): boolean =>
    u === 'levy' || u === 'swordsman' || u === 'spearman' || u === 'cavalry';
  const addCharge = (s: Squad, delta: number): void => {
    if (!ab || delta <= 0) return;
    s.charge = Math.min(ab.maxCharge, s.charge + delta);
  };
  const rng: Rng = createRng(seed);
  const { cols, rows, gap } = cfg.board;
  const width = cols * 2 + gap;
  const toX = (side: SimSideId, col: number): number =>
    side === 'attacker' ? cols - 1 - col : cols + gap + col;

  // Terrain.
  const rules = cfg.terrainRules;
  const ford = arena.terrain === 'river' ? fordRow(arena.fordKey, cfg) : undefined;
  // The ford is the one lane of the river without water.
  const rocksX = cfg.experiment?.mountainRocksX;
  const features = cfg.terrain[arena.terrain].filter(
    (f) =>
      !(f.kind === 'water' && f.x === rules.riverX && f.y === ford) &&
      !(f.kind === 'rock' && rocksX !== undefined && !rocksX.includes(f.x)),
  );
  const featureAt = new Map(features.map((f) => [`${f.x},${f.y}`, f.kind]));

  // Squads: attackers first, then defenders; ids are list positions.
  const squads: Squad[] = [];
  const addSide = (side: SimSide, who: SimSideId): void => {
    const mult = who === 'attacker' && side.jointAttack ? cfg.jointAttackMultiplier : 1;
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
        maxHp: hp,
        order: input.order ?? 'auto',
        damageMultiplier: mult,
        hp,
        x,
        y,
        homeX: x,
        homeY: y,
        state: onField ? 'field' : 'reserve',
        fledMen: 0,
        delay: 0,
        suppressedRound: 0,
        charge: 0,
        roundDmgCharge: 0,
        roundFeedCharge: 0,
        bracingThisRound: false,
        movedStepsThisRound: 0,
        movedStepsPrevRound: 0,
      });
    }
  };
  addSide(attacker, 'attacker');
  addSide(defender, 'defender');

  const pieces: Piece[] = (defender.fortPieces ?? []).map((p, id) => ({
    id,
    kind: p.piece,
    x: toX('defender', p.col),
    y: p.row,
    hp: cfg.pieces[p.piece].hp,
  }));
  const pieceAt = (x: number, y: number): Piece | undefined => pieces.find((p) => p.x === x && p.y === y);
  /** A fence or wall still standing (used for blocking movement and sheltering). */
  const standing = (p: Piece | undefined): p is Piece => p !== undefined && p.kind !== 'tower' && p.hp > 0;
  /** A tower still up: always up when tower.hp === 0 (v4), or while hp > 0 (Combat V2). */
  const standingTower = (p: Piece | undefined): p is Piece =>
    p !== undefined && p.kind === 'tower' && (cfg.pieces.tower.hp === 0 || p.hp > 0);
  /**
   * A defender directly behind a standing wall (the cell one step toward the enemy) mans it (GDD §8): it fights
   * across the wall as if from the wall cell, and the wall takes most of the blows aimed at it until it breaks.
   */
  const mannedWall = (s: { side: SimSideId; x: number; y: number }): Piece | undefined => {
    if (s.side !== 'defender') return undefined;
    const p = pieceAt(s.x - 1, s.y);
    return standing(p) && cfg.pieces[p.kind].blocksOwn ? p : undefined;
  };
  /** The column a squad fights from: the wall it mans, else its own cell. */
  const fightX = (s: Squad): number => (mannedWall(s) ? s.x - 1 : s.x);
  /** The standing piece that shelters a squad: the one under it, or the wall it mans. */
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
  const logPieces: SimLogPiece[] = pieces.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, hp: p.hp }));

  const soldiers = (s: Squad): number => Math.ceil(s.hp / statsOf(s.unit).hp);
  const onField = (): Squad[] => squads.filter((s) => s.state === 'field');
  const occupied = (x: number, y: number): boolean =>
    squads.some((s) => s.state === 'field' && s.x === x && s.y === y);
  const passable = (x: number, y: number, who: { side: SimSideId; unit: SimAnyUnit }): boolean => {
    if (x < 0 || x >= width || y < 0 || y >= rows) return false;
    if (featureAt.get(`${x},${y}`) === 'rock') return false;
    if (occupied(x, y)) return false;
    const p = pieceAt(x, y);
    if (standingTower(p) && !squadMayStandOn(who.unit, 'tower')) return false;
    if (
      standing(p) &&
      (who.side === 'attacker' ? cfg.pieces[p.kind].blocksEnemy : cfg.pieces[p.kind].blocksOwn)
    )
      return false;
    return true;
  };
  const treeCells = features.filter((f) => f.kind === 'tree');
  const nearTree = (s: Squad): boolean => treeCells.some((t) => dist(s.x, s.y, t.x, t.y) <= 1);
  const inWater = (s: Squad): boolean => featureAt.get(`${s.x},${s.y}`) === 'water';
  const highGround = (s: Squad): boolean =>
    arena.terrain === 'mountain' &&
    s.unit === 'archer' &&
    s.side === 'defender' &&
    s.x - (cols + gap) >= rules.highGroundFromCol;
  const rangeOf = (s: Squad): number => {
    let r = statsOf(s.unit).range;
    if (s.unit === 'archer' && standingTower(pieceAt(s.x, s.y)) && s.side === 'defender')
      r += cfg.tower.rangeBonus;
    if (s.unit === 'archer' && nearTree(s)) r += rules.treeArcherRange;
    return r;
  };
  const pickOne = <T>(items: T[]): T | undefined => (items.length <= 1 ? items[0] : rng.pick(items));
  const reservedDamage = new Map<number, number>();
  const skippedAttacks = { attacker: 0, defender: 0 };
  let currentRound = 0;

  /** Closest enemies in reach, narrowed by order focus and archer priority; the seed breaks ties. */
  const chooseTarget = (s: Squad): Squad | undefined => {
    const reach = rangeOf(s);
    const minRange = s.unit === 'catapult' ? (siege?.minRange ?? 0) : 0;
    let options = onField().filter((e) => {
      if (e.side === s.side) return false;
      const d = dist(fightX(s), s.y, fightX(e), e.y);
      return d <= reach && d >= minRange;
    });
    if (options.length === 0) return undefined;
    const prefer = (units: readonly SimAnyUnit[]): void => {
      const picked = options.filter((e) => units.includes(e.unit));
      if (picked.length > 0) options = picked;
    };
    if (typeof s.order === 'object') prefer([s.order.focus]);
    else if (s.unit === 'archer') {
      if (siege) {
        // Siege experiment: healers first, then catapults (ordered, unlike the plain list).
        for (const u of [...cfg.archerPriority, 'catapult' as const]) {
          const picked = options.filter((e) => e.unit === u);
          if (picked.length > 0) {
            options = picked;
            break;
          }
        }
      } else prefer(cfg.archerPriority);
    } else if (s.unit === 'catapult') {
      // Prefers the archer on a tower, else a squad sheltered by a standing wall or fence (its blow breaks the piece).
      const onTower = options.filter((e) => e.unit === 'archer' && standingTower(pieceAt(e.x, e.y)));
      const sheltered = options.filter((e) => standing(shelterOf(e)));
      if (onTower.length > 0) options = onTower;
      else if (sheltered.length > 0) options = sheltered;
    }
    if (cfg.experiment?.counterSeeking && options.length > 1) {
      // Opt-in: among enemies already in reach, prefer the one this unit counters. Precedence is explicit:
      // order focus, then archer priority (both above), then counter-seeking, then reserve/closest below.
      prefer(SIM_UNITS.filter((u) => counterOf(s.unit) === u));
    }
    if (cfg.experiment?.reserveTargets) {
      // Keep explicit target priorities. Only avoid a forecast overkill when another preferred target exists.
      const unclaimed = options.filter((e) => (reservedDamage.get(e.id) ?? 0) < e.hp);
      if (unclaimed.length) options = unclaimed;
    }
    const best = Math.min(...options.map((e) => dist(fightX(s), s.y, fightX(e), e.y)));
    return pickOne(options.filter((e) => dist(fightX(s), s.y, fightX(e), e.y) === best));
  };

  /** One step towards `goal` (squared distance breaks Chebyshev ties, then the seed). False if no step helps. */
  const stepTowards = (
    s: Squad,
    gx: number,
    gy: number,
    events: SimEvent[],
    foes?: readonly Squad[],
  ): boolean => {
    // Siege experiment: the catapult is slow and moves only on every `moveEvery`-th round.
    if (s.unit === 'catapult' && siege && currentRound % siege.moveEvery !== 0) return true;
    if (s.delay > 0) {
      s.delay--;
      return true; // wading: spends the action
    }
    const now = dist(s.x, s.y, gx, gy);
    // Wet cells lose ties: squads slide into the ford when it costs no extra distance.
    const score = (x: number, y: number): number =>
      dist(x, y, gx, gy) * 1000 +
      (x - gx) ** 2 +
      (y - gy) ** 2 +
      (featureAt.get(`${x},${y}`) === 'water' ? 100 : 0);
    let best: { x: number; y: number }[] = [];
    let bestScore = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const x = s.x + dx;
        const y = s.y + dy;
        if ((dx === 0 && dy === 0) || !passable(x, y, s) || dist(x, y, gx, gy) >= now) continue;
        const sc = score(x, y);
        if (sc < bestScore) {
          bestScore = sc;
          best = [{ x, y }];
        } else if (sc === bestScore) best.push({ x, y });
      }
    }
    // Candidate: weighted search to any reachable firing cell, not just the nearest enemy.
    // The queue is tiny (the board has 40 cells); terrain costs use the existing wade delay.
    if (cfg.experiment?.reachableTarget && foes?.length) {
      const queue = [{ x: s.x, y: s.y, cost: 0, first: null as { x: number; y: number } | null }];
      const costs = new Map([[`${s.x},${s.y}`, 0]]);
      best = [];
      while (queue.length) {
        queue.sort((a, b) => a.cost - b.cost || a.y - b.y || (s.side === 'attacker' ? b.x - a.x : a.x - b.x));
        const cell = queue.shift();
        if (!cell || cell.cost !== costs.get(`${cell.x},${cell.y}`)) continue;
        if (
          cell.first &&
          foes.some((e) => dist(cell.x, cell.y, e.x, e.y) <= rangeOf({ ...s, x: cell.x, y: cell.y }))
        ) {
          best = [cell.first];
          break;
        }
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) {
            const x = cell.x + dx,
              y = cell.y + dy;
            if (!passable(x, y, s)) continue;
            const key = `${x},${y}`;
            const cost = cell.cost + 1 + (featureAt.get(key) === 'water' ? cfg.waterDelay : 0);
            if (cost >= (costs.get(key) ?? Infinity)) continue;
            costs.set(key, cost);
            queue.push({ x, y, cost, first: cell.first ?? { x, y } });
          }
      }
    }
    // Candidate: allow a deterministic lateral detour when greedy movement stalls.
    if (best.length === 0 && cfg.experiment?.detour) {
      const seen = new Set([`${s.x},${s.y}`]);
      const queue = [{ x: s.x, y: s.y, first: null as { x: number; y: number } | null }];
      for (let i = 0; i < queue.length; i++) {
        const cell = queue[i];
        if (!cell) break;
        if (cell.first && dist(cell.x, cell.y, gx, gy) < now) {
          best = [cell.first];
          break;
        }
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const x = cell.x + dx;
            const y = cell.y + dy;
            const key = `${x},${y}`;
            if (seen.has(key) || !passable(x, y, s)) continue;
            seen.add(key);
            queue.push({ x, y, first: cell.first ?? { x, y } });
          }
        }
      }
    }
    const to = pickOne(best);
    if (!to) return false;
    const wasWet = inWater(s);
    s.x = to.x;
    s.y = to.y;
    events.push({ t: 'move', s: s.id, x: to.x, y: to.y });
    if (ab) addCharge(s, ab.chargePerAction.move);
    if (cav) s.movedStepsThisRound += 1;
    if (inWater(s)) {
      s.delay = cfg.waterDelay;
      events.push({ t: 'wade', s: s.id, x: to.x, y: to.y, delay: cfg.waterDelay });
    } else {
      if (wasWet) events.push({ t: 'dry', s: s.id });
      if (ford !== undefined && to.x === rules.riverX && to.y === ford)
        events.push({ t: 'ford', s: s.id, x: to.x, y: to.y });
    }
    return true;
  };

  const nearest = (s: Squad, among: Squad[]): Squad | undefined => {
    if (among.length === 0) return undefined;
    const best = Math.min(...among.map((e) => dist(s.x, s.y, e.x, e.y)));
    return pickOne(among.filter((e) => dist(s.x, s.y, e.x, e.y) === best));
  };

  const holds = (s: Squad): boolean => {
    if (s.order === 'hold') return true;
    if (s.order !== 'auto' || s.side !== 'defender') return false;
    const under = pieceAt(s.x, s.y);
    return standing(under) || standingTower(under) || mannedWall(s) !== undefined;
  };

  /** A strike on an enemy in reach, or a heal on a wounded neighbour. */
  const strikeOrHeal = (s: Squad): Action | undefined => {
    if (s.unit === 'healer') {
      const reach = cfg.units.healer.range;
      const hurt = onField().filter(
        (a) => a.side === s.side && a !== s && a.hp < a.maxHp && dist(s.x, s.y, a.x, a.y) <= reach,
      );
      if (hurt.length === 0) return undefined;
      const most = Math.max(...hurt.map((a) => a.maxHp - a.hp));
      const to = pickOne(hurt.filter((a) => a.maxHp - a.hp === most));
      return to && { kind: 'heal', s, to };
    }
    const target = chooseTarget(s);
    return target && { kind: 'hit', s, to: target };
  };

  /** Nothing in reach: step towards the enemy (a healer: towards its friends), or strike the wall in the way. */
  const moveOrBreak = (s: Squad, events: SimEvent[]): Action | undefined => {
    if (holds(s)) return undefined;
    if (s.unit === 'healer') {
      const friend = nearest(
        s,
        onField().filter((a) => a.side === s.side && a.unit !== 'healer'),
      );
      if (friend && dist(s.x, s.y, friend.x, friend.y) > cfg.units.healer.range) {
        stepTowards(s, friend.x, friend.y, events);
      }
      return undefined;
    }
    const hasTargetInReach = (sq: Squad): boolean => {
      const reach = rangeOf(sq);
      const minReach = sq.unit === 'catapult' ? (siege?.minRange ?? 0) : 0;
      return onField().some((e) => {
        if (e.side === sq.side) return false;
        const d = dist(fightX(sq), sq.y, fightX(e), e.y);
        return d <= reach && d >= minReach;
      });
    };
    const foes = onField().filter((e) => e.side !== s.side);
    const foe = nearest(s, foes);
    if (!foe) return undefined;
    if (s.unit === 'cavalry' && cav) {
      const stepsBefore = s.movedStepsThisRound;
      if (stepTowards(s, foe.x, foe.y, events, foes)) {
        if (
          s.movedStepsThisRound > stepsBefore &&
          !inWater(s) &&
          s.movedStepsThisRound < cav.moveSteps &&
          !hasTargetInReach(s)
        ) {
          const foe2 = nearest(s, foes);
          if (foe2) stepTowards(s, foe2.x, foe2.y, events, foes);
        }
        return undefined;
      }
    } else if (stepTowards(s, foe.x, foe.y, events, foes)) return undefined;
    // Blocked: strike the closest enemy fence or wall in reach.
    if (s.side !== 'attacker') return undefined;
    const reach = rangeOf(s);
    const minReach = s.unit === 'catapult' ? (siege?.minRange ?? 0) : 0;
    const walls = pieces.filter(
      (p) => standing(p) && dist(s.x, s.y, p.x, p.y) <= reach && dist(s.x, s.y, p.x, p.y) >= minReach,
    );
    if (walls.length === 0) return undefined;
    const closest = Math.min(...walls.map((p) => dist(s.x, s.y, p.x, p.y)));
    const piece = pickOne(walls.filter((p) => dist(s.x, s.y, p.x, p.y) === closest));
    return piece && { kind: 'wall', s, piece };
  };

  /** M1 effective strength: square-root of the men left, capped by what fits on the front. */
  const effective = (s: Squad, men: number): number =>
    Math.min(
      s.unit === 'archer' || s.unit === 'healer'
        ? EFFECTIVE_STRENGTH.frontCap.ranged
        : EFFECTIVE_STRENGTH.frontCap.melee,
      s.size * (men / s.size) ** EFFECTIVE_STRENGTH.gamma,
    );

  /** Raw strike strength before cover: soldiers × attack × counter × tower × joint attack × luck. */
  const strike = (
    s: Squad,
    men: number,
    target: SimAnyUnit | null,
    flank = false,
  ): { dmg: number; crit: boolean; counter: boolean } => {
    const stats = statsOf(s.unit);
    const counter = isCounter(s.unit, target);
    const tower = s.unit === 'archer' && s.side === 'defender' && standingTower(pieceAt(s.x, s.y));
    const roll = cfg.luck.rollMin + (cfg.luck.rollMax - cfg.luck.rollMin) * rng.next();
    const crit = rng.chance(cfg.luck.critChance);
    const dmg =
      (inWater(s) ? rules.waterDamage : 1) *
      (highGround(s) ? rules.highGroundDamage : 1) *
      (cfg.experiment?.effectiveStrength
        ? effective(s, men) * (s.suppressedRound === currentRound ? EFFECTIVE_STRENGTH.suppression : 1)
        : Math.max(men, s.size * (cfg.experiment?.attackFloor ?? 0)) *
          (ab && s.suppressedRound === currentRound ? ab.volley.suppressionMultiplier : 1)) *
      (flank ? COHESION.flankMultiplier : 1) *
      stats.attack *
      (counter ? cfg.counterMultiplier : 1) *
      (tower ? cfg.tower.damageMultiplier : 1) *
      s.damageMultiplier *
      roll *
      (crit ? cfg.luck.critMultiplier : 1);
    return { dmg, crit, counter };
  };

  /** Arrow cover for a target: trees on its cell, a friendly wall between it and the archer in its row. */
  const arrowCover = (from: Squad, to: Squad): number => {
    let cover = featureAt.get(`${to.x},${to.y}`) === 'tree' ? cfg.treeArrowCover : 1;
    if (cover === 1 && to.unit === 'archer' && nearTree(to)) cover = rules.treeArcherCover;
    if (to.side === 'defender') {
      const lo = Math.min(from.x, to.x);
      const hi = Math.max(from.x, to.x);
      const manned = mannedWall(to);
      for (const p of pieces) {
        if (standing(p) && p.y === to.y && p.x > lo && p.x < hi && p !== manned)
          cover *= cfg.pieces[p.kind].arrowCoverBehind;
      }
    }
    return cover;
  };

  /** Trees (not a wall) are what shield this target from arrows. */
  const treeCoverAt = (to: Squad): boolean =>
    featureAt.get(`${to.x},${to.y}`) === 'tree' || (to.unit === 'archer' && nearTree(to));

  const sideAlive = (side: SimSideId): boolean =>
    squads.some((s) => s.side === side && (s.state === 'field' || s.state === 'reserve'));
  const vacancies: Record<SimSideId, { x: number; y: number; ready?: number }[]> = {
    attacker: [],
    defender: [],
  };
  // A side that placed nobody on the board sends its reserves to the middle of its front line.
  for (const side of ['attacker', 'defender'] as const) {
    const mine = squads.filter((s) => s.side === side);
    if (mine.length > 0 && mine.every((s) => s.state === 'reserve')) {
      vacancies[side] = mine.map(() => ({ x: toX(side, 0), y: Math.floor(rows / 2) }));
    }
  }

  const rounds: SimEvent[][] = [];
  let winner: SimSideId = 'defender';
  let reason: SimResult['reason'] = 'timeout';

  if (!sideAlive('defender')) {
    winner = 'attacker';
    reason = 'undefended';
  } else {
    const cohesionOn = cfg.experiment?.cohesion === true;
    const coh: Record<SimSideId, number> = {
      attacker: COHESION.start,
      defender: COHESION.start + COHESION.wallStart * pieces.filter((p) => p.kind === 'wall').length,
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
    const backX = { attacker: toX('attacker', cols - 1), defender: toX('defender', cols - 1) };

    let phalanxSquads = new Set<number>();
    let guardedSquads = new Set<number>();
    let sanctuarySquads = new Set<number>();

    for (let round = 1; round <= cfg.maxRounds; round++) {
      currentRound = round;
      const events: SimEvent[] = [];
      const castUsed = new Set<number>();
      if (ab || cav) {
        for (const s of squads) {
          s.roundDmgCharge = 0;
          s.roundFeedCharge = 0;
          s.bracingThisRound = false;
          s.movedStepsThisRound = 0;
        }
      }

      // 1. Reserves fill the cells of the fallen.
      for (const side of ['attacker', 'defender'] as const) {
        const queue = vacancies[side];
        vacancies[side] = [];
        for (const [index, cell] of queue.entries()) {
          const reserve = squads.find((s) => s.side === side && s.state === 'reserve');
          if (!reserve) break;
          if ((cell.ready ?? 0) > round) {
            vacancies[side].push(cell);
            continue;
          }
          const spot = freeCellNear(reserve, cell.x, cell.y);
          if (!spot) {
            // Preserve unfilled vacancies for another round in the isolated candidate.
            if (cfg.experiment?.retryReserve) vacancies[side].push(...queue.slice(index));
            break;
          }
          reserve.state = 'field';
          reserve.x = reserve.homeX = spot.x;
          reserve.y = reserve.homeY = spot.y;
          events.push({ t: 'enter', s: reserve.id, x: spot.x, y: spot.y });
        }
      }

      // 1b. Combat V3 spatial synergies & spearman brace check.
      if (syn) {
        phalanxSquads = new Set<number>();
        guardedSquads = new Set<number>();
        sanctuarySquads = new Set<number>();
        const active = onField();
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
              (q) =>
                q.side === s.side && q.unit !== 'healer' && Math.abs(q.x - s.x) + Math.abs(q.y - s.y) === 1,
            );
            if (adj.length >= syn.healerSanctuary.minAllies) {
              for (const q of adj) sanctuarySquads.add(q.id);
            }
          }
        }
        for (const side of ['attacker', 'defender'] as const) {
          const pairs: readonly [SimSynergyId, Set<number>][] = [
            ['phalanx', phalanxSquads],
            ['guardedBackline', guardedSquads],
            ['healerSanctuary', sanctuarySquads],
          ];
          for (const [synergy, set] of pairs) {
            const ids = active.filter((q) => q.side === side && set.has(q.id)).map((q) => q.id);
            if (ids.length > 0) events.push({ t: 'synergy', side, synergy, squads: ids });
          }
        }
      }
      if (ab) {
        const active = onField();
        const hasAtt = active.some((e) => e.side === 'attacker');
        const hasDef = active.some((e) => e.side === 'defender');
        if (hasAtt && hasDef) {
          for (const s of active) {
            if (s.unit === 'spearman' && s.charge >= ab.maxCharge) {
              s.charge = 0;
              s.bracingThisRound = true;
              castUsed.add(s.id);
              events.push({ t: 'cast', s: s.id, ability: 'brace', targets: [s.id] });
            }
          }
        }
      }

      // 2. Every squad acts once. Whoever has something in reach at the start of the round strikes (or heals);
      //    the rest then move in turns, the seed picks which side goes first each round.
      const men = new Map(squads.map((s) => [s.id, soldiers(s)]));
      const actions: Action[] = [];
      const movers: Squad[] = [];
      reservedDamage.clear();
      const order = turnOrder(rng.chance(0.5) ? 'attacker' : 'defender');
      for (const s of order) {
        const a = strikeOrHeal(s);
        if (a) {
          actions.push(a);
          if (cfg.experiment?.reserveTargets && a.kind === 'hit') {
            const under = shelterOf(a.to);
            const shield = a.to.side === 'defender' && standing(under) ? cfg.pieces[under.kind].bleed : 1;
            const predicted =
              soldiers(s) *
              statsOf(s.unit).attack *
              s.damageMultiplier *
              (counterOf(s.unit) === a.to.unit ? cfg.counterMultiplier : 1) *
              (s.unit === 'archer' ? arrowCover(s, a.to) : 1) *
              (s.unit === 'archer' && s.side === 'defender' && standingTower(pieceAt(s.x, s.y))
                ? cfg.tower.damageMultiplier
                : 1) *
              (inWater(s) ? rules.waterDamage : 1) *
              (highGround(s) ? rules.highGroundDamage : 1) *
              shield;
            reservedDamage.set(a.to.id, (reservedDamage.get(a.to.id) ?? 0) + predicted);
          }
        } else movers.push(s);
      }
      for (const s of movers) {
        const a = moveOrBreak(s, events);
        if (a) actions.push(a);
      }

      // 3. Strikes and heals land together.
      const suppressedNow = new Set<Squad>();
      const awardHitCharge = (target: Squad, landed: number): void => {
        if (!ab || landed <= 0) return;
        if (target.hp > 0) {
          const canonicalMaxHp = ab.canonicalSquadSize * statsOf(target.unit).hp;
          const rawGain = Math.round((landed / canonicalMaxHp) * ab.damageChargeScale);
          const room = Math.max(0, ab.damageChargeCapPerRound - target.roundDmgCharge);
          const gain = Math.min(room, rawGain);
          if (gain > 0) {
            target.roundDmgCharge += gain;
            addCharge(target, gain);
          }
        }
        for (const h of onField()) {
          if (h.side !== target.side || h.unit !== 'healer' || h.hp <= 0) continue;
          if (dist(h.x, h.y, target.x, target.y) > 1) continue;
          const room = Math.max(0, ab.healerFeedCapPerRound - h.roundFeedCharge);
          const gain = Math.min(room, ab.chargePerAction.adjacentAllyHit);
          if (gain > 0) {
            h.roundFeedCharge += gain;
            addCharge(h, gain);
          }
        }
      };
      const applySquadStrike = (
        attacker: Squad,
        m: number,
        target: Squad,
        dmgBase: number,
        crit: boolean,
        counter: boolean,
        opts?: {
          chargeHit?: boolean;
          squadDmgFactor?: number;
          skipPieceDmg?: boolean;
          canReflect?: boolean;
          splashMenCap?: number;
        },
      ): void => {
        const guardedMult = syn && guardedSquads.has(attacker.id) ? syn.guardedBackline.damageMultiplier : 1;
        const dmg = dmgBase * guardedMult;
        const cover = attacker.unit === 'archer' ? arrowCover(attacker, target) : 1;
        const treeCovered = attacker.unit === 'archer' && treeCoverAt(target);
        const rawFull = dmg * cover;
        const towerUnder = target.side === 'defender' ? pieceAt(target.x, target.y) : undefined;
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
          opts?.splashMenCap !== undefined ? Math.min(m, opts.splashMenCap) / Math.max(1, m) : 1;
        const raw = rawFull * siegeSquadFactor * menScale * (opts?.squadDmgFactor ?? 1);
        const under = shelterOf(target);
        const shieldPiece = standing(under) ? under : breakableTower;
        const before = soldiers(target);
        let piecePart: { piece: number; pieceDmg: number; broken?: true } | undefined;
        let toSquad = raw;
        if (target.side === 'defender' && shieldPiece) {
          const pStats = cfg.pieces[shieldPiece.kind];
          if (!opts?.skipPieceDmg) {
            const pieceHit = Math.max(1, Math.round(rawFull * menScale * statsOf(attacker.unit).siege));
            const pBefore = shieldPiece.hp;
            shieldPiece.hp = Math.max(0, pBefore - pieceHit);
            piecePart = {
              piece: shieldPiece.id,
              pieceDmg: pBefore - shieldPiece.hp,
              ...(shieldPiece.hp === 0 && { broken: true as const }),
            };
          }
          toSquad = raw * pStats.bleed;
        }
        if (syn && phalanxSquads.has(target.id)) toSquad *= syn.phalanx.incomingMultiplier;
        if (ab && target.bracingThisRound) toSquad *= ab.brace.incomingMultiplier;
        const landed = Math.min(target.hp, Math.max(1, Math.round(toSquad)));
        target.hp -= landed;
        if (cfg.experiment?.effectiveStrength && attacker.unit === 'archer') suppressedNow.add(target);
        events.push({
          t: 'hit',
          s: attacker.id,
          to: target.id,
          dmg: landed,
          kill: before - soldiers(target),
          ...(crit && { crit: true as const }),
          ...(counter && { counter: true as const }),
          ...(opts?.chargeHit && { charge: true as const }),
          ...(treeCovered && { cover: true as const }),
          ...(highGround(attacker) && attacker.unit === 'archer' && { high: true as const }),
          ...(inWater(attacker) && { wet: true as const }),
          ...piecePart,
        });
        awardHitCharge(target, landed);
        if (
          ab &&
          target.bracingThisRound &&
          opts?.canReflect !== false &&
          isMeleeUnit(attacker.unit) &&
          attacker.hp > 0
        ) {
          const maxReflect = Math.round(
            ab.brace.reflectCapMen *
              statsOf(target.unit).attack *
              (isCounter(target.unit, attacker.unit) ? cfg.counterMultiplier : 1),
          );
          const refDmg = Math.min(attacker.hp, maxReflect, Math.round(landed * ab.brace.reflectShare));
          if (refDmg > 0) {
            const attBefore = soldiers(attacker);
            attacker.hp -= refDmg;
            events.push({
              t: 'hit',
              s: target.id,
              to: attacker.id,
              dmg: refDmg,
              kill: attBefore - soldiers(attacker),
            });
            awardHitCharge(attacker, refDmg);
          }
        }
      };

      for (const a of actions) {
        const m = men.get(a.s.id) ?? 0;
        if (a.kind === 'heal') continue;
        if (a.kind === 'wall') {
          const { dmg, crit } = strike(a.s, m, null);
          const guardedMult = syn && guardedSquads.has(a.s.id) ? syn.guardedBackline.damageMultiplier : 1;
          const landed = Math.max(1, Math.round(dmg * guardedMult * statsOf(a.s.unit).siege));
          const before = a.piece.hp;
          a.piece.hp = Math.max(0, before - landed);
          events.push({
            t: 'wall',
            s: a.s.id,
            piece: a.piece.id,
            dmg: before - a.piece.hp,
            ...(crit && { crit: true as const }),
            ...(before > 0 && a.piece.hp === 0 && { broken: true as const }),
          });
          if (ab && !castUsed.has(a.s.id)) addCharge(a.s, ab.chargePerAction.wall);
          continue;
        }
        if (a.to.hp <= 0) {
          if (cfg.experiment) skippedAttacks[a.s.side]++;
          continue; // already fell this round
        }
        let flank = false;
        if (cfg.experiment?.cohesion && a.s.y !== a.to.y) {
          // M2: from another lane, against a squad behind its side's front edge.
          const progress = (q: Squad): number => (q.side === 'attacker' ? q.x : -q.x);
          flank = onField().some((q) => q.side === a.to.side && progress(q) > progress(a.to));
        }
        const { dmg, crit, counter } = strike(a.s, m, a.to.unit, flank);
        let chargeHit = false;
        let strikeDmg = dmg;
        if (
          cav &&
          a.s.unit === 'cavalry' &&
          Math.max(a.s.movedStepsThisRound, a.s.movedStepsPrevRound) >= cav.chargeMinSteps
        ) {
          chargeHit = true;
          strikeDmg *= cav.chargeMultiplier;
          a.s.movedStepsPrevRound = 0;
          a.s.movedStepsThisRound = 0;
        }

        if (ab && a.s.unit === 'swordsman' && a.s.charge >= ab.maxCharge) {
          a.s.charge = 0;
          castUsed.add(a.s.id);
          const primaryFactor =
            1 + (ab.cleave.primaryMultiplier - 1) * (Math.min(m, ab.canonicalSquadSize) / Math.max(1, m));
          applySquadStrike(a.s, m, a.to, strikeDmg, crit, counter, {
            squadDmgFactor: primaryFactor,
          });
          const adjFoes = onField().filter(
            (e) =>
              e.side !== a.s.side &&
              e.hp > 0 &&
              e !== a.to &&
              dist(a.to.x, a.to.y, e.x, e.y) <= ab.cleave.splashRange,
          );
          const splash = pickOne(adjFoes);
          if (splash) {
            let splashFlank = false;
            if (cfg.experiment?.cohesion && a.s.y !== splash.y) {
              const progress = (q: Squad): number => (q.side === 'attacker' ? q.x : -q.x);
              splashFlank = onField().some((q) => q.side === splash.side && progress(q) > progress(splash));
            }
            const splashStrike = strike(a.s, m, splash.unit, splashFlank);
            applySquadStrike(a.s, m, splash, splashStrike.dmg, splashStrike.crit, splashStrike.counter, {
              squadDmgFactor: ab.cleave.splashMultiplier,
              splashMenCap: ab.cleave.splashCapMen,
              skipPieceDmg: true,
              canReflect: false,
            });
          }
          events.push({
            t: 'cast',
            s: a.s.id,
            ability: 'cleave',
            targets: splash ? [a.to.id, splash.id] : [a.to.id],
          });
        } else if (ab && a.s.unit === 'archer' && a.s.charge >= ab.maxCharge) {
          a.s.charge = 0;
          castUsed.add(a.s.id);
          applySquadStrike(a.s, m, a.to, strikeDmg, crit, counter, {
            squadDmgFactor: ab.volley.primaryMultiplier,
            canReflect: false,
          });
          a.to.suppressedRound = round + 1;
          const nearPrimary = onField().filter(
            (e) =>
              e.side !== a.s.side &&
              e.hp > 0 &&
              e !== a.to &&
              dist(a.to.x, a.to.y, e.x, e.y) <= ab.volley.secondaryRange,
          );
          const inReachFoes =
            nearPrimary.length > 0
              ? nearPrimary
              : onField().filter(
                  (e) =>
                    e.side !== a.s.side &&
                    e.hp > 0 &&
                    e !== a.to &&
                    dist(fightX(a.s), a.s.y, fightX(e), e.y) <= rangeOf(a.s),
                );
          const sec = pickOne(inReachFoes);
          if (sec) {
            let secFlank = false;
            if (cfg.experiment?.cohesion && a.s.y !== sec.y) {
              const progress = (q: Squad): number => (q.side === 'attacker' ? q.x : -q.x);
              secFlank = onField().some((q) => q.side === sec.side && progress(q) > progress(sec));
            }
            const secStrike = strike(a.s, m, sec.unit, secFlank);
            applySquadStrike(a.s, m, sec, secStrike.dmg, secStrike.crit, secStrike.counter, {
              squadDmgFactor: ab.volley.secondaryMultiplier,
              canReflect: false,
            });
            sec.suppressedRound = round + 1;
          }
          events.push({
            t: 'cast',
            s: a.s.id,
            ability: 'volley',
            targets: sec ? [a.to.id, sec.id] : [a.to.id],
          });
        } else {
          applySquadStrike(a.s, m, a.to, strikeDmg, crit, counter, { chargeHit });
          if (ab && !castUsed.has(a.s.id)) addCharge(a.s, ab.chargePerAction.attack);
        }
      }
      for (const s of suppressedNow) s.suppressedRound = round + 1;
      for (const a of actions) {
        if (a.kind !== 'heal') continue;
        if (ab && a.s.unit === 'healer' && a.s.charge >= ab.maxCharge && a.s.hp > 0) {
          const wounded = onField().filter(
            (t) =>
              t.side === a.s.side &&
              t !== a.s &&
              t.hp > 0 &&
              t.hp < t.maxHp &&
              dist(a.s.x, a.s.y, t.x, t.y) <= ab.massMend.radius,
          );
          if (wounded.length > 0) {
            a.s.charge = 0;
            castUsed.add(a.s.id);
            const healedIds: number[] = [];
            for (const t of wounded) {
              const sancMult =
                syn && sanctuarySquads.has(t.id) ? syn.healerSanctuary.healReceivedMultiplier : 1;
              const amount = Math.min(
                t.maxHp - t.hp,
                Math.round(
                  (men.get(a.s.id) ?? 0) * cfg.units.healer.heal * ab.massMend.healMultiplier * sancMult,
                ),
              );
              if (amount <= 0) continue;
              const before = soldiers(t);
              t.hp += amount;
              healedIds.push(t.id);
              events.push({ t: 'heal', s: a.s.id, to: t.id, hp: amount, back: soldiers(t) - before });
            }
            if (healedIds.length > 0) {
              let cohesionGain = 0;
              if (cohesionOn) {
                const beforeCoh = coh[a.s.side];
                coh[a.s.side] = Math.min(ab.massMend.maxCohesion, coh[a.s.side] + ab.massMend.cohesionGain);
                cohesionGain = Math.round((coh[a.s.side] - beforeCoh) * 10) / 10;
              }
              events.push({
                t: 'cast',
                s: a.s.id,
                ability: 'massMend',
                targets: healedIds,
                ...(cohesionGain > 0 && { cohesionGain }),
              });
            }
            continue;
          }
        }
        if (a.to.hp <= 0) continue;
        const sancMult = syn && sanctuarySquads.has(a.to.id) ? syn.healerSanctuary.healReceivedMultiplier : 1;
        const amount = Math.min(
          a.to.maxHp - a.to.hp,
          Math.round((men.get(a.s.id) ?? 0) * cfg.units.healer.heal * sancMult),
        );
        if (amount <= 0) continue;
        const before = soldiers(a.to);
        a.to.hp += amount;
        events.push({ t: 'heal', s: a.s.id, to: a.to.id, hp: amount, back: soldiers(a.to) - before });
        if (ab && !castUsed.has(a.s.id)) addCharge(a.s, ab.chargePerAction.heal);
      }

      // 4. Deaths, then routs.
      for (const s of onField()) {
        if (s.hp > 0) continue;
        s.hp = 0;
        s.state = 'dead';
        vacancies[s.side].push({
          x: s.homeX,
          y: s.homeY,
          ready: round + 1 + (cfg.experiment?.reserveDelay ?? 0),
        });
        events.push({ t: 'die', s: s.id });
      }
      for (const s of onField()) {
        if (soldiers(s) >= s.size * cfg.luck.routBelow) continue;
        // A defender directly behind a standing wall (one cell toward the enemy holds it) holds firm.
        const front = pieceAt(s.x - 1, s.y);
        if (s.side === 'defender' && standing(front) && cfg.pieces[front.kind].noRout) continue;
        const routChance =
          syn && sanctuarySquads.has(s.id)
            ? cfg.luck.routChance * syn.healerSanctuary.routMultiplier
            : cfg.luck.routChance;
        if (!rng.chance(routChance)) continue;
        s.state = 'fled';
        s.fledMen = soldiers(s);
        vacancies[s.side].push({
          x: s.homeX,
          y: s.homeY,
          ready: round + 1 + (cfg.experiment?.reserveDelay ?? 0),
        });
        events.push({ t: 'rout', s: s.id, men: s.fledMen });
      }

      if (cohesionOn) {
        for (const side of ['attacker', 'defender'] as const) {
          const now = lostMen(side);
          const denom = cfg.experiment?.sharedDenominator
            ? (startMen.attacker + startMen.defender) / 2
            : startMen[side];
          const dPct = (Math.max(0, now - prevLost[side]) / denom) * 100;
          const cumPct = (prevLost[side] / startMen[side]) * 100;
          coh[side] -= COHESION.casualtyK * dPct * (1 + (COHESION.casualtyConvex * cumPct) / 100);
          prevLost[side] = now;
        }
        for (const e of events) if (e.t === 'rout') coh[squads[e.s]?.side ?? 'attacker'] -= COHESION.routLoss;
        for (const s of onField()) {
          if (breached.has(s.id)) continue;
          const foe: SimSideId = s.side === 'attacker' ? 'defender' : 'attacker';
          if (s.side === 'attacker' ? s.x >= backX[foe] : s.x <= backX[foe]) {
            breached.add(s.id);
            coh[foe] -= COHESION.backColumnLoss;
          }
        }
        for (const p of pieces)
          if (p.kind === 'wall' && p.hp === 0 && !wallsCounted.has(p.id)) {
            wallsCounted.add(p.id);
            coh.defender -= COHESION.wallBrokenLoss;
          }
        for (const side of ['attacker', 'defender'] as const)
          events.push({ t: 'cohesion', side, v: Math.round(coh[side] * 10) / 10 });
      }
      if (ab && cfg.simVersion === 6) {
        for (const s of onField()) events.push({ t: 'charge', s: s.id, v: s.charge });
      }
      if (cav) {
        for (const s of squads) s.movedStepsPrevRound = s.movedStepsThisRound;
      }

      rounds.push(events);

      // 5. Wiped out?
      const aAlive = sideAlive('attacker');
      const dAlive = sideAlive('defender');
      if (!aAlive || !dAlive) {
        winner = dAlive || !aAlive ? 'defender' : 'attacker';
        reason = 'wiped';
        break;
      }
      if (cohesionOn && (coh.attacker <= 0 || coh.defender <= 0)) {
        const broken: SimSideId = coh.defender < coh.attacker ? 'defender' : 'attacker';
        events.push({ t: 'break', side: broken });
        for (const s of squads) {
          if (s.side !== broken || (s.state !== 'field' && s.state !== 'reserve')) continue;
          const n = soldiers(s);
          s.fledMen = n - Math.round(n * COHESION.pursuit);
          s.state = 'fled';
        }
        winner = broken === 'attacker' ? 'defender' : 'attacker';
        reason = 'broken';
        break;
      }
    }
  }

  function turnOrder(first: SimSideId): Squad[] {
    const a = onField().filter((s) => s.side === first);
    const b = onField().filter((s) => s.side !== first);
    const out: Squad[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const sa = a[i];
      const sb = b[i];
      if (sa) out.push(sa);
      if (sb) out.push(sb);
    }
    return out;
  }

  /** The cell itself if free, else the nearest free cell on that side's own half (row-major from the front). */
  function freeCellNear(
    who: { side: SimSideId; unit: SimAnyUnit },
    x: number,
    y: number,
  ): { x: number; y: number } | undefined {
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
  }

  const summarize = (side: SimSideId): SimSideSummary => {
    const start = emptyCounts(cfg);
    const remaining = emptyCounts(cfg);
    const fled = emptyCounts(cfg);
    const lost = emptyCounts(cfg);
    for (const s of squads) {
      if (s.side !== side) continue;
      const left = s.state === 'field' || s.state === 'reserve' ? soldiers(s) : 0;
      const add = (c: SimUnitCounts, n: number): void => {
        c[s.unit] = (c[s.unit] ?? 0) + n;
      };
      add(start, s.size);
      add(remaining, left);
      add(fled, s.fledMen);
      add(lost, s.size - left - s.fledMen);
    }
    return { start, remaining, fled, lost };
  };

  const result: SimResult = {
    winner,
    reason,
    rounds: rounds.length,
    attacker: summarize('attacker'),
    defender: summarize('defender'),
    brokenPieces: pieces.filter((p) => cfg.pieces[p.kind].hp > 0 && p.hp === 0).map((p) => p.id),
  };

  const log: SimLog = {
    sim_version: cfg.simVersion,
    board: { cols, rows, gap },
    terrain: arena.terrain,
    ...(ford !== undefined && { ford }),
    features: features.map((f) => ({ kind: f.kind, x: f.x, y: f.y })),
    squads: logSquads,
    pieces: logPieces,
    rounds,
    summary: result,
  };
  return { result, log, ...(cfg.experiment ? { diagnostics: { skippedAttacks } } : {}) };
}
