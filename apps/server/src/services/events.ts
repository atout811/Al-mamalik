import type { UtcMillis } from '@mamalik/shared';

import type { Db, Queryable } from '../db.ts';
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
  [ARMY_ARRIVES_EVENT]: completeArrival,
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
      filter = `and (payload->>'kingdomId' = $2 or payload->>'otherKingdomId' = $2 or payload->>'holderKingdomId' = $2)`;
    }
    const [event] = await db.query<EventRow>(
      `select id, type, payload, fires_at from scheduled_events
       where status = 'pending' and fires_at <= $1 ${filter} order by fires_at, id limit 1`,
      params,
    );
    if (!event) return handled;

    try {
      await db.transaction(async (tx) => {
        const handler = HANDLERS[event.type];
        if (!handler) throw new Error(`no handler for event type "${event.type}"`);
        await handler(tx, event.payload, event.fires_at.getTime(), event.id);
        await tx.query(
          `update scheduled_events set status = 'done', processed_at = $2, attempts = attempts + 1
           where id = $1 and status = 'pending'`,
          [event.id, iso(now)],
        );
      });
      handled += 1;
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
