/**
 * Battles (step 6): store a fought battle (secret seed + log), serve its replay to the two sides, and run
 * the training arena. The march battle (step 9) calls `recordBattle` with the same shape.
 */
import { randomBytes } from 'node:crypto';
import {
  ARENA,
  BATTLE_SIM,
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  publicEffect,
  simulateBattle,
  simulateBattleV4,
  simulateBattleV5,
  arenaV5For,
  autoFormationV5,
  deployFormationV5,
  formationCountsV5,
  formationToSimSideV5,
  placeFortPiecesV5,
  type AnySimLogV5,
  type AnyCombatV6Log,
  type BattleReplayView,
  type FormationCellV5,
  type SimArena,
  type SimSide,
  type SimSquadInput,
  TrainingCommand as LegacyTrainingCommand,
  deployFormation,
  formationCounts,
  type TrainingCommand,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { seasonBattleSim, seasonIsCombatV4, seasonIsCombatV5 } from './clock.ts';
import { lockCommandSeason } from './seasonCommand.ts';

/** A fresh secret seed (GDD §8): drawn when the battle fires, stored, never sent to a client. */
let seedSource: () => string = () => randomBytes(16).toString('hex');
export const newSeed = (): string => seedSource();

/** Headless runs (the bot season) swap in a seeded source so a whole season is reproducible. Never in production. */
export function setBattleSeedSource(source: (() => string) | null): void {
  seedSource = source ?? (() => randomBytes(16).toString('hex'));
}

export interface RecordBattle {
  seasonId: string;
  kind: 'march' | 'training';
  regionId: string | null;
  armyId?: string | null;
  attackerKingdomId: string;
  defenderKingdomId: string | null;
  goal: 'occupy' | 'raid' | null;
  winner: 'attacker' | 'defender';
  effect: Record<string, unknown>;
  seed: string;
  log: AnySimLogV5 | AnyCombatV6Log;
  foughtAt: UtcMillis;
}

/** Inserts the battle row and returns its id. */
export async function recordBattle(db: Queryable, b: RecordBattle): Promise<string> {
  const [row] = await db.query<{ id: string }>(
    `insert into battles (season_id, kind, region_id, army_id, attacker_kingdom_id, defender_kingdom_id, goal,
       result, effect, seed, sim_version, log, fought_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12::jsonb, $13) returning id`,
    [
      b.seasonId,
      b.kind,
      b.regionId,
      b.armyId ?? null,
      b.attackerKingdomId,
      b.defenderKingdomId,
      b.goal,
      b.winner,
      JSON.stringify(b.effect),
      b.seed,
      b.log.sim_version,
      JSON.stringify(b.log),
      new Date(b.foughtAt).toISOString(),
    ],
  );
  if (!row) throw new Error('battle insert returned no row');
  return row.id;
}

interface ReplayRow {
  id: string;
  kind: 'march' | 'training';
  region_name: string | null;
  attacker_name: string;
  attacker_color: number;
  defender_name: string | null;
  defender_color: number | null;
  result: 'attacker' | 'defender';
  goal: 'occupy' | 'raid' | null;
  effect: unknown;
  fought_at: Date;
  log: AnySimLogV5;
}

const REPLAY_SELECT = `
  select b.id, b.kind, r.name as region_name, ak.name as attacker_name, ak.color as attacker_color,
         dk.name as defender_name, dk.color as defender_color, b.result, b.goal, b.effect, b.fought_at, b.log
  from battles b
    left join regions r on r.id = b.region_id
    join kingdoms ak on ak.id = b.attacker_kingdom_id
    left join kingdoms dk on dk.id = b.defender_kingdom_id`;

export function toReplayView(row: ReplayRow): BattleReplayView {
  return {
    id: row.id,
    kind: row.kind,
    regionName: row.region_name,
    attacker: { name: row.attacker_name, color: row.attacker_color },
    defender: { name: row.defender_name, color: row.defender_color },
    winner: row.result,
    goal: row.goal,
    effect: publicEffect(row.effect),
    foughtAt: row.fought_at.getTime(),
    log: row.log,
  };
}

/** The replay for one of the two sides (attacker's owner or defender's owner); anyone else gets 404. */
export async function getReplay(db: Queryable, userId: string, battleId: string): Promise<BattleReplayView> {
  const [row] = await db.query<ReplayRow>(
    `${REPLAY_SELECT}
     where b.id = $1 and (ak.player_id = $2 or dk.player_id = $2)`,
    [battleId, userId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  const view = toReplayView(row);
  // Combat V6: the objectives this battle paid the viewer (ledger rows carry the battle id as `ref`).
  const paid = await db.query<{ kind: string; points: number }>(
    `select e.kind, e.points from score_events e join kingdoms k on k.id = e.kingdom_id
     where e.ref = $1::text and k.player_id = $2 order by e.points desc`,
    [battleId, userId],
  );
  return paid.length ? { ...view, objectives: paid } : view;
}

/** The replay behind a live share token (public, no login). */
export async function getSharedReplay(db: Queryable, token: string): Promise<BattleReplayView | null> {
  const [row] = await db.query<ReplayRow>(
    `${REPLAY_SELECT}
       join battle_shares s on s.battle_id = b.id
     where s.token = $1 and s.revoked_at is null`,
    [token],
  );
  return row ? toReplayView(row) : null;
}

export interface BattleListItem {
  id: string;
  kind: 'march' | 'training';
  regionName: string | null;
  role: 'attacker' | 'defender';
  opponentName: string | null;
  won: boolean;
  foughtAt: number;
}

/** My kingdom's latest battles in this room's running season (newest first). */
export async function listBattles(db: Queryable, kingdomId: string, limit = 20): Promise<BattleListItem[]> {
  const rows = await db.query<{
    id: string;
    kind: 'march' | 'training';
    region_name: string | null;
    attacker_kingdom_id: string;
    attacker_name: string;
    defender_name: string | null;
    result: 'attacker' | 'defender';
    fought_at: Date;
  }>(
    `select b.id, b.kind, r.name as region_name, b.attacker_kingdom_id, ak.name as attacker_name,
            dk.name as defender_name, b.result, b.fought_at
     from battles b
       left join regions r on r.id = b.region_id
       join kingdoms ak on ak.id = b.attacker_kingdom_id
       left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.attacker_kingdom_id = $1 or b.defender_kingdom_id = $1
     order by b.fought_at desc, b.created_at desc limit $2`,
    [kingdomId, limit],
  );
  return rows.map((r) => {
    const role = r.attacker_kingdom_id === kingdomId ? 'attacker' : 'defender';
    return {
      id: r.id,
      kind: r.kind,
      regionName: r.region_name,
      role,
      opponentName: role === 'attacker' ? r.defender_name : r.attacker_name,
      won: r.result === role,
      foughtAt: r.fought_at.getTime(),
    };
  });
}

/**
 * Training arena (GDD §8 "ساحة التدريب"): my formation attacks a dummy army. Nothing is lost or gained; the
 * battle is stored as `kind = 'training'` (no region, no defender kingdom) so it can be replayed and shared.
 */
export async function runTraining(
  db: Db,
  kingdomId: string,
  cmd: TrainingCommand,
  at: UtcMillis,
  seed: string = newSeed(),
): Promise<BattleReplayView> {
  const [battle] = await runTrainingBatch(db, kingdomId, [cmd], at, seed);
  if (!battle) throw new Error('training battle vanished');
  return battle;
}

/** Both simulations and both inserts succeed together; the seed stays server-side. */
export async function compareTraining(
  db: Db,
  kingdomId: string,
  original: TrainingCommand,
  revised: TrainingCommand,
  at: UtcMillis,
  seed: string = newSeed(),
): Promise<{ original: BattleReplayView; revised: BattleReplayView }> {
  const [before, after] = await runTrainingBatch(db, kingdomId, [original, revised], at, seed);
  if (!before || !after) throw new Error('training comparison vanished');
  return { original: before, revised: after };
}

async function runTrainingBatch(
  db: Db,
  kingdomId: string,
  commands: readonly TrainingCommand[],
  at: UtcMillis,
  seed: string,
): Promise<BattleReplayView[]> {
  // The practice arena fights by the rules of the kingdom's season.
  const [season] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  const isV5 = season ? await seasonIsCombatV5(db, season.season_id) : false;
  const isV4 = !isV5 && season ? await seasonIsCombatV4(db, season.season_id) : false;
  const cfg = season && !isV4 ? await seasonBattleSim(db, season.season_id) : undefined;
  const fights = commands.map((cmd) => {
    const dummy = DUMMY_ARMIES[cmd.dummy];
    const firstSquad = cmd.squads?.[0];
    const hasV5Squads = Boolean(firstSquad && 'x' in firstSquad);
    if (!isV5 && hasV5Squads) throw new ApiError(400, 'bad_request');
    const legacySquads = !hasV5Squads ? (cmd.squads as SimSquadInput[] | undefined) : undefined;
    const attacker: SimSide = legacySquads ? { squads: legacySquads } : SAMPLE_FORMATION;
    if (!isV4 && !isV5 && !LegacyTrainingCommand.safeParse(cmd).success)
      throw new ApiError(400, 'bad_request');
    const arena: SimArena = { terrain: cmd.terrain, fortLevel: dummy.fortLevel };
    try {
      if (isV5) {
        const field = arenaV5For({
          terrain: cmd.terrain,
          key: `training:${dummy.id}:${cmd.terrain}`,
          fortLevel: dummy.fortLevel,
        });
        const pieces = placeFortPiecesV5(field, [], dummy.fortLevel);
        let attackerCells: FormationCellV5[];
        if (hasV5Squads) {
          const submitted = cmd.squads as FormationCellV5[];
          attackerCells = deployFormationV5(field, 'attacker', submitted, formationCountsV5(submitted));
        } else if (legacySquads) {
          const z = field.zones.attacker;
          const mapped: FormationCellV5[] = legacySquads
            .filter(
              (q): q is SimSquadInput & { col: number; row: number } => q.col !== null && q.row !== null,
            )
            .map((q) => ({
              unit: q.unit,
              size: q.size,
              x: Math.round(2 + (field.width - 5) * ((q.row + 0.5) / BATTLE_SIM.board.rows)),
              y: Math.round(z.y0 + 1 + (z.y1 - z.y0 - 2) * (q.col / Math.max(1, BATTLE_SIM.board.cols - 1))),
            }));
          attackerCells = deployFormationV5(field, 'attacker', mapped, formationCounts(legacySquads));
        } else {
          attackerCells = autoFormationV5(field, 'attacker', formationCounts(SAMPLE_FORMATION.squads));
        }
        return {
          dummy,
          fought: simulateBattleV5(
            formationToSimSideV5(attackerCells),
            formationToSimSideV5(
              autoFormationV5(field, 'defender', formationCounts(dummy.side.squads), 'defence', {
                fortPieces: pieces,
              }),
              pieces,
            ),
            field,
            seed,
          ),
        };
      }
      return {
        dummy,
        fought: isV4
          ? simulateBattleV4(
              { squads: deployFormation(attacker.squads, formationCounts(attacker.squads)) },
              {
                ...dummy.side,
                squads: deployFormation(
                  dummy.side.squads,
                  formationCounts(dummy.side.squads),
                  dummy.side.fortPieces,
                ),
              },
              arena,
              seed,
            )
          : simulateBattle(attacker, dummy.side, arena, seed, cfg),
      };
    } catch (err) {
      if (err instanceof RangeError) throw new ApiError(400, 'bad_request');
      throw err;
    }
  });
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const ids: string[] = [];
    for (const { dummy, fought } of fights)
      ids.push(
        await recordBattle(tx, {
          seasonId,
          kind: 'training',
          regionId: null,
          attackerKingdomId: kingdomId,
          defenderKingdomId: null,
          goal: null,
          winner: fought.result.winner,
          effect: { dummy: dummy.id },
          seed,
          log: fought.log,
          foughtAt: at,
        }),
      );
    const views: BattleReplayView[] = [];
    for (const id of ids) {
      const [row] = await tx.query<ReplayRow>(`${REPLAY_SELECT} where b.id = $1`, [id]);
      if (!row) throw new Error('training battle vanished');
      views.push(toReplayView(row));
    }
    // Keep only the latest training battles per kingdom.
    await tx.query(
      `delete from battles where kind = 'training' and attacker_kingdom_id = $1 and id not in (
         select id from battles where kind = 'training' and attacker_kingdom_id = $1
         order by fought_at desc, created_at desc limit $2)`,
      [kingdomId, ARENA.trainingKept],
    );
    return views;
  });
}
