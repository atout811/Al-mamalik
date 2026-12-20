/**
 * Combat V6 formations (GDD "Combat V6"): up to 12 single fighters `{unit, x, y, stance?, priority?}` placed in
 * the side's OWN deploy frame. The frame is the defender's world frame (corner top-left, 100 x 200); an attacker
 * uses the same numbers turned 180 degrees about the field centre (`toWorldV6`), so one formation works on either
 * side. Positions are integers (the database stores them in jsonb with a CHECK).
 *
 * - `validateFormationV6`: zone, count, known V6 types, spacing, stance/priority, and the roster that exists.
 * - `autoFormationV6`: front (shieldbearer, axe, spear), flanks (cavalry), back (archer, naffat, hakim) on the
 *   prototype 3 x 4 slot layout; more than 12 fighters keep their mix and the rest are the reserve.
 * - `fitToGarrisonV6`: when the roster changes, drop the rearmost of a type that is short, then fill free slots
 *   with the fighters that are not placed (up to 12). Saved placements are never moved.
 * - `toCombatV6Side`: the formation as `simulateCombatV6` input fighters, at the kingdom's levels.
 * - A template is the same slots plus `share` (1 / slots of that unit) to fit the shared template schema;
 *   expanding it is `fitToGarrisonV6` on its slots, so it works with any roster.
 */
import { z } from 'zod';
import { V6X_TYPES, type V6xPriority, type V6xStance } from '../config/battleSimV6x.ts';
import { BATTLE_SIM_V6X } from '../config/battleSimV6x.ts';
import { FORMATION, FORMATION_V6 } from '../config/formation.ts';
import { V6_LEVELS, V6_START_LEVEL, V6_UNITS, isV6Unit, type V6Unit } from '../config/v6Units.ts';
import { buildV6xGeometry, v6xSlotWorld } from '../battle/v6x/geometry.ts';
import { HEX_DEPLOY_CELLS } from '../battle/hex/sim.ts';
import type { CombatV6Fighter } from '../battle/v6x/combat.ts';
import type { V6xSideId } from '../battle/v6x/types.ts';
import type { FormationKind } from './formation.ts';
import {
  CreateTemplateCommand,
  LinkTemplateCommand,
  SetAttackFormationCommand,
  SetFormationCommand,
  UpdateTemplateCommand,
  type FormationError,
} from './formation.ts';
import {
  CreateTemplateCommandV5,
  LinkTemplateCommandV5,
  SetAttackFormationCommandV5,
  SetFormationCommandV5,
  UpdateTemplateCommandV5,
} from './formationV5.ts';

/** Counts of fighters by V6 type (a roster, garrison, army or reserve). */
export type CountsV6 = Partial<Record<V6Unit, number>>;

export interface FormationFighterV6 {
  readonly unit: V6Unit;
  /** Own deploy frame, integers: x 0..100, y 0..200. */
  readonly x: number;
  readonly y: number;
  readonly stance?: V6xStance | undefined;
  readonly priority?: V6xPriority | undefined;
}

export interface TemplateFighterV6 extends FormationFighterV6 {
  /** 1 / (slots of this unit in the template): per unit the shares sum to 1. */
  readonly share: number;
}

export type FormationErrorV6 = Extract<
  FormationError,
  'formation_too_many_squads' | 'formation_bad_cell' | 'formation_not_enough_troops' | 'formation_empty'
>;

export const totalV6 = (c: CountsV6): number => V6_UNITS.reduce((n, u) => n + (c[u] ?? 0), 0);

/** Keeps only V6 ids with a positive whole count. */
export function cleanCountsV6(c: Readonly<Record<string, number | undefined>>): CountsV6 {
  const out: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = c[u] ?? 0;
    if (n > 0) out[u] = Math.floor(n);
  }
  return out;
}

export const countsOfV6 = (fighters: readonly { unit: V6Unit }[]): CountsV6 => {
  const out: CountsV6 = {};
  for (const f of fighters) out[f.unit] = (out[f.unit] ?? 0) + 1;
  return out;
};

const geo = buildV6xGeometry();
/** Depth of a point from its own corner along the diagonal (larger = further forward). */
export const depthOfV6 = (x: number, y: number): number => geo.depth('defender', x, y);

/** Own-frame point to the sim field: the defender is the frame itself, the attacker is turned 180 degrees. */
export const toWorldV6 = (side: V6xSideId, x: number, y: number): { x: number; y: number } =>
  side === 'defender' ? { x, y } : { x: BATTLE_SIM_V6X.arenaWidth - x, y: BATTLE_SIM_V6X.arenaHeight - y };

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

const HEX_CELL_KEYS = new Set(HEX_DEPLOY_CELLS.map((cell) => `${cell.x},${cell.y}`));

export function insideZoneV6(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x <= FORMATION_V6.maxX &&
    y >= 0 &&
    y <= FORMATION_V6.maxY &&
    (HEX_CELL_KEYS.has(`${x},${y}`) || depthOfV6(x, y) <= BATTLE_SIM_V6X.deploy.zoneDepth)
  );
}

const STANCES: readonly V6xStance[] = ['advance', 'hold'];
const PRIORITIES: readonly V6xPriority[] = ['auto', 'nearest', 'backline', 'lowest_hp'];

function fighterProblem(f: FormationFighterV6): boolean {
  return (
    !isV6Unit(f.unit) ||
    !insideZoneV6(f.x, f.y) ||
    (f.stance !== undefined && !STANCES.includes(f.stance)) ||
    (f.priority !== undefined && !PRIORITIES.includes(f.priority))
  );
}

function crowded(fighters: readonly { x: number; y: number }[]): boolean {
  for (let i = 0; i < fighters.length; i++)
    for (let j = i + 1; j < fighters.length; j++)
      if (dist(fighters[i]!, fighters[j]!) < FORMATION_V6.minDistance) return true;
  return false;
}

export interface ValidateInputV6 {
  readonly fighters: readonly FormationFighterV6[];
  readonly kind: FormationKind;
  /** The roster that exists (garrison or army); fighters may not exceed it. Omitted = not checked. */
  readonly available?: CountsV6;
}

export function validateFormationV6(f: ValidateInputV6): FormationErrorV6 | null {
  if (f.fighters.length > FORMATION_V6.maxFighters) return 'formation_too_many_squads';
  if (f.kind === 'attack' && f.fighters.length === 0) return 'formation_empty';
  if (f.fighters.some(fighterProblem) || crowded(f.fighters)) return 'formation_bad_cell';
  if (f.available) {
    const used = countsOfV6(f.fighters);
    for (const u of V6_UNITS)
      if ((used[u] ?? 0) > (f.available[u] ?? 0)) return 'formation_not_enough_troops';
  }
  return null;
}

// ------------------------------------------------------------------------------------------- placement

type Slot = { readonly row: number; readonly col: number; readonly x: number; readonly y: number };
/** The prototype layout: 3 rows (front first) x 4 columns, as integers in the own frame. */
export const SLOTS_V6: readonly Slot[] = [0, 1, 2].flatMap((row) =>
  [0, 1, 2, 3].map((col) => {
    const p = v6xSlotWorld('solo12', 'defender', row, col);
    return { row, col, x: Math.round(p.x), y: Math.round(p.y) };
  }),
);
const slotAt = (row: number, col: number): Slot => SLOTS_V6[row * 4 + col]!;

/** Preferred slots per type, in order: front row = shield/axe/spear, flanks = cavalry, back row = shooters. */
const PREFER: Readonly<Record<V6Unit, readonly (readonly [number, number])[]>> = {
  shieldbearer: [
    [0, 0],
    [0, 3],
    [0, 1],
    [0, 2],
    [1, 1],
    [1, 2],
  ],
  swordsman: [
    [0, 1],
    [0, 2],
    [0, 0],
    [0, 3],
    [1, 1],
    [1, 2],
  ],
  halberdier: [
    [0, 2],
    [0, 1],
    [0, 3],
    [0, 0],
    [1, 2],
    [1, 1],
  ],
  cavalry: [
    [1, 0],
    [1, 3],
    [1, 1],
    [1, 2],
    [0, 0],
    [0, 3],
  ],
  archer: [
    [2, 0],
    [2, 3],
    [2, 1],
    [2, 2],
    [1, 1],
    [1, 2],
  ],
  sapper: [
    [2, 1],
    [2, 2],
    [2, 0],
    [2, 3],
    [1, 1],
    [1, 2],
  ],
  hakim: [
    [2, 2],
    [2, 1],
    [2, 3],
    [2, 0],
    [1, 2],
    [1, 1],
  ],
};
const PLACE_ORDER: readonly V6Unit[] = [
  'shieldbearer',
  'swordsman',
  'halberdier',
  'cavalry',
  'archer',
  'sapper',
  'hakim',
];

const free = (taken: readonly { x: number; y: number }[], p: { x: number; y: number }): boolean =>
  taken.every((t) => dist(t, p) >= FORMATION_V6.minDistance);

/** A legal free point for `unit`: its preferred slots, then any slot, then a scan of the zone from the front. */
function findSpot(unit: V6Unit, taken: readonly { x: number; y: number }[]): { x: number; y: number } | null {
  for (const [r, c] of PREFER[unit]) {
    const s = slotAt(r, c);
    if (free(taken, s)) return { x: s.x, y: s.y };
  }
  for (const s of SLOTS_V6) if (free(taken, s)) return { x: s.x, y: s.y };
  // A hand-placed formation can block every slot; scan the zone in 4-unit steps, front first.
  const cand: { x: number; y: number; d: number }[] = [];
  for (let y = 0; y <= FORMATION_V6.maxY; y += 4)
    for (let x = 0; x <= FORMATION_V6.maxX; x += 4)
      if (insideZoneV6(x, y)) cand.push({ x, y, d: depthOfV6(x, y) });
  cand.sort((a, b) => b.d - a.d || a.x - b.x);
  return cand.find((c) => free(taken, c)) ?? null;
}

/** Which fighters of `counts` stand in a formation of at most `room`: everyone, else the roster's mix. */
export function pickFightersV6(counts: CountsV6, room: number = FORMATION_V6.maxFighters): CountsV6 {
  const have = cleanCountsV6(counts);
  const total = totalV6(have);
  if (room <= 0) return {};
  if (total <= room) return have;
  const quota = V6_UNITS.map((u) => {
    const n = have[u] ?? 0;
    return { u, base: Math.floor((n * room) / total), rem: (n * room) % total };
  });
  let left = room - quota.reduce((s, q) => s + q.base, 0);
  const byRem = [...quota].sort((a, b) => b.rem - a.rem || V6_UNITS.indexOf(a.u) - V6_UNITS.indexOf(b.u));
  const out: CountsV6 = {};
  for (const q of byRem) {
    const extra = left > 0 && q.rem > 0 ? 1 : 0;
    if (extra) left -= 1;
    const n = q.base + extra;
    if (n > 0) out[q.u] = n;
  }
  return out;
}

function placeMore(existing: readonly FormationFighterV6[], counts: CountsV6): FormationFighterV6[] {
  const out = [...existing];
  for (const u of PLACE_ORDER) {
    for (let i = 0; i < (counts[u] ?? 0) && out.length < FORMATION_V6.maxFighters; i++) {
      const p = findSpot(u, out);
      if (p) out.push({ unit: u, x: p.x, y: p.y });
    }
  }
  return out;
}

/** The built-in formation: up to 12 fighters of `counts` by role. The rest of `counts` is the reserve. */
export function autoFormationV6(counts: CountsV6): FormationFighterV6[] {
  return placeMore([], pickFightersV6(counts));
}

export interface FittedV6 {
  readonly fighters: FormationFighterV6[];
  /** Roster not in the formation (the barracks reserve). */
  readonly reserve: CountsV6;
}

/**
 * Fits a formation to the roster now standing there: a type with fewer fighters than slots loses its rearmost
 * slots; then free slots fill with the unplaced fighters (up to 12), the roster's mix first. Placed fighters never
 * move. Everything else is the reserve.
 */
export function fitToGarrisonV6(saved: readonly FormationFighterV6[], available: CountsV6): FittedV6 {
  const have = cleanCountsV6(available);
  const kept: FormationFighterV6[] = [];
  for (const u of V6_UNITS) {
    const slots = saved.filter((f) => f.unit === u).sort((a, b) => depthOfV6(b.x, b.y) - depthOfV6(a.x, a.y));
    kept.push(...slots.slice(0, have[u] ?? 0));
  }
  // Keep the saved order so the editor does not shuffle.
  const fighters = saved.filter((f) => kept.includes(f)).slice(0, FORMATION_V6.maxFighters);
  const left = V6_UNITS.reduce<CountsV6>((acc, u) => {
    const n = (have[u] ?? 0) - fighters.filter((f) => f.unit === u).length;
    if (n > 0) acc[u] = n;
    return acc;
  }, {});
  const filled = placeMore(fighters, pickFightersV6(left, FORMATION_V6.maxFighters - fighters.length));
  const used = countsOfV6(filled);
  const reserve: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = (have[u] ?? 0) - (used[u] ?? 0);
    if (n > 0) reserve[u] = n;
  }
  return { fighters: filled, reserve };
}

// ------------------------------------------------------------------------------------------- sim input

/** Levels by type; a missing type is `V6_START_LEVEL`. */
export type LevelsV6 = Partial<Record<V6Unit, number>>;

/** The formation as `simulateCombatV6` fighters for `side`, every fighter at its type's kingdom level. */
export function toCombatV6Side(
  fighters: readonly FormationFighterV6[],
  levels: LevelsV6,
  side: V6xSideId,
): CombatV6Fighter[] {
  return fighters.map((f) => {
    const w = toWorldV6(side, f.x, f.y);
    const level = Math.min(V6_LEVELS.max, Math.max(V6_LEVELS.min, levels[f.unit] ?? V6_START_LEVEL));
    return {
      type: f.unit,
      level,
      x: w.x,
      y: w.y,
      ...(f.stance ? { stance: f.stance } : {}),
      ...(f.priority ? { priority: f.priority } : {}),
    };
  });
}

// ------------------------------------------------------------------------------------------- templates

export function templateFromFightersV6(fighters: readonly FormationFighterV6[]): TemplateFighterV6[] {
  const n = countsOfV6(fighters);
  return fighters.map((f) => ({ ...f, share: 1 / (n[f.unit] ?? 1) }));
}

export function validateTemplateV6(cells: readonly TemplateFighterV6[]): FormationErrorV6 | null {
  const bad = validateFormationV6({ fighters: cells, kind: 'defence' });
  if (bad) return bad;
  const sum: Record<string, number> = {};
  for (const c of cells) {
    if (!(c.share > 0 && c.share <= 1)) return 'formation_bad_cell';
    sum[c.unit] = (sum[c.unit] ?? 0) + c.share;
  }
  return Object.values(sum).some((s) => s > 1 + 1e-6) ? 'formation_bad_cell' : null;
}

/** A template filled from a roster (any size): the template's slots fitted to it. */
export function expandTemplateV6(cells: readonly FormationFighterV6[], available: CountsV6): FittedV6 {
  return fitToGarrisonV6(
    cells.map(({ unit, x, y, stance, priority }) => ({
      unit,
      x,
      y,
      ...(stance ? { stance } : {}),
      ...(priority ? { priority } : {}),
    })),
    available,
  );
}

/** The V6 shapes live in jsonb as `{unit, size: 1, x, y, ...}` (formations) so the old column checks still hold. */
export const toStoredFighterV6 = (f: FormationFighterV6): Record<string, unknown> => ({
  unit: f.unit,
  size: 1,
  x: f.x,
  y: f.y,
  ...(f.stance ? { stance: f.stance } : {}),
  ...(f.priority ? { priority: f.priority } : {}),
});

/** Reads stored cells back; anything that is not a valid V6 fighter is dropped. */
export function fromStoredFightersV6(cells: readonly unknown[]): FormationFighterV6[] {
  const out: FormationFighterV6[] = [];
  for (const raw of cells) {
    const c = raw as Record<string, unknown>;
    if (!c || !isV6Unit(c.unit) || typeof c.x !== 'number' || typeof c.y !== 'number') continue;
    const f: FormationFighterV6 = {
      unit: c.unit,
      x: c.x,
      y: c.y,
      ...(typeof c.stance === 'string' && STANCES.includes(c.stance as V6xStance)
        ? { stance: c.stance as V6xStance }
        : {}),
      ...(typeof c.priority === 'string' && PRIORITIES.includes(c.priority as V6xPriority)
        ? { priority: c.priority as V6xPriority }
        : {}),
    };
    if (!fighterProblem(f)) out.push(f);
  }
  return out;
}

// ------------------------------------------------------------------------------------------- commands

const Unit = z.enum(V6X_TYPES);
export const FormationFighterV6Schema = z.strictObject({
  unit: Unit,
  x: z.number().int().min(0).max(FORMATION_V6.maxX),
  y: z.number().int().min(0).max(FORMATION_V6.maxY),
  stance: z.enum(['advance', 'hold']).optional(),
  priority: z.enum(['auto', 'nearest', 'backline', 'lowest_hp']).optional(),
});

/** Set a region's defence in a Combat V6 season (up to 12 placed fighters; the rest of the garrison is reserve). */
export const SetFormationCommandV6 = z.strictObject({
  fighters: z.array(FormationFighterV6Schema).max(FORMATION_V6.maxFighters),
});
export type SetFormationCommandV6 = z.infer<typeof SetFormationCommandV6>;

/** Set a marching army's attack formation in a Combat V6 season. */
export const SetAttackFormationCommandV6 = z.strictObject({
  fighters: z.array(FormationFighterV6Schema).min(1).max(FORMATION_V6.maxFighters),
});
export type SetAttackFormationCommandV6 = z.infer<typeof SetAttackFormationCommandV6>;

const TemplateName = z.string().trim().min(1).max(FORMATION.templateNameMax);

export const CreateTemplateCommandV6 = z.strictObject({
  name: TemplateName,
  kind: z.enum(['defence', 'attack']).default('defence'),
  isDefault: z.boolean().default(false),
  fighters: z.array(FormationFighterV6Schema).max(FORMATION_V6.maxFighters),
});
export type CreateTemplateCommandV6 = z.infer<typeof CreateTemplateCommandV6>;

export const UpdateTemplateCommandV6 = z.strictObject({
  name: TemplateName.optional(),
  isDefault: z.boolean().optional(),
  fighters: z.array(FormationFighterV6Schema).max(FORMATION_V6.maxFighters).optional(),
});
export type UpdateTemplateCommandV6 = z.infer<typeof UpdateTemplateCommandV6>;

// ------------------------------------------------------------------------------------------- views

export interface FormationTemplateViewV6 {
  readonly id: string;
  readonly slot: number;
  readonly name: string;
  readonly kind: FormationKind;
  readonly isDefault: boolean;
  readonly fighters: readonly TemplateFighterV6[];
  readonly linked: number;
}

/** A region's defence in a Combat V6 season. */
export interface RegionFormationViewV6 {
  readonly combat: 'v6';
  readonly regionId: string;
  readonly regionName: string;
  readonly terrain: 'plain' | 'forest' | 'mountain' | 'river';
  readonly barracksLevel: number;
  /** Everyone standing in the region (formation + reserve), at most `garrisonMax`. */
  readonly garrison: CountsV6;
  readonly garrisonMax: number;
  /** What would fight now. */
  readonly fighters: readonly FormationFighterV6[];
  /** The part of the garrison that is not in the formation and does not fight this battle. */
  readonly reserve: CountsV6;
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
  readonly templates: readonly FormationTemplateViewV6[];
}

export interface ArmyFormationViewV6 {
  readonly combat: 'v6';
  readonly armyId: string;
  readonly units: CountsV6;
  readonly fighters: readonly FormationFighterV6[];
  /** Army fighters beyond 12 (an army above 12 is refused at march time; shown while editing). */
  readonly reserve: CountsV6;
}

// The routes accept any shape; the service checks it against the season's ruleset.
export const SetFormationCommandAny = z.union([
  SetFormationCommand,
  SetFormationCommandV5,
  SetFormationCommandV6,
]);
export const SetAttackFormationCommandAny = z.union([
  SetAttackFormationCommand,
  SetAttackFormationCommandV5,
  SetAttackFormationCommandV6,
]);
export const CreateTemplateCommandAny = z.union([
  CreateTemplateCommand,
  CreateTemplateCommandV5,
  CreateTemplateCommandV6,
]);
export const UpdateTemplateCommandAny = z.union([
  UpdateTemplateCommand,
  UpdateTemplateCommandV5,
  UpdateTemplateCommandV6,
]);
export const LinkTemplateCommandAny = z.union([LinkTemplateCommand, LinkTemplateCommandV5]);
