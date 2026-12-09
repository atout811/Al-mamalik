/**
 * Formations (GDD §8, step 8): a defence formation per region, up to 5 named templates per kingdom, and the
 * attack formation of a marching army. Rules live in `@mamalik/shared` (formation/formation.ts); this file
 * persists.
 *
 * The formation that fights is the one in place when the battle fires (GDD §8 "التوقيت"), so nothing is
 * snapshotted early: `resolveRegionDefence` and `resolveArmyAttack` read what is saved and fit it to the troops
 * standing there at that moment (a linked region is filled from its template again).
 */
import { armyUnits, regionTroops } from './armyRoster.ts';
import {
  ARENA_TERRAIN,
  autoFormation,
  withHomeGuard,
  FORMATION,
  expandTemplate,
  fitToGarrison,
  formationToSimSide,
  placeFortPieces,
  squadMaxFor,
  validateFormation,
  validateTemplate,
  type CreateTemplateCommand,
  type FormationCell,
  type FormationKind,
  type FormationTemplateView,
  type FortPieceCell,
  type RegionFormationView,
  type SetAttackFormationCommand,
  type SetFormationCommand,
  type SimCounts,
  type SimSide,
  type TemplateCell,
  type TerrainId,
  type UpdateTemplateCommand,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { seasonIsCombatV2, seasonIsCombatV3, seasonIsCombatV4 } from './clock.ts';
import { lockCommandSeason } from './seasonCommand.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface RegionRow {
  id: string;
  name: string;
  terrain: TerrainId;
  owner_kingdom_id: string | null;
}
interface FormationRow {
  id: string;
  template_id: string | null;
  cells: FormationCell[];
  fort_pieces: FortPieceCell[];
}
interface TemplateRow {
  id: string;
  slot: number;
  name: string;
  kind: FormationKind;
  is_default: boolean;
  cells: TemplateCell[];
}

async function slotLevel(q: Queryable, regionId: string, building: 'fort' | 'barracks'): Promise<number> {
  const [s] = await q.query<{ level: number }>(
    'select level from region_slots where region_id = $1 and building = $2',
    [regionId, building],
  );
  return s?.level ?? 0;
}

/** The region, checked to be the kingdom's own. */
async function ownRegion(q: Queryable, kingdomId: string, regionId: string): Promise<RegionRow> {
  const [r] = await q.query<RegionRow>(
    `select r.id, r.name, r.terrain, r.owner_kingdom_id from regions r
     join kingdoms k on k.season_id = r.season_id where r.id = $1 and k.id = $2`,
    [regionId, kingdomId],
  );
  if (!r) throw new ApiError(404, 'region_not_found');
  if (r.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');
  return r;
}

/** Combat V4 open reserves apply to the season this region belongs to. */
async function regionIsV4(q: Queryable, regionId: string): Promise<boolean> {
  const [r] = await q.query<{ season_id: string }>('select season_id from regions where id = $1', [regionId]);
  return r ? seasonIsCombatV4(q, r.season_id) : false;
}

const regionFormationRow = async (q: Queryable, regionId: string) =>
  (
    await q.query<FormationRow>(
      'select id, template_id, cells, fort_pieces from formations where region_id = $1',
      [regionId],
    )
  )[0];

async function templateRows(q: Queryable, kingdomId: string): Promise<TemplateRow[]> {
  return q.query<TemplateRow>(
    'select id, slot, name, kind, is_default, cells from formation_templates where kingdom_id = $1 order by slot',
    [kingdomId],
  );
}

async function defaultTemplate(q: Queryable, kingdomId: string): Promise<TemplateRow | undefined> {
  return (await templateRows(q, kingdomId)).find((t) => t.is_default && t.kind === 'defence');
}

interface ResolvedDefence {
  readonly cells: FormationCell[];
  readonly fortPieces: FortPieceCell[];
  readonly source: RegionFormationView['source'];
  readonly templateId: string | null;
  readonly fortLevel: number;
  readonly garrison: SimCounts;
  /** Free home-guard levy standing in (GDD §8); 0 when the garrison is big enough. */
  readonly militia: number;
}

/**
 * What would defend the region now: a linked region is filled from its template, a hand-set one is fitted to
 * the garrison, a region with no formation uses the kingdom's default template or the built-in one. Every fort
 * piece the fort gives stands on the board.
 */
async function resolveDefenceBase(
  q: Queryable,
  regionId: string,
  ownerId: string | null,
): Promise<ResolvedDefence> {
  const garrison = await regionTroops(q, regionId);
  const fortLevel = await slotLevel(q, regionId, 'fort');
  const row = await regionFormationRow(q, regionId);
  const pieces = placeFortPieces(row?.fort_pieces ?? [], fortLevel);
  const openReserves = await regionIsV4(q, regionId);
  const opts = { kind: 'defence' as const, fortLevel, openReserves };
  if (row?.template_id) {
    const [t] = await q.query<TemplateRow>('select * from formation_templates where id = $1', [
      row.template_id,
    ]);
    if (t)
      return {
        cells: expandTemplate(t.cells, garrison, opts),
        fortPieces: pieces,
        source: 'template',
        templateId: t.id,
        fortLevel,
        garrison,
        militia: 0,
      };
  }
  if (row)
    return {
      cells: fitToGarrison(row.cells, garrison, { openReserves }),
      fortPieces: pieces,
      source: 'saved',
      templateId: null,
      fortLevel,
      garrison,
      militia: 0,
    };
  const t = ownerId ? await defaultTemplate(q, ownerId) : undefined;
  return {
    cells: t
      ? expandTemplate(t.cells, garrison, opts)
      : autoFormation(garrison, fortLevel, 'defence', openReserves),
    fortPieces: pieces,
    source: t ? 'template' : 'auto',
    templateId: t?.id ?? null,
    fortLevel,
    garrison,
    militia: 0,
  };
}

/**
 * When home-guard militia is appended as its own squad, the regular garrison must occupy at most
 * `maxSquads - 1` squads so total defender squads never exceed `BATTLE_SIM.maxSquads` (8).
 * By pigeonhole principle (<= 7 unit types across 8 squads), a repeated unit always exists; merge
 * from the back (reserves / back cells first), preferring pairs within `squadMaxFor(unit)`.
 */
function capSquadsForGuard(cells: readonly FormationCell[]): FormationCell[] {
  const cap = FORMATION.maxSquads - 1;
  if (cells.length <= cap) return [...cells];
  const out = cells.map((c) => ({ ...c }));
  while (out.length > cap) {
    let merge: [number, number] | undefined;
    let fallback: [number, number] | undefined;
    for (let j = out.length - 1; j >= 0 && !merge; j--) {
      const b = out[j];
      if (!b) continue;
      for (let i = j - 1; i >= 0; i--) {
        const a = out[i];
        if (!a || a.unit !== b.unit) continue;
        fallback ??= [i, j];
        if (a.size + b.size <= squadMaxFor(a.unit)) {
          merge = [i, j];
          break;
        }
      }
    }
    const pair = merge ?? fallback;
    if (!pair) break;
    const [i, j] = pair;
    const keep = out[i];
    const drop = out[j];
    if (!keep || !drop) break;
    out[i] = { ...keep, size: keep.size + drop.size };
    out.splice(j, 1);
  }
  return out;
}

/** The home guard as reserve squads (Combat V4): full levy squads, then the remainder. */
function guardReserves(militia: number): FormationCell[] {
  const out: FormationCell[] = [];
  for (let left = militia; left > 0;) {
    const size = Math.min(squadMaxFor('levy'), left);
    out.push({ unit: 'levy', size, col: null, row: null });
    left -= size;
  }
  return out;
}

/** Adds the free home guard: levy on the board when nobody is stationed, a levy reserve when the garrison is small. */
async function resolveDefence(
  q: Queryable,
  regionId: string,
  ownerId: string | null,
  militiaLimit?: number,
): Promise<ResolvedDefence> {
  const d = await resolveDefenceBase(q, regionId, ownerId);
  // Only a player's land has a home guard; bandits fight with exactly the men they have (GDD §8).
  if (!ownerId) return d;
  const militia = Math.min(withHomeGuard(d.garrison, d.fortLevel).militia, militiaLimit ?? Infinity);
  if (!militia) return d;
  const empty = Object.values(d.garrison).every((n) => !n);
  if (await regionIsV4(q, regionId)) {
    // Open reserves: no trimming. The guard stands after the garrison squads, as reserve squads of up to a levy
    // squad's size, so the guard is always the trailing squads of the side (march.ts tracks it that way).
    const cells = empty
      ? autoFormation({ levy: militia }, d.fortLevel, 'defence', true)
      : [...d.cells, ...guardReserves(militia)];
    return { ...d, cells, militia };
  }
  const cells = empty
    ? autoFormation({ levy: militia }, d.fortLevel)
    : [...capSquadsForGuard(d.cells), { unit: 'levy' as const, size: militia, col: null, row: null }];
  return { ...d, cells, militia };
}

/** For the battle (step 9): the region's defence as the sim's input, read at the moment the battle fires. */
export async function resolveRegionDefence(
  q: Queryable,
  regionId: string,
  militiaLimit?: number,
): Promise<{ side: SimSide; fortLevel: number; militia: number }> {
  const [r] = await q.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id = $1',
    [regionId],
  );
  const d = await resolveDefence(q, regionId, r?.owner_kingdom_id ?? null, militiaLimit);
  return {
    side: formationToSimSide({ cells: d.cells, fortPieces: d.fortPieces }),
    fortLevel: d.fortLevel,
    militia: d.militia,
  };
}

async function armyIsV4(q: Queryable, armyId: string): Promise<boolean> {
  const [a] = await q.query<{ season_id: string }>('select season_id from armies where id = $1', [armyId]);
  return a ? seasonIsCombatV4(q, a.season_id) : false;
}

/** For the battle (step 9): the army's attack formation fitted to the soldiers it still has. */
export async function resolveArmyAttack(q: Queryable, armyId: string): Promise<SimSide> {
  const units = await armyUnits(q, armyId);
  const [row] = await q.query<FormationRow>('select cells from formations where army_id = $1', [armyId]);
  const openReserves = await armyIsV4(q, armyId);
  let cells = row ? fitToGarrison(row.cells, units, { openReserves }) : [];
  if (!cells.some((c) => c.col !== null)) cells = autoFormation(units, 0, 'attack', openReserves);
  return formationToSimSide({ cells, fortPieces: [] });
}

function templateView(t: TemplateRow, linked: number): FormationTemplateView {
  return {
    id: t.id,
    slot: t.slot,
    name: t.name,
    kind: t.kind,
    isDefault: t.is_default,
    cells: t.cells,
    linked,
  };
}

export async function listTemplates(q: Queryable, kingdomId: string): Promise<FormationTemplateView[]> {
  const rows = await templateRows(q, kingdomId);
  const counts = await q.query<{ template_id: string; n: number }>(
    `select template_id, count(*)::int as n from formations
     where kingdom_id = $1 and template_id is not null group by template_id`,
    [kingdomId],
  );
  return rows.map((t) => templateView(t, counts.find((c) => c.template_id === t.id)?.n ?? 0));
}

export async function getRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
): Promise<RegionFormationView> {
  const r = await ownRegion(q, kingdomId, regionId);
  const d = await resolveDefenceBase(q, regionId, kingdomId);
  return {
    regionId: r.id,
    regionName: r.name,
    terrain: ARENA_TERRAIN[r.terrain] ?? 'plain',
    fortLevel: d.fortLevel,
    barracksLevel: await slotLevel(q, regionId, 'barracks'),
    garrison: d.garrison,
    homeGuard: withHomeGuard(d.garrison, d.fortLevel).militia,
    cells: d.cells,
    fortPieces: d.fortPieces,
    source: d.source,
    templateId: d.templateId,
    templates: await listTemplates(q, kingdomId),
  };
}

async function upsertRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
  f: { templateId: string | null; cells: readonly FormationCell[]; fortPieces: readonly FortPieceCell[] },
  at: UtcMillis,
) {
  await q.query(
    `insert into formations (kingdom_id, region_id, template_id, cells, fort_pieces, updated_at)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, $6)
     on conflict (region_id) do update set template_id = excluded.template_id, cells = excluded.cells,
       fort_pieces = excluded.fort_pieces, updated_at = excluded.updated_at`,
    [kingdomId, regionId, f.templateId, JSON.stringify(f.cells), JSON.stringify(f.fortPieces), iso(at)],
  );
}

/** Saves a region's defence by hand. A linked region is unlinked: from now on it keeps these squads. */
export async function setRegionFormation(
  db: Db,
  kingdomId: string,
  regionId: string,
  cmd: SetFormationCommand,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    await ownRegion(tx, kingdomId, regionId);
    const available = await regionTroops(tx, regionId);
    const fortLevel = await slotLevel(tx, regionId, 'fort');
    const problem = validateFormation({
      kind: 'defence',
      cells: cmd.cells,
      fortPieces: cmd.fortPieces,
      available,
      fortLevel,
      combatV2: await seasonIsCombatV2(tx, seasonId),
      combatV3: await seasonIsCombatV3(tx, seasonId),
      combatV4: await seasonIsCombatV4(tx, seasonId),
    });
    if (problem) throw new ApiError(409, problem);
    await upsertRegionFormation(tx, kingdomId, regionId, { templateId: null, ...cmd }, at);
  });
}

/** Links a region to a defence template (filled from the garrison now), or unlinks it keeping its squads. */
export async function linkRegionTemplate(
  db: Db,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  at: UtcMillis,
  fortPieces?: readonly FortPieceCell[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    await ownRegion(tx, kingdomId, regionId);
    const now = await resolveDefenceBase(tx, regionId, kingdomId);
    if (fortPieces) {
      const problem = validateFormation({
        kind: 'defence',
        cells: [],
        fortPieces,
        available: {},
        fortLevel: now.fortLevel,
      });
      if (problem) throw new ApiError(409, problem);
    }
    const saved = await regionFormationRow(tx, regionId);
    const row = fortPieces ? { fort_pieces: [...fortPieces] } : saved;
    if (templateId === null) {
      await upsertRegionFormation(
        tx,
        kingdomId,
        regionId,
        { templateId: null, cells: now.cells, fortPieces: row?.fort_pieces ?? now.fortPieces },
        at,
      );
      return;
    }
    const [t] = await tx.query<TemplateRow>(
      'select * from formation_templates where id = $1 and kingdom_id = $2',
      [templateId, kingdomId],
    );
    if (!t || t.kind !== 'defence') throw new ApiError(404, 'not_found');
    await upsertRegionFormation(
      tx,
      kingdomId,
      regionId,
      {
        templateId,
        cells: expandTemplate(t.cells, now.garrison, {
          kind: 'defence',
          fortLevel: now.fortLevel,
          openReserves: await regionIsV4(tx, regionId),
        }),
        fortPieces: row?.fort_pieces ?? now.fortPieces,
      },
      at,
    );
  });
}

/** Re-fills the stored squads of every region linked to a template (they are filled again at battle time). */
async function refillLinked(q: Queryable, templateId: string, at: UtcMillis) {
  const [t] = await q.query<TemplateRow>('select * from formation_templates where id = $1', [templateId]);
  if (!t) return;
  const linked = await q.query<{ id: string; region_id: string }>(
    'select id, region_id from formations where template_id = $1 and region_id is not null',
    [templateId],
  );
  for (const f of linked) {
    const garrison = await regionTroops(q, f.region_id);
    const fortLevel = await slotLevel(q, f.region_id, 'fort');
    const openReserves = await regionIsV4(q, f.region_id);
    const cells = expandTemplate(t.cells, garrison, { kind: 'defence', fortLevel, openReserves });
    await q.query('update formations set cells = $2::jsonb, updated_at = $3 where id = $1', [
      f.id,
      JSON.stringify(cells),
      iso(at),
    ]);
  }
}

async function checkName(q: Queryable, kingdomId: string, name: string, except?: string) {
  const [clash] = await q.query(
    'select 1 from formation_templates where kingdom_id = $1 and name = $2 and id <> $3',
    [kingdomId, name, except ?? '00000000-0000-0000-0000-000000000000'],
  );
  if (clash) throw new ApiError(409, 'template_name_taken');
}

export async function createTemplate(
  db: Db,
  kingdomId: string,
  cmd: CreateTemplateCommand,
  at: UtcMillis,
): Promise<string> {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const combatV2 = await seasonIsCombatV2(tx, seasonId);
    const combatV3 = await seasonIsCombatV3(tx, seasonId);
    const combatV4 = await seasonIsCombatV4(tx, seasonId);
    if (validateTemplate(cmd.cells, { combatV2, combatV3, combatV4 }))
      throw new ApiError(409, 'formation_bad_cell');
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const used = (await templateRows(tx, kingdomId)).map((t) => t.slot);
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
      [kingdomId, slot, cmd.name, cmd.kind, isDefault, JSON.stringify(cmd.cells), iso(at)],
    );
    if (!row) throw new Error('template insert returned no row');
    return row.id;
  });
}

export async function updateTemplate(
  db: Db,
  kingdomId: string,
  templateId: string,
  cmd: UpdateTemplateCommand,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const [t] = await tx.query<TemplateRow>(
      'select * from formation_templates where id = $1 and kingdom_id = $2 for update',
      [templateId, kingdomId],
    );
    if (!t) throw new ApiError(404, 'not_found');
    const combatV2 = await seasonIsCombatV2(tx, seasonId);
    const combatV3 = await seasonIsCombatV3(tx, seasonId);
    const combatV4 = await seasonIsCombatV4(tx, seasonId);
    if (cmd.cells && validateTemplate(cmd.cells, { combatV2, combatV3, combatV4 }))
      throw new ApiError(409, 'formation_bad_cell');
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
        cmd.cells ? JSON.stringify(cmd.cells) : null,
        iso(at),
      ],
    );
    if (cmd.cells) await refillLinked(tx, templateId, at);
  });
}

/** Deletes a template. Linked regions keep their current squads, set by hand from now on. */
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

interface ArmyRow {
  id: string;
  kingdom_id: string;
  status: string;
  arrives_at: Date | null;
}

async function ownArmy(q: Queryable, kingdomId: string, armyId: string): Promise<ArmyRow> {
  const [a] = await q.query<ArmyRow>('select id, kingdom_id, status, arrives_at from armies where id = $1', [
    armyId,
  ]);
  if (!a || a.kingdom_id !== kingdomId || a.status === 'done') throw new ApiError(404, 'not_found');
  return a;
}

export async function getArmyFormation(
  q: Queryable,
  kingdomId: string,
  armyId: string,
): Promise<{ armyId: string; units: SimCounts; cells: FormationCell[] }> {
  await ownArmy(q, kingdomId, armyId);
  const side = await resolveArmyAttack(q, armyId);
  return {
    armyId,
    units: await armyUnits(q, armyId),
    cells: side.squads.map((s) => ({ unit: s.unit, size: s.size, col: s.col, row: s.row })),
  };
}

/** The attacker may change the formation until the army arrives (GDD §8 "التوقيت"). */
export async function setArmyFormation(
  db: Db,
  kingdomId: string,
  armyId: string,
  cmd: SetAttackFormationCommand,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const a = await ownArmy(tx, kingdomId, armyId);
    if (a.status !== 'marching' && a.status !== 'standing' && a.status !== 'moving')
      throw new ApiError(409, 'army_not_marching');
    // A march that has arrived is fought (or about to be): its plan is locked.
    if (a.status === 'marching' && a.arrives_at && at >= a.arrives_at.getTime())
      throw new ApiError(409, 'army_not_marching');
    const problem = validateFormation({
      kind: 'attack',
      cells: cmd.cells,
      available: await armyUnits(tx, armyId),
      combatV2: await seasonIsCombatV2(tx, seasonId),
      combatV3: await seasonIsCombatV3(tx, seasonId),
      combatV4: await seasonIsCombatV4(tx, seasonId),
    });
    if (problem) throw new ApiError(409, problem);
    await tx.query(
      `insert into formations (kingdom_id, army_id, cells, updated_at) values ($1, $2, $3::jsonb, $4)
       on conflict (army_id) do update set cells = excluded.cells, updated_at = excluded.updated_at`,
      [kingdomId, armyId, JSON.stringify(cmd.cells), iso(at)],
    );
  });
}
