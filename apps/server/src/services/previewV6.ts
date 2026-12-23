/**
 * Tactical Ranks preview (read-only): runs `simulateCombatRanks` N times for one of my formations against a chosen
 * comp or the last scouting report of an enemy region, and returns the win rate. Writes nothing.
 * Seeds are throwaway ones, never the secret seed of a real battle.
 */
import {
  BANDIT_V6_ID,
  FORMATION_V6,
  MarchKitSchema,
  ambushClosedOn,
  autoFormationRanks,
  cleanCountsV6,
  fromStoredSquadsRanks,
  isV6Unit,
  simulateCombatRanks,
  toCombatRanksSide,
  totalV6,
  v6BattleTerrain,
  validateFormationRanks,
  scoutedArmy,
  type CountsV6,
  type MarchAmbush,
  type ScoutReport,
  type V6Unit,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { readCombatLoadout } from './expeditions.ts';
import { hiddenOnMarch, kingdomHasBattleKit, withLevel } from './battleKit.ts';
import { ApiError } from '../errors.ts';
import { armyUnits } from './armyRoster.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { resolveArmyAttackV6, resolveDefenceV6 } from './formationsV6.ts';
import { readUnitLevels } from './unitLevels.ts';

export const PREVIEW_V6 = { maxSeeds: 20, defaultSeeds: 10, perMinute: 6 } as const;

export interface PreviewV6Request {
  /** My formation: a region's defence formation, a standing army's attack formation, or an unsaved Ranks draft. */
  readonly mine: {
    readonly regionId?: string;
    readonly armyId?: string;
    readonly squads?: readonly unknown[];
  };
  /** The enemy: a comp (up to 100 soldiers, auto-placed) or the last scouting report of a region. */
  readonly against: { readonly comp?: Record<string, number>; readonly scoutedRegionId?: string };
  readonly terrain?: string;
  /** Seasons with a battle kit: the buff and preparation chosen for this attack. The enemy's stays unknown. */
  readonly kit?: unknown;
  readonly seeds?: number;
}

export interface PreviewV6Result {
  readonly games: number;
  readonly attackerWins: number;
  readonly winPct: number;
  readonly terrain: string;
  readonly mine: CountsV6;
  readonly enemy: CountsV6;
  /** True when the enemy is only estimated from a scouting report (rounded total, one majority type). */
  readonly enemyEstimated: boolean;
  readonly avgSurvivors: { readonly mine: number; readonly enemy: number };
}

export async function previewV6(
  db: Queryable,
  kingdomId: string,
  seasonId: string,
  req: PreviewV6Request,
  baseSeed: string,
  at: number,
): Promise<PreviewV6Result> {
  if (!(await seasonIsCombatV6(db, seasonId))) throw new ApiError(409, 'bad_request');
  const games = Math.min(PREVIEW_V6.maxSeeds, Math.max(1, Math.floor(req.seeds ?? PREVIEW_V6.defaultSeeds)));
  const terrain = v6BattleTerrain(req.terrain);

  const chosen = MarchKitSchema.safeParse(req.kit);
  let hidden: MarchAmbush | null = null;
  let mineSquads;
  if (req.mine.armyId) {
    const [a] = await db.query<{ id: string }>(
      "select id from armies where id = $1 and kingdom_id = $2 and status in ('standing', 'marching')",
      [req.mine.armyId, kingdomId],
    );
    if (!a) throw new ApiError(404, 'not_found');
    hidden = await hiddenOnMarch(db, a.id, await armyUnits(db, a.id), terrain);
    mineSquads = (await resolveArmyAttackV6(db, a.id, kingdomId, terrain, hidden)).squads;
  } else if (req.mine.regionId) {
    const [r] = await db.query<{ id: string }>(
      'select id from regions where id = $1 and owner_kingdom_id = $2',
      [req.mine.regionId, kingdomId],
    );
    if (!r) throw new ApiError(403, 'not_your_region');
    const d = await resolveDefenceV6(db, r.id, kingdomId, terrain);
    mineSquads = toCombatRanksSide(d.squads, await readUnitLevels(db, kingdomId));
  } else if (Array.isArray(req.mine.squads)) {
    const draft = fromStoredSquadsRanks(req.mine.squads.slice(0, FORMATION_V6.maxSquads + 1));
    if (
      draft.length !== req.mine.squads.length ||
      validateFormationRanks({ squads: draft, kind: 'attack', terrain })
    ) {
      throw new ApiError(400, 'bad_request');
    }
    mineSquads = toCombatRanksSide(draft, await readUnitLevels(db, kingdomId));
    if (chosen.success && !ambushClosedOn(terrain)) hidden = chosen.data.ambush ?? null;
  } else {
    throw new ApiError(400, 'bad_request');
  }
  if (!mineSquads.length) throw new ApiError(409, 'not_enough_troops');

  // Enemy: a comp, or an estimate from my last scouting report.
  let comp: CountsV6 = {};
  let estimated = false;
  let fortLevel = 0;
  if (req.against.comp) {
    comp = cleanCountsV6(req.against.comp);
  } else if (req.against.scoutedRegionId) {
    const [s] = await db.query<{
      report: Partial<ScoutReport>;
    }>('select report from scouting_reports where kingdom_id = $1 and region_id = $2', [
      kingdomId,
      req.against.scoutedRegionId,
    ]);
    if (!s) throw new ApiError(404, 'not_found');
    const about = Math.min(FORMATION_V6.maxFighters, Math.max(1, Math.round(s.report.approxTotal ?? 1)));
    if (s.report.mix) comp = scoutedArmy(s.report.mix, about);
    else {
      const m = s.report.majority ?? '';
      const unit = (isV6Unit(m) ? m : BANDIT_V6_ID[m]) as V6Unit | undefined;
      if (!unit || !isV6Unit(unit)) throw new ApiError(409, 'bad_request');
      comp = { [unit]: about };
    }
    fortLevel = Math.max(0, Math.min(3, Math.round(s.report.fortLevel ?? 0)));
    estimated = true;
  } else {
    throw new ApiError(400, 'bad_request');
  }

  if (totalV6(comp) < 1 || totalV6(comp) > FORMATION_V6.maxFighters) throw new ApiError(400, 'bad_request');
  const enemy = toCombatRanksSide(autoFormationRanks(comp, terrain), {});
  // Never probe a real defender's hidden equipment through hypothetical previews.
  const loadout = await readCombatLoadout(db, kingdomId, null, null, at, false);
  const kit =
    chosen.success && (await kingdomHasBattleKit(db, kingdomId))
      ? {
          attackerBuff: chosen.data.buff,
          ...(chosen.data.prep ? { attackerPrep: chosen.data.prep } : {}),
          ...(hidden ? { ambush: await withLevel(db, kingdomId, hidden) } : {}),
        }
      : undefined;

  let wins = 0;
  let mineLeft = 0;
  let enemyLeft = 0;
  for (let i = 0; i < games; i++) {
    const { result } = simulateCombatRanks(
      {
        attacker: mineSquads,
        defender: enemy,
        terrain,
        seed: `preview:${baseSeed}:${i}`,
        defenderFortLevel: fortLevel,
      },
      undefined,
      loadout,
      kit,
    );
    if (result.winner === 'attacker') wins += 1;
    mineLeft += result.attacker.remaining;
    enemyLeft += result.defender.remaining;
  }

  const mine: CountsV6 = {};
  for (const s of [...mineSquads, ...(hidden ? [hidden] : [])]) mine[s.unit] = (mine[s.unit] ?? 0) + s.count;
  return {
    games,
    attackerWins: wins,
    winPct: Math.round((wins / games) * 100),
    terrain,
    mine,
    enemy: comp,
    enemyEstimated: estimated,
    avgSurvivors: {
      mine: Math.round((mineLeft / games) * 10) / 10,
      enemy: Math.round((enemyLeft / games) * 10) / 10,
    },
  };
}
