/**
 * Combat V6 formation editor logic (no Phaser): the draft is the list of placed fighters in the side's OWN deploy
 * frame (x 0..100, y 0..200, corner top-left). Everything legal comes from `@mamalik/shared` (`insideZoneV6`,
 * `validateFormationV6`, `fitToGarrisonV6`, `autoFormationV6`, `expandTemplateV6`); this file only decides what a
 * touch means: move, bench to the reserve, bring a reserve fighter in, swap. The server re-validates everything.
 */
import { arDigits } from '../digits.ts';
import {
  FORMATION_V6,
  autoFormationV6,
  cleanCountsV6,
  countsOfV6,
  expandTemplateV6,
  fitToGarrisonV6,
  insideZoneV6,
  totalV6,
  validateFormationV6,
  V6_UNITS,
  type CountsV6,
  type FormationFighterV6,
  type FormationKind,
  type TemplateFighterV6,
  type V6Unit,
} from '@mamalik/shared';

export interface DraftV6 {
  readonly fighters: readonly FormationFighterV6[];
}

/** Why a drop was refused: outside the deploy zone, too close to another fighter, or no room / no such unit. */
export type DropRefusal = 'zone' | 'crowded' | 'full' | 'none' | 'attack_bench';

export type DropResult =
  { ok: true; draft: DraftV6; swapped?: V6Unit } | { ok: false; reason: DropRefusal; draft: DraftV6 };

/** The draft's field: deploy zone of the diagonal (x 0..100) and how far down it reaches (for drawing). */
export const FIELD_V6 = { w: FORMATION_V6.maxX, zoneBottom: 108 } as const;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export const clampPoint = (x: number, y: number) => ({
  x: Math.round(Math.min(FORMATION_V6.maxX, Math.max(0, x))),
  y: Math.round(Math.min(FORMATION_V6.maxY, Math.max(0, y))),
});

/** Is this spot legal for a fighter, ignoring fighter `skip` (the one being moved)? */
export function spotProblem(
  fighters: readonly FormationFighterV6[],
  x: number,
  y: number,
  skip = -1,
): 'zone' | 'crowded' | null {
  if (!insideZoneV6(x, y)) return 'zone';
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    if (f && i !== skip && dist(f, { x, y }) < FORMATION_V6.minDistance) return 'crowded';
  }
  return null;
}

/** Index of the fighter nearest to a field point within `radius` field units, or -1. */
export function fighterAt(
  fighters: readonly FormationFighterV6[],
  x: number,
  y: number,
  radius: number,
): number {
  let best = -1;
  let bestD = radius;
  fighters.forEach((f, i) => {
    const d = dist(f, { x, y });
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Drag a placed fighter to a new field point. Refused moves leave the draft as it was (the scene snaps back). */
export function moveFighter(draft: DraftV6, index: number, x: number, y: number): DropResult {
  const f = draft.fighters[index];
  if (!f) return { ok: false, reason: 'none', draft };
  const p = clampPoint(x, y);
  const problem = spotProblem(draft.fighters, p.x, p.y, index);
  if (problem) return { ok: false, reason: problem, draft };
  const fighters = draft.fighters.map((g, i) => (i === index ? { ...g, x: p.x, y: p.y } : g));
  return { ok: true, draft: { fighters } };
}

/** Drag a placed fighter onto the reserve strip: it stops fighting. An attack army has no bench. */
export function benchFighter(draft: DraftV6, index: number, kind: FormationKind): DropResult {
  if (!draft.fighters[index]) return { ok: false, reason: 'none', draft };
  if (kind === 'attack') return { ok: false, reason: 'attack_bench', draft };
  return { ok: true, draft: { fighters: draft.fighters.filter((_, i) => i !== index) } };
}

/**
 * Drag a reserve fighter of `unit` onto the field at (x, y). With room it joins; at 12, dropping it on a placed
 * fighter swaps them (that one goes to the reserve); anywhere else on a full field is refused.
 */
export function bringFromReserve(
  draft: DraftV6,
  unit: V6Unit,
  reserve: CountsV6,
  x: number,
  y: number,
): DropResult {
  if ((reserve[unit] ?? 0) < 1) return { ok: false, reason: 'none', draft };
  const p = clampPoint(x, y);
  if (draft.fighters.length < FORMATION_V6.maxFighters) {
    const problem = spotProblem(draft.fighters, p.x, p.y);
    if (problem) return { ok: false, reason: problem, draft };
    return { ok: true, draft: { fighters: [...draft.fighters, { unit, x: p.x, y: p.y }] } };
  }
  const hit = fighterAt(draft.fighters, p.x, p.y, FORMATION_V6.minDistance);
  if (hit < 0) return { ok: false, reason: 'full', draft };
  const out = draft.fighters[hit];
  if (!out) return { ok: false, reason: 'none', draft };
  const fighters = draft.fighters.map((g, i) => (i === hit ? { unit, x: out.x, y: out.y } : g));
  return { ok: true, draft: { fighters }, swapped: out.unit };
}

/** What stands in the reserve: the roster that exists minus the placed fighters. */
export function reserveOf(draft: DraftV6, available: CountsV6): CountsV6 {
  const used = countsOfV6(draft.fighters);
  const out: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = (available[u] ?? 0) - (used[u] ?? 0);
    if (n > 0) out[u] = n;
  }
  return out;
}

/** The reserve as a list of unit ids (strip order = the unit list order). */
export const reserveList = (reserve: CountsV6): V6Unit[] =>
  V6_UNITS.flatMap((u) => Array.from({ length: reserve[u] ?? 0 }, () => u));

/** The built-in "auto" arrangement of the roster (up to 12, the rest is the reserve). */
export const autoDraftV6 = (available: CountsV6): DraftV6 => ({
  fighters: fitToGarrisonV6(autoFormationV6(cleanCountsV6(available)), available).fighters,
});

/** A template applied to the roster that exists now. */
export const draftFromTemplateV6 = (cells: readonly TemplateFighterV6[], available: CountsV6): DraftV6 => ({
  fighters: expandTemplateV6(cells, available).fighters,
});

/** Same placements (order-insensitive). */
export function sameDraftV6(a: DraftV6, b: DraftV6): boolean {
  if (a.fighters.length !== b.fighters.length) return false;
  const key = (f: FormationFighterV6) => `${f.unit}:${f.x}:${f.y}:${f.stance ?? ''}:${f.priority ?? ''}`;
  const ka = a.fighters.map(key).sort();
  const kb = b.fighters.map(key).sort();
  return ka.every((k, i) => k === kb[i]);
}

/** Can this draft be saved as it is? (the server's `validateFormationV6`, same input) */
export const draftProblem = (draft: DraftV6, kind: FormationKind, available: CountsV6) =>
  validateFormationV6({ fighters: draft.fighters, kind, available });

/** Troops that cannot be seen on a 6-slot strip (region reserve is at most 6; an army above 12 can show more). */
export const hiddenReserve = (reserve: CountsV6, slots: number): number =>
  Math.max(0, totalV6(reserve) - slots);

/** Short Arabic reason for a refused drop. */
export const refusalText = (r: DropRefusal): string =>
  r === 'zone'
    ? 'برّه منطقة النشر بتاعتك'
    : r === 'crowded'
      ? 'قريب أوي من جندي تاني'
      : r === 'full'
        ? `الساحة ${arDigits(FORMATION_V6.maxFighters)} جندي: ابدّل مع واحد`
        : r === 'attack_bench'
          ? 'كل جيش الهجوم بيحارب'
          : 'مفيش جندي من النوع ده';
