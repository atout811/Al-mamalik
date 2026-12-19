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
  arenaForRegion,
  arenaV5For,
  autoFormation,
  autoFormationV5,
  deployFormationV5,
  expandTemplateV5,
  formationToSimSideV5,
  isCellV5,
  placeFortPiecesV5,
  placementProblemV5,
  type SimV5SquadInput,
  validateFormationV5,
  validateTemplateV5,
  deployFormation,
  withHomeGuard,
  FORMATION,
  expandTemplate,
  fitToGarrison,
  formationToSimSide,
  placeFortPieces,
  squadMaxFor,
  validateFormation,
  validateTemplate,
  type ArmyFormationViewV5,
  type ArmyFormationViewV6,
  type CreateTemplateCommandV6,
  type RegionFormationViewV6,
  type SetAttackFormationCommandV6,
  type SetFormationCommandV6,
  type UpdateTemplateCommandV6,
  type CreateTemplateCommand,
  type CreateTemplateCommandV5,
  type FormationCellV5,
  type FormationTemplateViewV5,
  type FortPieceCellV5,
  type RegionFormationViewV5,
  type SetAttackFormationCommandV5,
  type SetFormationCommandV5,
  type SimV5Arena,
  type SimV5Side,
  type TemplateCellV5,
  type UpdateTemplateCommandV5,
  type FormationCell,
  type FormationKind,
  type FormationTemplateView,
  type FormationTemplateViewV6,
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
import {
  seasonIsCombatV2,
  seasonIsCombatV3,
  seasonIsCombatV4,
  seasonIsCombatV5,
  seasonIsCombatV6,
} from './clock.ts';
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
import { lockCommandSeason } from './seasonCommand.ts';
import { visibleIds } from './seasonMap.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface RegionRow {
  id: string;
  season_id: string;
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
    `select r.id, r.season_id, r.name, r.terrain, r.owner_kingdom_id from regions r
     join kingdoms k on k.season_id = r.season_id where r.id = $1 and k.id = $2`,
    [regionId, kingdomId],
  );
  if (!r) throw new ApiError(404, 'region_not_found');
  if (r.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');
  return r;
}

/** Whether this region uses full deployment. */
async function regionIsV4(q: Queryable, regionId: string): Promise<boolean> {
  const [r] = await q.query<{ season_id: string }>('select season_id from regions where id = $1', [regionId]);
  return r ? seasonIsCombatV4(q, r.season_id) : false;
}

async function regionSeasonIsV6(q: Queryable, regionId: string): Promise<boolean> {
  const [r] = await q.query<{ season_id: string }>('select season_id from regions where id = $1', [regionId]);
  return r ? seasonIsCombatV6(q, r.season_id) : false;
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
  const fullDeployment = await regionIsV4(q, regionId);
  const opts = { kind: 'defence' as const, fortLevel, fullDeployment, fortPieces: pieces };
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
      cells: fullDeployment
        ? deployFormation(row.cells, garrison, pieces)
        : fitToGarrison(row.cells, garrison),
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
      : autoFormation(garrison, fortLevel, 'defence', { fullDeployment, fortPieces: pieces }),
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
  // Combat V6 has no free levy: every fighter is a trained single fighter (step 3 of the V6 plan).
  if (await regionSeasonIsV6(q, regionId)) return d;
  const militia = Math.min(withHomeGuard(d.garrison, d.fortLevel).militia, militiaLimit ?? Infinity);
  if (!militia) return d;
  const empty = Object.values(d.garrison).every((n) => !n);
  if (await regionIsV4(q, regionId)) {
    return { ...d, cells: deployFormation(d.cells, d.garrison, d.fortPieces, militia), militia };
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
  const fullDeployment = await armyIsV4(q, armyId);
  const saved = row?.cells ?? [];
  const fitted = fullDeployment ? deployFormation(saved, units) : fitToGarrison(saved, units);
  const cells =
    saved.some((c) => c.col !== null) && fitted.some((c) => c.col !== null)
      ? fitted
      : autoFormation(units, 0, 'attack', { fullDeployment });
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

export async function listTemplates(
  q: Queryable,
  kingdomId: string,
): Promise<FormationTemplateView[] | FormationTemplateViewV6[]> {
  const [k] = await q.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (k && (await seasonIsCombatV6(q, k.season_id))) return listTemplatesV6(q, kingdomId);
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
): Promise<RegionFormationView | RegionFormationViewV5 | RegionFormationViewV6> {
  const r = await ownRegion(q, kingdomId, regionId);
  if (await seasonIsCombatV6(q, r.season_id)) return getRegionFormationV6(q, kingdomId, r);
  if (await seasonIsCombatV5(q, r.season_id)) return getRegionFormationV5(q, kingdomId, r);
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
    templates: (await listTemplates(q, kingdomId)) as FormationTemplateView[],
  };
}

async function upsertRegionFormation(
  q: Queryable,
  kingdomId: string,
  regionId: string,
  f: {
    templateId: string | null;
    cells: readonly (FormationCell | FormationCellV5)[];
    fortPieces: readonly (FortPieceCell | FortPieceCellV5)[];
  },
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
  cmd: SetFormationCommand | SetFormationCommandV5 | SetFormationCommandV6,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const region = await ownRegion(tx, kingdomId, regionId);
    const v6 = await seasonIsCombatV6(tx, seasonId);
    if (v6 !== 'fighters' in cmd) throw new ApiError(409, 'formation_bad_cell');
    if ('fighters' in cmd) return setRegionFormationV6(tx, kingdomId, regionId, cmd, at);
    const available = await regionTroops(tx, regionId);
    const fortLevel = await slotLevel(tx, regionId, 'fort');
    const v5 = await seasonIsCombatV5(tx, seasonId);
    if (!shapeMatches(cmd.cells, v5) || !shapeMatches(cmd.fortPieces, v5))
      throw new ApiError(409, 'formation_bad_cell');
    if (v5) {
      const problem = validateFormationV5({
        arena: arenaForRegion(seasonId, region, fortLevel),
        kind: 'defence',
        cells: cmd.cells as FormationCellV5[],
        fortPieces: cmd.fortPieces as FortPieceCellV5[],
        available,
      });
      if (problem) throw new ApiError(409, problem);
      await upsertRegionFormation(tx, kingdomId, regionId, { templateId: null, ...cmd }, at);
      return;
    }
    const v4 = cmd as SetFormationCommand;
    const problem = validateFormation({
      kind: 'defence',
      cells: v4.cells,
      fortPieces: v4.fortPieces,
      available,
      fortLevel,
      combatV2: await seasonIsCombatV2(tx, seasonId),
      combatV3: await seasonIsCombatV3(tx, seasonId),
      combatV4: await seasonIsCombatV4(tx, seasonId),
    });
    if (problem) throw new ApiError(409, problem);
    await upsertRegionFormation(tx, kingdomId, regionId, { templateId: null, ...v4 }, at);
  });
}

/** Links a region to a defence template (filled from the garrison now), or unlinks it keeping its squads. */
export async function linkRegionTemplate(
  db: Db,
  kingdomId: string,
  regionId: string,
  templateId: string | null,
  at: UtcMillis,
  fortPieces?: readonly (FortPieceCell | FortPieceCellV5)[],
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const region = await ownRegion(tx, kingdomId, regionId);
    if (await seasonIsCombatV6(tx, seasonId)) {
      if (fortPieces?.length) throw new ApiError(409, 'formation_bad_piece');
      return linkRegionTemplateV6(tx, kingdomId, regionId, templateId, at);
    }
    const v5 = await seasonIsCombatV5(tx, seasonId);
    if (fortPieces && !shapeMatches(fortPieces, v5)) throw new ApiError(409, 'formation_bad_cell');
    if (v5) {
      await linkRegionTemplateV5(tx, kingdomId, region, templateId, at, fortPieces as FortPieceCellV5[]);
      return;
    }
    const now = await resolveDefenceBase(tx, regionId, kingdomId);
    if (fortPieces) {
      const problem = validateFormation({
        kind: 'defence',
        cells: [],
        fortPieces: fortPieces as FortPieceCell[],
        available: {},
        fortLevel: now.fortLevel,
      });
      if (problem) throw new ApiError(409, problem);
    }
    const saved = await regionFormationRow(tx, regionId);
    const row = fortPieces ? { fort_pieces: [...(fortPieces as FortPieceCell[])] } : saved;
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
          fullDeployment: await regionIsV4(tx, regionId),
          fortPieces: row?.fort_pieces ?? now.fortPieces,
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
    const v5region = await v5Region(q, f.region_id);
    if (v5region) {
      const arena = arenaForRegion(v5region.season_id, v5region, fortLevel);
      const savedRow = await regionFormationRow(q, f.region_id);
      const pieces = placeFortPiecesV5(arena, v5Pieces(savedRow?.fort_pieces), fortLevel);
      const cells = expandTemplateV5(arena, 'defender', v5Template(t.cells), garrison, {
        fortPieces: pieces,
      });
      await q.query('update formations set cells = $2::jsonb, updated_at = $3 where id = $1', [
        f.id,
        JSON.stringify(cells),
        iso(at),
      ]);
      continue;
    }
    const fullDeployment = await regionIsV4(q, f.region_id);
    const saved = await regionFormationRow(q, f.region_id);
    const fortPieces = placeFortPieces(saved?.fort_pieces ?? [], fortLevel);
    const cells = expandTemplate(t.cells, garrison, {
      kind: 'defence',
      fortLevel,
      fullDeployment,
      fortPieces,
    });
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
  cmd: CreateTemplateCommand | CreateTemplateCommandV5 | CreateTemplateCommandV6,
  at: UtcMillis,
): Promise<string> {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const v6 = await seasonIsCombatV6(tx, seasonId);
    if (v6 !== 'fighters' in cmd) throw new ApiError(409, 'formation_bad_cell');
    const stored = 'fighters' in cmd ? storedTemplateV6(cmd.fighters) : null;
    if ('fighters' in cmd) checkTemplateV6(cmd);
    const combatV2 = await seasonIsCombatV2(tx, seasonId);
    const combatV3 = await seasonIsCombatV3(tx, seasonId);
    const combatV4 = await seasonIsCombatV4(tx, seasonId);
    const v5 = await seasonIsCombatV5(tx, seasonId);
    if ('cells' in cmd) {
      if (!shapeMatches(cmd.cells, v5)) throw new ApiError(409, 'formation_bad_cell');
      const bad = v5
        ? validateTemplateV5(cmd.cells as TemplateCellV5[], cmd.kind)
        : validateTemplate(cmd.cells as TemplateCell[], { combatV2, combatV3, combatV4 });
      if (bad) throw new ApiError(409, 'formation_bad_cell');
    }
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
      [
        kingdomId,
        slot,
        cmd.name,
        cmd.kind,
        isDefault,
        JSON.stringify(stored ?? ('cells' in cmd ? cmd.cells : [])),
        iso(at),
      ],
    );
    if (!row) throw new Error('template insert returned no row');
    return row.id;
  });
}

export async function updateTemplate(
  db: Db,
  kingdomId: string,
  templateId: string,
  cmd: UpdateTemplateCommand | UpdateTemplateCommandV5 | UpdateTemplateCommandV6,
  at: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const v6 = await seasonIsCombatV6(tx, seasonId);
    if ((v6 && 'cells' in cmd) || (!v6 && 'fighters' in cmd)) throw new ApiError(409, 'formation_bad_cell');
    const newCells = 'fighters' in cmd && cmd.fighters ? storedTemplateV6(cmd.fighters) : null;
    if ('fighters' in cmd) checkTemplateV6(cmd);
    const [t] = await tx.query<TemplateRow>(
      'select * from formation_templates where id = $1 and kingdom_id = $2 for update',
      [templateId, kingdomId],
    );
    if (!t) throw new ApiError(404, 'not_found');
    const combatV2 = await seasonIsCombatV2(tx, seasonId);
    const combatV3 = await seasonIsCombatV3(tx, seasonId);
    const combatV4 = await seasonIsCombatV4(tx, seasonId);
    const v5 = await seasonIsCombatV5(tx, seasonId);
    const oldCells = 'cells' in cmd ? cmd.cells : undefined;
    if (oldCells && !shapeMatches(oldCells, v5)) throw new ApiError(409, 'formation_bad_cell');
    if (
      oldCells &&
      (v5
        ? validateTemplateV5(oldCells as TemplateCellV5[], t.kind)
        : validateTemplate(oldCells as TemplateCell[], { combatV2, combatV3, combatV4 }))
    )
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
        newCells ? JSON.stringify(newCells) : oldCells ? JSON.stringify(oldCells) : null,
        iso(at),
      ],
    );
    if (newCells) await refillLinkedV6(tx, templateId, at);
    else if (oldCells) await refillLinked(tx, templateId, at);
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
  season_id: string;
  target_region_id: string | null;
  status: string;
  arrives_at: Date | null;
}

async function ownArmy(q: Queryable, kingdomId: string, armyId: string): Promise<ArmyRow> {
  const [a] = await q.query<ArmyRow>(
    'select id, kingdom_id, season_id, target_region_id, status, arrives_at from armies where id = $1',
    [armyId],
  );
  if (!a || a.kingdom_id !== kingdomId || a.status === 'done') throw new ApiError(404, 'not_found');
  return a;
}

export async function getArmyFormation(
  q: Queryable,
  kingdomId: string,
  armyId: string,
): Promise<
  { armyId: string; units: SimCounts; cells: FormationCell[] } | ArmyFormationViewV5 | ArmyFormationViewV6
> {
  const army = await ownArmy(q, kingdomId, armyId);
  if (await seasonIsCombatV6(q, army.season_id)) return getArmyFormationV6(q, kingdomId, armyId);
  if (await seasonIsCombatV5(q, army.season_id)) {
    const arena = await armyArena(q, army);
    const side = await resolveArmyAttackV5(q, armyId, arena);
    return {
      combat: 'v5',
      armyId,
      units: await armyUnits(q, armyId),
      cells: side.squads.map((s) => ({ unit: s.unit, size: s.size, x: s.x, y: s.y })),
      arena: army.target_region_id ? arena : null,
    };
  }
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
  cmd: SetAttackFormationCommand | SetAttackFormationCommandV5 | SetAttackFormationCommandV6,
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
    if ((await seasonIsCombatV6(tx, seasonId)) !== 'fighters' in cmd)
      throw new ApiError(409, 'formation_bad_cell');
    if ('fighters' in cmd) return setArmyFormationV6(tx, kingdomId, armyId, cmd, at);
    const v5 = await seasonIsCombatV5(tx, seasonId);
    if (!shapeMatches(cmd.cells, v5)) throw new ApiError(409, 'formation_bad_cell');
    const problem = v5
      ? validateFormationV5({
          arena: await armyArena(tx, a),
          kind: 'attack',
          cells: cmd.cells as FormationCellV5[],
          available: await armyUnits(tx, armyId),
        })
      : validateFormation({
          kind: 'attack',
          cells: cmd.cells as FormationCell[],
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

// ---------------------------------------------------------------------------------------------------------
// Combat V5 (free-form deployment, sim_version 8). Formations are cells `{unit, size, x, y}` in fine arena
// cells and fort pieces `{piece, x, y}`; the arena is the region's own (`arenaForRegion`). At battle time
// everything saved is re-checked against the arena: a formation that no longer fits is repaired or replaced by
// the built-in deployment, so a battle never fails because of a formation.
// ---------------------------------------------------------------------------------------------------------

/** Whether every cell has the shape of the season's ruleset (V5 cells carry `x`/`y`, older ones `col`/`row`). */
function shapeMatches(cells: readonly object[], v5: boolean): boolean {
  return cells.every((c) => isCellV5(c) === v5);
}

const asObjects = (raw: unknown): Record<string, unknown>[] =>
  (Array.isArray(raw) ? raw : []).filter(
    (c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object' && isCellV5(c as object),
  );
const v5Cells = (raw: unknown): FormationCellV5[] =>
  asObjects(raw).filter((c) => 'unit' in c && 'size' in c) as unknown as FormationCellV5[];
const v5Pieces = (raw: unknown): FortPieceCellV5[] =>
  asObjects(raw).filter((c) => 'piece' in c) as unknown as FortPieceCellV5[];
const v5Template = (raw: unknown): TemplateCellV5[] =>
  asObjects(raw).filter((c) => 'share' in c) as unknown as TemplateCellV5[];

interface V5Region {
  id: string;
  name: string;
  season_id: string;
  terrain: TerrainId;
}

/** The region when its season fights with Combat V5, else null. */
async function v5Region(q: Queryable, regionId: string): Promise<V5Region | null> {
  const [r] = await q.query<V5Region>('select id, name, season_id, terrain from regions where id = $1', [
    regionId,
  ]);
  return r && (await seasonIsCombatV5(q, r.season_id)) ? r : null;
}

/** An arena for an army with no target yet: legal ground to plan on (the real arena re-fits at battle time). */
const referenceArena = (seasonId: string): SimV5Arena =>
  arenaV5For({ terrain: 'plain', key: `${seasonId}:reference` });

/** The arena an army's attack formation is checked against: its target region's, or the reference one. */
async function armyArena(q: Queryable, a: { season_id: string; target_region_id: string | null }) {
  if (!a.target_region_id) return referenceArena(a.season_id);
  const [r] = await q.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where id = $1',
    [a.target_region_id],
  );
  return r ? arenaForRegion(a.season_id, r) : referenceArena(a.season_id);
}

interface ResolvedDefenceV5 {
  readonly cells: FormationCellV5[];
  readonly fortPieces: FortPieceCellV5[];
  readonly source: RegionFormationView['source'];
  readonly templateId: string | null;
  readonly fortLevel: number;
  readonly garrison: SimCounts;
  readonly arena: SimV5Arena;
}

/** V5 twin of `resolveDefenceBase`: what would defend the region now, deployed legally on its arena. */
async function resolveDefenceBaseV5(
  q: Queryable,
  region: V5Region,
  ownerId: string | null,
): Promise<ResolvedDefenceV5> {
  const garrison = await regionTroops(q, region.id);
  const fortLevel = await slotLevel(q, region.id, 'fort');
  const row = await regionFormationRow(q, region.id);
  const arena = arenaForRegion(region.season_id, region, fortLevel);
  const fortPieces = placeFortPiecesV5(arena, v5Pieces(row?.fort_pieces), fortLevel);
  const opts = { fortPieces };
  const base = { fortPieces, fortLevel, garrison, arena };
  if (row?.template_id) {
    const [t] = await q.query<TemplateRow>('select * from formation_templates where id = $1', [
      row.template_id,
    ]);
    if (t)
      return {
        ...base,
        cells: expandTemplateV5(arena, 'defender', v5Template(t.cells), garrison, opts),
        source: 'template',
        templateId: t.id,
      };
  }
  if (row)
    return {
      ...base,
      cells: deployFormationV5(arena, 'defender', v5Cells(row.cells), garrison, opts),
      source: 'saved',
      templateId: null,
    };
  const t = ownerId ? await defaultTemplate(q, ownerId) : undefined;
  return {
    ...base,
    cells: t
      ? expandTemplateV5(arena, 'defender', v5Template(t.cells), garrison, opts)
      : autoFormationV5(arena, 'defender', garrison, 'defence', opts),
    source: t ? 'template' : 'auto',
    templateId: t?.id ?? null,
  };
}

/**
 * For the battle: the region's V5 defence as the sim's input, read at the moment the battle fires. The free home
 * guard (levy) is appended as the LAST squad, so the daily-clash guard tracking can find it.
 */
export async function resolveRegionDefenceV5(
  q: Queryable,
  regionId: string,
  militiaLimit?: number,
): Promise<{
  side: SimV5Side;
  arena: SimV5Arena;
  fortLevel: number;
  militia: number;
  cells: FormationCellV5[];
}> {
  const region = await v5Region(q, regionId);
  if (!region) throw new Error('resolveRegionDefenceV5: the region is not in a Combat V5 season');
  const [r] = await q.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id = $1',
    [regionId],
  );
  const ownerId = r?.owner_kingdom_id ?? null;
  const d = await resolveDefenceBaseV5(q, region, ownerId);
  // Only a player's land has a home guard; bandits fight with exactly the men they have (GDD §8).
  const militia = ownerId
    ? Math.min(withHomeGuard(d.garrison, d.fortLevel).militia, militiaLimit ?? Infinity)
    : 0;
  const cells = militia
    ? deployFormationV5(d.arena, 'defender', d.cells, d.garrison, {
        fortPieces: d.fortPieces,
        homeGuard: militia,
      })
    : d.cells;
  return {
    side: formationToSimSideV5(cells, d.fortPieces),
    arena: d.arena,
    fortLevel: d.fortLevel,
    militia,
    cells,
  };
}

/** Reserve a separate squad for allied aid while preserving every local soldier and the final guard squad. */
export function reserveAidV5(
  arena: SimV5Arena,
  side: SimV5Side,
  aid: { slot: number; unit: SimV5SquadInput['unit']; count: number },
  militia: number,
): SimV5Side {
  const zone = arena.zones.defender;
  const preferredX = Math.floor((((aid.slot % 5) + 0.5) * arena.width) / 5);
  const preferredY = Math.floor(zone.y0 + ((Math.floor(aid.slot / 5) + 0.5) * (zone.y1 - zone.y0 + 1)) / 3);
  const cells: { x: number; y: number }[] = [];
  for (let y = zone.y0; y <= zone.y1; y++) for (let x = 0; x < arena.width; x++) cells.push({ x, y });
  const distance = (s: { x: number; y: number }) => (s.x - preferredX) ** 2 + (s.y - preferredY) ** 2;
  cells.sort((a, b) => distance(a) - distance(b));
  const legal = (squads: readonly SimV5SquadInput[]) =>
    !placementProblemV5(arena, 'defender', squads, side.fortPieces);
  const candidates = cells.map((cell) => ({ ...cell, unit: aid.unit, size: aid.count }));
  const fit = candidates.find((slot) => legal([slot, ...side.squads]));
  if (fit) return { ...side, squads: [fit, ...side.squads] };

  // The local formation fills the ground. Consolidate its squads by unit so the aid can deploy
  // independently, keeping the free home guard separate from paid levy.
  const local = militia ? side.squads.slice(0, -1) : side.squads;
  const compact = new Map<SimV5SquadInput['unit'], SimV5SquadInput>();
  for (const squad of local) {
    const first = compact.get(squad.unit);
    compact.set(squad.unit, first ? { ...first, size: first.size + squad.size } : squad);
  }
  const guard = militia ? side.squads.at(-1) : undefined;
  const roster = [...compact.values(), ...(guard ? [guard] : [])];
  for (const slot of candidates) {
    if (!legal([slot])) continue;
    const squads: SimV5SquadInput[] = [slot];
    for (const squad of roster) {
      const cell = [squad, ...cells].find(({ x, y }) => legal([...squads, { ...squad, x, y }]));
      if (!cell) break;
      squads.push({ ...squad, x: cell.x, y: cell.y });
    }
    if (squads.length === roster.length + 1) return { ...side, squads };
  }
  throw new Error('V5 deployment has no legal formation for the allied aid and local troops');
}

/** For the battle: the army's V5 attack formation, re-fitted to the soldiers it has and the arena it fights on. */
export async function resolveArmyAttackV5(
  q: Queryable,
  armyId: string,
  arena: SimV5Arena,
): Promise<SimV5Side> {
  const units = await armyUnits(q, armyId);
  const [row] = await q.query<FormationRow>('select cells from formations where army_id = $1', [armyId]);
  return formationToSimSideV5(deployFormationV5(arena, 'attacker', v5Cells(row?.cells), units));
}

async function getRegionFormationV5(
  q: Queryable,
  kingdomId: string,
  r: RegionRow,
): Promise<RegionFormationViewV5> {
  const d = await resolveDefenceBaseV5(q, r, kingdomId);
  return {
    combat: 'v5',
    regionId: r.id,
    regionName: r.name,
    terrain: ARENA_TERRAIN[r.terrain] ?? 'plain',
    fortLevel: d.fortLevel,
    barracksLevel: await slotLevel(q, r.id, 'barracks'),
    garrison: d.garrison,
    homeGuard: withHomeGuard(d.garrison, d.fortLevel).militia,
    cells: d.cells,
    fortPieces: d.fortPieces,
    source: d.source,
    templateId: d.templateId,
    templates: (await listTemplates(q, kingdomId)) as unknown as FormationTemplateViewV5[],
    arena: d.arena,
  };
}

async function linkRegionTemplateV5(
  tx: Queryable,
  kingdomId: string,
  region: RegionRow,
  templateId: string | null,
  at: UtcMillis,
  fortPieces?: readonly FortPieceCellV5[],
): Promise<void> {
  const now = await resolveDefenceBaseV5(tx, region, kingdomId);
  if (fortPieces) {
    const problem = validateFormationV5({
      arena: now.arena,
      kind: 'defence',
      cells: [],
      fortPieces,
      available: {},
    });
    if (problem) throw new ApiError(409, problem);
  }
  const saved = await regionFormationRow(tx, region.id);
  const pieces = fortPieces ?? v5Pieces(saved?.fort_pieces);
  if (templateId === null) {
    await upsertRegionFormation(
      tx,
      kingdomId,
      region.id,
      { templateId: null, cells: now.cells, fortPieces: fortPieces ?? now.fortPieces },
      at,
    );
    return;
  }
  const [t] = await tx.query<TemplateRow>(
    'select * from formation_templates where id = $1 and kingdom_id = $2',
    [templateId, kingdomId],
  );
  if (!t || t.kind !== 'defence') throw new ApiError(404, 'not_found');
  const placed = placeFortPiecesV5(now.arena, pieces, now.fortLevel);
  await upsertRegionFormation(
    tx,
    kingdomId,
    region.id,
    {
      templateId,
      cells: expandTemplateV5(now.arena, 'defender', v5Template(t.cells), now.garrison, {
        fortPieces: placed,
      }),
      fortPieces: pieces,
    },
    at,
  );
}

/**
 * The V5 battlefield of a region, for planning (Combat V5 seasons only). Terrain is public once the region is
 * seen (now or remembered, same fog as the map), so a kingdom may see the arena of any region it has seen; one
 * it has never seen answers 404, like an unknown region. `fortLevel` is only included for the kingdom's own land.
 */
export async function getRegionArena(
  q: Queryable,
  kingdomId: string,
  regionId: string,
): Promise<{ regionId: string; arena: SimV5Arena }> {
  const [r] = await q.query<{
    id: string;
    season_id: string;
    terrain: TerrainId;
    owner_kingdom_id: string | null;
  }>(
    `select r.id, r.season_id, r.terrain, r.owner_kingdom_id from regions r
     join kingdoms k on k.season_id = r.season_id where r.id = $1 and k.id = $2`,
    [regionId, kingdomId],
  );
  if (!r) throw new ApiError(404, 'region_not_found');
  if (!(await seasonIsCombatV5(q, r.season_id))) throw new ApiError(409, 'not_combat_v5');
  const own = r.owner_kingdom_id === kingdomId;
  if (!own) {
    const seen = (await visibleIds(q, r.season_id, kingdomId)).has(r.id);
    const [memory] = seen
      ? [true]
      : await q.query('select 1 from region_sightings where kingdom_id = $1 and region_id = $2', [
          kingdomId,
          r.id,
        ]);
    if (!memory) throw new ApiError(404, 'region_not_found');
  }
  const fortLevel = own ? await slotLevel(q, r.id, 'fort') : undefined;
  return { regionId: r.id, arena: arenaForRegion(r.season_id, r, fortLevel) };
}
