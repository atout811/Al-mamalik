/** Recent completions for the kingdom view (moved out of guidance.ts, deleted in v2-cleanup). */
import {
  battleResult,
  buildResult,
  fortResult,
  RECENT_RESULTS_LIMIT,
  trainingResult,
  type Completion,
  type EconomyRegion,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';

type ResultRow = {
  id: string;
  at: Date;
  detail: string;
  count: number;
  result_line: string | null;
} & (
  | { kind: 'build'; region_id: string }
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
