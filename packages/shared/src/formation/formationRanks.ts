/**
 * Tactical Ranks formations (owner decision 2026-12-21; timing 2026-12-23):
 * Up to 100 soldiers split into 1–8 squads (`{ unit, count, rows, x, y, angle?, order?, cue?, pincer? }`) in the side's OWN
 * 400×540 deploy frame (bottom half y = 282..520, facing 0° north).
 *
 * - Minimum 5 soldiers per squad (unless total count of that unit type in the roster is < 5) prevents 1-man decoys.
 * - Region garrison cap is 150 (100 fighting + up to 50 reserve); attack army cap is 100.
 * - 4 one-tap quick plans (`balanced`, `shield_wall`, `flank`, `guard_bows`) work with any troop roster & terrain.
 * - Templates store per-unit shares + geometry + orders so they expand cleanly to any garrison count.
 */
import { z } from 'zod';
import { V6X_TYPES, type V6xTerrain } from '../config/battleSimHex.ts';
import { BATTLE_SIM_RANKS, terrainBoundsRanks } from '../config/battleSimRanks.ts';
import { RANKS_TARGETS } from '../config/battleBrain.ts';
import { FORMATION, FORMATION_V6 } from '../config/formation.ts';
import type { RegionKit } from '../season/battleKit.ts';
import { ALL_TRAP_IDS, LOADOUT_V12 } from '../config/loadoutV12.ts';
import { V6_LEVELS, V6_START_LEVEL, V6_UNITS, isV6Unit, type V6Unit } from '../config/v6Units.ts';
import { ranksSquadDepth, ranksSquadWidth } from '../battle/ranks/sim.ts';
import type {
  CombatRanksSquadInput,
  CombatRanksTrapPlacement,
  RanksCue,
  RanksTarget,
  RanksOrder,
} from '../battle/ranks/types.ts';
import {
  LinkTemplateCommand,
  cleanCountsV6,
  pickFightersV6,
  totalV6,
  type CountsV6,
  type FormationKind,
  type LevelsV6,
} from './formationV6.ts';

export type RanksFormationError =
  | 'formation_too_many_squads'
  | 'formation_bad_cell'
  | 'formation_bad_size'
  | 'formation_not_enough_troops'
  | 'formation_empty';

export type RanksQuickPlanId = 'balanced' | 'shield_wall' | 'flank' | 'guard_bows';

export interface RanksQuickPlanDef {
  readonly id: RanksQuickPlanId;
  readonly nameAr: string;
  readonly hintAr: string;
}

export const RANKS_QUICK_PLANS: readonly RanksQuickPlanDef[] = [
  { id: 'balanced', nameAr: 'متوازن', hintAr: 'دروع قدام، فرسان على الجنبين، رماة ورا' },
  { id: 'shield_wall', nameAr: 'جدار دروع', hintAr: 'صف أمامي عميق وثابت يمتص الصدمات' },
  { id: 'flank', nameAr: 'التفاف', hintAr: 'فرسان بتلف من الشمال على رماة العدو' },
  { id: 'guard_bows', nameAr: 'حماية رماة', hintAr: 'رماح مخصصة لحراسة الصف الخلفي' },
] as const;

export interface RanksFormationSquad {
  readonly unit: V6Unit;
  readonly count: number;
  readonly rows: number;
  /** Own deploy frame: integers x in 0..400, y in 282..520. */
  readonly x: number;
  readonly y: number;
  /** Facing in degrees (0 = north/forward), normalized 0..359. */
  readonly angle?: number | undefined;
  readonly order?: RanksOrder | undefined;
  /** When the squad moves off (undefined = at once). */
  readonly cue?: RanksCue | undefined;
  /** The squad divides in two and goes round both sides; stands instead of an order. */
  readonly pincer?: true | undefined;
  /** Which enemies it goes for first. */
  readonly target?: RanksTarget | undefined;
}

export interface RanksTemplateSquad {
  readonly unit: V6Unit;
  /** Fraction of that unit type's battle pool placed into this squad (per unit, shares sum to <= 1). */
  readonly share: number;
  readonly rows: number;
  readonly x: number;
  readonly y: number;
  readonly angle?: number | undefined;
  readonly order?: RanksOrder | undefined;
  readonly cue?: RanksCue | undefined;
  readonly pincer?: true | undefined;
  readonly target?: RanksTarget | undefined;
}

export const RANKS_CUES = [
  'contact',
  'late',
  'near',
  'shaken',
  'broken',
  'horse',
] as const satisfies readonly RanksCue[];

/** The timing part of a squad's plan, without empty fields. */
/** Orders of seasons with `config.battlePlan` only. */
export const usesBattlePlan = (squads: readonly Pick<RanksFormationSquad, 'cue' | 'target'>[]): boolean =>
  squads.some((s) => !!s.target || s.cue === 'broken' || s.cue === 'horse');

const timingOf = (s: {
  readonly cue?: RanksCue | undefined;
  readonly pincer?: true | undefined;
  readonly target?: RanksTarget | undefined;
}) => ({
  ...(s.target ? { target: s.target } : {}),
  ...(s.cue !== undefined ? { cue: s.cue } : {}),
  ...(s.pincer ? { pincer: true as const } : {}),
});

/** A cue the rules know, and no order next to the divide order. */
const validTiming = (s: {
  readonly order?: RanksOrder | undefined;
  readonly cue?: RanksCue | undefined;
  readonly pincer?: true | undefined;
}): boolean =>
  (s.cue === undefined || RANKS_CUES.includes(s.cue)) &&
  (s.pincer === undefined || (s.pincer === true && s.order === undefined));

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const normAngle = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

export function countsOfRanks(
  squads: readonly { readonly unit: V6Unit; readonly count: number }[],
): CountsV6 {
  const out: CountsV6 = {};
  for (const s of squads) {
    if (s.count > 0) out[s.unit] = (out[s.unit] ?? 0) + s.count;
  }
  return out;
}

export const squadWidthRanks = (s: {
  readonly count: number;
  readonly rows: number;
  readonly angle?: number | undefined;
}) => ranksSquadWidth({ n: s.count, rows: s.rows, ...(s.angle !== undefined ? { angle: s.angle } : {}) });

export const squadDepthRanks = (s: {
  readonly count: number;
  readonly rows: number;
  readonly angle?: number | undefined;
}) => ranksSquadDepth({ n: s.count, rows: s.rows, ...(s.angle !== undefined ? { angle: s.angle } : {}) });

export function squadsOverlapRanks(a: RanksFormationSquad, b: RanksFormationSquad): boolean {
  if (a === b) return false;
  return (
    Math.abs(a.x - b.x) < (squadWidthRanks(a) + squadWidthRanks(b)) / 2 + 2 &&
    Math.abs(a.y - b.y) < (squadDepthRanks(a) + squadDepthRanks(b)) / 2 + 8
  );
}

/** Clamps a single squad cleanly into the player's own deploy zone for `terrain`. */
export function placeSquadRanks(s: RanksFormationSquad, terrain: V6xTerrain = 'plain'): RanksFormationSquad {
  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const pad = BATTLE_SIM_RANKS.deploy.pad;
  const maxWidth = xMax - xMin - pad * 2;
  const maxCols = Math.max(
    1,
    Math.min(BATTLE_SIM_RANKS.maxCols, Math.floor(maxWidth / BATTLE_SIM_RANKS.fileWidth)),
  );
  const count = Math.max(1, Math.round(s.count));
  let rows = clamp(Math.round(s.rows), Math.ceil(count / maxCols), Math.min(BATTLE_SIM_RANKS.maxRows, count));
  const angle = s.angle !== undefined ? normAngle(s.angle) : 0;

  while (
    (ranksSquadDepth({ n: count, rows, angle }) >
      BATTLE_SIM_RANKS.deploy.yMax - BATTLE_SIM_RANKS.deploy.yMin ||
      ranksSquadWidth({ n: count, rows, angle }) > maxWidth) &&
    rows < Math.min(BATTLE_SIM_RANKS.maxRows, count)
  ) {
    rows += 1;
  }

  const hw = ranksSquadWidth({ n: count, rows, angle }) / 2;
  const hd = ranksSquadDepth({ n: count, rows, angle }) / 2;
  const x = Math.round(clamp(s.x, xMin + pad + hw, xMax - pad - hw));
  const y = Math.round(clamp(s.y, BATTLE_SIM_RANKS.deploy.yMin + hd, BATTLE_SIM_RANKS.deploy.yMax - hd));

  return {
    unit: s.unit,
    count,
    rows,
    x,
    y,
    ...(angle !== 0 ? { angle } : {}),
    ...(s.order !== undefined ? { order: s.order } : {}),
    ...timingOf(s),
  };
}

/** Fits an entire own-frame team into `terrain` without overlaps (e.g. Mountain narrow canyon pass). */
export function fitTeamToTerrainRanks(
  team: readonly RanksFormationSquad[],
  terrain: V6xTerrain = 'plain',
): RanksFormationSquad[] {
  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const pad = BATTLE_SIM_RANKS.deploy.pad;
  const minX = xMin + pad;
  const maxX = xMax - pad;
  const minY = BATTLE_SIM_RANKS.deploy.yMin;
  const maxY = BATTLE_SIM_RANKS.deploy.yMax;
  const scale = xMin === 0 && xMax === BATTLE_SIM_RANKS.width ? 1 : (maxX - minX - 24) / 364;

  const out = team.map((u) =>
    placeSquadRanks(
      {
        ...u,
        x: scale === 1 ? u.x : Math.round(200 + (u.x - 200) * scale),
      },
      terrain,
    ),
  );

  for (let pass = 0; pass < 28; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i] as RanksFormationSquad;
        const b = out[j] as RanksFormationSquad;
        const needX = (squadWidthRanks(a) + squadWidthRanks(b)) / 2 + 4;
        const needY = (squadDepthRanks(a) + squadDepthRanks(b)) / 2 + 10;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) < needX && Math.abs(dy) < needY) {
          moved = true;
          const pushX = (needX - Math.abs(dx)) / 2 + 1;
          const pushY = (needY - Math.abs(dy)) / 2 + 1;
          let ax = a.x;
          let ay = a.y;
          let bx = b.x;
          let by = b.y;
          if (Math.abs(dx) / needX >= Math.abs(dy) / needY) {
            const dir = dx >= 0 ? 1 : -1;
            ax -= dir * pushX;
            bx += dir * pushX;
          } else {
            const dir = dy >= 0 ? 1 : -1;
            ay -= dir * pushY;
            by += dir * pushY;
          }
          const ahw = squadWidthRanks(a) / 2;
          const ahd = squadDepthRanks(a) / 2;
          const bhw = squadWidthRanks(b) / 2;
          const bhd = squadDepthRanks(b) / 2;
          out[i] = {
            ...a,
            x: Math.round(clamp(ax, minX + ahw, maxX - ahw)),
            y: Math.round(clamp(ay, minY + ahd, maxY - ahd)),
          };
          out[j] = {
            ...b,
            x: Math.round(clamp(bx, minX + bhw, maxX - bhw)),
            y: Math.round(clamp(by, minY + bhd, maxY - bhd)),
          };
        }
      }
    }
    if (!moved) break;
  }

  return out;
}

/** Interactive drag handles around a selected squad (shared between editor tests & Phaser scene). */
export function squadHandlesRanks(s: RanksFormationSquad, terrain: V6xTerrain = 'plain') {
  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const side = s.x > 200 ? -1 : 1;
  const hMin = Math.max(22, xMin + 16);
  const hMax = Math.min(378, xMax - 16);
  const x = clamp(s.x, hMin, hMax);
  const y = clamp(s.y, 298, 510);
  const w = squadWidthRanks(s);
  const d = squadDepthRanks(s);
  const bottom = s.y + d / 2 + 37;
  const crowded = bottom > 516 && (x < hMin + 50 || x > hMax - 50);
  return [
    { mode: 'turn' as const, x, y: Math.max(288, s.y - d / 2 - 30), label: '↻' },
    { mode: 'width' as const, x: clamp(s.x + side * (w / 2 + 27), hMin, hMax), y, label: '↔' },
    {
      mode: 'depth' as const,
      x: crowded ? clamp(x + side * 105, hMin, hMax) : bottom > 516 ? clamp(x - side * 50, hMin, hMax) : x,
      y: crowded ? y : Math.min(516, bottom),
      label: '↕',
    },
  ] as const;
}

export type RanksReshapeMode = 'move' | 'turn' | 'width' | 'depth';

export function reshapeSquadRanks(
  start: RanksFormationSquad,
  mode: RanksReshapeMode,
  dx: number,
  dy: number,
  terrain: V6xTerrain = 'plain',
): RanksFormationSquad {
  let x = start.x;
  let y = start.y;
  let rows = start.rows;
  let angle = start.angle ?? 0;

  if (mode === 'move') {
    x += dx;
    y += dy;
  } else if (mode === 'turn') {
    angle = normAngle(angle + Math.round(dx / 12) * 15);
  } else if (mode === 'depth') {
    rows += Math.round(dy / 10);
  } else if (mode === 'width') {
    const cols = clamp(
      Math.ceil(start.count / start.rows) + Math.round((dx * (start.x > 200 ? -1 : 1)) / 9),
      1,
      start.count,
    );
    if (cols !== Math.ceil(start.count / start.rows)) {
      let best = Infinity;
      for (let r = 1; r <= Math.min(BATTLE_SIM_RANKS.maxRows, start.count); r++) {
        const error = Math.abs(Math.ceil(start.count / r) - cols) + Math.abs(r - start.rows) * 0.001;
        if (error < best) {
          rows = r;
          best = error;
        }
      }
    }
  }

  return placeSquadRanks(
    {
      ...start,
      x,
      y,
      rows,
      ...(angle !== 0 ? { angle } : { angle: undefined }),
    },
    terrain,
  );
}

/** Disbands squad `index` and repairs any `{ protect: j }` references on remaining squads. */
export function disbandSquadRanks(
  squads: readonly RanksFormationSquad[],
  index: number,
): RanksFormationSquad[] {
  return squads
    .filter((_, i) => i !== index)
    .map((s) => {
      if (typeof s.order !== 'object') return s;
      if (s.order.protect === index) {
        const rest = { ...s };
        delete rest.order;
        return rest;
      }
      if (s.order.protect > index) {
        return { ...s, order: { protect: s.order.protect - 1 } };
      }
      return s;
    });
}

// ------------------------------------------------------------------------------------------- validation

function validOrder(order: RanksOrder | undefined, squadIndex: number, squadCount: number): boolean {
  if (order === undefined) return true;
  if (order === 'hold' || order === 'attack' || order === 'left' || order === 'right') return true;
  if (typeof order === 'object' && Number.isInteger(order.protect)) {
    return order.protect >= 0 && order.protect < squadCount && order.protect !== squadIndex;
  }
  return false;
}

export interface ValidateInputRanks {
  readonly squads: readonly RanksFormationSquad[];
  readonly kind: FormationKind;
  readonly terrain?: V6xTerrain;
  /** Roster standing in the region or army; squads may not exceed it. Omitted = skip roster check. */
  readonly available?: CountsV6;
}

export function validateFormationRanks(input: ValidateInputRanks): RanksFormationError | null {
  const { squads, kind, terrain = 'plain', available } = input;
  if (squads.length > FORMATION_V6.maxSquads) return 'formation_too_many_squads';
  if (kind === 'attack' && squads.length === 0) return 'formation_empty';

  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const used = countsOfRanks(squads);
  const totalSoldiers = totalV6(used);
  if (totalSoldiers > FORMATION_V6.maxFighters) return 'formation_too_many_squads';

  for (let i = 0; i < squads.length; i++) {
    const s = squads[i] as RanksFormationSquad;
    if (!isV6Unit(s.unit)) return 'formation_bad_cell';
    if (!Number.isInteger(s.count) || s.count < 1 || s.count > FORMATION_V6.maxFighters)
      return 'formation_bad_size';
    if (!Number.isInteger(s.rows) || s.rows < 1 || s.rows > Math.min(BATTLE_SIM_RANKS.maxRows, s.count)) {
      return 'formation_bad_cell';
    }
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y)) return 'formation_bad_cell';
    if (
      s.x < xMin ||
      s.x > xMax ||
      s.y < BATTLE_SIM_RANKS.deploy.yMin ||
      s.y > BATTLE_SIM_RANKS.deploy.yMax
    ) {
      return 'formation_bad_cell';
    }
    if (s.angle !== undefined && (!Number.isInteger(s.angle) || s.angle < 0 || s.angle >= 360)) {
      return 'formation_bad_cell';
    }
    if (!validOrder(s.order, i, squads.length) || !validTiming(s)) return 'formation_bad_cell';

    // Minimum 5 soldiers per squad unless total of this unit type in roster/formation is < 5 (anti-decoy rule).
    const typePool = available ? (available[s.unit] ?? 0) : (used[s.unit] ?? 0);
    if (typePool >= FORMATION_V6.minSquadSize && s.count < FORMATION_V6.minSquadSize) {
      return 'formation_bad_size';
    }
    if (typePool < FORMATION_V6.minSquadSize && squads.filter((o) => o.unit === s.unit).length > 1) {
      return 'formation_bad_size';
    }
  }

  for (let i = 0; i < squads.length; i++) {
    for (let j = i + 1; j < squads.length; j++) {
      if (squadsOverlapRanks(squads[i] as RanksFormationSquad, squads[j] as RanksFormationSquad))
        return 'formation_bad_cell';
    }
  }

  if (available) {
    for (const u of V6_UNITS) {
      if ((used[u] ?? 0) > (available[u] ?? 0)) return 'formation_not_enough_troops';
    }
  }

  return null;
}

export function validateTrapPlacementRanks(
  trap: CombatRanksTrapPlacement,
  terrain: V6xTerrain = 'plain',
): boolean {
  if (!(ALL_TRAP_IDS as readonly string[]).includes(trap.id)) return false;
  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const z = LOADOUT_V12.trapZoneRanks;
  return (
    Number.isInteger(trap.x) &&
    Number.isInteger(trap.y) &&
    trap.x >= Math.max(z.xMin, xMin + 10) &&
    trap.x <= Math.min(z.xMax, xMax - 10) &&
    trap.y >= z.yMin &&
    trap.y <= z.yMax
  );
}

// ------------------------------------------------------------------------------------------- auto-deploy & quick plans

function defaultRowsFor(unit: V6Unit, count: number, plan: RanksQuickPlanId): number {
  if (count <= 2) return 1;
  if (unit === 'shieldbearer') return Math.min(count, plan === 'shield_wall' ? 5 : 4);
  if (unit === 'halberdier') return Math.min(count, plan === 'shield_wall' ? 4 : 3);
  if (unit === 'swordsman') return Math.min(count, 4);
  if (unit === 'cavalry') return Math.min(count, plan === 'flank' ? 2 : 3);
  return Math.min(count, 3);
}

const BACK_UNITS: readonly V6Unit[] = ['archer', 'sapper', 'hakim'];
const FRONT_ORDER: readonly V6Unit[] = ['shieldbearer', 'swordsman', 'halberdier'];

type PlanOrder = 'hold' | 'attack' | 'left' | 'right';

/** Where one quick plan puts each role, in the side's own deploy frame. */
export interface RanksPlanLayout {
  /** Ranks deep per kind of soldier. */
  readonly rows: Readonly<Partial<Record<V6Unit, number>>>;
  /** Front line, left to right, and its depth. */
  readonly front: {
    readonly units: readonly V6Unit[];
    readonly x: readonly [number, number];
    readonly y: number;
    readonly order: Readonly<Partial<Record<V6Unit, PlanOrder>>>;
  };
  /** One entry per cavalry squad; a single squad takes the first. */
  readonly cavalry: readonly { readonly x: number; readonly y: number; readonly order?: PlanOrder }[];
  readonly back: {
    readonly x: readonly [number, number];
    readonly y: number;
    readonly healerY: number;
    readonly order?: PlanOrder;
  };
  /** A kind held back to protect the archers, if the roster has both. */
  readonly guard?: { readonly unit: V6Unit; readonly y: number };
}

export type RanksPlanLayouts = Readonly<Record<RanksQuickPlanId, RanksPlanLayout>>;

const DEFAULT_ROWS: Readonly<Partial<Record<V6Unit, number>>> = {
  shieldbearer: 4,
  halberdier: 3,
  swordsman: 4,
  cavalry: 3,
  archer: 3,
  sapper: 3,
  hakim: 3,
};

/** The one-tap quick plans. */
export const RANKS_PLAN_LAYOUTS: RanksPlanLayouts = {
  balanced: {
    rows: DEFAULT_ROWS,
    front: { units: FRONT_ORDER, x: [110, 290], y: 332, order: { swordsman: 'attack' } },
    cavalry: [
      { x: 45, y: 374 },
      { x: 355, y: 374 },
    ],
    back: { x: [110, 290], y: 456, healerY: 462 },
  },
  shield_wall: {
    rows: { ...DEFAULT_ROWS, shieldbearer: 5, halberdier: 4 },
    front: {
      units: FRONT_ORDER,
      x: [90, 310],
      y: 326,
      order: { shieldbearer: 'hold', halberdier: 'hold', swordsman: 'hold' },
    },
    cavalry: [
      { x: 45, y: 374 },
      { x: 355, y: 374 },
    ],
    back: { x: [110, 290], y: 420, healerY: 462 },
  },
  flank: {
    rows: { ...DEFAULT_ROWS, cavalry: 2 },
    front: { units: FRONT_ORDER, x: [110, 290], y: 326, order: {} },
    cavalry: [
      { x: 44, y: 316, order: 'left' },
      { x: 356, y: 382 },
    ],
    back: { x: [110, 290], y: 456, healerY: 462 },
  },
  guard_bows: {
    rows: DEFAULT_ROWS,
    front: {
      units: ['shieldbearer', 'swordsman'],
      x: [90, 310],
      y: 332,
      order: { shieldbearer: 'hold' },
    },
    cavalry: [
      { x: 45, y: 374 },
      { x: 355, y: 374 },
    ],
    back: { x: [150, 250], y: 420, healerY: 462 },
    guard: { unit: 'halberdier', y: 384 },
  },
};

/** Fits a team to the ground; while squads still overlap, stands them deeper (and so narrower). */
function fitDeeper(team: readonly RanksFormationSquad[], terrain: V6xTerrain): RanksFormationSquad[] {
  let squads = team;
  for (let extra = 0; ; extra++) {
    const out = fitTeamToTerrainRanks(squads, terrain);
    const clash = out.some((a, i) => out.some((b, j) => j > i && squadsOverlapRanks(a, b)));
    if (!clash || extra >= 4) return out;
    squads = squads.map((s) => ({ ...s, rows: Math.min(s.count, BATTLE_SIM_RANKS.maxRows, s.rows + 1) }));
  }
}

/** The same squads as the default plan, placed by a layout table. */
function layOut(
  raw: readonly { readonly unit: V6Unit; readonly count: number }[],
  layout: RanksPlanLayout,
): RanksFormationSquad[] {
  const spread = (i: number, len: number, [left, right]: readonly [number, number]) =>
    Math.round(len <= 1 ? (left + right) / 2 : left + ((right - left) * i) / (len - 1));
  const squad = (
    item: { readonly unit: V6Unit; readonly count: number },
    x: number,
    y: number,
    order?: RanksOrder,
  ): RanksFormationSquad => ({
    unit: item.unit,
    count: item.count,
    rows: item.count <= 2 ? 1 : Math.min(item.count, layout.rows[item.unit] ?? 3),
    x,
    y,
    ...(order ? { order } : {}),
  });

  const guard = layout.guard;
  const guards = guard ? raw.filter((r) => r.unit === guard.unit) : [];
  const front = raw.filter((r) => layout.front.units.includes(r.unit) && r.unit !== guard?.unit);
  const back = raw.filter((r) => BACK_UNITS.includes(r.unit));

  const out = front.map((item, i) =>
    squad(item, spread(i, front.length, layout.front.x), layout.front.y, layout.front.order[item.unit]),
  );
  raw
    .filter((r) => r.unit === 'cavalry')
    .forEach((item, i) => {
      const spot = layout.cavalry[i % layout.cavalry.length] ?? { x: 45, y: 374 };
      out.push(squad(item, spot.x, spot.y, spot.order));
    });
  const backStart = out.length;
  back.forEach((item, i) => {
    const y = item.unit === 'hakim' ? layout.back.healerY : layout.back.y;
    out.push(
      squad(
        item,
        spread(i, back.length, layout.back.x),
        y,
        item.unit === 'hakim' ? undefined : layout.back.order,
      ),
    );
  });
  const wardIdx = back.findIndex((r) => r.unit === 'archer');
  guards.forEach((item, i) => {
    const order: RanksOrder = wardIdx >= 0 ? { protect: backStart + wardIdx } : 'hold';
    out.push(squad(item, spread(i, guards.length, [160, 240]), guard?.y ?? 404, order));
  });
  return out;
}

/**
 * Picks up to `room` fighting soldiers from `counts` proportionally, while keeping every included
 * unit type at >= `minSquad` whenever the roster owns >= `minSquad` of that type (so auto-deploy,
 * ready plans, templates and garrison fitting always satisfy `validateFormationRanks`'s anti-decoy rule).
 */
export function pickFightersRanks(
  counts: CountsV6,
  room: number = FORMATION_V6.maxFighters,
  minSquad: number = FORMATION_V6.minSquadSize,
): CountsV6 {
  const have = cleanCountsV6(counts);
  const total = totalV6(have);
  if (room <= 0) return {};
  if (total <= room) return have;

  const out: Partial<Record<V6Unit, number>> = { ...pickFightersV6(have, room) };
  if (minSquad <= 1) return out;

  const under = V6_UNITS.filter((u) => {
    const picked = out[u] ?? 0;
    return picked > 0 && picked < minSquad && (have[u] ?? 0) >= minSquad;
  }).sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0) || (have[b] ?? 0) - (have[a] ?? 0));

  for (const u of under) {
    const cur = out[u] ?? 0;
    const need = minSquad - cur;
    if (need <= 0) continue;

    let spare = 0;
    for (const d of V6_UNITS) {
      if (d === u) continue;
      const dn = out[d] ?? 0;
      if ((have[d] ?? 0) >= minSquad && dn > minSquad) spare += dn - minSquad;
    }

    if (spare >= need) {
      for (let k = 0; k < need; k++) {
        let donor: V6Unit | null = null;
        for (const d of V6_UNITS) {
          if (d === u) continue;
          const dn = out[d] ?? 0;
          if ((have[d] ?? 0) >= minSquad && dn > minSquad) {
            if (!donor || dn > (out[donor] ?? 0)) donor = d;
          }
        }
        if (!donor) break;
        out[donor] = (out[donor] ?? 0) - 1;
      }
      out[u] = minSquad;
    } else {
      out[u] = 0;
      for (let k = 0; k < cur; k++) {
        let recipient: V6Unit | null = null;
        for (const d of V6_UNITS) {
          if (d === u) continue;
          const dn = out[d] ?? 0;
          if (dn > 0 && dn < (have[d] ?? 0)) {
            if (!recipient || dn > (out[recipient] ?? 0)) recipient = d;
          }
        }
        if (!recipient) break;
        out[recipient] = (out[recipient] ?? 0) + 1;
      }
    }
  }

  return cleanCountsV6(out);
}

/**
 * Builds a clean tactical Ranks formation (1–8 squads, <= 100 soldiers, min 5/squad when possible)
 * from any roster `counts`, following one of the 4 approved one-tap quick plans.
 */
export function autoFormationRanks(
  counts: CountsV6,
  terrain: V6xTerrain = 'plain',
  plan: RanksQuickPlanId = 'balanced',
  /** One less while a squad of this army hides. */
  maxSquads: number = FORMATION_V6.maxSquads,
): RanksFormationSquad[] {
  const pool = pickFightersRanks(counts, FORMATION_V6.maxFighters);
  const present = V6_UNITS.filter((u) => (pool[u] ?? 0) > 0);
  if (!present.length) return [];

  // Decide how many squads each present type gets (capped at 8 squads total, min 5 per split squad).
  const splits = new Map<V6Unit, number>();
  for (const u of present) splits.set(u, 1);

  const canSplit = (u: V6Unit) => {
    const cur = splits.get(u) ?? 0;
    const total = pool[u] ?? 0;
    const minSplitSize = u === 'cavalry' || u === 'archer' ? 10 : 14;
    return cur > 0 && cur < 2 && total >= Math.max(FORMATION_V6.minSquadSize * (cur + 1), minSplitSize);
  };

  let squadCount = present.length;
  const splitPriority: readonly V6Unit[] =
    plan === 'flank'
      ? ['cavalry', 'shieldbearer', 'archer', 'swordsman', 'halberdier']
      : ['shieldbearer', 'cavalry', 'archer', 'swordsman', 'halberdier'];

  for (const u of splitPriority) {
    if (squadCount >= maxSquads) break;
    if (canSplit(u)) {
      splits.set(u, (splits.get(u) ?? 1) + 1);
      squadCount += 1;
    }
  }

  // Build unpositioned squads split evenly per type.
  const raw: { unit: V6Unit; count: number; copy: number; copies: number }[] = [];
  for (const u of present) {
    const copies = splits.get(u) ?? 1;
    const n = pool[u] ?? 0;
    const base = Math.floor(n / copies);
    const rem = n % copies;
    for (let c = 0; c < copies; c++) {
      raw.push({ unit: u, count: base + (c < rem ? 1 : 0), copy: c, copies });
    }
  }

  return fitDeeper(layOut(raw, RANKS_PLAN_LAYOUTS[plan]), terrain);
}

// ------------------------------------------------------------------------------------------- auto-fit & reserve

export interface FittedRanks {
  readonly squads: RanksFormationSquad[];
  /** Roster not in the formation (the barracks reserve, up to 50). */
  readonly reserve: CountsV6;
}

function distributeByWeight(total: number, weights: readonly number[]): number[] {
  if (total <= 0 || weights.length === 0) return weights.map(() => 0);
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW <= 0) return weights.map(() => 0);
  const exact = weights.map((w, i) => ({ i, q: (w / sumW) * total }));
  const out = exact.map((e) => Math.floor(e.q));
  const rem = total - out.reduce((a, b) => a + b, 0);
  const byFrac = [...exact].sort((a, b) => b.q - Math.floor(b.q) - (a.q - Math.floor(a.q)) || a.i - b.i);
  for (let k = 0; k < rem && k < byFrac.length; k++) {
    const { i } = byFrac[k] as { i: number; q: number };
    out[i] = (out[i] as number) + 1;
  }
  return out;
}

/**
 * Fits a saved Ranks formation to the live garrison/army roster:
 * - Scales existing squads proportionally to the battle pool (<= 100 soldiers) so losses shrink squads
 *   and reinforcements refill them automatically.
 * - Merges any `< 5` remnants into a sibling squad of the same type when total of that type >= 5.
 * - Places unrepresented troop types into new squads (up to 8 squads) so newly trained units actually fight.
 * - Clamps to terrain bounds (`fitTeamToTerrainRanks`) and puts remaining troops into `reserve`.
 */
export function fitToGarrisonRanks(
  saved: readonly RanksFormationSquad[],
  available: CountsV6,
  terrain: V6xTerrain = 'plain',
): FittedRanks {
  const have = cleanCountsV6(available);
  const totalHave = totalV6(have);
  if (totalHave <= 0) return { squads: [], reserve: {} };

  if (saved.length === 0) {
    const squads = autoFormationRanks(have, terrain);
    const used = countsOfRanks(squads);
    const reserve: CountsV6 = {};
    for (const u of V6_UNITS) {
      const r = (have[u] ?? 0) - (used[u] ?? 0);
      if (r > 0) reserve[u] = r;
    }
    return { squads, reserve };
  }

  const working: (RanksFormationSquad | null)[] = saved
    .slice(0, FORMATION_V6.maxSquads)
    .map((s) => ((have[s.unit] ?? 0) > 0 ? { ...s } : null));

  const activeCount = working.filter((s): s is RanksFormationSquad => s !== null).length;
  if (activeCount === 0) {
    const squads = autoFormationRanks(have, terrain);
    const used = countsOfRanks(squads);
    const reserve: CountsV6 = {};
    for (const u of V6_UNITS) {
      const r = (have[u] ?? 0) - (used[u] ?? 0);
      if (r > 0) reserve[u] = r;
    }
    return { squads, reserve };
  }

  // Only allocate the 100-fighter battle pool across unit types that will actually stand on the board
  // (saved types + any unrepresented types that fit in remaining squad slots up to `maxSquads`), so a full
  // 8-squad formation never loses battle slots to unrepresented reserve types.
  const savedUnits = new Set(working.filter((s): s is RanksFormationSquad => s !== null).map((s) => s.unit));
  const freeSlots = Math.max(0, FORMATION_V6.maxSquads - activeCount);
  const extraUnits = V6_UNITS.filter((u) => (have[u] ?? 0) > 0 && !savedUnits.has(u))
    .sort((a, b) => (have[b] ?? 0) - (have[a] ?? 0) || V6_UNITS.indexOf(a) - V6_UNITS.indexOf(b))
    .slice(0, freeSlots);
  const activeHave: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = have[u] ?? 0;
    if (n > 0 && (savedUnits.has(u) || extraUnits.includes(u))) activeHave[u] = n;
  }

  const battlePool = pickFightersRanks(activeHave, FORMATION_V6.maxFighters);

  // Allocate each unit's battle pool across its saved squads.
  for (const u of V6_UNITS) {
    const target = battlePool[u] ?? 0;
    const idxs: number[] = [];
    for (let i = 0; i < working.length; i++) {
      if (working[i]?.unit === u) idxs.push(i);
    }
    if (!idxs.length) continue;
    if (target <= 0) {
      for (const i of idxs) working[i] = null;
      continue;
    }

    const weights = idxs.map((i) => Math.max(1, (working[i] as RanksFormationSquad).count));
    const counts = distributeByWeight(target, weights);

    // Enforce anti-decoy min size: merge small (<5) remnants into the largest sibling when target >= 5.
    if (target >= FORMATION_V6.minSquadSize) {
      let merged = true;
      while (merged) {
        merged = false;
        const smallIdx = counts.findIndex((c) => c > 0 && c < FORMATION_V6.minSquadSize);
        if (smallIdx >= 0) {
          let bestIdx = -1;
          for (let k = 0; k < counts.length; k++) {
            if (
              k !== smallIdx &&
              (counts[k] as number) > 0 &&
              (bestIdx < 0 || (counts[k] as number) > (counts[bestIdx] as number))
            ) {
              bestIdx = k;
            }
          }
          if (bestIdx >= 0) {
            counts[bestIdx] = (counts[bestIdx] as number) + (counts[smallIdx] as number);
            counts[smallIdx] = 0;
            merged = true;
          }
        }
      }
    } else if (idxs.length > 1) {
      // Total < 5: consolidate into the first squad only.
      counts[0] = target;
      for (let k = 1; k < counts.length; k++) counts[k] = 0;
    }

    for (let k = 0; k < idxs.length; k++) {
      const idx = idxs[k] as number;
      const n = counts[k] as number;
      if (n <= 0) {
        working[idx] = null;
      } else {
        const s = working[idx] as RanksFormationSquad;
        working[idx] = { ...s, count: n, rows: clamp(s.rows, 1, Math.min(BATTLE_SIM_RANKS.maxRows, n)) };
      }
    }
  }

  // Compact surviving squads and remap `{ protect: oldIdx }` references safely.
  const indexMap = new Map<number, number>();
  const kept: RanksFormationSquad[] = [];
  for (let i = 0; i < working.length; i++) {
    const s = working[i];
    if (s) {
      indexMap.set(i, kept.length);
      kept.push(s);
    }
  }
  const remapped: RanksFormationSquad[] = kept.map((s, newIdx) => {
    if (typeof s.order !== 'object') return s;
    const mapped = indexMap.get(s.order.protect);
    if (mapped === undefined || mapped === newIdx) {
      const rest = { ...s };
      delete rest.order;
      return rest;
    }
    return { ...s, order: { protect: mapped } };
  });

  // Add squads for any unit type present in `battlePool` that had no saved squad (up to maxSquads = 8),
  // and if merging freed a squad slot while below `maxFighters`, top up from remaining reserve types.
  const usedSoFar = countsOfRanks(remapped);
  const pushNewSquad = (u: V6Unit, count: number) => {
    const isBack = BACK_UNITS.includes(u);
    const isCav = u === 'cavalry';
    const x = isCav ? (remapped.length % 2 === 0 ? 50 : 350) : 140 + ((remapped.length * 45) % 140);
    const y = isBack ? 455 : isCav ? 375 : 335;
    remapped.push({
      unit: u,
      count,
      rows: defaultRowsFor(u, count, 'balanced'),
      x,
      y,
    });
  };
  for (const u of extraUnits) {
    if (remapped.length >= FORMATION_V6.maxSquads) break;
    const left = (battlePool[u] ?? 0) - (usedSoFar[u] ?? 0);
    if (left <= 0) continue;
    pushNewSquad(u, left);
  }
  let spareRoom = FORMATION_V6.maxFighters - totalV6(countsOfRanks(remapped));
  if (remapped.length < FORMATION_V6.maxSquads && spareRoom > 0) {
    const represented = new Set(remapped.map((s) => s.unit));
    const remaining = V6_UNITS.filter((u) => (have[u] ?? 0) > 0 && !represented.has(u)).sort(
      (a, b) => (have[b] ?? 0) - (have[a] ?? 0) || V6_UNITS.indexOf(a) - V6_UNITS.indexOf(b),
    );
    for (const u of remaining) {
      if (remapped.length >= FORMATION_V6.maxSquads || spareRoom <= 0) break;
      const avail = have[u] ?? 0;
      const minNeed = avail >= FORMATION_V6.minSquadSize ? FORMATION_V6.minSquadSize : 1;
      const add = Math.min(avail, spareRoom);
      if (add < minNeed) continue;
      pushNewSquad(u, add);
      spareRoom -= add;
    }
  }

  const squads = fitTeamToTerrainRanks(remapped, terrain);
  const finalUsed = countsOfRanks(squads);
  const reserve: CountsV6 = {};
  for (const u of V6_UNITS) {
    const r = (have[u] ?? 0) - (finalUsed[u] ?? 0);
    if (r > 0) reserve[u] = r;
  }
  return { squads, reserve };
}

// ------------------------------------------------------------------------------------------- sim input

export function toCombatRanksSide(
  squads: readonly RanksFormationSquad[],
  levels: LevelsV6,
): CombatRanksSquadInput[] {
  return squads.map((s) => ({
    unit: s.unit,
    count: s.count,
    rows: s.rows,
    level: clamp(levels[s.unit] ?? V6_START_LEVEL, V6_LEVELS.min, V6_LEVELS.max),
    x: s.x,
    y: s.y,
    ...(s.angle !== undefined ? { angle: s.angle } : {}),
    ...(s.order !== undefined ? { order: s.order } : {}),
    ...timingOf(s),
  }));
}

// ------------------------------------------------------------------------------------------- templates

export function templateFromSquadsRanks(squads: readonly RanksFormationSquad[]): RanksTemplateSquad[] {
  const totals = countsOfRanks(squads);
  return squads.map((s) => ({
    unit: s.unit,
    share: Math.round((s.count / Math.max(1, totals[s.unit] ?? s.count)) * 10000) / 10000,
    rows: s.rows,
    x: s.x,
    y: s.y,
    ...(s.angle !== undefined ? { angle: s.angle } : {}),
    ...(s.order !== undefined ? { order: s.order } : {}),
    ...timingOf(s),
  }));
}

export function validateTemplateRanks(cells: readonly RanksTemplateSquad[]): RanksFormationError | null {
  if (cells.length > FORMATION_V6.maxSquads) return 'formation_too_many_squads';
  const sum: Record<string, number> = {};
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i] as RanksTemplateSquad;
    if (!isV6Unit(c.unit)) return 'formation_bad_cell';
    if (!(c.share > 0 && c.share <= 1)) return 'formation_bad_cell';
    if (!Number.isInteger(c.rows) || c.rows < 1 || c.rows > BATTLE_SIM_RANKS.maxRows)
      return 'formation_bad_cell';
    if (
      !Number.isInteger(c.x) ||
      !Number.isInteger(c.y) ||
      c.x < 0 ||
      c.x > BATTLE_SIM_RANKS.width ||
      c.y < BATTLE_SIM_RANKS.deploy.yMin ||
      c.y > BATTLE_SIM_RANKS.deploy.yMax
    ) {
      return 'formation_bad_cell';
    }
    if (c.angle !== undefined && (!Number.isInteger(c.angle) || c.angle < 0 || c.angle >= 360)) {
      return 'formation_bad_cell';
    }
    if (!validOrder(c.order, i, cells.length) || !validTiming(c)) return 'formation_bad_cell';
    sum[c.unit] = (sum[c.unit] ?? 0) + c.share;
  }
  return Object.values(sum).some((s) => s > 1 + 1e-4) ? 'formation_bad_cell' : null;
}

/** Expands a ratio template against any available roster + terrain. */
export function expandTemplateRanks(
  cells: readonly RanksTemplateSquad[],
  available: CountsV6,
  terrain: V6xTerrain = 'plain',
): FittedRanks {
  // Convert template shares into weighted placeholder squads, then fit proportionally to `available`.
  const weighted: RanksFormationSquad[] = cells.map((c) => ({
    unit: c.unit,
    count: Math.max(1, Math.round(c.share * 1000)),
    rows: c.rows,
    x: c.x,
    y: c.y,
    ...(c.angle !== undefined ? { angle: c.angle } : {}),
    ...(c.order !== undefined ? { order: c.order } : {}),
    ...timingOf(c),
  }));
  return fitToGarrisonRanks(weighted, available, terrain);
}

// ------------------------------------------------------------------------------------------- storage codecs

/** Stored in `formations.cells` jsonb (uses `size` to satisfy the existing `size >= 1` DB CHECK). */
export function toStoredSquadRanks(s: RanksFormationSquad): Record<string, unknown> {
  return {
    unit: s.unit,
    size: s.count,
    rows: s.rows,
    x: s.x,
    y: s.y,
    ...(s.angle !== undefined && s.angle !== 0 ? { angle: normAngle(s.angle) } : {}),
    ...(s.order !== undefined ? { order: s.order } : {}),
    ...timingOf(s),
  };
}

function parseOrder(raw: unknown): RanksOrder | undefined {
  if (raw === 'hold' || raw === 'attack' || raw === 'left' || raw === 'right') return raw;
  if (
    raw &&
    typeof raw === 'object' &&
    'protect' in raw &&
    Number.isInteger((raw as { protect: unknown }).protect)
  ) {
    return { protect: (raw as { protect: number }).protect };
  }
  return undefined;
}

const TARGET_IDS = Object.keys(RANKS_TARGETS) as [RanksTarget, ...RanksTarget[]];

/** Unknown cues are dropped, so an older or newer record still loads. */
function parseTiming(c: Record<string, unknown>, order: RanksOrder | undefined) {
  const cue = RANKS_CUES.find((k) => k === c.cue);
  const target = TARGET_IDS.find((k) => k === c.target);
  return timingOf({ target, cue, pincer: c.pincer === true && order === undefined ? true : undefined });
}

/** Reads stored Ranks squads back from `formations.cells`. Legacy Hex single-fighter cells (no `rows`) return `[]`. */
export function fromStoredSquadsRanks(cells: readonly unknown[]): RanksFormationSquad[] {
  const out: RanksFormationSquad[] = [];
  for (const raw of cells) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Record<string, unknown>;
    const count = typeof c.count === 'number' ? c.count : typeof c.size === 'number' ? c.size : NaN;
    if (
      !isV6Unit(c.unit) ||
      !Number.isInteger(count) ||
      count < 1 ||
      typeof c.rows !== 'number' ||
      !Number.isInteger(c.rows) ||
      c.rows < 1 ||
      typeof c.x !== 'number' ||
      !Number.isInteger(c.x) ||
      typeof c.y !== 'number' ||
      !Number.isInteger(c.y) ||
      c.y < BATTLE_SIM_RANKS.deploy.yMin ||
      c.y > BATTLE_SIM_RANKS.deploy.yMax
    ) {
      continue;
    }
    const angle = typeof c.angle === 'number' && Number.isInteger(c.angle) ? normAngle(c.angle) : undefined;
    const order = parseOrder(c.order);
    out.push({
      unit: c.unit,
      count,
      rows: clamp(c.rows, 1, Math.min(BATTLE_SIM_RANKS.maxRows, count)),
      x: clamp(c.x, 0, BATTLE_SIM_RANKS.width),
      y: clamp(c.y, BATTLE_SIM_RANKS.deploy.yMin, BATTLE_SIM_RANKS.deploy.yMax),
      ...(angle !== undefined && angle !== 0 ? { angle } : {}),
      ...(order !== undefined ? { order } : {}),
      ...parseTiming(c, order),
    });
  }
  return out;
}

export function fromStoredTemplateRanks(cells: readonly unknown[]): RanksTemplateSquad[] {
  const out: RanksTemplateSquad[] = [];
  for (const raw of cells) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Record<string, unknown>;
    if (
      !isV6Unit(c.unit) ||
      typeof c.share !== 'number' ||
      !(c.share > 0 && c.share <= 1) ||
      typeof c.rows !== 'number' ||
      !Number.isInteger(c.rows) ||
      c.rows < 1 ||
      typeof c.x !== 'number' ||
      !Number.isInteger(c.x) ||
      typeof c.y !== 'number' ||
      !Number.isInteger(c.y) ||
      c.y < BATTLE_SIM_RANKS.deploy.yMin ||
      c.y > BATTLE_SIM_RANKS.deploy.yMax
    ) {
      continue;
    }
    const angle = typeof c.angle === 'number' && Number.isInteger(c.angle) ? normAngle(c.angle) : undefined;
    const order = parseOrder(c.order);
    out.push({
      unit: c.unit,
      share: c.share,
      rows: clamp(c.rows, 1, BATTLE_SIM_RANKS.maxRows),
      x: clamp(c.x, 0, BATTLE_SIM_RANKS.width),
      y: clamp(c.y, BATTLE_SIM_RANKS.deploy.yMin, BATTLE_SIM_RANKS.deploy.yMax),
      ...(angle !== undefined && angle !== 0 ? { angle } : {}),
      ...(order !== undefined ? { order } : {}),
      ...parseTiming(c, order),
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- commands & views

const UnitEnum = z.enum(V6X_TYPES);
export const RanksOrderSchema = z.union([
  z.enum(['hold', 'attack', 'left', 'right']),
  z.strictObject({
    protect: z
      .number()
      .int()
      .min(0)
      .max(FORMATION_V6.maxSquads - 1),
  }),
]);

export const FormationSquadRanksSchema = z.strictObject({
  unit: UnitEnum,
  count: z.number().int().min(1).max(FORMATION_V6.maxFighters),
  rows: z.number().int().min(1).max(BATTLE_SIM_RANKS.maxRows),
  x: z.number().int().min(0).max(BATTLE_SIM_RANKS.width),
  y: z.number().int().min(BATTLE_SIM_RANKS.deploy.yMin).max(BATTLE_SIM_RANKS.deploy.yMax),
  angle: z.number().int().min(0).max(359).optional(),
  order: RanksOrderSchema.optional(),
  cue: z.enum(RANKS_CUES).optional(),
  target: z.enum(TARGET_IDS).optional(),
  pincer: z.literal(true).optional(),
});

export const TrapPlacementRanksSchema = z.strictObject({
  id: z.enum(ALL_TRAP_IDS),
  x: z.number().int().min(LOADOUT_V12.trapZoneRanks.xMin).max(LOADOUT_V12.trapZoneRanks.xMax),
  y: z.number().int().min(LOADOUT_V12.trapZoneRanks.yMin).max(LOADOUT_V12.trapZoneRanks.yMax),
});

export const SetFormationCommandRanks = z.strictObject({
  squads: z.array(FormationSquadRanksSchema).max(FORMATION_V6.maxSquads),
});
export type SetFormationCommandRanks = z.infer<typeof SetFormationCommandRanks>;

export const SetAttackFormationCommandRanks = z.strictObject({
  squads: z.array(FormationSquadRanksSchema).min(1).max(FORMATION_V6.maxSquads),
});
export type SetAttackFormationCommandRanks = z.infer<typeof SetAttackFormationCommandRanks>;

const TemplateName = z.string().trim().min(1).max(FORMATION.templateNameMax);

export const CreateTemplateCommandRanks = z.strictObject({
  name: TemplateName,
  kind: z.enum(['defence', 'attack']).default('defence'),
  isDefault: z.boolean().default(false),
  squads: z.array(FormationSquadRanksSchema).max(FORMATION_V6.maxSquads),
});
export type CreateTemplateCommandRanks = z.infer<typeof CreateTemplateCommandRanks>;

export const UpdateTemplateCommandRanks = z.strictObject({
  name: TemplateName.optional(),
  isDefault: z.boolean().optional(),
  squads: z.array(FormationSquadRanksSchema).max(FORMATION_V6.maxSquads).optional(),
});
export type UpdateTemplateCommandRanks = z.infer<typeof UpdateTemplateCommandRanks>;

export interface FormationTemplateViewRanks {
  readonly id: string;
  readonly slot: number;
  readonly name: string;
  readonly kind: FormationKind;
  readonly isDefault: boolean;
  readonly squads: readonly RanksTemplateSquad[];
  readonly linked: number;
}

export interface RegionFormationViewRanks {
  readonly combat: 'ranks';
  readonly regionId: string;
  readonly regionName: string;
  readonly terrain: V6xTerrain;
  readonly barracksLevel: number;
  readonly fortLevel: number;
  /** Everyone standing in the region (formation + reserve), at most `garrisonMax` (150). */
  readonly garrison: CountsV6;
  readonly garrisonMax: number;
  readonly maxSoldiers: number;
  readonly maxSquads: number;
  readonly minSquadSize: number;
  /** What would fight now (up to 100 soldiers in 1–8 squads). */
  readonly squads: readonly RanksFormationSquad[];
  /** The part of the garrison not in the formation (up to 50). */
  readonly reserve: CountsV6;
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
  readonly templates: readonly FormationTemplateViewRanks[];
  readonly trap?: CombatRanksTrapPlacement | null;
  /** Seasons with a battle kit: the region's defence buff and trap. */
  readonly kit?: RegionKit;
}

export interface ArmyFormationViewRanks {
  readonly combat: 'ranks';
  readonly armyId: string;
  readonly terrain?: V6xTerrain;
  /** The soldiers in line: a squad in ambush is not among them. */
  readonly units: CountsV6;
  readonly maxSoldiers: number;
  readonly maxSquads: number;
  readonly minSquadSize: number;
  readonly squads: readonly RanksFormationSquad[];
  readonly reserve: CountsV6;
}

export const SetFormationCommandAny = SetFormationCommandRanks;
export const SetAttackFormationCommandAny = SetAttackFormationCommandRanks;
export const CreateTemplateCommandAny = CreateTemplateCommandRanks;
export const UpdateTemplateCommandAny = UpdateTemplateCommandRanks;
export const LinkTemplateCommandAny = LinkTemplateCommand;
