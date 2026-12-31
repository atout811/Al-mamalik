import {
  RUIN_LEVELS,
  RUIN_PUZZLES,
  countsOfRanks,
  newExpedition,
  eraOfSeason,
  eraPlanFrom,
  ruinGuardiansToSquads,
  simulateCombatRanks,
  spendExpeditionCharge,
  toCombatRanksSide,
  totalV6,
  v6BattleTerrain,
  validateFormationRanks,
  validateTrapPlacementRanks,
  type CombatRanksLoadout,
  type CombatRanksSquadInput,
  type CombatRanksTrapPlacement,
  type ExpeditionCommand,
  type ExpeditionProgress,
  type ExpeditionView,
  type RelicId,
  type RuinPuzzleDef,
  type TerrainId,
  seasonHasBattleKit,
  seasonHasRuins,
  type MarchKit,
} from '@mamalik/shared';
import { lockCommandSeason } from './seasonCommand.ts';
import type { Db, Queryable } from '../db.ts';
import { recordBattle } from './battles.ts';
import { ApiError } from '../errors.ts';
import { assertPlanOrders, departWithKit, setRegionKit } from './battleKit.ts';

function normalizeTrap(raw: unknown): CombatRanksTrapPlacement | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string') return null;
  if (typeof t.x === 'number' && typeof t.y === 'number') {
    return { id: t.id as CombatRanksTrapPlacement['id'], x: Math.round(t.x), y: Math.round(t.y) };
  }
  // Gracefully map any legacy Hex `{ id, c, r }` trap to midfield center.
  if (typeof t.c === 'number' && typeof t.r === 'number') {
    return { id: t.id as CombatRanksTrapPlacement['id'], x: Math.round(60 + (t.c / 6) * 280), y: 245 };
  }
  return null;
}

async function kingdomProgress(tx: Queryable, id: string, at: number) {
  const [row] = await tx.query<{
    expedition: ExpeditionProgress | null;
    starts_at: Date;
    ends_at: Date;
    config: unknown;
  }>(
    `select k.expedition, s.starts_at, s.ends_at, s.config
     from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and s.config->>'arabianDawn' = 'true'`,
    [id],
  );
  if (!row) return null;
  const start = row.starts_at.getTime();
  const { era } = eraOfSeason(
    { startsAt: start, endsAt: row.ends_at.getTime(), eraPlan: eraPlanFrom(row.config) },
    at,
  );
  return {
    progress: row.expedition ?? newExpedition(start),
    era,
    kit: seasonHasBattleKit(row.config),
    ruins: seasonHasRuins(row.config),
  };
}

export async function readExpedition(
  tx: Queryable,
  id: string,
  at: number,
): Promise<ExpeditionView | undefined> {
  const state = await kingdomProgress(tx, id, at);
  if (!state) return undefined;
  const rows = await tx.query<{ id: string; defence_trap: unknown }>(
    'select id, defence_trap from regions where owner_kingdom_id = $1 and defence_trap is not null',
    [id],
  );
  const traps: Record<string, CombatRanksTrapPlacement> = {};
  for (const r of rows) {
    const parsed = normalizeTrap(r.defence_trap);
    if (parsed) traps[r.id] = parsed;
  }
  return { ...state.progress, traps };
}

export async function commandExpedition(db: Db, id: string, cmd: ExpeditionCommand, at: number) {
  const action = cmd.action;
  if (action.kind === 'fight') {
    const puzzle = RUIN_PUZZLES.find((p) => p.id === action.puzzleId);
    if (!puzzle) throw new ApiError(409, 'unit_unavailable');
    return resolveExpedition(db, id, action.puzzleId, cmd.revision, at, async (tx) => {
      await assertPlanOrders(tx, id, action.squads);
      const error = validateFormationRanks({
        squads: action.squads,
        kind: 'attack',
        terrain: puzzle.terrain,
        available: puzzle.playerRoster,
      });
      if (error) throw new ApiError(409, error);
      if (totalV6(countsOfRanks(action.squads)) !== totalV6(puzzle.playerRoster)) {
        throw new ApiError(409, 'formation_not_enough_troops');
      }
      return toCombatRanksSide(action.squads, RUIN_LEVELS);
    });
  }

  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, id, at);
    const state = await kingdomProgress(tx, id, at);
    if (!state) throw new ApiError(409, 'unit_unavailable');
    const { progress, era } = state;
    if (progress.revision !== cmd.revision) throw new ApiError(409, 'expedition_changed');

    if ((action.kind === 'defence_kit') !== state.kit) throw new ApiError(409, 'unit_unavailable');
    if (action.kind === 'defence_kit') {
      await setRegionKit(tx, id, progress, action.regionId, action.kit, at);
    } else if (action.kind === 'equip') {
      if (!era.trapsAndRelicsOpen || (action.relic && !progress.unlockedRelics.includes(action.relic))) {
        throw new ApiError(409, 'unit_unavailable');
      }
      progress.selectedRelic = action.relic;
    } else if (action.kind === 'place_trap') {
      if (!era.trapsAndRelicsOpen) throw new ApiError(409, 'unit_unavailable');
      const [region] = await tx.query<{
        id: string;
        owner_kingdom_id: string | null;
        terrain: TerrainId;
        defence_trap: unknown;
      }>('select id, owner_kingdom_id, terrain, defence_trap from regions where id = $1 for update', [
        action.regionId,
      ]);
      if (!region) throw new ApiError(404, 'region_not_found');
      if (region.owner_kingdom_id !== id) throw new ApiError(403, 'not_your_region');

      const prevTrap = normalizeTrap(region.defence_trap);
      const nextTrap = action.trap;
      if (nextTrap) {
        const terrain = v6BattleTerrain(region.terrain);
        if (!validateTrapPlacementRanks(nextTrap, terrain)) throw new ApiError(409, 'formation_bad_cell');
        // Moving the same trap kind on the same region is free; placing a different/new trap consumes 1 charge.
        if (!prevTrap || prevTrap.id !== nextTrap.id) {
          const have = progress.trapCharges[nextTrap.id] ?? 0;
          if (have < 1) throw new ApiError(409, 'unit_unavailable');
          progress.trapCharges[nextTrap.id] = have - 1;
          if (prevTrap) {
            progress.trapCharges[prevTrap.id] = (progress.trapCharges[prevTrap.id] ?? 0) + 1;
          }
        }
        await tx.query('update regions set defence_trap = $2::jsonb where id = $1', [
          region.id,
          JSON.stringify(nextTrap),
        ]);
      } else {
        if (prevTrap) {
          progress.trapCharges[prevTrap.id] = (progress.trapCharges[prevTrap.id] ?? 0) + 1;
        }
        await tx.query('update regions set defence_trap = null where id = $1', [region.id]);
      }
    }

    await saveProgress(tx, id, progress);
    return { battleId: null as string | null };
  });
}

async function saveProgress(tx: Queryable, id: string, progress: ExpeditionProgress) {
  progress.revision++;
  await tx.query('update kingdoms set expedition = $2::jsonb where id = $1', [id, JSON.stringify(progress)]);
}

/** Server-resolved combatants only. Never accept combat levels or stats from a request. */
export async function resolveExpedition(
  db: Db,
  id: string,
  puzzleId: RuinPuzzleDef['id'],
  revision: number,
  at: number,
  roster: (tx: Queryable) => Promise<CombatRanksSquadInput[]>,
) {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, id, at);
    const state = await kingdomProgress(tx, id, at);
    const puzzle = RUIN_PUZZLES.find((p) => p.id === puzzleId);
    if (!state?.ruins || !puzzle || puzzle.minEra > state.era.id) throw new ApiError(409, 'unit_unavailable');
    const { progress, era } = state;
    const next = spendExpeditionCharge(progress.charges, progress.updatedAtMs, at);
    if (!next || progress.revision !== revision) throw new ApiError(409, 'expedition_changed');
    const attacker = await roster(tx);
    if (attacker.some((s) => !era.unlockedUnits.includes(s.unit)))
      throw new ApiError(409, 'unit_unavailable');
    // With a battle kit a ruin is fought with soldiers only: the same puzzle for everyone.
    const attackerRelic = era.trapsAndRelicsOpen && !state.kit ? equipped(progress) : null;
    // One immutable seed per puzzle in this season. Retries cannot reroll a formation.
    const seed = `ruin:${seasonId}:${puzzle.id}`;
    const { result, log } = simulateCombatRanks(
      {
        attacker,
        defender: ruinGuardiansToSquads(puzzle),
        terrain: puzzle.terrain,
        seed,
      },
      undefined,
      {
        ...(attackerRelic ? { attackerRelic } : {}),
        ...(puzzle.trap ? { defenderTrap: puzzle.trap } : {}),
      },
    );
    const battleId = await recordBattle(tx, {
      seasonId,
      kind: 'training',
      regionId: null,
      attackerKingdomId: id,
      defenderKingdomId: null,
      goal: null,
      winner: result.winner,
      effect: { ruin: puzzle.id },
      seed,
      log,
      foughtAt: at,
    });
    if (result.winner === 'attacker') {
      progress.charges = next.charges;
      progress.updatedAtMs = next.updatedAtMs;
      if (!progress.clearedRuins.includes(puzzle.id)) progress.clearedRuins.push(puzzle.id);
      if (state.kit) {
        progress.freeKits = (progress.freeKits ?? 0) + puzzle.rewardFreeKits;
      } else if (!progress.unlockedRelics.includes(puzzle.rewardRelic))
        progress.unlockedRelics.push(puzzle.rewardRelic);
      if (puzzle.trap && !state.kit) {
        const key = puzzle.trap.id;
        progress.trapCharges[key] = (progress.trapCharges[key] ?? 0) + puzzle.rewardTrapCharges;
      }
    }
    await saveProgress(tx, id, progress);
    return { battleId };
  });
}

function equipped(progress: ExpeditionProgress) {
  const relic = progress.selectedRelic;
  return relic && progress.unlockedRelics.includes(relic) ? relic : null;
}

/** Fixes what a leaving army carries: its buff and preparation, or the relic of an older season. */
export async function equipMarch(
  tx: Queryable,
  id: string,
  armyId: string,
  kit: MarchKit | undefined,
  at: number,
) {
  const state = await kingdomProgress(tx, id, at);
  if (!state) return;
  if (state.kit) {
    const { paid } = await departWithKit(tx, id, armyId, kit, state.progress, at);
    if (paid) await saveProgress(tx, id, state.progress);
    return;
  }
  await tx.query('update armies set march_relic = $3 where id = $1 and kingdom_id = $2', [
    armyId,
    id,
    state.era.trapsAndRelicsOpen ? equipped(state.progress) : null,
  ]);
}

export async function readCombatLoadout(
  tx: Queryable,
  id: string,
  defenderId: string | null,
  regionId: string | null,
  at: number,
  consume: boolean,
  armyId?: string,
): Promise<CombatRanksLoadout> {
  const state = await kingdomProgress(tx, id, at);
  if (!state?.era.trapsAndRelicsOpen || state.kit) return {};
  const attackerRelic = armyId
    ? (
        await tx.query<{ march_relic: RelicId | null }>(
          'select march_relic from armies where id = $1 and kingdom_id = $2',
          [armyId, id],
        )
      )[0]?.march_relic
    : equipped(state.progress);
  const own: CombatRanksLoadout = attackerRelic ? { attackerRelic } : {};
  if (!consume || !defenderId || !regionId) return own;
  const defender = await kingdomProgress(tx, defenderId, at);
  if (!defender) return own;
  const defenderRelic = equipped(defender.progress);
  const [region] = await tx.query<{ defence_trap: unknown }>(
    'select defence_trap from regions where id = $1 and owner_kingdom_id = $2 for update',
    [regionId, defenderId],
  );
  const defenderTrap = normalizeTrap(region?.defence_trap);
  if (defenderTrap) await tx.query('update regions set defence_trap = null where id = $1', [regionId]);
  return {
    ...own,
    ...(defenderRelic ? { defenderRelic } : {}),
    ...(defenderTrap ? { defenderTrap } : {}),
  };
}
