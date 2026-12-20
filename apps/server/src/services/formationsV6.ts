/**
 * Combat V6 formations (step 3 of the V6 plan): persistence for the single-fighter formations in
 * `@mamalik/shared` `formation/formationV6.ts`. `formations.ts` dispatches here in a `combatV6` season.
 *
 * Reserve rule: a region's barracks hold at most `FORMATION_V6.garrisonMax` (18) fighters. The formation is up to
 * 12 placed fighters (what the player placed, kept as is while the troops exist, then filled with the roster's
 * mix); everything beyond the 12 is the reserve and does not fight the same battle. There is no home-guard levy.
 * The formation that fights is read when the battle fires, like V1-V5 (`resolveRegionDefenceV6`).
 */
import {
  V6_BATTLE_TERRAIN,
  FORMATION,
  FORMATION_V6,
  autoFormationV6,
  cleanCountsV6,
  expandTemplateV6,
  fitToGarrisonV6,
  fromStoredFightersV6,
  isV6Unit,
  templateFromFightersV6,
  toCombatV6Side,
  toStoredFighterV6,
  totalV6,
  validateFormationV6,
  validateTemplateV6,
  type ArmyFormationViewV6,
  type CombatV6Fighter,
  type CountsV6,
  type CreateTemplateCommandV6,
  type FormationFighterV6,
  type FormationKind,
  type FormationTemplateViewV6,
  type RegionFormationViewV6,
  type SetAttackFormationCommandV6,
  type SetFormationCommandV6,
  type TemplateFighterV6,
  type TerrainId,
  type UpdateTemplateCommandV6,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { armyUnits, regionTroops } from './armyRoster.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { readUnitLevels } from './unitLevels.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface TemplateRowV6 {
  id: string;
  slot: number;
  name: string;
  kind: FormationKind;
  is_default: boolean;
  cells: TemplateFighterV6[];
}
interface FormationRowV6 {
  id: string;
  template_id: string | null;
  cells: unknown[];
}

const rosterOf = (c: Readonly<Record<string, number | undefined>>): CountsV6 => cleanCountsV6(c);

/** Unit ids a command may name in a season: V6 seasons only the seven V6 types, older seasons none of the V6-only ones. */
export async function assertUnitIdsForSeason(
  q: Queryable,
  seasonId: string,
  ids: readonly string[],
): Promise<void> {
  const v6 = await seasonIsCombatV6(q, seasonId);
  const V6_ONLY = ['shieldbearer', 'halberdier', 'sapper', 'hakim'];
  for (const id of ids)
    if (v6 ? !isV6Unit(id) : V6_ONLY.includes(id)) throw new ApiError(409, 'unit_unavailable');
}

/** Fighters now in a region's barracks, plus training still queued or running there and troops walking in. */
export async function regionLoadV6(q: Queryable, regionId: string): Promise<number> {
  const garrison = totalV6(rosterOf(await regionTroops(q, regionId)));
  const [t] = await q.query<{ n: number }>(
    `select coalesce(sum(count), 0)::int as n from training_queue
     where region_id = $1 and status in ('queued', 'in_progress')`,
    [regionId],
  );
  const [m] = await q.query<{ n: number }>(
    `select coalesce(sum(u.count), 0)::int as n
     from armies a
     join army_units u on u.army_id = a.id
     join regions r on r.id = a.target_region_id
     where a.target_region_id = $1 and a.status = 'moving' and a.kingdom_id = r.owner_kingdom_id`,
    [regionId],
  );
  return garrison + (t?.n ?? 0) + (m?.n ?? 0);
}

/** A V6 barracks never holds more than 18: refuses when `adding` more would not fit. */
export async function assertGarrisonRoomV6(q: Queryable, regionId: string, adding: number): Promise<void> {
  if ((await regionLoadV6(q, regionId)) + adding > FORMATION_V6.garrisonMax)
    throw new ApiError(409, 'garrison_full');
}

async function templateRows(q: Queryable, kingdomId: string): Promise<TemplateRowV6[]> {
  return q.query<TemplateRowV6>(
    'select id, slot, name, kind, is_default, cells from formation_templates where kingdom_id = $1 order by slot',
    [kingdomId],
  );
}

const templateFighters = (t: { cells: unknown[] }): FormationFighterV6[] => fromStoredFightersV6(t.cells);

export async function listTemplatesV6(q: Queryable, kingdomId: string): Promise<FormationTemplateViewV6[]> {
  const rows = await templateRows(q, kingdomId);
  const linked = await q.query<{ template_id: string; n: number }>(
    `select template_id, count(*)::int as n from formations
     where kingdom_id = $1 and template_id is not null group by template_id`,
    [kingdomId],
  );
  return rows.map((t) => ({
    id: t.id,
    slot: t.slot,
    name: t.name,
    kind: t.kind,
    isDefault: t.is_default,
    fighters: t.cells,
    linked: linked.find((l) => l.template_id === t.id)?.n ?? 0,
  }));
}

interface RegionV6 {
  id: string;
  name: string;
  terrain: TerrainId;
  owner_kingdom_id: string | null;
}

const formationRow = async (q: Queryable, regionId: string) =>
  (
    await q.query<FormationRowV6>('select id, template_id, cells from formations where region_id = $1', [
      regionId,
    ])
  )[0];

export interface ResolvedDefenceV6 {
  readonly fighters: FormationFighterV6[];
  readonly reserve: CountsV6;
  readonly garrison: CountsV6;
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
}

/** What would defend the region now (saved = fitted, linked = template filled, none = default template or auto). */
export async function resolveDefenceV6(
  q: Queryable,
  regionId: string,
  ownerId: string | null,
): Promise<ResolvedDefenceV6> {
  const garrison = rosterOf(await regionTroops(q, regionId));
  const row = await formationRow(q, regionId);
  if (row?.template_id) {
    const [t] = await q.query<TemplateRowV6>('select * from formation_templates where id = $1', [
      row.template_id,
    ]);
    if (t)
      return {
        ...expandTemplateV6(templateFighters(t), garrison),
        garrison,
        source: 'template',
        templateId: t.id,
      };
  }
  if (row)
    return {
      ...fitToGarrisonV6(fromStoredFightersV6(row.cells), garrison),
      garrison,
      source: 'saved',
      templateId: null,
    };
  const t = ownerId
    ? (await templateRows(q, ownerId)).find((x) => x.is_default && x.kind === 'defence')
    : undefined;
  if (t)
    return {
      ...expandTemplateV6(templateFighters(t), garrison),
      garrison,
      source: 'template',
      templateId: t.id,
    };
  return {
    ...fitToGarrisonV6(autoFormationV6(garrison), garrison),
    garrison,
    source: 'auto',
    templateId: null,
  };
}

/** For the battle (step 4): the defence as `simulateCombatV6` input at the owner's levels. Bandits fight at level 1. */
export async function resolveRegionDefenceV6(
  q: Queryable,
  regionId: string,
): Promise<{ fighters: CombatV6Fighter[]; reserve: CountsV6 }> {
  const [r] = await q.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id = $1',
    [regionId],
  );
  const d = await resolveDefenceV6(q, regionId, r?.owner_kingdom_id ?? null);
  const levels = r?.owner_kingdom_id ? await readUnitLevels(q, r.owner_kingdom_id) : {};
  return { fighters: toCombatV6Side(d.fighters, levels, 'defender'), reserve: d.reserve };
}

/** For the battle (step 4): the army's attack formation fitted to the fighters it still has (max 12). */
export async function resolveArmyAttackV6(
  q: Queryable,
  armyId: string,
  kingdomId: string,
): Promise<{ fighters: CombatV6Fighter[]; reserve: CountsV6 }> {
  const units = rosterOf(await armyUnits(q, armyId));
  const [row] = await q.query<{ cells: unknown[] }>('select cells from formations where army_id = $1', [
    armyId,
  ]);
  const saved = fromStoredFightersV6(row?.cells ?? []);
  const fit = fitToGarrisonV6(saved.length ? saved : autoFormationV6(units), units);
  return {
    fighters: toCombatV6Side(fit.fighters, await readUnitLevels(q, kingdomId), 'attacker'),
    reserve: fit.reserve,
  };
}

export async function getRegionFormationV6(
  q: Queryable,
  kingdomId: string,
  r: RegionV6,
): Promise<RegionFormationViewV6> {
  const d = await resolveDefenceV6(q, r.id, kingdomId);
  const [b] = await q.query<{ level: number }>(
    "select level from region_slots where region_id = $1 and building = 'barracks'",
    [r.id],
  );
  return {
    combat: 'v6',
    regionId: r.id,
    regionName: r.name,
    terrain: V6_BATTLE_TERRAIN[r.terrain] ?? 'plain',
    barracksLevel: b?.level ?? 0,
    garrison: d.garrison,
    garrisonMax: FORMATION_V6.garrisonMax,
    fighters: d.fighters,
    reserve: d.reserve,
    source: d.source,
    templateId: d.templateId,
    templates: await listTemplatesV6(q, kingdomId),
  };
}

async function upsertRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  fighters: readonly FormationFighterV6[],
  at: UtcMillis,
) {
  await q.query(
    `insert into formations (kingdom_id, region_id, template_id, cells, fort_pieces, updated_at)
     values ($1, $2, $3, $4::jsonb, '[]'::jsonb, $5)
     on conflict (region_id) do update set template_id = excluded.template_id, cells = excluded.cells,
       fort_pieces = '[]'::jsonb, updated_at = excluded.updated_at`,
    [kingdomId, regionId, templateId, JSON.stringify(fighters.map(toStoredFighterV6)), iso(at)],
  );
}

export async function setRegionFormationV6(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  cmd: SetFormationCommandV6,
  at: UtcMillis,
): Promise<void> {
  const available = rosterOf(await regionTroops(tx, regionId));
  const problem = validateFormationV6({ fighters: cmd.fighters, kind: 'defence', available });
  if (problem) throw new ApiError(409, problem);
  await upsertRegionFormation(tx, kingdomId, regionId, null, cmd.fighters, at);
}

export async function linkRegionTemplateV6(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  at: UtcMillis,
): Promise<void> {
  const now = await resolveDefenceV6(tx, regionId, kingdomId);
  if (templateId === null) return upsertRegionFormation(tx, kingdomId, regionId, null, now.fighters, at);
  const [t] = await tx.query<TemplateRowV6>(
    'select * from formation_templates where id = $1 and kingdom_id = $2',
    [templateId, kingdomId],
  );
  if (!t || t.kind !== 'defence') throw new ApiError(404, 'not_found');
  await upsertRegionFormation(
    tx,
    kingdomId,
    regionId,
    templateId,
    expandTemplateV6(templateFighters(t), now.garrison).fighters,
    at,
  );
}

/** Re-fills the stored fighters of every region linked to a template. */
export async function refillLinkedV6(q: Queryable, templateId: string, at: UtcMillis): Promise<void> {
  const [t] = await q.query<TemplateRowV6>('select * from formation_templates where id = $1', [templateId]);
  if (!t) return;
  const linked = await q.query<{ id: string; region_id: string }>(
    'select id, region_id from formations where template_id = $1 and region_id is not null',
    [templateId],
  );
  for (const f of linked) {
    const fit = expandTemplateV6(templateFighters(t), rosterOf(await regionTroops(q, f.region_id)));
    await q.query('update formations set cells = $2::jsonb, updated_at = $3 where id = $1', [
      f.id,
      JSON.stringify(fit.fighters.map(toStoredFighterV6)),
      iso(at),
    ]);
  }
}

/** Template cells as stored: `{unit, share, x, y, stance?, priority?}`. */
export function storedTemplateV6(fighters: readonly FormationFighterV6[]): TemplateFighterV6[] {
  return templateFromFightersV6(fighters);
}

export function checkTemplateV6(
  cmd: Pick<CreateTemplateCommandV6 | UpdateTemplateCommandV6, 'fighters'>,
): void {
  if (!cmd.fighters) return;
  const bad = validateTemplateV6(templateFromFightersV6(cmd.fighters));
  if (bad) throw new ApiError(409, bad);
}

export async function getArmyFormationV6(
  q: Queryable,
  kingdomId: string,
  armyId: string,
): Promise<ArmyFormationViewV6> {
  const units = rosterOf(await armyUnits(q, armyId));
  const [row] = await q.query<{ cells: unknown[] }>('select cells from formations where army_id = $1', [
    armyId,
  ]);
  const saved = fromStoredFightersV6(row?.cells ?? []);
  const fit = fitToGarrisonV6(saved.length ? saved : autoFormationV6(units), units);
  void kingdomId;
  return { combat: 'v6', armyId, units, fighters: fit.fighters, reserve: fit.reserve };
}

export async function setArmyFormationV6(
  tx: Queryable,
  kingdomId: string,
  armyId: string,
  cmd: SetAttackFormationCommandV6,
  at: UtcMillis,
): Promise<void> {
  const problem = validateFormationV6({
    fighters: cmd.fighters,
    kind: 'attack',
    available: rosterOf(await armyUnits(tx, armyId)),
  });
  if (problem) throw new ApiError(409, problem);
  await tx.query(
    `insert into formations (kingdom_id, army_id, cells, updated_at) values ($1, $2, $3::jsonb, $4)
     on conflict (army_id) do update set cells = excluded.cells, updated_at = excluded.updated_at`,
    [kingdomId, armyId, JSON.stringify(cmd.fighters.map(toStoredFighterV6)), iso(at)],
  );
}

/** The 12-fighter attack limit, and the cells for a march: a template, explicit fighters, or none (built-in). */
export async function marchFormationV6(
  tx: Queryable,
  kingdomId: string,
  units: Readonly<Record<string, number | undefined>>,
  formation: { templateId: string } | { fighters: readonly FormationFighterV6[] } | undefined,
): Promise<FormationFighterV6[] | null> {
  const roster = rosterOf(units);
  if (totalV6(roster) > FORMATION_V6.maxFighters) throw new ApiError(409, 'army_too_big');
  if (!formation) return null;
  let fighters: readonly FormationFighterV6[];
  if ('templateId' in formation) {
    const [t] = await tx.query<TemplateRowV6>(
      `select * from formation_templates where id = $1 and kingdom_id = $2 and kind = 'attack'`,
      [formation.templateId, kingdomId],
    );
    if (!t) throw new ApiError(409, 'attack_template_not_found');
    fighters = expandTemplateV6(templateFighters(t), roster).fighters;
  } else fighters = formation.fighters;
  const problem = validateFormationV6({ fighters, kind: 'attack', available: roster });
  if (problem) throw new ApiError(409, problem);
  return [...fighters];
}

export const TEMPLATES_MAX = FORMATION.templatesMax;
