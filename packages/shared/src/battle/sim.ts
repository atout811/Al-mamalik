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
  SIM_UNITS,
  type BattleSimConfig,
  type SimPieceKind,
  type SimUnit,
} from '../config/battleSim.ts';
import { createRng, type Rng } from '../random.ts';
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
  SimUnitCounts,
} from './types.ts';

interface Squad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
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

const emptyCounts = (): SimUnitCounts => Object.fromEntries(SIM_UNITS.map((u) => [u, 0])) as SimUnitCounts;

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
    if (!SIM_UNITS.includes(sq.unit)) throw new RangeError(`${who}: unknown unit ${String(sq.unit)}`);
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
}

export function simulateBattle(
  attacker: SimSide,
  defender: SimSide,
  arena: SimArena,
  seed: string | number,
  cfg: BattleSimConfig = BATTLE_SIM,
): { result: SimResult; log: SimLog } {
  validateSide(attacker, 'attacker', cfg);
  validateSide(defender, 'defender', cfg);
  if (attacker.squads.length === 0) throw new RangeError('attacker: no squads');
  if (arena.fortLevel !== undefined) {
    const problem = checkFortPieces(arena.fortLevel, defender.fortPieces, cfg);
    if (problem) throw new RangeError(`defender: ${problem}`);
  }

  const rng: Rng = createRng(seed);
  const { cols, rows, gap } = cfg.board;
  const width = cols * 2 + gap;
  const toX = (side: SimSideId, col: number): number =>
    side === 'attacker' ? cols - 1 - col : cols + gap + col;

  // Terrain.
  const rules = cfg.terrainRules;
  const ford = arena.terrain === 'river' ? fordRow(arena.fordKey, cfg) : undefined;
  // The ford is the one lane of the river without water.
  const features = cfg.terrain[arena.terrain].filter(
    (f) => !(f.kind === 'water' && f.x === rules.riverX && f.y === ford),
  );
  const featureAt = new Map(features.map((f) => [`${f.x},${f.y}`, f.kind]));

  // Squads: attackers first, then defenders; ids are list positions.
  const squads: Squad[] = [];
  const addSide = (side: SimSide, who: SimSideId): void => {
    const mult = who === 'attacker' && side.jointAttack ? cfg.jointAttackMultiplier : 1;
    for (const input of side.squads) {
      const hp = input.size * cfg.units[input.unit].hp;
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
  /** A fence or wall still standing (towers have no hp and never break). */
  const standing = (p: Piece | undefined): p is Piece => p !== undefined && p.kind !== 'tower' && p.hp > 0;

  const logSquads: SimLogSquad[] = squads.map((s) => ({
    id: s.id,
    side: s.side,
    unit: s.unit,
    size: s.size,
    x: s.state === 'field' ? s.x : null,
    y: s.state === 'field' ? s.y : null,
  }));
  const logPieces: SimLogPiece[] = pieces.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, hp: p.hp }));

  const soldiers = (s: Squad): number => Math.ceil(s.hp / cfg.units[s.unit].hp);
  const onField = (): Squad[] => squads.filter((s) => s.state === 'field');
  const occupied = (x: number, y: number): boolean =>
    squads.some((s) => s.state === 'field' && s.x === x && s.y === y);
  const passable = (x: number, y: number, side: SimSideId): boolean => {
    if (x < 0 || x >= width || y < 0 || y >= rows) return false;
    if (featureAt.get(`${x},${y}`) === 'rock') return false;
    if (occupied(x, y)) return false;
    const p = pieceAt(x, y);
    if (side === 'attacker' && standing(p) && cfg.pieces[p.kind].blocksEnemy) return false;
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
    let r = cfg.units[s.unit].range;
    if (s.unit === 'archer' && pieceAt(s.x, s.y)?.kind === 'tower' && s.side === 'defender')
      r += cfg.tower.rangeBonus;
    if (s.unit === 'archer' && nearTree(s)) r += rules.treeArcherRange;
    return r;
  };
  const pickOne = <T>(items: T[]): T | undefined => (items.length <= 1 ? items[0] : rng.pick(items));

  /** Closest enemies in reach, narrowed by order focus and archer priority; the seed breaks ties. */
  const chooseTarget = (s: Squad): Squad | undefined => {
    const reach = rangeOf(s);
    let options = onField().filter((e) => e.side !== s.side && dist(s.x, s.y, e.x, e.y) <= reach);
    if (options.length === 0) return undefined;
    const prefer = (units: readonly SimUnit[]): void => {
      const picked = options.filter((e) => units.includes(e.unit));
      if (picked.length > 0) options = picked;
    };
    if (typeof s.order === 'object') prefer([s.order.focus]);
    else if (s.unit === 'archer') prefer(cfg.archerPriority);
    const best = Math.min(...options.map((e) => dist(s.x, s.y, e.x, e.y)));
    return pickOne(options.filter((e) => dist(s.x, s.y, e.x, e.y) === best));
  };

  /** One step towards `goal` (squared distance breaks Chebyshev ties, then the seed). False if no step helps. */
  const stepTowards = (s: Squad, gx: number, gy: number, events: SimEvent[]): boolean => {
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
        if ((dx === 0 && dy === 0) || !passable(x, y, s.side) || dist(x, y, gx, gy) >= now) continue;
        const sc = score(x, y);
        if (sc < bestScore) {
          bestScore = sc;
          best = [{ x, y }];
        } else if (sc === bestScore) best.push({ x, y });
      }
    }
    const to = pickOne(best);
    if (!to) return false;
    const wasWet = inWater(s);
    s.x = to.x;
    s.y = to.y;
    events.push({ t: 'move', s: s.id, x: to.x, y: to.y });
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

  const holds = (s: Squad): boolean =>
    s.order === 'hold' || (s.order === 'auto' && s.side === 'defender' && pieceAt(s.x, s.y) !== undefined);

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
    const foe = nearest(
      s,
      onField().filter((e) => e.side !== s.side),
    );
    if (!foe) return undefined;
    if (stepTowards(s, foe.x, foe.y, events)) return undefined;
    // Blocked: strike the closest enemy fence or wall in reach.
    if (s.side !== 'attacker') return undefined;
    const reach = rangeOf(s);
    const walls = pieces.filter((p) => standing(p) && dist(s.x, s.y, p.x, p.y) <= reach);
    if (walls.length === 0) return undefined;
    const closest = Math.min(...walls.map((p) => dist(s.x, s.y, p.x, p.y)));
    const piece = pickOne(walls.filter((p) => dist(s.x, s.y, p.x, p.y) === closest));
    return piece && { kind: 'wall', s, piece };
  };

  /** Raw strike strength before cover: soldiers × attack × counter × tower × joint attack × luck. */
  const strike = (
    s: Squad,
    men: number,
    target: SimUnit | null,
  ): { dmg: number; crit: boolean; counter: boolean } => {
    const stats = cfg.units[s.unit];
    const counter = target !== null && cfg.counters[s.unit] === target;
    const tower = s.unit === 'archer' && s.side === 'defender' && pieceAt(s.x, s.y)?.kind === 'tower';
    const roll = cfg.luck.rollMin + (cfg.luck.rollMax - cfg.luck.rollMin) * rng.next();
    const crit = rng.chance(cfg.luck.critChance);
    const dmg =
      (inWater(s) ? rules.waterDamage : 1) *
      (highGround(s) ? rules.highGroundDamage : 1) *
      men *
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
      for (const p of pieces) {
        if (standing(p) && p.y === to.y && p.x > lo && p.x < hi) cover *= cfg.pieces[p.kind].arrowCoverBehind;
      }
    }
    return cover;
  };

  /** Trees (not a wall) are what shield this target from arrows. */
  const treeCoverAt = (to: Squad): boolean =>
    featureAt.get(`${to.x},${to.y}`) === 'tree' || (to.unit === 'archer' && nearTree(to));

  const sideAlive = (side: SimSideId): boolean =>
    squads.some((s) => s.side === side && (s.state === 'field' || s.state === 'reserve'));
  const vacancies: Record<SimSideId, { x: number; y: number }[]> = { attacker: [], defender: [] };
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
    for (let round = 1; round <= cfg.maxRounds; round++) {
      const events: SimEvent[] = [];

      // 1. Reserves fill the cells of the fallen.
      for (const side of ['attacker', 'defender'] as const) {
        const queue = vacancies[side];
        vacancies[side] = [];
        for (const cell of queue) {
          const reserve = squads.find((s) => s.side === side && s.state === 'reserve');
          if (!reserve) break;
          const spot = freeCellNear(side, cell.x, cell.y);
          if (!spot) break;
          reserve.state = 'field';
          reserve.x = reserve.homeX = spot.x;
          reserve.y = reserve.homeY = spot.y;
          events.push({ t: 'enter', s: reserve.id, x: spot.x, y: spot.y });
        }
      }

      // 2. Every squad acts once. Whoever has something in reach at the start of the round strikes (or heals);
      //    the rest then move in turns, the seed picks which side goes first each round.
      const men = new Map(squads.map((s) => [s.id, soldiers(s)]));
      const actions: Action[] = [];
      const movers: Squad[] = [];
      const order = turnOrder(rng.chance(0.5) ? 'attacker' : 'defender');
      for (const s of order) {
        const a = strikeOrHeal(s);
        if (a) actions.push(a);
        else movers.push(s);
      }
      for (const s of movers) {
        const a = moveOrBreak(s, events);
        if (a) actions.push(a);
      }

      // 3. Strikes and heals land together.
      for (const a of actions) {
        const m = men.get(a.s.id) ?? 0;
        if (a.kind === 'heal') continue;
        if (a.kind === 'wall') {
          const { dmg, crit } = strike(a.s, m, null);
          const landed = Math.max(1, Math.round(dmg * cfg.units[a.s.unit].siege));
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
          continue;
        }
        if (a.to.hp <= 0) continue; // already fell this round
        const { dmg, crit, counter } = strike(a.s, m, a.to.unit);
        const cover = a.s.unit === 'archer' ? arrowCover(a.s, a.to) : 1;
        const treeCovered = a.s.unit === 'archer' && treeCoverAt(a.to);
        const raw = dmg * cover;
        const under = pieceAt(a.to.x, a.to.y);
        const before = soldiers(a.to);
        let piecePart: { piece: number; pieceDmg: number; broken?: true } | undefined;
        let toSquad = raw;
        if (a.to.side === 'defender' && standing(under)) {
          const pStats = cfg.pieces[under.kind];
          const pieceHit = Math.max(1, Math.round(raw * cfg.units[a.s.unit].siege));
          const pBefore = under.hp;
          under.hp = Math.max(0, pBefore - pieceHit);
          piecePart = {
            piece: under.id,
            pieceDmg: pBefore - under.hp,
            ...(under.hp === 0 && { broken: true as const }),
          };
          toSquad = raw * pStats.bleed;
        }
        const landed = Math.min(a.to.hp, Math.max(1, Math.round(toSquad)));
        a.to.hp -= landed;
        events.push({
          t: 'hit',
          s: a.s.id,
          to: a.to.id,
          dmg: landed,
          kill: before - soldiers(a.to),
          ...(crit && { crit: true as const }),
          ...(counter && { counter: true as const }),
          ...(treeCovered && { cover: true as const }),
          ...(highGround(a.s) && a.s.unit === 'archer' && { high: true as const }),
          ...(inWater(a.s) && { wet: true as const }),
          ...piecePart,
        });
      }
      for (const a of actions) {
        if (a.kind !== 'heal' || a.to.hp <= 0) continue;
        const amount = Math.min(
          a.to.maxHp - a.to.hp,
          Math.round((men.get(a.s.id) ?? 0) * cfg.units.healer.heal),
        );
        if (amount <= 0) continue;
        const before = soldiers(a.to);
        a.to.hp += amount;
        events.push({ t: 'heal', s: a.s.id, to: a.to.id, hp: amount, back: soldiers(a.to) - before });
      }

      // 4. Deaths, then routs.
      for (const s of onField()) {
        if (s.hp > 0) continue;
        s.hp = 0;
        s.state = 'dead';
        vacancies[s.side].push({ x: s.homeX, y: s.homeY });
        events.push({ t: 'die', s: s.id });
      }
      for (const s of onField()) {
        if (soldiers(s) >= s.size * cfg.luck.routBelow) continue;
        const under = pieceAt(s.x, s.y);
        if (s.side === 'defender' && standing(under) && cfg.pieces[under.kind].noRout) continue;
        if (!rng.chance(cfg.luck.routChance)) continue;
        s.state = 'fled';
        s.fledMen = soldiers(s);
        vacancies[s.side].push({ x: s.homeX, y: s.homeY });
        events.push({ t: 'rout', s: s.id, men: s.fledMen });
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
  function freeCellNear(side: SimSideId, x: number, y: number): { x: number; y: number } | undefined {
    if (passable(x, y, side)) return { x, y };
    let best: { x: number; y: number } | undefined;
    let bestD = Infinity;
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const cx = toX(side, col);
        if (!passable(cx, row, side)) continue;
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
    const start = emptyCounts();
    const remaining = emptyCounts();
    const fled = emptyCounts();
    const lost = emptyCounts();
    for (const s of squads) {
      if (s.side !== side) continue;
      start[s.unit] += s.size;
      const left = s.state === 'field' || s.state === 'reserve' ? soldiers(s) : 0;
      remaining[s.unit] += left;
      fled[s.unit] += s.fledMen;
      lost[s.unit] += s.size - left - s.fledMen;
    }
    return { start, remaining, fled, lost };
  };

  const result: SimResult = {
    winner,
    reason,
    rounds: rounds.length,
    attacker: summarize('attacker'),
    defender: summarize('defender'),
    brokenPieces: pieces.filter((p) => p.kind !== 'tower' && p.hp === 0).map((p) => p.id),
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
  return { result, log };
}
