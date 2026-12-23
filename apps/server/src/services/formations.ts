/**
 * Region defence & army attack formations (Tactical Ranks: 1–8 squads, up to 100 fighting + 50 reserve = 150 cap).
 * Delegates all placement/resolution rules to `formationsV6.ts`.
 */
import {
  FORMATION,
  type ArmyFormationViewRanks,
  type CreateTemplateCommandRanks,
  type FormationKind,
  type FormationTemplateViewRanks,
  type RegionFormationViewRanks,
  type SetAttackFormationCommandRanks,
  type SetFormationCommandRanks,
  type TerrainId,
  type UpdateTemplateCommandRanks,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { assertPlanOrders } from './battleKit.ts';
import { ApiError } from '../errors.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import {
  checkTemplateV6,
  getArmyFormationV6,
  getRegionFormationV6,
  linkRegionTemplateV6,
  listTemplatesV6,
  refillLinkedV6,
  setArmyFormationV6,
  setRegionFormationV6,
  storedTemplateV6,
} from './formationsV6.ts';

const iso = (ms: number) => new Date(ms).toISOString();

interface RegionRow {
  id: string;
  season_id: string;
  owner_kingdom_id: string | null;
  name: string;
  terrain: TerrainId;
}

interface TemplateRow {
  id: string;
  slot: number;
  kind: FormationKind;
}

interface ArmyRow {
  id: string;
  kingdom_id: string;
  season_id: string;
  target_region_id: string | null;
  status: string;
  arrives_at: Date | null;
}

async function ownRegion(q: Queryable, kingdomId: string, regionId: string): Promise<RegionRow> {
  const [r] = await q.query<RegionRow>(
    'select id, season_id, owner_kingdom_id, name, terrain from regions where id = $1',
    [regionId],
  );
  if (!r) throw new ApiError(404, 'not_found');
  if (r.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'forbidden');
  return r;
}

async function ownArmy(q: Queryable, kingdomId: string, armyId: string): Promise<ArmyRow> {
  const [a] = await q.query<ArmyRow>(
    'select id, kingdom_id, season_id, target_region_id, status, arrives_at from armies where id = $1',
    [armyId],
  );
  if (!a) throw new ApiError(404, 'not_found');
  if (a.kingdom_id !== kingdomId) throw new ApiError(403, 'forbidden');
  return a;
}

async function checkName(q: Queryable, kingdomId: string, name: string, except?: string): Promise<void> {
  const [clash] = await q.query(
    'select 1 from formation_templates where kingdom_id = $1 and name = $2 and id <> $3',
    [kingdomId, name, except ?? '00000000-0000-0000-0000-000000000000'],
  );
  if (clash) throw new ApiError(409, 'template_name_taken');
}

export async function listTemplates(q: Queryable, kingdomId: string): Promise<FormationTemplateViewRanks[]> {
  return listTemplatesV6(q, kingdomId);
}

export async function getRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
): Promise<RegionFormationViewRanks> {
  const r = await ownRegion(q, kingdomId, regionId);
  return getRegionFormationV6(q, kingdomId, r);
}

export async function setRegionFormation(
  db: Db,
  kingdomId: string,
  regionId: string,
  cmd: SetFormationCommandRanks,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    await ownRegion(tx, kingdomId, regionId);
    await setRegionFormationV6(tx, kingdomId, regionId, cmd, at);
  });
}

export async function linkRegionTemplate(
  db: Db,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    await ownRegion(tx, kingdomId, regionId);
    await linkRegionTemplateV6(tx, kingdomId, regionId, templateId, at);
  });
}

export async function createTemplate(
  db: Db,
  kingdomId: string,
  cmd: CreateTemplateCommandRanks,
  at: UtcMillis,
): Promise<string> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    checkTemplateV6(cmd);
    await assertPlanOrders(tx, kingdomId, cmd.squads);
    const stored = storedTemplateV6(cmd.squads);
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const rows = await tx.query<{ slot: number }>(
      'select slot from formation_templates where kingdom_id = $1',
      [kingdomId],
    );
    const used = rows.map((t) => t.slot);
    const slot = Array.from({ length: FORMATION.templatesMax }, (_, i) => i + 1).find(
      (s) => !used.includes(s),
    );
    if (!slot) throw new ApiError(409, 'template_limit');
    await checkName(tx, kingdomId, cmd.name);
    const isDefault = cmd.isDefault && cmd.kind === 'defence';
    if (isDefault)
      await tx.query('update formation_templates set is_default = false where kingdom_id = $1', [kingdomId]);
    const [row] = await tx.query<{ id: string }>(
      `insert into formation_templates (kingdom_id, slot, name, kind, is_default, cells, updated_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7) returning id`,
      [kingdomId, slot, cmd.name, cmd.kind, isDefault, JSON.stringify(stored), iso(at)],
    );
    if (!row) throw new Error('template insert returned no row');
    return row.id;
  });
}

export async function updateTemplate(
  db: Db,
  kingdomId: string,
  templateId: string,
  cmd: UpdateTemplateCommandRanks,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    checkTemplateV6(cmd);
    await assertPlanOrders(tx, kingdomId, cmd.squads);
    const newCells = cmd.squads ? storedTemplateV6(cmd.squads) : null;
    const [t] = await tx.query<TemplateRow>(
      'select id, slot, kind from formation_templates where id = $1 and kingdom_id = $2 for update',
      [templateId, kingdomId],
    );
    if (!t) throw new ApiError(404, 'not_found');
    if (cmd.name !== undefined) await checkName(tx, kingdomId, cmd.name, templateId);
    if (cmd.isDefault && t.kind !== 'defence') throw new ApiError(409, 'formation_bad_cell');
    if (cmd.isDefault)
      await tx.query('update formation_templates set is_default = false where kingdom_id = $1 and id <> $2', [
        kingdomId,
        templateId,
      ]);
    await tx.query(
      `update formation_templates set name = coalesce($2, name), is_default = coalesce($3, is_default),
         cells = coalesce($4::jsonb, cells), updated_at = $5 where id = $1`,
      [
        templateId,
        cmd.name ?? null,
        cmd.isDefault ?? null,
        newCells ? JSON.stringify(newCells) : null,
        iso(at),
      ],
    );
    if (newCells) await refillLinkedV6(tx, templateId, at);
  });
}

export async function deleteTemplate(
  db: Db,
  kingdomId: string,
  templateId: string,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const [gone] = await tx.query(
      'delete from formation_templates where id = $1 and kingdom_id = $2 returning id',
      [templateId, kingdomId],
    );
    if (!gone) throw new ApiError(404, 'not_found');
  });
}

export async function getArmyFormation(
  q: Queryable,
  kingdomId: string,
  armyId: string,
): Promise<ArmyFormationViewRanks> {
  const a = await ownArmy(q, kingdomId, armyId);
  return getArmyFormationV6(q, kingdomId, a.id);
}

export async function setArmyFormation(
  db: Db,
  kingdomId: string,
  armyId: string,
  cmd: SetAttackFormationCommandRanks,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const a = await ownArmy(tx, kingdomId, armyId);
    if (a.status !== 'marching' && a.status !== 'standing') throw new ApiError(409, 'army_not_marching');
    if (a.status === 'marching' && a.arrives_at && at >= a.arrives_at.getTime())
      throw new ApiError(409, 'army_not_marching');
    await setArmyFormationV6(tx, kingdomId, a.id, cmd, at);
  });
}
