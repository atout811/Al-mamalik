/**
 * Tactical Ranks formation editor logic (pure, no Phaser): up to 8 squads & 100 soldiers in the side's own
 * 400×540 deploy half (`y: 282..520`). Wraps `@mamalik/shared` geometry, quick plans, templates and validator
 * so every UI gesture stays legal and the server's `validateFormationRanks` remains the source of truth.
 */
import {
  BATTLE_BRAIN,
  BATTLE_KIT,
  BATTLE_PLANS,
  BATTLE_SIM_RANKS,
  FORMATION_V6,
  RANKS_QUICK_PLANS,
  V6_UNITS,
  V6_UNIT_NAMES,
  autoFormationRanks,
  cleanCountsV6,
  countsOfRanks,
  disbandSquadRanks,
  expandTemplateRanks,
  fitTeamToTerrainRanks,
  placeSquadRanks,
  planFormation,
  reshapeSquadRanks,
  squadDepthRanks,
  squadHandlesRanks,
  squadWidthRanks,
  squadsOverlapRanks,
  terrainBoundsRanks,
  totalV6,
  validateFormationRanks,
  type BattlePlanId,
  type CountsV6,
  type FormationKind,
  type RanksFormationSquad,
  type RanksCue,
  type RanksOrder,
  type RanksTarget,
  type SideAmbush,
  type RanksQuickPlanId,
  type RanksReshapeMode,
  type RanksTemplateSquad,
  type V6Unit,
  type V6xTerrain,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';

export interface DraftV6 {
  readonly squads: readonly RanksFormationSquad[];
}

export type DraftActionError =
  'max_squads' | 'min_squad' | 'full' | 'no_troops' | 'overlap' | 'none' | 'attack_keep_all';

export type DraftActionResult =
  | { readonly ok: true; readonly draft: DraftV6; readonly selected?: number }
  | { readonly ok: false; readonly reason: DraftActionError; readonly draft: DraftV6 };

export { RANKS_QUICK_PLANS, squadHandlesRanks, squadWidthRanks, squadDepthRanks };
export type { RanksFormationSquad, RanksOrder, RanksQuickPlanId, RanksReshapeMode };

export const FIELD_RANKS = {
  w: BATTLE_SIM_RANKS.width,
  h: BATTLE_SIM_RANKS.height,
  deployYMin: BATTLE_SIM_RANKS.deploy.yMin,
  deployYMax: BATTLE_SIM_RANKS.deploy.yMax,
} as const;

/** Reserve soldiers not yet deployed in `draft`. */
export function reserveOf(draft: DraftV6, available: CountsV6): CountsV6 {
  const used = countsOfRanks(draft.squads);
  const out: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = (available[u] ?? 0) - (used[u] ?? 0);
    if (n > 0) out[u] = n;
  }
  return out;
}

/** Total soldiers currently deployed across all squads. */
export const deployedTotal = (draft: DraftV6): number => draft.squads.reduce((sum, s) => sum + s.count, 0);

/** Built-in quick plan (balanced, shield_wall, flank, guard_bows) for the current roster & terrain. */
export const autoDraftV6 = (
  available: CountsV6,
  terrain: V6xTerrain = 'plain',
  plan: RanksQuickPlanId = 'balanced',
): DraftV6 => ({
  squads: autoFormationRanks(cleanCountsV6(available), terrain, plan),
});

/** One of the ready plans, with who waits for what, for the current roster & terrain. */
export const planDraftV6 = (available: CountsV6, terrain: V6xTerrain, plan: BattlePlanId): DraftV6 => ({
  squads: planFormation(cleanCountsV6(available), terrain, plan),
});

/** Why this plan would change nothing with these soldiers (null = it works). */
export function planNeeds(plan: BattlePlanId, planned: DraftV6): string | null {
  const parts = BATTLE_PLANS.find((p) => p.id === plan)?.parts ?? {};
  const doing = (u: V6Unit) => parts[BATTLE_BRAIN.role[u]];
  const dividing = V6_UNITS.filter((u) => doing(u)?.order === 'pincer');
  // A plan built on dividing is nothing without the squad that divides.
  const strikes = dividing.length ? dividing : V6_UNITS.filter((u) => doing(u)?.cue !== undefined);
  if (!strikes.length || !planned.squads.length || planned.squads.some((s) => strikes.includes(s.unit)))
    return null;
  return `الخطة دي محتاجة ${strikes.map((u) => V6_UNIT_NAMES[u].nameAr).join(' أو ')}`;
}

/** Saved template expanded onto the current roster & terrain. */
export const draftFromTemplateV6 = (
  cells: readonly RanksTemplateSquad[],
  available: CountsV6,
  terrain: V6xTerrain = 'plain',
): DraftV6 => ({
  squads: expandTemplateRanks(cells, cleanCountsV6(available), terrain).squads,
});

/** Order-preserving comparison of two Tactical Ranks drafts. */
export function sameDraftV6(a: DraftV6, b: DraftV6): boolean {
  if (a.squads.length !== b.squads.length) return false;
  const orderKey = (o: RanksOrder | undefined) =>
    o === undefined ? '' : typeof o === 'object' ? `p:${o.protect}` : o;
  for (let i = 0; i < a.squads.length; i++) {
    const sa = a.squads[i] as RanksFormationSquad;
    const sb = b.squads[i] as RanksFormationSquad;
    if (
      sa.unit !== sb.unit ||
      sa.count !== sb.count ||
      sa.rows !== sb.rows ||
      Math.round(sa.x) !== Math.round(sb.x) ||
      Math.round(sa.y) !== Math.round(sb.y) ||
      Math.round(sa.angle ?? 0) !== Math.round(sb.angle ?? 0) ||
      orderKey(sa.order) !== orderKey(sb.order) ||
      sa.cue !== sb.cue ||
      sa.pincer !== sb.pincer ||
      sa.target !== sb.target
    ) {
      return false;
    }
  }
  return true;
}

/** Server-matching validation check. */
export const draftProblem = (draft: DraftV6, kind: FormationKind, terrain: V6xTerrain, available: CountsV6) =>
  validateFormationRanks({ squads: draft.squads, kind, terrain, available });

/** Hit-test the squad rectangle (rotated) or nearest center within pad. */
export function squadAtPoint(squads: readonly RanksFormationSquad[], x: number, y: number): number {
  let best = -1;
  let bestDist = Infinity;
  squads.forEach((s, i) => {
    const hw = Math.max(20, squadWidthRanks(s) / 2 + 8);
    const hd = Math.max(20, squadDepthRanks(s) / 2 + 8);
    const dx = Math.abs(x - s.x);
    const dy = Math.abs(y - s.y);
    if (dx <= hw && dy <= hd) {
      const d = Math.hypot(x - s.x, y - s.y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  });
  return best;
}

/** Hit-test one of the 3 reshape handles (`turn`, `width`, `depth`) of the active squad. */
export function handleAtPoint(
  squad: RanksFormationSquad,
  terrain: V6xTerrain,
  x: number,
  y: number,
  radius = 22,
): RanksReshapeMode | null {
  for (const h of squadHandlesRanks(squad, terrain)) {
    if (Math.hypot(x - h.x, y - h.y) <= radius) return h.mode;
  }
  return null;
}

/** Apply a move / turn / width / depth drag from `start` squad; rejects overlaps cleanly. */
export function reshapeDraftSquad(
  draft: DraftV6,
  index: number,
  start: RanksFormationSquad,
  mode: RanksReshapeMode,
  dx: number,
  dy: number,
  terrain: V6xTerrain,
): DraftActionResult {
  if (!draft.squads[index]) return { ok: false, reason: 'none', draft };
  const next = reshapeSquadRanks(start, mode, dx, dy, terrain);
  const collides = draft.squads.some((o, i) => i !== index && squadsOverlapRanks(next, o));
  if (collides) return { ok: false, reason: 'overlap', draft };
  const squads = draft.squads.map((s, i) => (i === index ? next : s));
  return { ok: true, draft: { squads }, selected: index };
}

/** Update tactical order of squad `index`. */
export function setSquadOrder(draft: DraftV6, index: number, order: RanksOrder | undefined): DraftV6 {
  if (!draft.squads[index]) return draft;
  const squads = draft.squads.map((s, i): RanksFormationSquad => {
    if (i !== index) return s;
    return {
      unit: s.unit,
      count: s.count,
      rows: s.rows,
      x: s.x,
      y: s.y,
      ...(s.angle !== undefined ? { angle: s.angle } : {}),
      ...(order !== undefined ? { order } : {}),
      ...(s.cue !== undefined ? { cue: s.cue } : {}),
      // Guarding a squad and hunting a group do not go together.
      ...(s.target && typeof order !== 'object' ? { target: s.target } : {}),
    };
  });
  return { squads };
}

/** Which enemies squad `index` goes for first (undefined = by its role). */
export function setSquadTarget(draft: DraftV6, index: number, target: RanksTarget | undefined): DraftV6 {
  return {
    squads: draft.squads.map((s, i): RanksFormationSquad => {
      if (i !== index) return s;
      const { order, ...rest } = s;
      delete (rest as { target?: RanksTarget }).target;
      const kept = target && typeof order === 'object' ? undefined : order;
      return { ...rest, ...(kept !== undefined ? { order: kept } : {}), ...(target ? { target } : {}) };
    }),
  };
}

/** Send up to 15 of squad `index` to hide at the side; what is left (5 or more, or nobody) stays in line. */
export function hideFromSquad(
  draft: DraftV6,
  index: number,
  side: 'left' | 'right',
): { draft: DraftV6; hidden: Omit<SideAmbush, 'level'> } | null {
  const s = draft.squads[index];
  const { minMen, maxMen } = BATTLE_KIT.ambush;
  if (!s || s.count < minMen) return null;
  if (s.count <= maxMen && draft.squads.length < 2) return null;
  // The hidden squad counts as one of the 8.
  if (s.count > maxMen && draft.squads.length >= FORMATION_V6.maxSquads) return null;
  const count = s.count <= maxMen ? s.count : Math.min(maxMen, s.count - FORMATION_V6.minSquadSize);
  const left = s.count - count;
  // The squads to protect are told by number: a squad that leaves moves the numbers after it.
  const squads = left
    ? draft.squads.map((q, i) => (i === index ? { ...s, count: left, rows: Math.min(s.rows, left) } : q))
    : draft.squads.flatMap((q, i): RanksFormationSquad[] => {
        if (i === index) return [];
        if (typeof q.order !== 'object' || q.order.protect < index) return [q];
        const { order, ...rest } = q;
        return [
          (order as { protect: number }).protect === index
            ? rest
            : { ...rest, order: { protect: (order as { protect: number }).protect - 1 } },
        ];
      });
  return {
    draft: { squads },
    hidden: {
      unit: s.unit,
      count,
      rows: Math.min(3, count),
      side,
      ...(s.target ? { target: s.target } : {}),
    },
  };
}

/** Squad `index` divides and goes round both sides; replaces its order. */
export function setSquadPincer(draft: DraftV6, index: number): DraftV6 {
  return {
    squads: setSquadOrder(draft, index, undefined).squads.map((s, i): RanksFormationSquad =>
      i === index ? { ...s, pincer: true } : s,
    ),
  };
}

/** When squad `index` moves off (undefined = at once). */
export function setSquadCue(draft: DraftV6, index: number, cue: RanksCue | undefined): DraftV6 {
  return {
    squads: draft.squads.map((s, i): RanksFormationSquad => {
      if (i !== index) return s;
      return { ...s, cue };
    }),
  };
}

/** Split squad `index` in half (requires count >= 10 and squads < 8 to respect the anti-decoy min-5 rule). */
export function splitDraftSquad(draft: DraftV6, index: number, terrain: V6xTerrain): DraftActionResult {
  const s = draft.squads[index];
  if (!s) return { ok: false, reason: 'none', draft };
  if (draft.squads.length >= FORMATION_V6.maxSquads) return { ok: false, reason: 'max_squads', draft };
  if (s.count < FORMATION_V6.minSquadSize * 2) return { ok: false, reason: 'min_squad', draft };

  const halfA = Math.ceil(s.count / 2);
  const halfB = s.count - halfA;
  const rowsA = Math.min(s.rows, halfA);
  const rowsB = Math.min(s.rows, halfB);
  const shift = Math.max(22, squadWidthRanks({ ...s, count: halfA, rows: rowsA }) / 2 + 8);
  // Both halves keep the timing; a squad told to divide has just done so, one half to each side.
  const { pincer, ...rest } = s;
  const a: RanksFormationSquad = placeSquadRanks(
    { ...rest, count: halfA, rows: rowsA, x: s.x - shift, ...(pincer ? { order: 'left' as const } : {}) },
    terrain,
  );
  const b: RanksFormationSquad = placeSquadRanks(
    {
      unit: s.unit,
      count: halfB,
      rows: rowsB,
      x: s.x + shift,
      y: s.y,
      ...(s.angle !== undefined ? { angle: s.angle } : {}),
      ...(s.cue !== undefined ? { cue: s.cue } : {}),
      ...(s.target ? { target: s.target } : {}),
      ...(pincer ? { order: 'right' as const } : {}),
    },
    terrain,
  );
  const next = draft.squads.map((sq, i) => (i === index ? a : sq));
  next.push(b);
  const fitted = fitTeamToTerrainRanks(next, terrain);
  return { ok: true, draft: { squads: fitted }, selected: fitted.length - 1 };
}

/** Disband squad `index` back into the region reserve (disabled on attack formations, where all troops fight). */
export function disbandDraftSquad(draft: DraftV6, index: number, kind: FormationKind): DraftActionResult {
  if (!draft.squads[index]) return { ok: false, reason: 'none', draft };
  if (kind === 'attack') return { ok: false, reason: 'attack_keep_all', draft };
  const squads = disbandSquadRanks(draft.squads, index);
  const nextSel = squads.length ? Math.min(index, squads.length - 1) : -1;
  return { ok: true, draft: { squads }, selected: nextSel };
}

/** Adjust soldier count of squad `index` by `delta` (`+5`, `-5`, etc.), respecting reserve, 100 cap, and min-5 rule. */
export function adjustSquadCount(
  draft: DraftV6,
  index: number,
  delta: number,
  available: CountsV6,
  kind: FormationKind,
  terrain: V6xTerrain,
): DraftActionResult {
  const s = draft.squads[index];
  if (!s) return { ok: false, reason: 'none', draft };
  const reserve = reserveOf(draft, available);
  const room = FORMATION_V6.maxFighters - deployedTotal(draft);
  const availUnit = available[s.unit] ?? 0;
  const minAllowed = availUnit >= FORMATION_V6.minSquadSize ? FORMATION_V6.minSquadSize : 1;

  if (delta > 0) {
    const add = Math.min(delta, reserve[s.unit] ?? 0, room);
    if (add <= 0) {
      return { ok: false, reason: room <= 0 ? 'full' : 'no_troops', draft };
    }
    const updated = placeSquadRanks({ ...s, count: s.count + add }, terrain);
    const list = draft.squads.map((sq, i) => (i === index ? updated : sq));
    return { ok: true, draft: { squads: fitTeamToTerrainRanks(list, terrain) }, selected: index };
  }

  if (kind === 'attack') {
    return { ok: false, reason: 'attack_keep_all', draft };
  }
  const nextCount = Math.max(minAllowed, s.count + delta);
  if (nextCount === s.count) {
    return { ok: false, reason: 'min_squad', draft };
  }
  const updated = placeSquadRanks({ ...s, count: nextCount, rows: Math.min(s.rows, nextCount) }, terrain);
  const list = draft.squads.map((sq, i) => (i === index ? updated : sq));
  return { ok: true, draft: { squads: list }, selected: index };
}

/** Deploy soldiers of `unit` from the reserve: either creates a new squad or tops up an existing squad of that unit. */
export function deployFromReserve(
  draft: DraftV6,
  unit: V6Unit,
  available: CountsV6,
  terrain: V6xTerrain,
): DraftActionResult {
  const reserve = reserveOf(draft, available);
  const haveReserve = reserve[unit] ?? 0;
  if (haveReserve <= 0) return { ok: false, reason: 'no_troops', draft };
  const room = FORMATION_V6.maxFighters - deployedTotal(draft);
  if (room <= 0) return { ok: false, reason: 'full', draft };

  const totalOfUnit = available[unit] ?? 0;
  const minNeed = totalOfUnit >= FORMATION_V6.minSquadSize ? FORMATION_V6.minSquadSize : 1;

  // If we already have 8 squads or reserve is smaller than minSquadSize, reinforce an existing squad of this unit.
  const existingIdx = draft.squads.findIndex((s) => s.unit === unit);
  if (
    (draft.squads.length >= FORMATION_V6.maxSquads || Math.min(haveReserve, room) < minNeed) &&
    existingIdx >= 0
  ) {
    const add = Math.min(haveReserve, room, 10);
    const updated = placeSquadRanks(
      {
        ...(draft.squads[existingIdx] as RanksFormationSquad),
        count: (draft.squads[existingIdx] as RanksFormationSquad).count + add,
      },
      terrain,
    );
    const list = draft.squads.map((sq, i) => (i === existingIdx ? updated : sq));
    return { ok: true, draft: { squads: fitTeamToTerrainRanks(list, terrain) }, selected: existingIdx };
  }

  if (draft.squads.length >= FORMATION_V6.maxSquads) return { ok: false, reason: 'max_squads', draft };
  const add = Math.min(haveReserve, room, 20);
  if (add < minNeed) return { ok: false, reason: 'min_squad', draft };

  const { xMin, xMax } = terrainBoundsRanks(terrain);
  const rows = add >= 16 ? 4 : add >= 9 ? 3 : 2;
  const startY = unit === 'archer' || unit === 'sapper' || unit === 'hakim' ? 468 : 365;
  const candidate = placeSquadRanks(
    { unit, count: add, rows, x: Math.round((xMin + xMax) / 2), y: startY },
    terrain,
  );
  const fitted = fitTeamToTerrainRanks([...draft.squads, candidate], terrain);
  return { ok: true, draft: { squads: fitted }, selected: fitted.length - 1 };
}

/** Short Arabic reason for a refused editor gesture. */
export function refusalText(r: DraftActionError): string {
  switch (r) {
    case 'max_squads':
      return `الحد الأقصى ${arDigits(FORMATION_V6.maxSquads)} فرق`;
    case 'min_squad':
      return `الفرقة لازم فيها ${arDigits(FORMATION_V6.minSquadSize)} جنود على الأقل`;
    case 'full':
      return `الميدان مكتمل (${arDigits(FORMATION_V6.maxFighters)} جندي)`;
    case 'no_troops':
      return 'مفيش جنود تانيين في الاحتياطي من النوع ده';
    case 'overlap':
      return 'المكان ده متداخل مع فرقة تانية';
    case 'attack_keep_all':
      return 'كل جيش الهجوم لازم ينزل المعركة';
    default:
      return 'التعديل مش متاح دلوقتي';
  }
}

export function totalReserveCount(draft: DraftV6, available: CountsV6): number {
  return totalV6(reserveOf(draft, available));
}
