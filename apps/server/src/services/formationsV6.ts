/**
 * Tactical Ranks formations (`sim_version: 13`, owner decision 2026-12-21):
 * Persistence for squad-based formations in `@mamalik/shared` `formation/formationRanks.ts`.
 *
 * Reserve rule: a region's barracks hold at most `FORMATION_V6.garrisonMax` (150) soldiers.
 * The fighting formation holds up to 100 soldiers in 1–8 squads (min 5/squad unless total of that unit < 5);
 * excess troops up to 50 wait in reserve and refill automatically after a defensive win.
 */
import {
  V6_BATTLE_TERRAIN,
  FORMATION,
  FORMATION_V6,
  autoFormationRanks,
  cleanCountsV6,
  expandTemplateRanks,
  fitToGarrisonRanks,
  fromStoredSquadsRanks,
  fromStoredTemplateRanks,
  isV6Unit,
  lineWithout,
  templateFromSquadsRanks,
  toCombatRanksSide,
  toStoredSquadRanks,
  totalV6,
  v6BattleTerrain,
  validateFormationRanks,
  validateTemplateRanks,
  type ArmyFormationViewRanks,
  type CombatRanksSquadInput,
  type CombatRanksTrapPlacement,
  type CountsV6,
  type CreateTemplateCommandRanks,
  type FormationKind,
  type FormationTemplateViewRanks,
  type MarchAmbush,
  type RanksFormationSquad,
  type RanksTemplateSquad,
  type RegionFormationViewRanks,
  type SetAttackFormationCommandRanks,
  type SetFormationCommandRanks,
  type TerrainId,
  type UpdateTemplateCommandRanks,
  type UtcMillis,
  type V6xTerrain,
} from '@mamalik/shared';
import { assertPlanOrders, hiddenOnMarch, kingdomHasBattleKit, regionKitFrom } from './battleKit.ts';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { armyUnits, regionTroops } from './armyRoster.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { readUnitLevels } from './unitLevels.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface TemplateRowRanks {
  id: string;
  slot: number;
  name: string;
  kind: FormationKind;
  is_default: boolean;
  cells: unknown[];
}

interface FormationRowRanks {
  id: string;
  template_id: string | null;
  cells: unknown[];
}

const rosterOf = (c: Readonly<Record<string, number | undefined>>): CountsV6 => cleanCountsV6(c);

/** Unit ids a command may name in a season: active seasons allow only the seven active unit types. */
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

/** `present`: soldiers in the region and own troops walking in. `load`: those plus training queued or running there. */
export async function regionSoldiersV6(
  q: Queryable,
  regionId: string,
): Promise<{ present: number; load: number }> {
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
  const present = garrison + (m?.n ?? 0);
  return { present, load: present + (t?.n ?? 0) };
}

/** What counts against the 150 of a region. */
export const regionLoadV6 = async (q: Queryable, regionId: string): Promise<number> =>
  (await regionSoldiersV6(q, regionId)).load;

/** Barracks never hold more than 150 (`FORMATION_V6.garrisonMax`): refuses when `adding` more would not fit. */
export async function assertGarrisonRoomV6(q: Queryable, regionId: string, adding: number): Promise<void> {
  if ((await regionLoadV6(q, regionId)) + adding > FORMATION_V6.garrisonMax)
    throw new ApiError(409, 'garrison_full');
}

async function templateRows(q: Queryable, kingdomId: string): Promise<TemplateRowRanks[]> {
  return q.query<TemplateRowRanks>(
    'select id, slot, name, kind, is_default, cells from formation_templates where kingdom_id = $1 order by slot',
    [kingdomId],
  );
}

const templateSquads = (t: { cells: unknown[] }): RanksTemplateSquad[] => fromStoredTemplateRanks(t.cells);

export async function listTemplatesV6(
  q: Queryable,
  kingdomId: string,
): Promise<FormationTemplateViewRanks[]> {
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
    squads: templateSquads(t),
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
    await q.query<FormationRowRanks>('select id, template_id, cells from formations where region_id = $1', [
      regionId,
    ])
  )[0];

export interface ResolvedDefenceV6 {
  readonly squads: RanksFormationSquad[];
  readonly reserve: CountsV6;
  readonly garrison: CountsV6;
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
}

/** What would defend the region now (saved = fitted, linked = template expanded, none = default template or auto). */
export async function resolveDefenceV6(
  q: Queryable,
  regionId: string,
  ownerId: string | null,
  terrain: V6xTerrain = 'plain',
): Promise<ResolvedDefenceV6> {
  const garrison = rosterOf(await regionTroops(q, regionId));
  const row = await formationRow(q, regionId);
  if (row?.template_id) {
    const [t] = await q.query<TemplateRowRanks>('select * from formation_templates where id = $1', [
      row.template_id,
    ]);
    if (t) {
      const cells = templateSquads(t);
      if (cells.length) {
        return {
          ...expandTemplateRanks(cells, garrison, terrain),
          garrison,
          source: 'template',
          templateId: t.id,
        };
      }
    }
  }
  if (row) {
    const saved = fromStoredSquadsRanks(row.cells);
    if (saved.length || row.cells.length === 0) {
      return {
        ...fitToGarrisonRanks(saved, garrison, terrain),
        garrison,
        source: 'saved',
        templateId: null,
      };
    }
  }
  const t = ownerId
    ? (await templateRows(q, ownerId)).find((x) => x.is_default && x.kind === 'defence')
    : undefined;
  if (t) {
    const cells = templateSquads(t);
    if (cells.length) {
      return {
        ...expandTemplateRanks(cells, garrison, terrain),
        garrison,
        source: 'template',
        templateId: t.id,
      };
    }
  }
  return {
    ...fitToGarrisonRanks(autoFormationRanks(garrison, terrain), garrison, terrain),
    garrison,
    source: 'auto',
    templateId: null,
  };
}

/** For the battle: defence as `simulateCombatRanks` input at owner's levels plus Fort level (0..3). */
export async function resolveRegionDefenceV6(
  q: Queryable,
  regionId: string,
): Promise<{ squads: CombatRanksSquadInput[]; reserve: CountsV6; fortLevel: number }> {
  const [r] = await q.query<{ owner_kingdom_id: string | null; terrain: TerrainId }>(
    'select owner_kingdom_id, terrain from regions where id = $1',
    [regionId],
  );
  const terrain = v6BattleTerrain(r?.terrain);
  const d = await resolveDefenceV6(q, regionId, r?.owner_kingdom_id ?? null, terrain);
  const levels = r?.owner_kingdom_id ? await readUnitLevels(q, r.owner_kingdom_id) : {};
  const [fort] = await q.query<{ level: number }>(
    "select level from region_slots where region_id = $1 and building = 'fort'",
    [regionId],
  );
  return {
    squads: toCombatRanksSide(d.squads, levels),
    reserve: d.reserve,
    fortLevel: fort?.level ?? 0,
  };
}

const autoLine = (units: CountsV6, hidden: MarchAmbush | null, terrain: V6xTerrain) =>
  autoFormationRanks(units, terrain, undefined, FORMATION_V6.maxSquads - (hidden ? 1 : 0));

/**
 * For the battle: army's attack formation fitted to its remaining soldiers (max 100 in 1–8 squads), without the squad
 * that hides.
 */
export async function resolveArmyAttackV6(
  q: Queryable,
  armyId: string,
  kingdomId: string,
  terrain: V6xTerrain = 'plain',
  hidden: MarchAmbush | null = null,
): Promise<{ squads: CombatRanksSquadInput[]; reserve: CountsV6 }> {
  const units = lineWithout(rosterOf(await armyUnits(q, armyId)), hidden);
  const [row] = await q.query<{ cells: unknown[] }>('select cells from formations where army_id = $1', [
    armyId,
  ]);
  const saved = fromStoredSquadsRanks(row?.cells ?? []);
  const fit = fitToGarrisonRanks(saved.length ? saved : autoLine(units, hidden, terrain), units, terrain);
  return {
    squads: toCombatRanksSide(fit.squads, await readUnitLevels(q, kingdomId)),
    reserve: fit.reserve,
  };
}

function parseStoredTrap(raw: unknown): CombatRanksTrapPlacement | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string' || typeof t.x !== 'number' || typeof t.y !== 'number') return null;
  return { id: t.id as CombatRanksTrapPlacement['id'], x: Math.round(t.x), y: Math.round(t.y) };
}

export async function getRegionFormationV6(
  q: Queryable,
  kingdomId: string,
  r: RegionV6,
): Promise<RegionFormationViewRanks> {
  const terrain = V6_BATTLE_TERRAIN[r.terrain] ?? 'plain';
  const d = await resolveDefenceV6(q, r.id, kingdomId, terrain);
  const slots = await q.query<{ building: string; level: number }>(
    "select building, level from region_slots where region_id = $1 and building in ('barracks', 'fort')",
    [r.id],
  );
  const [trapRow] = await q.query<{ defence_trap: unknown; defence_kit: unknown }>(
    'select defence_trap, defence_kit from regions where id = $1',
    [r.id],
  );
  return {
    combat: 'ranks',
    regionId: r.id,
    regionName: r.name,
    terrain,
    barracksLevel: slots.find((s) => s.building === 'barracks')?.level ?? 0,
    fortLevel: slots.find((s) => s.building === 'fort')?.level ?? 0,
    garrison: d.garrison,
    garrisonMax: FORMATION_V6.garrisonMax,
    maxSoldiers: FORMATION_V6.maxFighters,
    maxSquads: FORMATION_V6.maxSquads,
    minSquadSize: FORMATION_V6.minSquadSize,
    squads: d.squads,
    reserve: d.reserve,
    source: d.source,
    templateId: d.templateId,
    templates: await listTemplatesV6(q, kingdomId),
    trap: parseStoredTrap(trapRow?.defence_trap),
    ...((await kingdomHasBattleKit(q, kingdomId)) ? { kit: regionKitFrom(trapRow?.defence_kit) } : {}),
  };
}

async function upsertRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  squads: readonly RanksFormationSquad[],
  at: UtcMillis,
) {
  await q.query(
    `insert into formations (kingdom_id, region_id, template_id, cells, fort_pieces, updated_at)
     values ($1, $2, $3, $4::jsonb, '[]'::jsonb, $5)
     on conflict (region_id) do update set template_id = excluded.template_id, cells = excluded.cells,
       fort_pieces = '[]'::jsonb, updated_at = excluded.updated_at`,
    [kingdomId, regionId, templateId, JSON.stringify(squads.map(toStoredSquadRanks)), iso(at)],
  );
}

export async function setRegionFormationV6(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  cmd: SetFormationCommandRanks,
  at: UtcMillis,
): Promise<void> {
  const [r] = await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [regionId]);
  const terrain = v6BattleTerrain(r?.terrain);
  const available = rosterOf(await regionTroops(tx, regionId));
  await assertPlanOrders(tx, kingdomId, cmd.squads);
  const problem = validateFormationRanks({ squads: cmd.squads, kind: 'defence', terrain, available });
  if (problem) throw new ApiError(409, problem);
  await upsertRegionFormation(tx, kingdomId, regionId, null, cmd.squads, at);
}

export async function linkRegionTemplateV6(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  at: UtcMillis,
): Promise<void> {
  const [r] = await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [regionId]);
  const terrain = v6BattleTerrain(r?.terrain);
  const now = await resolveDefenceV6(tx, regionId, kingdomId, terrain);
  if (templateId === null) return upsertRegionFormation(tx, kingdomId, regionId, null, now.squads, at);
  const [t] = await tx.query<TemplateRowRanks>(
    'select * from formation_templates where id = $1 and kingdom_id = $2',
    [templateId, kingdomId],
  );
  if (!t || t.kind !== 'defence') throw new ApiError(404, 'not_found');
  await upsertRegionFormation(
    tx,
    kingdomId,
    regionId,
    templateId,
    expandTemplateRanks(templateSquads(t), now.garrison, terrain).squads,
    at,
  );
}

/** Re-fills the stored squads of every region linked to a template. */
export async function refillLinkedV6(q: Queryable, templateId: string, at: UtcMillis): Promise<void> {
  const [t] = await q.query<TemplateRowRanks>('select * from formation_templates where id = $1', [
    templateId,
  ]);
  if (!t) return;
  const linked = await q.query<{ id: string; region_id: string; terrain: TerrainId }>(
    `select f.id, f.region_id, r.terrain from formations f join regions r on r.id = f.region_id
     where f.template_id = $1 and f.region_id is not null`,
    [templateId],
  );
  for (const f of linked) {
    const terrain = v6BattleTerrain(f.terrain);
    const fit = expandTemplateRanks(templateSquads(t), rosterOf(await regionTroops(q, f.region_id)), terrain);
    await q.query('update formations set cells = $2::jsonb, updated_at = $3 where id = $1', [
      f.id,
      JSON.stringify(fit.squads.map(toStoredSquadRanks)),
      iso(at),
    ]);
  }
}

/** Template cells as stored: `{unit, share, rows, x, y, angle?, order?}`. */
export function storedTemplateV6(squads: readonly RanksFormationSquad[]): RanksTemplateSquad[] {
  return templateFromSquadsRanks(squads);
}

export function checkTemplateV6(
  cmd: Pick<CreateTemplateCommandRanks | UpdateTemplateCommandRanks, 'squads'>,
): void {
  if (!cmd.squads) return;
  const bad = validateTemplateRanks(templateFromSquadsRanks(cmd.squads));
  if (bad) throw new ApiError(409, bad);
}

export async function getArmyFormationV6(
  q: Queryable,
  kingdomId: string,
  armyId: string,
): Promise<ArmyFormationViewRanks> {
  const all = rosterOf(await armyUnits(q, armyId));
  const [a] = await q.query<{ target_region_id: string | null }>(
    'select target_region_id from armies where id = $1',
    [armyId],
  );
  const [tr] = a?.target_region_id
    ? await q.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [a.target_region_id])
    : [];
  const terrain = v6BattleTerrain(tr?.terrain);
  const hidden = await hiddenOnMarch(q, armyId, all, terrain);
  const units = lineWithout(all, hidden);
  const [row] = await q.query<{ cells: unknown[] }>('select cells from formations where army_id = $1', [
    armyId,
  ]);
  const saved = fromStoredSquadsRanks(row?.cells ?? []);
  const fit = fitToGarrisonRanks(saved.length ? saved : autoLine(units, hidden, terrain), units, terrain);
  void kingdomId;
  return {
    combat: 'ranks',
    armyId,
    terrain,
    units,
    maxSoldiers: FORMATION_V6.maxFighters,
    maxSquads: FORMATION_V6.maxSquads,
    minSquadSize: FORMATION_V6.minSquadSize,
    squads: fit.squads,
    reserve: fit.reserve,
  };
}

/** The hidden squad is one of the 8, and its soldiers cannot stand in line too. */
function attackProblem(
  squads: readonly RanksFormationSquad[],
  roster: CountsV6,
  hidden: MarchAmbush | null,
  terrain: V6xTerrain,
) {
  if (hidden && squads.length >= FORMATION_V6.maxSquads) return 'formation_too_many_squads' as const;
  return validateFormationRanks({ squads, kind: 'attack', terrain, available: lineWithout(roster, hidden) });
}

export async function setArmyFormationV6(
  tx: Queryable,
  kingdomId: string,
  armyId: string,
  cmd: SetAttackFormationCommandRanks,
  at: UtcMillis,
): Promise<void> {
  const [a] = await tx.query<{ target_region_id: string | null }>(
    'select target_region_id from armies where id = $1',
    [armyId],
  );
  const [tr] = a?.target_region_id
    ? await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [
        a.target_region_id,
      ])
    : [];
  const terrain = v6BattleTerrain(tr?.terrain);
  await assertPlanOrders(tx, kingdomId, cmd.squads);
  const all = rosterOf(await armyUnits(tx, armyId));
  const hidden = await hiddenOnMarch(tx, armyId, all, terrain);
  const problem = attackProblem(cmd.squads, all, hidden, terrain);
  if (problem) throw new ApiError(409, problem);
  await tx.query(
    `insert into formations (kingdom_id, army_id, cells, updated_at) values ($1, $2, $3::jsonb, $4)
     on conflict (army_id) do update set cells = excluded.cells, updated_at = excluded.updated_at`,
    [kingdomId, armyId, JSON.stringify(cmd.squads.map(toStoredSquadRanks)), iso(at)],
  );
}

/** The 100-soldier attack limit, and the squads for a march: a template, explicit squads, or none (auto). */
export async function marchFormationV6(
  tx: Queryable,
  kingdomId: string,
  units: Readonly<Record<string, number | undefined>>,
  formation: { templateId: string } | { squads: readonly RanksFormationSquad[] } | undefined,
  terrain: V6xTerrain = 'plain',
  hidden: MarchAmbush | null = null,
): Promise<RanksFormationSquad[] | null> {
  const roster = rosterOf(units);
  if (totalV6(roster) > FORMATION_V6.maxFighters) throw new ApiError(409, 'army_too_big');
  if (!formation) return null;
  let squads: readonly RanksFormationSquad[];
  if ('templateId' in formation) {
    const [t] = await tx.query<TemplateRowRanks>(
      `select * from formation_templates where id = $1 and kingdom_id = $2 and kind = 'attack'`,
      [formation.templateId, kingdomId],
    );
    if (!t) throw new ApiError(409, 'attack_template_not_found');
    squads = expandTemplateRanks(templateSquads(t), lineWithout(roster, hidden), terrain).squads;
  } else {
    squads = formation.squads;
    await assertPlanOrders(tx, kingdomId, squads);
  }
  const problem = attackProblem(squads, roster, hidden, terrain);
  if (problem) throw new ApiError(409, problem);
  return [...squads];
}

export const TEMPLATES_MAX = FORMATION.templatesMax;
