import {
  applyReward,
  battleResult,
  buildResult,
  dayOneQuests,
  fortResult,
  RECENT_RESULTS_LIMIT,
  trainingResult,
  type Completion,
  type EconomyRegion,
  type QuestEvidence,
  type QuestId,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { resourcesFromRow } from './kingdoms.ts';

export async function questEvidence(
  db: Queryable,
  id: string,
  claimed: QuestEvidence['claimed'],
): Promise<QuestEvidence> {
  const [facts] = await db.query<{ farm: boolean; barracks: boolean; land: boolean; settled: boolean }>(
    `select
        exists(select 1 from build_queue where kingdom_id = $1 and status = 'done' and building_type = 'farm') as farm,
        exists(select 1 from build_queue where kingdom_id = $1 and status = 'done' and building_type = 'barracks') as barracks,
        exists(select 1 from battles b where b.status = 'done' and b.attacker_kingdom_id = $1 and b.captured and b.result = 'attacker_won'
          and not exists(select 1 from kingdoms k where k.capital_region_id = b.region_id)) as land,
        exists(select 1 from settlements where kingdom_id = $1 and status = 'done') as settled`,
    [id],
  );
  return {
    builtFarm: facts?.farm ?? false,
    builtBarracks: facts?.barracks ?? false,
    capturedLand: facts?.land ?? false,
    settledLand: facts?.settled ?? false,
    claimed,
  };
}

/** Uses the kingdom lock shared by build, training and battle events. A repeated claim is a no-op. */
export async function claimQuest(
  db: Db,
  input: { kingdomId: string; userId: string; quest: QuestId; now: number },
) {
  const { kingdomId, userId, quest, now } = input;
  const [owner] = await db.query('select 1 from kingdoms where id = $1 and player_id = $2', [
    kingdomId,
    userId,
  ]);
  if (!owner) throw new ApiError(404, 'not_found');
  await processDueEvents(db, now, { kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, kingdomId);
    if (!kingdom || kingdom.player_id !== userId) throw new ApiError(404, 'not_found');
    if (
      kingdom.claimed_quests.includes(quest) ||
      (quest === 'barracks' && kingdom.claimed_quests.includes('spearmen'))
    )
      return;
    if (kingdom.season_status === 'ended' || now >= kingdom.ends_at.getTime())
      throw new ApiError(409, 'season_closed');
    if (now < kingdom.starts_at.getTime()) throw new ApiError(409, 'season_not_started');

    const evidence = await questEvidence(tx, kingdomId, kingdom.claimed_quests);
    const eligible = dayOneQuests(evidence).find((step) => step.id === quest);
    if (!eligible?.complete || !eligible.unlocked || !eligible.reward)
      throw new ApiError(409, 'quest_incomplete');
    const resources = applyReward(resourcesFromRow(kingdom), eligible.reward, now);
    await writeResources(tx, kingdomId, resources, resources.food.updatedAt);
    await tx.query('update kingdoms set claimed_quests = array_append(claimed_quests, $2) where id = $1', [
      kingdomId,
      quest,
    ]);
  });
}

type ResultRow = {
  id: string;
  at: Date;
  detail: string;
  count: number;
  result_line: string | null;
} & (
  | { kind: 'build'; region_id: string }
  | { kind: 'settle'; region_id: string }
  | { kind: 'train' | 'fort'; region_id: null }
  | {
      kind: 'battle';
      region_id: string;
      as_attacker: boolean;
      attacker_won: boolean;
      captured: boolean;
    }
);

export async function recentResults(
  db: Queryable,
  id: string,
  regions: readonly EconomyRegion[],
): Promise<Completion[]> {
  const rows = await db.query<ResultRow>(
    `select * from (
       select id, 'build' as kind, completes_at as at, building_type as detail, target_level::int as count, region_id, result_line,
         null::boolean as as_attacker, null::boolean as attacker_won, null::boolean as captured
       from build_queue where kingdom_id = $1 and status = 'done'
       union all
       select id, 'train', completes_at, unit_type, count, null, null, null, null, null
       from training_queue where kingdom_id = $1 and status = 'done'
       union all
       select id, 'fort', completes_at, '', jsonb_array_length(place), null, null, null, null, null
       from fort_orders where kingdom_id = $1 and status = 'done'
       union all
       select s.id, 'settle', s.done_at, r.name, 0, r.id, null, null, null, null
       from settlements s join regions r on r.id = s.region_id where s.kingdom_id = $1 and s.status = 'done'
       union all
       select b.id, 'battle', b.fought_at, r.name, (k.capital_region_id is not null)::int, r.id, b.effect->>'goal',
         b.attacker_kingdom_id = $1, b.result = 'attacker_won', b.captured
       from battles b join regions r on r.id = b.region_id
       left join kingdoms k on k.id = b.defender_kingdom_id and k.capital_region_id = r.id
       where b.status = 'done' and (b.attacker_kingdom_id = $1 or b.defender_kingdom_id = $1)
     ) results order by at desc, id desc limit $2`,
    [id, RECENT_RESULTS_LIMIT],
  );
  return rows.map((result) => {
    const at = result.at.getTime();
    const region = regions.find((r) => r.id === result.region_id);
    const base = { id: `${result.kind}:${result.id}`, at };
    switch (result.kind) {
      case 'settle':
        return { ...base, kind: 'settle', regionId: result.region_id, line: `حدودك كبرت: ${result.detail}` };
      case 'build':
        return {
          ...base,
          kind: 'build',
          regionId: result.region_id,
          building: result.detail,
          line:
            result.result_line ??
            buildResult({ type: result.detail, level: result.count, at, ...(region ? { region } : {}) }),
        };
      case 'battle': {
        const won = result.as_attacker === result.attacker_won;
        const banditCapture = result.as_attacker && result.result_line === 'bandit_loot';
        return {
          ...base,
          kind: 'battle',
          regionId: result.region_id,
          battleId: result.id,
          won,
          tookRegion: won && result.as_attacker && result.captured,
          ...(banditCapture ? { banditCapture } : {}),
          line: battleResult(
            result.detail,
            result.as_attacker,
            result.attacker_won,
            result.captured,
            result.count > 0,
          ),
        };
      }
      case 'train':
        return { ...base, kind: 'train', line: trainingResult(result.detail, result.count) };
      case 'fort':
        return { ...base, kind: 'fort', line: fortResult(result.count) };
    }
  });
}
