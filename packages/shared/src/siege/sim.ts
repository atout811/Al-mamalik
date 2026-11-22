/**
 * Battle sim v2 (M2 step 4): a spatial, deterministic siege on the 20×20 capital grid.
 * Integer maths, fixed iteration order, luck drawn only from the seed (≤ ±5%). Pure: no I/O.
 *
 * Tick order: luck → waves spawn → every squad acts (attackers, defenders by id), towers/traps fire →
 * damage lands together → deaths, breaches, phase, end checks. Squads never block each other.
 */
import type { UnitCounts } from '../army/march.ts';
import { BATTLE_DEFENCE_DIVISOR } from '../config/battle.ts';
import { FORTS, type FortKind } from '../config/fortify.ts';
import { GARRISON_CAPACITY } from '../config/garrison.ts';
import { positionEffect, REGION_DEFENCE } from '../config/regionField.ts';
import { BATTLE_PLAN, OPEN_FIELD, SIEGE } from '../config/siege.ts';
import { TERRAINS } from '../config/terrain.ts';
import { COUNTER_DAMAGE_MULTIPLIER, UNIT_IDS, UNITS, type UnitId } from '../config/units.ts';
import type { DefenceGarrison } from '../garrison/garrison.ts';
import { GRID } from '../kingdom/capitalGrid.ts';
import { createRng } from '../random.ts';
import type {
  ApproachSide,
  AttackPlanV2,
  Phase,
  Side,
  SiegeDefenceRules,
  SiegeEnding,
  SiegeEvent,
  SiegeResult,
  SimPiece,
  SquadInfo,
  SquadRole,
  StructureSummary,
  TargetPriority,
} from './types.ts';

const M = SIEGE.margin + 1;
const W = GRID + 2 * M;
const INF = 1_000_000_000;
const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const idxOf = (c: number, r: number): number => (r + M) * W + (c + M);
const colOf = (i: number): number => (i % W) - M;
const rowOf = (i: number): number => Math.floor(i / W) - M;
const inField = (c: number, r: number): boolean => c >= -M && r >= -M && c < GRID + M && r < GRID + M;

interface Cell {
  c: number;
  r: number;
}
const dist = (a: Cell, b: Cell): number => Math.abs(a.c - b.c) + Math.abs(a.r - b.r);

type Mode = 'walk' | 'climb' | 'break' | 'def';
type StructGroup = 'wall' | 'gate' | 'tower';
interface Struct extends Cell {
  idx: number;
  kind: FortKind;
  group: StructGroup;
  hp: number;
  maxHp: number;
  taken: number;
  dealt: number;
  destroyedAt: number | undefined;
  /** Index of the ladders squad propped on this wall (-1 none). */
  ladder: number;
  openUntil: number;
}
interface Trap extends Cell {
  kind: 'spikes' | 'oil';
  charges: number;
  cooldown: number;
}
interface Squad extends Cell {
  i: number;
  id: string;
  side: Side;
  unit: UnitId;
  role: SquadRole;
  hp: number;
  hpMax: number;
  effHp: number;
  spawnTick: number;
  spawned: boolean;
  alive: boolean;
  acc: number;
  home: Cell;
  /** Defender knight state. */
  sortie: 'home' | 'out' | 'done';
  sortieTarget: number;
  /** Ladders propped. */
  deployed: boolean;
  /** Spikes cells (idx) this squad already tripped. */
  tripped: Set<number>;
}

const count = (s: Squad): number => (s.hp <= 0 ? 0 : Math.ceil(s.hp / s.effHp));
const effHpOf = (u: UnitId): number =>
  Math.floor((UNITS[u].hp * (BATTLE_DEFENCE_DIVISOR + UNITS[u].defence)) / BATTLE_DEFENCE_DIVISOR);
const isSiege = (u: UnitId): boolean => UNITS[u].class === 'siege';
const permille = (x: number): number => Math.round(x * 1000);

function matchupPermille(from: UnitId, to: UnitId): number {
  if (UNITS[from].strongAgainst.includes(to)) return permille(COUNTER_DAMAGE_MULTIPLIER);
  if (UNITS[from].weakAgainst.includes(to))
    return Math.round(1_000_000 / permille(COUNTER_DAMAGE_MULTIPLIER));
  return 1000;
}

function groupOf(kind: FortKind): StructGroup | null {
  if (kind === 'wall_wood' || kind === 'wall_stone') return 'wall';
  if (kind === 'gate') return 'gate';
  if (kind === 'tower') return 'tower';
  return null;
}

/** Dijkstra from `goals` outwards over the field. d[i] = cost to walk from i to a goal; goal cells cost 0 to enter. */
function flowField(goals: readonly number[], enter: (i: number) => number): Int32Array {
  const d = new Int32Array(W * W).fill(INF);
  const goalSet = new Set(goals);
  // Binary heap of keys cost * 65536 + idx.
  const heap: number[] = [];
  const push = (k: number) => {
    heap.push(k);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((heap[p] as number) <= (heap[i] as number)) break;
      [heap[p], heap[i]] = [heap[i] as number, heap[p] as number];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0] as number;
    const last = heap.pop() as number;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && (heap[l] as number) < (heap[m] as number)) m = l;
        if (r < heap.length && (heap[r] as number) < (heap[m] as number)) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i] as number, heap[m] as number];
        i = m;
      }
    }
    return top;
  };
  for (const g of goals) {
    d[g] = 0;
    push(g);
  }
  while (heap.length > 0) {
    const key = pop();
    const cost = Math.floor(key / 65536);
    const i = key % 65536;
    if (cost !== d[i]) continue;
    const own = enter(i);
    const through = own >= INF && goalSet.has(i) ? 0 : own;
    if (through >= INF) continue;
    const c = colOf(i);
    const r = rowOf(i);
    for (const [dc, dr] of DIRS) {
      const nc = c + dc;
      const nr = r + dr;
      if (!inField(nc, nr)) continue;
      const n = idxOf(nc, nr);
      const nd = cost + through;
      if (nd < (d[n] as number)) {
        d[n] = nd;
        push(nd * 65536 + n);
      }
    }
  }
  return d;
}

/** Deterministic lateral offsets from the centre: 0, -2, +2, -4, +4 … */
const lane = (k: number): number => (k === 0 ? 0 : (k % 2 === 1 ? -1 : 1) * 2 * Math.ceil(k / 2));
const clampGrid = (n: number): number => Math.max(0, Math.min(GRID - 1, n));

function spawnCell(side: ApproachSide, k: number, lateral = 0): Cell {
  const lat = clampGrid(GRID / 2 + lateral + lane(k));
  const far = SIEGE.margin;
  if (side === 'N') return { c: lat, r: -far };
  if (side === 'S') return { c: lat, r: GRID - 1 + far };
  if (side === 'W') return { c: -far, r: lat };
  return { c: GRID - 1 + far, r: lat };
}

function chunk(
  units: UnitCounts,
  size: (u: UnitId) => number,
  order: readonly UnitId[],
): { unit: UnitId; count: number }[] {
  const out: { unit: UnitId; count: number }[] = [];
  for (const u of order) {
    let n = Math.floor(units[u] ?? 0);
    if (n <= 0) continue;
    const parts = Math.ceil(n / size(u));
    // Even split, so a squad is never a single straggler.
    for (let p = 0; p < parts; p++) {
      const take = Math.ceil(n / (parts - p));
      out.push({ unit: u, count: take });
      n -= take;
    }
  }
  return out;
}

const sumUnits = (u: UnitCounts): number =>
  UNIT_IDS.reduce((s, id) => s + Math.max(0, Math.floor(u[id] ?? 0)), 0);

/** Shrinks `want` to `cap` units in total (archers keep their place first); the rest is the overflow. */
function clampTo(
  want: UnitCounts,
  cap: number,
): { kept: Record<string, number>; over: Record<string, number> } {
  const kept: Record<string, number> = {};
  const over: Record<string, number> = {};
  let room = cap;
  const order: UnitId[] = ['archer', ...UNIT_IDS.filter((u) => u !== 'archer')];
  for (const u of order) {
    const n = Math.max(0, Math.floor(want[u] ?? 0));
    if (n === 0) continue;
    const k = Math.min(n, room);
    if (k > 0) kept[u] = k;
    if (n - k > 0) over[u] = n - k;
    room -= k;
  }
  return { kept, over };
}

const addTo = (a: Record<string, number>, b: UnitCounts): void => {
  for (const [k, v] of Object.entries(b)) if (v) a[k] = (a[k] ?? 0) + v;
};

export function simulateBattleV2(
  attacker: UnitCounts,
  plan: AttackPlanV2,
  layout: readonly SimPiece[],
  garrison: DefenceGarrison,
  defenceRules: SiegeDefenceRules,
  seed: string,
): SiegeResult {
  const rng = createRng(seed);
  const terrain = TERRAINS[defenceRules.terrain];
  const region = defenceRules.field;
  const ambush = region?.stance === 'ambush' && REGION_DEFENCE.ambushTerrains.includes(defenceRules.terrain);
  const ambushStance = ambush && !region?.ambushRevealed;
  const fieldPositions = new Map(region?.posts.map((post) => [idxOf(post.col, post.row), post.kind]));
  const openField = !!region && layout.length === 0;
  const side: ApproachSide = plan.side ?? 'S';
  const priority: TargetPriority = plan.targetPriority ?? 'gate';
  const planTarget = plan.siegeTarget;
  const events: SiegeEvent[] = [];
  const log = (e: SiegeEvent): void => {
    events.push(e);
  };

  // ---- fortifications ----
  const structAt = new Int32Array(W * W).fill(-1);
  const structs: Struct[] = [];
  const moat = new Set<number>();
  const moatFill = new Map<number, number>();
  const traps: Trap[] = [];
  const trapAt = new Int32Array(W * W).fill(-1);
  const onWallCell = new Uint8Array(W * W);
  const sortedPieces = layout
    .filter(
      (p) =>
        Number.isInteger(p.col) &&
        Number.isInteger(p.row) &&
        p.col >= 0 &&
        p.row >= 0 &&
        p.col < GRID &&
        p.row < GRID,
    )
    .sort((a, b) => a.row - b.row || a.col - b.col);
  const seen = new Set<number>();
  for (const p of sortedPieces) {
    const i = idxOf(p.col, p.row);
    if (seen.has(i) || !(p.kind in FORTS)) continue;
    seen.add(i);
    const g = groupOf(p.kind);
    if (g) {
      const max = FORTS[p.kind].hp;
      const hp = Math.max(1, Math.min(max, Math.floor(p.hp ?? max)));
      structAt[i] = structs.length;
      onWallCell[i] = 1;
      structs.push({
        idx: i,
        c: p.col,
        r: p.row,
        kind: p.kind,
        group: g,
        hp,
        maxHp: max,
        taken: 0,
        dealt: 0,
        destroyedAt: undefined,
        ladder: -1,
        openUntil: 0,
      });
    } else if (p.kind === 'moat') moat.add(i);
    else if (p.kind === 'spikes' || p.kind === 'oil') {
      trapAt[i] = traps.length;
      traps.push({
        c: p.col,
        r: p.row,
        kind: p.kind,
        cooldown: 0,
        charges: p.kind === 'spikes' ? SIEGE.spikes.charges : SIEGE.oil.charges,
      });
    }
  }
  const alive = (s: Struct): boolean => s.hp > 0;
  const structHere = (i: number): Struct | undefined => {
    const k = structAt[i] as number;
    return k < 0 ? undefined : structs[k];
  };
  const castle = SIEGE.castle;
  const castleGoals: number[] = [];
  for (let r = castle.row; r < castle.row + castle.size; r++)
    for (let c = castle.col; c < castle.col + castle.size; c++) castleGoals.push(idxOf(c, r));
  const inCastle = (s: Cell): boolean =>
    s.c >= castle.col &&
    s.c < castle.col + castle.size &&
    s.r >= castle.row &&
    s.r < castle.row + castle.size;
  const castleCentre: Cell = { c: castle.col + 1, r: castle.row + 1 };

  // ---- squads ----
  const squads: Squad[] = [];
  const infos: SquadInfo[] = [];
  let tick = 0;
  const addSquad = (
    sideOf: Side,
    unit: UnitId,
    n: number,
    role: SquadRole,
    spawnTick: number,
    at: Cell,
    tag: string,
  ): void => {
    const effHp = effHpOf(unit);
    const s: Squad = {
      i: squads.length,
      id: `${sideOf === 'attacker' ? 'A' : 'D'}${tag}${squads.length}`,
      side: sideOf,
      unit,
      role,
      hp: n * effHp,
      hpMax: n * effHp,
      effHp,
      spawnTick,
      spawned: spawnTick === 0,
      alive: true,
      acc: 0,
      c: at.c,
      r: at.r,
      home: { c: at.c, r: at.r },
      sortie: 'home',
      sortieTarget: -1,
      deployed: false,
      tripped: new Set(),
    };
    squads.push(s);
    infos.push({ id: s.id, side: sideOf, unit, count: n, role, spawnTick, col: at.c, row: at.r });
  };

  // Attackers: waves.
  const attackerUnits: Record<string, number> = {};
  for (const u of UNIT_IDS) {
    const n = Math.floor(attacker[u] ?? 0);
    if (n > 0) attackerUnits[u] = n;
  }
  const waveLists: UnitId[][] = [];
  const assigned = new Set<UnitId>();
  for (const w of plan.waves ?? []) {
    const list = UNIT_IDS.filter((u) => w.includes(u) && !assigned.has(u) && (attackerUnits[u] ?? 0) > 0);
    list.forEach((u) => assigned.add(u));
    if (list.length > 0) waveLists.push(list);
  }
  const rest = UNIT_IDS.filter((u) => !assigned.has(u) && (attackerUnits[u] ?? 0) > 0);
  if (rest.length > 0) {
    if (waveLists.length === 0) waveLists.push(rest);
    else (waveLists[waveLists.length - 1] as UnitId[]).push(...rest);
  }
  const spawnAt = new Map<number, Cell>();
  waveLists.forEach((list, w) => {
    const parts = chunk(attackerUnits, (u) => (isSiege(u) ? SIEGE.siegeSquadSize : SIEGE.squadSize), list);
    const used = new Map<string, number>();
    parts.forEach((p) => {
      const laneId = plan.lanes?.[p.unit] ?? 'centre';
      const k = used.get(laneId) ?? 0;
      used.set(laneId, k + 1);
      const at = spawnCell(side, k, BATTLE_PLAN.laneOffset[laneId]);
      spawnAt.set(squads.length, at);
      addSquad('attacker', p.unit, p.count, 'attack', 1 + w * SIEGE.waveGapTicks, at, '');
    });
  });
  const attackerTotal0 = sumUnits(attackerUnits);

  // Defenders: each group is clamped to what the built pieces can hold; the overflow falls to the reserve.
  const towers = structs.filter((s) => s.group === 'tower');
  const wallPosts = structs.filter((s) => s.group === 'wall');
  const gates = structs.filter((s) => s.group === 'gate');
  const wallCap = wallPosts.length * GARRISON_CAPACITY.perWall + towers.length * GARRISON_CAPACITY.perTower;
  const gateCap = gates.length * GARRISON_CAPACITY.perGate;
  const wallC = clampTo(garrison.wall, wallCap);
  const gateC = clampTo(garrison.gate, gateCap);
  const reserveUnits: Record<string, number> = {};
  addTo(reserveUnits, garrison.reserve);
  addTo(reserveUnits, wallC.over);
  addTo(reserveUnits, gateC.over);
  const defenderUnits: Record<string, number> = {};
  addTo(defenderUnits, wallC.kept);
  addTo(defenderUnits, gateC.kept);
  addTo(defenderUnits, reserveUnits);
  for (const post of region?.posts ?? []) addTo(defenderUnits, post.units);
  const defenderTotal0 = sumUnits(defenderUnits);

  const wallOrder: UnitId[] = ['archer', ...UNIT_IDS.filter((u) => u !== 'archer')];
  const wallSquads = chunk(wallC.kept, () => SIEGE.wallSquadSize, wallOrder);
  // Squads spread over the wall by farthest-point sampling (towers first on ties), so no stretch is left bare.
  // Posts the player placed come first and take every wall squad between them.
  const candidates: Struct[] = [...towers, ...wallPosts];
  const posts: Struct[] = [];
  for (const want of garrison.posts ?? []) {
    const hit = candidates.find((c) => c.c === want.col && c.r === want.row);
    if (hit && !posts.includes(hit)) posts.push(hit);
  }
  const placedPosts = posts.length > 0;
  while (!placedPosts && posts.length < wallSquads.length && posts.length < candidates.length) {
    let best: Struct | undefined;
    let bestScore = -1;
    for (const c of candidates) {
      if (posts.includes(c)) continue;
      const score = posts.length === 0 ? 0 : Math.min(...posts.map((p) => dist(p, c)));
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    if (!best) break;
    posts.push(best);
  }
  wallSquads.forEach((p, k) => {
    const post = posts[k % Math.max(1, posts.length)];
    if (post) addSquad('defender', p.unit, p.count, 'wall', 0, { c: post.c, r: post.r }, 'w');
  });
  const gateSquads = chunk(gateC.kept, () => SIEGE.gateSquadSize, UNIT_IDS);
  const innerCell = (g: Struct): Cell => {
    let best: Cell = { c: g.c, r: g.r };
    let bestD = INF;
    for (const [dc, dr] of DIRS) {
      const c = g.c + dc;
      const r = g.r + dr;
      if (c < 0 || r < 0 || c >= GRID || r >= GRID || structAt[idxOf(c, r)] !== -1) continue;
      const dd = dist({ c, r }, castleCentre);
      if (dd < bestD) {
        bestD = dd;
        best = { c, r };
      }
    }
    return best;
  };
  gateSquads.forEach((p, k) => {
    const g = gates[k % Math.max(1, gates.length)];
    if (g) addSquad('defender', p.unit, p.count, 'gate', 0, innerCell(g), 'g');
  });
  const reserveHere: Cell | undefined =
    garrison.reserveAt &&
    garrison.reserveAt.col >= 0 &&
    garrison.reserveAt.row >= 0 &&
    garrison.reserveAt.col < GRID &&
    garrison.reserveAt.row < GRID &&
    structAt[idxOf(garrison.reserveAt.col, garrison.reserveAt.row)] === -1
      ? { c: garrison.reserveAt.col, r: garrison.reserveAt.row }
      : undefined;
  const reserveStands: Cell[] = [
    ...(reserveHere ? [reserveHere] : []),
    { c: 7, r: 10 },
    { c: 12, r: 9 },
    { c: 9, r: 7 },
    { c: 10, r: 12 },
    { c: 7, r: 8 },
    { c: 12, r: 11 },
    { c: 8, r: 12 },
    { c: 11, r: 7 },
  ];
  const reserveSquads = chunk(
    reserveUnits,
    (u) => (isSiege(u) ? SIEGE.siegeSquadSize : SIEGE.squadSize),
    UNIT_IDS,
  );
  reserveSquads.forEach((p, k) =>
    addSquad('defender', p.unit, p.count, 'reserve', 0, reserveStands[k % reserveStands.length] as Cell, 'r'),
  );
  for (const post of region?.posts ?? []) {
    for (const squad of chunk(
      post.units,
      (u) => (isSiege(u) ? SIEGE.siegeSquadSize : SIEGE.squadSize),
      UNIT_IDS,
    ))
      addSquad('defender', squad.unit, squad.count, 'reserve', 0, { c: post.col, r: post.row }, 'f');
  }

  const attackers = squads.filter((s) => s.side === 'attacker');
  const defenders = squads.filter((s) => s.side === 'defender');
  const rule = garrison.params;

  // ---- flow fields (cached until the battlefield changes) ----
  let fields = new Map<string, Int32Array>();
  const laddered = (s: Struct): boolean => s.ladder >= 0 && (squads[s.ladder] as Squad).alive;
  const gateOpen = (s: Struct): boolean => s.group === 'gate' && s.openUntil >= tick;
  const blocks = (st: Struct | undefined, mode: Mode): boolean =>
    st !== undefined &&
    alive(st) &&
    !gateOpen(st) &&
    !(mode === 'def' && st.group === 'gate') &&
    !(mode === 'climb' && st.kind === 'wall_wood' && laddered(st));
  const enterCost = (mode: Mode, i: number): number => {
    const st = structHere(i);
    const base =
      moat.has(i) && (moatFill.get(i) ?? 0) < SIEGE.moat.fillPoints ? SIEGE.cellMoat : SIEGE.cellOpen;
    if (!st || !alive(st) || gateOpen(st)) return base;
    if (mode === 'def') return st.group === 'gate' ? base : INF;
    if (mode === 'walk') return INF;
    if (mode === 'climb') return st.kind === 'wall_wood' && laddered(st) ? base + SIEGE.ladderClimbCost : INF;
    const tapped = planTarget ? structHere(idxOf(planTarget.col, planTarget.row)) : undefined;
    // A tapped piece that still stands replaces the priority: it is cheap to path through, everything else is neutral.
    const bias =
      tapped && alive(tapped)
        ? st === tapped
          ? BATTLE_PLAN.targetBiasPermille
          : 1000
        : SIEGE.priorityBias[priority][st.group];
    return base + Math.floor((st.hp * SIEGE.breakCostPerHpPermille * bias) / 1_000_000);
  };
  const field = (mode: Mode, goals: readonly number[]): Int32Array => {
    const key = `${mode}|${goals.join(',')}`;
    let f = fields.get(key);
    if (!f) {
      f = flowField(goals, (i) => enterCost(mode, i));
      fields.set(key, f);
    }
    return f;
  };
  const bump = (): void => {
    fields = new Map();
  };

  const anchor = spawnAt.get(attackers[0]?.i ?? -1) ?? spawnCell(side, 0);
  /** First standing structure, and first unfilled moat cell, on the cheapest path from the approach to the castle. */
  const trace = (): { target: Struct | undefined; moatCell: number } => {
    const f = field('break', castleGoals);
    let c = anchor.c;
    let r = anchor.r;
    let moatCell = -1;
    for (let step = 0; step < 200; step++) {
      const here = idxOf(c, r);
      if ((f[here] as number) === 0) break;
      let best = -1;
      let bestD = f[here] as number;
      for (const [dc, dr] of DIRS) {
        const nc = c + dc;
        const nr = r + dr;
        if (!inField(nc, nr)) continue;
        const n = idxOf(nc, nr);
        if ((f[n] as number) < bestD) {
          bestD = f[n] as number;
          best = n;
        }
      }
      if (best < 0) break;
      const st = structHere(best);
      if (st && alive(st) && !gateOpen(st)) return { target: st, moatCell };
      if (moatCell < 0 && moat.has(best) && (moatFill.get(best) ?? 0) < SIEGE.moat.fillPoints)
        moatCell = best;
      c = colOf(best);
      r = rowOf(best);
    }
    return { target: undefined, moatCell };
  };

  // ---- per tick state ----
  const pend = new Map<number, number>();
  const pendStruct = new Map<number, number>();
  const patches: { e: SiegeEvent; s?: Squad; st?: Struct }[] = [];
  let luckA = 1000;
  let luckD = 1000;
  const luckOf = (s: Side): number => (s === 'attacker' ? luckA : luckD);
  const effectOf = (s: Squad) => {
    if (s.side !== 'defender') return undefined;
    const kind = fieldPositions.get(idxOf(s.c, s.r));
    return kind ? positionEffect(kind, s.unit) : undefined;
  };
  const strengthOf = (s: Squad): number => {
    if (s.side === 'attacker') return defenceRules.attackerStrengthPermille ?? 1000;
    const terrainMultiplier =
      terrain.defenceMultiplier * (s.unit === 'archer' ? terrain.defendingArcherMultiplier : 1);
    let st = permille(
      openField ? 1 + (terrainMultiplier - 1) * OPEN_FIELD.terrainBonusShare : terrainMultiplier,
    );
    if (onWallCell[idxOf(s.c, s.r)]) st = Math.floor((st * permille(UNITS[s.unit].onWallMultiplier)) / 1000);
    st = Math.floor((st * (effectOf(s)?.damagePermille ?? 1000)) / 1000);
    if (ambush && region?.ambushRevealed) st = Math.floor((st * REGION_DEFENCE.exposedAmbushPermille) / 1000);
    return Math.floor((st * (defenceRules.defenderStrengthPermille ?? 1000)) / 1000);
  };
  const rangeOf = (s: Squad): number =>
    SIEGE.range[s.unit] +
    (s.side === 'defender' && onWallCell[idxOf(s.c, s.r)] ? SIEGE.onWallRange : 0) +
    (effectOf(s)?.range ?? 0);
  const livePos = (s: Squad): boolean => s.alive && s.spawned;
  const dmgToUnits = (s: Squad, target: Squad): number => {
    const damage = openField ? OPEN_FIELD.damagePermille : SIEGE.damagePermille;
    const scale = isSiege(s.unit) ? Math.floor((damage * SIEGE.siegeVsUnitsPermille) / 1000) : damage;
    const base = count(s) * UNITS[s.unit].attack;
    return Math.floor(
      (base * scale * matchupPermille(s.unit, target.unit) * strengthOf(s) * luckOf(s.side)) /
        1_000_000_000_000,
    );
  };
  const hurt = (target: Squad, dmg: number): void => {
    pend.set(target.i, (pend.get(target.i) ?? 0) + dmg);
  };
  const pickTarget = (
    from: Cell,
    range: number,
    foes: readonly Squad[],
    preferSiege: boolean,
  ): Squad | undefined => {
    let best: Squad | undefined;
    let bestKey = '';
    for (const f of foes) {
      if (!livePos(f)) continue;
      const d = dist(from, f);
      if (d > range) continue;
      const key = `${preferSiege && isSiege(f.unit) ? 0 : 1}|${String(d).padStart(3, '0')}|${String(Math.floor(f.hp)).padStart(7, '0')}|${String(f.i).padStart(4, '0')}`;
      if (best === undefined || key < bestKey) {
        best = f;
        bestKey = key;
      }
    }
    return best;
  };
  const attackUnits = (s: Squad, target: Squad): void => {
    const dmg = dmgToUnits(s, target);
    hurt(target, dmg);
    const e: SiegeEvent = {
      t: tick,
      type: SIEGE.range[s.unit] > 1 ? 'shoot' : 'melee',
      squad: s.id,
      target: target.id,
      damage: dmg,
      left: 0,
    };
    log(e);
    patches.push({ e, s: target });
  };
  const ambushSpent = new Set<number>();
  const firstStrike = (liveA: readonly Squad[], liveD: readonly Squad[]) => {
    const fired = new Set<number>();
    if (!ambushStance) return fired;
    for (const s of liveD) {
      if (ambushSpent.has(s.i)) continue;
      const target = pickTarget(s, rangeOf(s), liveA, false);
      if (!target) continue;
      fired.add(s.i);
      ambushSpent.add(s.i);
      const damage = Math.floor((dmgToUnits(s, target) * REGION_DEFENCE.firstStrikePermille) / 1000);
      target.hp = Math.max(0, target.hp - damage);
      log({
        t: tick,
        type: SIEGE.range[s.unit] > 1 ? 'shoot' : 'melee',
        squad: s.id,
        target: target.id,
        damage,
        left: count(target),
      });
      if (target.hp === 0) {
        target.alive = false;
        log({ t: tick, type: 'squad_lost', squad: target.id, side: target.side });
      }
    }
    return fired;
  };
  const structDamage = (s: Squad, st: Struct): number => {
    const pct = SIEGE.structPct[s.unit];
    let share: number;
    let scale: number;
    if (pct) {
      share = pct[st.group];
      scale = SIEGE.structSiegePermille;
    } else if (SIEGE.structInfantry.includes(s.unit)) {
      share = 100;
      scale = SIEGE.structInfantryPermille;
    } else return 0;
    return Math.floor((count(s) * UNITS[s.unit].attack * scale * share * luckOf(s.side)) / 100_000_000);
  };
  const hitStruct = (s: Squad, st: Struct): boolean => {
    const dmg = structDamage(s, st);
    if (dmg <= 0) return false;
    pendStruct.set(st.idx, (pendStruct.get(st.idx) ?? 0) + dmg);
    const e: SiegeEvent = {
      t: tick,
      type: 'wall_hit',
      squad: s.id,
      col: st.c,
      row: st.r,
      kind: st.kind,
      damage: dmg,
      hp: 0,
    };
    log(e);
    patches.push({ e, st });
    return true;
  };
  const structsInRange = (from: Cell, range: number): Struct[] =>
    structs.filter((st) => alive(st) && dist(from, st) <= range);
  const byDistance = (from: Cell) => (a: Struct, b: Struct) => dist(from, a) - dist(from, b) || a.idx - b.idx;
  const trip = (s: Squad, i: number): void => {
    const k = trapAt[i] as number;
    if (k < 0) return;
    const tr = traps[k] as Trap;
    if (tr.kind !== 'spikes' || tr.charges <= 0 || s.tripped.has(i) || s.side !== 'attacker') return;
    tr.charges--;
    s.tripped.add(i);
    const mult = UNITS[s.unit].class === 'cavalry' ? SIEGE.spikes.cavalryMultiplier : 1;
    const dmg = count(s) * SIEGE.spikes.damagePerUnit * mult;
    hurt(s, dmg);
    const e: SiegeEvent = {
      t: tick,
      type: 'trap',
      kind: 'spikes',
      col: tr.c,
      row: tr.r,
      squad: s.id,
      damage: dmg,
      left: 0,
    };
    log(e);
    patches.push({ e, s });
  };

  const bestNeighbour = (s: Cell, f: Int32Array, mode: Mode): number => {
    let best = -1;
    let bestD = f[idxOf(s.c, s.r)] as number;
    for (const [dc, dr] of DIRS) {
      const nc = s.c + dc;
      const nr = s.r + dr;
      if (!inField(nc, nr)) continue;
      const n = idxOf(nc, nr);
      if (enterCost(mode, n) >= INF) continue;
      if ((f[n] as number) < bestD) {
        bestD = f[n] as number;
        best = n;
      }
    }
    return best;
  };
  /** Steps along `f` toward its goal. Reports a structure in the way instead of walking into it. */
  const advance = (s: Squad, f: Int32Array, mode: Mode): { moved: boolean; blocked?: Struct } => {
    if ((f[idxOf(s.c, s.r)] as number) === 0) return { moved: false };
    s.acc = Math.min(
      s.acc + Math.round(UNITS[s.unit].speed * SIEGE.movePerSpeed),
      SIEGE.cellMoat + SIEGE.movePerSpeed,
    );
    let moved = false;
    for (let steps = 0; steps < 2; steps++) {
      const next = bestNeighbour(s, f, mode);
      if (next < 0) break;
      const stn = structHere(next);
      if (blocks(stn, mode)) return { moved, ...(stn ? { blocked: stn } : {}) };
      const price = Math.min(INF, enterCost(mode === 'def' ? 'def' : 'walk', next));
      const cost = price >= INF ? SIEGE.cellOpen : price;
      if (s.acc < cost) break;
      s.acc -= cost;
      s.c = colOf(next);
      s.r = rowOf(next);
      moved = true;
      log({ t: tick, type: 'move', squad: s.id, col: s.c, row: s.r });
      if (mode === 'def' && stn && alive(stn) && stn.group === 'gate' && stn.openUntil < tick) {
        stn.openUntil = tick + SIEGE.gateOpenTicks;
        log({ t: tick, type: 'gate_open', col: stn.c, row: stn.r, squad: s.id });
        bump();
      }
      trip(s, next);
    }
    return { moved };
  };

  // ---- the run ----
  let phase: Phase = 'approach';
  const phaseRank: Record<Phase, number> = { approach: 0, siege: 1, assault: 2, inside: 3, result: 4 };
  const setPhase = (p: Phase): void => {
    if (phaseRank[p] > phaseRank[phase]) {
      phase = p;
      log({ t: tick, type: 'phase', phase: p });
    }
  };
  let ending: SiegeEnding = 'time_up';
  let endTick: number = SIEGE.ticks;
  let captured = 0;
  let campReached = false;
  const breaches: Cell[] = [];

  const countsOf = (list: readonly Squad[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const s of list) if (s.alive) out[s.unit] = (out[s.unit] ?? 0) + count(s);
    return out;
  };

  log({ t: 0, type: 'phase', phase: 'approach' });
  if (defenderTotal0 === 0 || attackerTotal0 === 0) {
    ending = defenderTotal0 === 0 ? 'no_defenders' : 'attackers_wiped';
    endTick = 0;
  } else {
    for (tick = 1; tick <= SIEGE.ticks; tick++) {
      luckA = 1000 + rng.int(-SIEGE.luckPermille, SIEGE.luckPermille);
      luckD = 1000 + rng.int(-SIEGE.luckPermille, SIEGE.luckPermille);
      pend.clear();
      pendStruct.clear();
      patches.length = 0;
      for (const st of structs) if (st.group === 'gate' && st.openUntil === tick - 1) bump();
      const arriving = attackers.filter((x) => x.spawnTick === tick);
      arriving.forEach((s, k) => {
        s.spawned = true;
        const at = spawnAt.get(s.i) ?? spawnCell(side, k);
        s.c = at.c;
        s.r = at.r;
        infos[s.i] = { ...(infos[s.i] as SquadInfo), col: at.c, row: at.r };
        log({ t: tick, type: 'spawn', squad: s.id, col: s.c, row: s.r });
      });

      const liveD = defenders.filter(livePos);
      const ambushing = firstStrike(attackers, liveD);
      const liveA = attackers.filter(livePos);
      const visibleD = ambushStance
        ? liveD.filter((s) => ambushSpent.has(s.i) || UNITS[s.unit].attack <= 0)
        : liveD;
      if (region && liveA.some(inCastle)) campReached = true;
      const { target: T, moatCell } = trace();
      const helpers = (): Squad[] => liveA.filter((x) => isSiege(x.unit) || x.unit === 'digger');
      const siegeAlive = attackers.some((s) => s.alive && (isSiege(s.unit) || s.unit === 'digger'));
      const walkField = field('walk', castleGoals);
      const climbField = field('climb', castleGoals);
      const breakField = field('break', castleGoals);

      // Attackers.
      for (const s of liveA) {
        const here = idxOf(s.c, s.r);
        const foe = pickTarget(s, rangeOf(s), visibleD, false);
        const nearby = pickTarget(
          s,
          campReached ? W * 2 : openField ? OPEN_FIELD.engageRange : 0,
          visibleD,
          false,
        );
        const pathToFight = nearby ? field('walk', [idxOf(nearby.c, nearby.r)]) : walkField;
        if (s.unit === 'ladders') {
          if (s.deployed) continue;
          const walls = structs.filter((w) => alive(w) && w.kind === 'wall_wood' && w.ladder < 0);
          const goal = T && T.kind === 'wall_wood' && T.ladder < 0 ? T : [...walls].sort(byDistance(s))[0];
          if (!goal) continue;
          if (dist(s, goal) <= 1) {
            s.deployed = true;
            goal.ladder = s.i;
            bump();
            log({ t: tick, type: 'ladder', squad: s.id, col: goal.c, row: goal.r });
          } else advance(s, field('break', [goal.idx]), 'break');
          continue;
        }
        if (s.unit === 'digger') {
          if (moatCell < 0) continue;
          const mc: Cell = { c: colOf(moatCell), r: rowOf(moatCell) };
          if (dist(s, mc) <= 1) {
            const total = (moatFill.get(moatCell) ?? 0) + count(s) * SIEGE.moat.fillPerDiggerPerTick;
            moatFill.set(moatCell, total);
            if (total >= SIEGE.moat.fillPoints) {
              log({ t: tick, type: 'moat_filled', squad: s.id, col: mc.c, row: mc.r });
              bump();
            }
          } else advance(s, field('walk', [moatCell]), 'walk');
          continue;
        }
        if (s.unit === 'ram') {
          if (T) {
            const r = advance(s, breakField, 'break');
            const adj = structsInRange(s, 1).sort(
              (a, b) => (a.group === 'gate' ? 0 : 1) - (b.group === 'gate' ? 0 : 1) || a.idx - b.idx,
            )[0];
            if (!r.moved && adj) hitStruct(s, adj);
            else if (!r.moved && foe) attackUnits(s, foe);
          } else if (foe) attackUnits(s, foe);
          else advance(s, pathToFight, 'walk');
          continue;
        }
        if (s.unit === 'catapult') {
          const reach = structsInRange(s, SIEGE.range.catapult);
          let pick: Struct | undefined;
          const planned = planTarget ? structHere(idxOf(planTarget.col, planTarget.row)) : undefined;
          const followPlan = planned !== undefined && alive(planned);
          if (followPlan && reach.includes(planned)) pick = planned;
          else if (followPlan) pick = undefined;
          else if (priority === 'towers')
            pick = reach.filter((x) => x.group === 'tower').sort(byDistance(s))[0];
          else if (priority === 'gate') pick = reach.filter((x) => x.group === 'gate').sort(byDistance(s))[0];
          else pick = reach.filter((x) => x.group === 'wall').sort((a, b) => a.hp - b.hp || a.idx - b.idx)[0];
          if (!pick && T && reach.includes(T)) pick = T;
          if (!pick && T && !followPlan) pick = reach.sort(byDistance(s))[0];
          if (pick) hitStruct(s, pick);
          else if (T) {
            const nearTower = priority === 'towers' ? towers.filter(alive).sort(byDistance(s))[0] : undefined;
            advance(s, nearTower ? field('break', [nearTower.idx]) : breakField, 'break');
          } else if (foe) attackUnits(s, foe);
          else advance(s, pathToFight, 'walk');
          continue;
        }
        // Infantry, archers, knights.
        const walkable = walkField[here] !== INF;
        const climbable = UNITS[s.unit].canClimbWalls && climbField[here] !== INF;
        const breaker = !siegeAlive && SIEGE.structInfantry.includes(s.unit);
        if (walkable || climbable) {
          if (foe) attackUnits(s, foe);
          else advance(s, walkable ? pathToFight : climbField, walkable ? 'walk' : 'climb');
        } else if (breaker) {
          const r = advance(s, breakField, 'break');
          const adj = structsInRange(s, 1)[0];
          if (!r.moved && adj) hitStruct(s, adj);
          else if (!r.moved && foe) attackUnits(s, foe);
        } else if (foe) attackUnits(s, foe);
        else if (siegeAlive) {
          const mate = helpers().sort((a, b) => dist(s, a) - dist(s, b) || a.i - b.i)[0];
          if (mate && dist(s, mate) > 2) advance(s, field('walk', [idxOf(mate.c, mate.r)]), 'walk');
        }
      }

      // Defenders.
      const breached = breaches.length > 0 || structs.some((st) => st.ladder >= 0);
      for (const s of liveD) {
        if (ambushing.has(s.i)) continue;
        const foe = pickTarget(s, rangeOf(s), liveA, rule.archersTargetSiege && s.unit === 'archer');
        if (region) {
          if (foe) attackUnits(s, foe);
          else {
            // Positions cover their approaches until an enemy reaches the camp.
            const intruder = pickTarget(
              s,
              campReached ? W * 2 : openField ? OPEN_FIELD.engageRange : 0,
              liveA,
              false,
            );
            const goal = intruder ?? s.home;
            if (dist(s, goal) > 0) advance(s, field('def', [idxOf(goal.c, goal.r)]), 'def');
          }
          continue;
        }
        if (s.role !== 'reserve') {
          if (foe) attackUnits(s, foe);
          else if (breached) {
            // Once the enemy is in, wall and gate troops come down to fight; with none near they return to their post.
            const near = pickTarget(s, SIEGE.sallyRange, liveA, false);
            const goal = near ?? s.home;
            if (!(goal.c === s.c && goal.r === s.r)) advance(s, field('def', [idxOf(goal.c, goal.r)]), 'def');
          }
          continue;
        }
        // Knight sortie against thinly escorted siege units.
        if (rule.cavalrySortie && s.unit === 'knight' && s.sortie !== 'done') {
          let tgt: Squad | undefined = s.sortieTarget >= 0 ? (squads[s.sortieTarget] as Squad) : undefined;
          if (tgt && !livePos(tgt)) tgt = undefined;
          if (!tgt && s.sortie === 'home') {
            tgt = liveA
              .filter((x) => isSiege(x.unit))
              .filter((x) => {
                const escort = liveA
                  .filter((e) => !isSiege(e.unit) && e.unit !== 'digger' && dist(e, x) <= 4)
                  .reduce((a, e) => a + count(e), 0);
                return escort <= rule.sortieMaxEscortPerSiege * count(x);
              })
              .sort((a, b) => dist(s, a) - dist(s, b) || a.i - b.i)[0];
          }
          if (tgt && s.hp * 2 >= s.hpMax) {
            s.sortie = 'out';
            s.sortieTarget = tgt.i;
          } else if (s.sortie === 'out') {
            s.sortie = 'done';
            s.sortieTarget = -1;
          }
        }
        if (s.sortie === 'out') {
          const tgt = squads[s.sortieTarget] as Squad;
          const hit = pickTarget(s, rangeOf(s), liveA, true);
          if (hit) attackUnits(s, hit);
          else advance(s, field('def', [idxOf(tgt.c, tgt.r)]), 'def');
          continue;
        }
        if (foe) {
          attackUnits(s, foe);
          continue;
        }
        let goal: Cell | undefined;
        if (rule.reserveToBreach && breaches.length > 0) goal = breaches[0];
        else goal = pickTarget(s, SIEGE.reserveEngageRange, liveA, false) ?? s.home;
        if (goal && !(goal.c === s.c && goal.r === s.r))
          advance(s, field('def', [idxOf(goal.c, goal.r)]), 'def');
      }

      // Towers and oil.
      for (const tw of towers) {
        if (!alive(tw)) continue;
        const foe = pickTarget(tw, SIEGE.tower.range, liveA, rule.archersTargetSiege);
        if (!foe) continue;
        const dmg = Math.floor((SIEGE.tower.damage * luckD) / 1000);
        hurt(foe, dmg);
        tw.dealt += dmg;
        const e: SiegeEvent = {
          t: tick,
          type: 'shoot',
          tower: { col: tw.c, row: tw.r },
          target: foe.id,
          damage: dmg,
          left: 0,
        };
        log(e);
        patches.push({ e, s: foe });
      }
      for (const tr of traps) {
        if (tr.kind !== 'oil') continue;
        if (tr.cooldown > 0) tr.cooldown--;
        if (tr.charges <= 0 || tr.cooldown > 0) continue;
        const hit = liveA.filter((a) => dist(a, tr) <= SIEGE.oil.range);
        if (hit.length === 0) continue;
        tr.charges--;
        tr.cooldown = SIEGE.oil.cooldownTicks;
        for (const a of hit) {
          const dmg = count(a) * SIEGE.oil.damagePerUnit;
          hurt(a, dmg);
          const e: SiegeEvent = {
            t: tick,
            type: 'trap',
            kind: 'oil',
            col: tr.c,
            row: tr.r,
            squad: a.id,
            damage: dmg,
            left: 0,
          };
          log(e);
          patches.push({ e, s: a });
        }
      }

      // Damage lands together.
      for (const [si, dmg] of [...pendStruct.entries()].sort((a, b) => a[0] - b[0])) {
        const st = structHere(si) as Struct;
        st.hp -= dmg;
        st.taken += dmg;
        setPhase('siege');
        if (st.hp <= 0 && st.destroyedAt === undefined) {
          st.hp = 0;
          st.destroyedAt = tick;
          breaches.push({ c: st.c, r: st.r });
          log({ t: tick, type: 'breach', col: st.c, row: st.r, kind: st.kind });
          bump();
        }
      }
      for (const [k, dmg] of [...pend.entries()].sort((a, b) => a[0] - b[0])) {
        const s = squads[k] as Squad;
        if (!s.alive) continue;
        s.hp -= dmg;
        if (s.hp <= 0) {
          s.hp = 0;
          s.alive = false;
          log({ t: tick, type: 'squad_lost', squad: s.id, side: s.side });
          if (s.unit === 'ladders') bump();
        }
      }
      for (const p of patches) {
        if (p.s && 'left' in p.e) p.e.left = count(p.s);
        if (p.st && p.e.type === 'wall_hit') p.e.hp = p.st.hp;
      }

      // Phases.
      const aliveA = attackers.filter((s) => s.alive);
      const aliveD = defenders.filter((s) => s.alive);
      const onField = aliveA.filter((s) => s.spawned);
      const open = structs.length === 0 || breaches.length > 0 || structs.some((s) => s.ladder >= 0);
      if (open && onField.some((s) => dist(s, castleCentre) <= 12)) setPhase('assault');
      if (open && onField.some((s) => s.c >= 1 && s.c <= GRID - 2 && s.r >= 1 && s.r <= GRID - 2))
        setPhase('inside');

      // End checks.
      const lostShare = 1 - sumUnits(countsOf(attackers)) / attackerTotal0;
      if (aliveD.length === 0) {
        ending = 'defenders_wiped';
        endTick = tick;
        break;
      }
      if (aliveA.length === 0) {
        ending = 'attackers_wiped';
        endTick = tick;
        break;
      }
      const retreatAt = plan.retreatLossShare ?? (openField ? OPEN_FIELD.attackerRetreatShare : undefined);
      if (retreatAt !== undefined && lostShare >= retreatAt) {
        log({ t: tick, type: 'retreat', lostShare: Math.round(lostShare * 1000) / 1000 });
        ending = 'retreat';
        endTick = tick;
        break;
      }
      const fallbackAt =
        region?.stance === 'delay'
          ? region.fallbackLossPct
          : openField && !region?.playerStance
            ? OPEN_FIELD.defenderRetreatShare * 100
            : undefined;
      if (fallbackAt !== undefined) {
        const lost = defenderTotal0 - sumUnits(countsOf(defenders));
        if (lost * 100 >= defenderTotal0 * fallbackAt) {
          log({ t: tick, type: 'retreat', side: 'defender', lostShare: lost / defenderTotal0 });
          ending = 'defender_retreat';
          endTick = tick;
          break;
        }
      }
      if (region) continue;
      const attackersIn = onField.filter((s) => inCastle(s) && !isSiege(s.unit)).length;
      const guarded = aliveD.some((s) => dist(s, castleCentre) <= SIEGE.castleGuardRange);
      captured = attackersIn > 0 && !guarded ? captured + 1 : 0;
      if (captured >= SIEGE.captureTicks) {
        ending = 'castle_taken';
        endTick = tick;
        break;
      }
    }
  }

  const attackerWon =
    ending === 'no_defenders' ||
    ending === 'defenders_wiped' ||
    ending === 'castle_taken' ||
    ending === 'defender_retreat';
  tick = endTick;
  setPhase('result');
  log({ t: endTick, type: 'end', outcome: attackerWon ? 'attacker_won' : 'defender_won', ending });

  const summary: StructureSummary[] = structs.map((s) => ({
    col: s.c,
    row: s.r,
    kind: s.kind,
    maxHp: s.maxHp,
    hp: s.hp,
    damageTaken: s.taken,
    damageDealt: s.dealt,
    ...(s.destroyedAt !== undefined ? { destroyedAt: s.destroyedAt } : {}),
  }));
  return {
    result: attackerWon ? 'attacker_won' : 'defender_won',
    log: {
      version: 2,
      ticks: SIEGE.ticks,
      terrain: defenceRules.terrain,
      ...(region
        ? {
            field: {
              stance: region.stance,
              positions: region.posts.map(({ id, kind, col, row }) => ({ id, kind, col, row })),
              ...(moat.size ? { moat: [...moat].map((idx) => ({ col: colOf(idx), row: rowOf(idx) })) } : {}),
            },
          }
        : {}),
      margin: SIEGE.margin,
      side,
      squads: infos,
      attackerBefore: attackerUnits,
      defenderBefore: defenderUnits,
      attackerAfter: countsOf(attackers),
      defenderAfter: countsOf(defenders),
      events,
      structures: summary,
      outcome: attackerWon ? 'attacker_won' : 'defender_won',
      ending,
      endTick,
    },
  };
}
