import type { UtcMillis } from '@mamalik/shared';

import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { BUILD_COMPLETE_EVENT, completeBuild } from './build.ts';
import { DAILY_JOURNAL_EVENT, completeJournal } from './journal.ts';
import {
  ARMY_ARRIVES_EVENT,
  ARMY_RETURNS_EVENT,
  ARMY_WARNING_EVENT,
  REGION_STABILIZED_EVENT,
  completeArrival,
  completeReturn,
  completeStabilized,
  completeWarning,
} from './march.ts';
import {
  DESERTION_EVENT,
  GARRISON_ARRIVE_EVENT,
  GOLD_WARNING_EVENT,
  STARVATION_EVENT,
  TRAIN_COMPLETE_EVENT,
  completeDesertion,
  completeGarrisonMove,
  completeGoldWarning,
  completeStarvation,
  completeTrain,
} from './train.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const MAX_ATTEMPTS = 5;

interface EventRow {
  id: string;
  season_id: string;
  type: string;
  payload: Record<string, unknown>;
  fires_at: Date;
}

export type Handler = (
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
  eventId: string,
) => Promise<void>;

/**
 * Handlers by event type. Schema v2 (step 1) removed every v1 handler; steps 4 (build), 7 (train),
 * 9 (march/battle) and 10 (journal) register theirs here. An event with no handler fails and is retried.
 */
const HANDLERS: Readonly<Record<string, Handler>> = {
  [BUILD_COMPLETE_EVENT]: completeBuild,
  [TRAIN_COMPLETE_EVENT]: completeTrain,
  [GARRISON_ARRIVE_EVENT]: completeGarrisonMove,
  [STARVATION_EVENT]: completeStarvation,
  [DESERTION_EVENT]: completeDesertion,
  [GOLD_WARNING_EVENT]: completeGoldWarning,
  [ARMY_WARNING_EVENT]: completeWarning,
  [ARMY_ARRIVES_EVENT]: (tx, payload, at) => completeArrival(tx, payload, at),
  [ARMY_RETURNS_EVENT]: completeReturn,
  [REGION_STABILIZED_EVENT]: completeStabilized,
  [DAILY_JOURNAL_EVENT]: completeJournal,
};

export async function processDueEvents(
  db: Db,
  now: UtcMillis,
  opts: { kingdomId?: string } = {},
): Promise<number> {
  let handled = 0;
  for (;;) {
    const params: unknown[] = [iso(now)];
    let filter = '';
    if (opts.kingdomId) {
      params.push(opts.kingdomId);
      // A staged clash depends on every kingdom's preceding events, not only the requesting player.
      filter = `and (payload->>'kingdomId' = $2 or payload->>'otherKingdomId' = $2 or payload->>'holderKingdomId' = $2
        or season_id in (select s.id from seasons s join kingdoms k on k.season_id = s.id
          where k.id::text = $2 and s.config->>'dailyClash' = 'true'))`;
    }
    const [event] = await db.query<EventRow>(
      `select id, season_id, type, payload, fires_at from scheduled_events
       where status = 'pending' and fires_at <= $1 ${filter} order by fires_at, case when type = 'daily_journal' then 1 else 0 end, id limit 1`,
      params,
    );
    if (!event) return handled;

    try {
      const processed = await db.transaction(async (tx) => {
        // Serialize a staged season's due events. Recheck the chosen event after acquiring the lock.
        const [season] = await tx.query<{ config: { dailyClash?: boolean } | null }>(
          `select config from seasons where id = $1`,
          [event.season_id],
        );
        if (season?.config?.dailyClash === true) {
          await tx.query(`select id from seasons where id = $1 for update`, [event.season_id]);
          const [first] = await tx.query<{ id: string }>(
            `select id from scheduled_events where season_id = $1 and status = 'pending' and fires_at <= $2 order by fires_at, case when type = 'daily_journal' then 1 else 0 end, id limit 1`,
            [event.season_id, iso(now)],
          );
          if (first?.id !== event.id) return false;
        }
        const handler = HANDLERS[event.type];
        if (!handler) throw new Error(`no handler for event type "${event.type}"`);
        await handler(tx, event.payload, event.fires_at.getTime(), event.id);
        await tx.query(
          `update scheduled_events set status = 'done', processed_at = $2, attempts = attempts + 1
           where id = $1 and status = 'pending'`,
          [event.id, iso(now)],
        );
        return true;
      });
      if (processed) handled += 1;
    } catch (err) {
      await db.query(
        `update scheduled_events
         set attempts = attempts + 1, last_error = $2,
             status = case when attempts + 1 >= $3 then 'failed' else 'pending' end
         where id = $1 and status = 'pending'`,
        [event.id, err instanceof Error ? err.message : String(err), MAX_ATTEMPTS],
      );
      // Stop this run so a broken event can't spin; the next call retries it.
      return handled;
    }
  }
}

/** Fail closed for staged seasons if their due clash is missing or failed. No mutation may use later formations. */
export async function assertClashReady(db: Queryable, kingdomId: string, at: UtcMillis): Promise<void> {
  const [row] = await db.query<{ blocked: boolean }>(
    `select exists(
    select 1 from kingdoms k join seasons s on s.id = k.season_id
    where k.id = $1 and s.config->>'dailyClash' = 'true' and (
      exists(select 1 from armies a where a.season_id = s.id and a.status = 'marching' and a.arrives_at <= $2)
      or exists(select 1 from scheduled_events e where e.season_id = s.id and e.fires_at <= $2 and e.status in ('pending','failed'))
    )) as blocked`,
    [kingdomId, iso(at)],
  );
  if (row?.blocked) throw new ApiError(409, 'clash_pending');
}
