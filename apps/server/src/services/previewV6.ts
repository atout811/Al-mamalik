/**
 * Combat V6 preview (step 4, read-only): runs `simulateCombatV6` N times for one of my formations against a chosen
 * comp or the last scouting report of an enemy region, and returns the win rate. It writes nothing (no battle row, no
 * event, no stock), so it can be called as often as the rate limit allows. Seeds are throwaway ones, never the
 * secret seed of a real battle.
 */
import {
  BANDIT_V6_ID,
  autoFormationV6,
  cleanCountsV6,
  FORMATION_V6,
  fromStoredFightersV6,
  validateFormationV6,
  isV6Unit,
  simulateCombatHex,
  toCombatV6Side,
  totalV6,
  v6BattleTerrain,
  type CountsV6,
  type V6Unit,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { seasonIsCombatV6 } from './clock.ts';
import { resolveArmyAttackV6, resolveDefenceV6 } from './formationsV6.ts';
import { readUnitLevels } from './unitLevels.ts';

export const PREVIEW_V6 = { maxSeeds: 20, defaultSeeds: 10, perMinute: 6 } as const;

export interface PreviewV6Request {
  /** My formation: a region's defence formation, or a standing army's attack formation. */
  readonly mine: {
    readonly regionId?: string;
    readonly armyId?: string;
    /** An unsaved draft attack formation (at most 12 fighters inside the zone), played at my unit levels. */
    readonly fighters?: readonly unknown[];
  };
  /** The enemy: a comp (up to 12 fighters, auto-placed) or the last scouting report of a region. */
  readonly against: { readonly comp?: Record<string, number>; readonly scoutedRegionId?: string };
  readonly terrain?: string;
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
): Promise<PreviewV6Result> {
  if (!(await seasonIsCombatV6(db, seasonId))) throw new ApiError(409, 'bad_request');
  const games = Math.min(PREVIEW_V6.maxSeeds, Math.max(1, Math.floor(req.seeds ?? PREVIEW_V6.defaultSeeds)));

  // Mine: only my own region or army.
  let mineFighters;
  if (req.mine.armyId) {
    const [a] = await db.query<{ id: string }>(
      "select id from armies where id = $1 and kingdom_id = $2 and status = 'standing'",
      [req.mine.armyId, kingdomId],
    );
    if (!a) throw new ApiError(404, 'not_found');
    mineFighters = (await resolveArmyAttackV6(db, a.id, kingdomId)).fighters;
  } else if (req.mine.regionId) {
    const [r] = await db.query<{ id: string }>('select id from regions where id = $1 and owner_kingdom_id = $2', [
      req.mine.regionId,
      kingdomId,
    ]);
    if (!r) throw new ApiError(403, 'not_your_region');
    const d = await resolveDefenceV6(db, r.id, kingdomId);
    mineFighters = toCombatV6Side(d.fighters, await readUnitLevels(db, kingdomId), 'attacker');
  } else if (Array.isArray(req.mine.fighters)) {
    // Step 8: a draft that is not saved yet. Read-only, capped at 12, zone and overlap checked; the roster is not
    // (nothing is spent or revealed by a preview).
    const draft = fromStoredFightersV6(req.mine.fighters.slice(0, FORMATION_V6.maxFighters + 1));
    if (draft.length !== req.mine.fighters.length || validateFormationV6({ fighters: draft, kind: 'attack' }))
      throw new ApiError(400, 'bad_request');
    mineFighters = toCombatV6Side(draft, await readUnitLevels(db, kingdomId), 'attacker');
  } else throw new ApiError(400, 'bad_request');
  if (!mineFighters.length) throw new ApiError(409, 'not_enough_troops');

  // Enemy: a comp, or an estimate from my last scouting report.
  let comp: CountsV6 = {};
  let estimated = false;
  if (req.against.comp) {
    comp = cleanCountsV6(req.against.comp);
  } else if (req.against.scoutedRegionId) {
    const [s] = await db.query<{ report: { approxTotal?: number; majority?: string | null } }>(
      'select report from scouting_reports where kingdom_id = $1 and region_id = $2',
      [kingdomId, req.against.scoutedRegionId],
    );
    if (!s) throw new ApiError(404, 'not_found');
    const m = s.report.majority ?? '';
    const unit = (isV6Unit(m) ? m : BANDIT_V6_ID[m]) as V6Unit | undefined;
    if (!unit || !isV6Unit(unit)) throw new ApiError(409, 'bad_request');
    comp = { [unit]: Math.min(12, Math.max(1, Math.round(s.report.approxTotal ?? 1))) };
    estimated = true;
  } else throw new ApiError(400, 'bad_request');
  if (totalV6(comp) < 1 || totalV6(comp) > 12) throw new ApiError(400, 'bad_request');
  const enemy = toCombatV6Side(autoFormationV6(comp), {}, 'defender');
  const terrain = v6BattleTerrain(req.terrain);

  let wins = 0;
  let mineLeft = 0;
  let enemyLeft = 0;
  for (let i = 0; i < games; i++) {
    const { result } = simulateCombatHex({
      attacker: mineFighters,
      defender: enemy,
      terrain,
      seed: `preview:${baseSeed}:${i}`,
    });
    if (result.winner === 'attacker') wins += 1;
    mineLeft += result.attacker.remaining;
    enemyLeft += result.defender.remaining;
  }
  const mine: CountsV6 = {};
  for (const f of mineFighters) mine[f.type] = (mine[f.type] ?? 0) + 1;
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
