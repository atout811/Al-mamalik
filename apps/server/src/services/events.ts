import type { UtcMillis } from '@mamalik/shared';

import type { Db, Queryable } from '../db.ts';
import { AGREEMENT_EVENT, completeAgreementEvent } from './agreements.ts';
import { AID_ARRIVAL, AID_RETURN, completeAidArrival, completeAidReturn } from './aid.ts';
import { BEAST_EVENT, completeBeastEvent } from './beastEvent.ts';
import { completeAssault } from './assault.ts';
import { ASSAULT_EVENT } from './assaultHold.ts';
import { CAMP_EVENT, completeCamp } from './camps.ts';
import { EXPEDITION_EVENT, completeExpedition } from './expedition.ts';
import { ApiError } from '../errors.ts';
import { ARMY_MOVE_EVENT, completeArmyMove } from './freeArmies.ts';
import { BUILD_COMPLETE_EVENT, completeBuild } from './build.ts';
import { ERA_OPENS_EVENT, completeEraOpening } from './eras.ts';
import { DAILY_JOURNAL_EVENT, completeJournal } from './journal.ts';
import { DAILY_SCORE_EVENT, completeScoreRead } from './scoreV6.ts';
import { DAILY_DECREE_EVENT, completeDecree } from './decree.ts';
import { SEASON_END_EVENT, completeSeasonEnd, scheduleSeasonEnds } from './seasonEnd.ts';
import {
  BETRAYAL_MARK_END_EVENT,
  PACT_DEADLINE_EVENT,
  SHIELD_END_EVENT,
  completeBetrayalMark,
  completePactDeadline,
  completeShield,
  lockPolitics,
} from './politics.ts';
import {
  ARMY_ARRIVES_EVENT,
  ARMY_BORDER_EVENT,
  completeArmyBorder,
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
import { UNIT_UPGRADE_EVENT, completeUnitUpgrade } from './unitLevels.ts';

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
  [AGREEMENT_EVENT]: completeAgreementEvent,
  [AID_ARRIVAL]: completeAidArrival,
  [AID_RETURN]: completeAidReturn,
  [SEASON_END_EVENT]: completeSeasonEnd,
  [BUILD_COMPLETE_EVENT]: completeBuild,
  [TRAIN_COMPLETE_EVENT]: completeTrain,
  [UNIT_UPGRADE_EVENT]: completeUnitUpgrade,
  [GARRISON_ARRIVE_EVENT]: completeGarrisonMove,
  [STARVATION_EVENT]: completeStarvation,
  [DESERTION_EVENT]: completeDesertion,
  [GOLD_WARNING_EVENT]: completeGoldWarning,
  [ARMY_BORDER_EVENT]: completeArmyBorder,
  [ARMY_MOVE_EVENT]: completeArmyMove,
  [ARMY_WARNING_EVENT]: completeWarning,
  [ARMY_ARRIVES_EVENT]: async (tx, payload, at) => {
    await completeArrival(tx, payload, at);
  },
  [ASSAULT_EVENT]: completeAssault,
  [CAMP_EVENT]: completeCamp,
  [EXPEDITION_EVENT]: completeExpedition,
  [ARMY_RETURNS_EVENT]: completeReturn,
  [REGION_STABILIZED_EVENT]: completeStabilized,
  [ERA_OPENS_EVENT]: completeEraOpening,
  [BEAST_EVENT]: completeBeastEvent,
  [DAILY_JOURNAL_EVENT]: completeJournal,
  [DAILY_SCORE_EVENT]: completeScoreRead,
  [DAILY_DECREE_EVENT]: completeDecree,
  [SHIELD_END_EVENT]: completeShield,
  [PACT_DEADLINE_EVENT]: completePactDeadline,
  [BETRAYAL_MARK_END_EVENT]: completeBetrayalMark,
};

export async function processDueEvents(
  db: Db,
  now: UtcMillis,
  opts: { kingdomId?: string; seasonId?: string } = {},
): Promise<number> {
  let handled = 0;
  // Kingdom-scoped callers still need the season end event, which belongs to the whole season.
  const [kingdom] =
    opts.kingdomId && !opts.seasonId
      ? await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
          opts.kingdomId,
        ])
      : [];
  if (!opts.kingdomId || opts.seasonId || kingdom)
    await scheduleSeasonEnds(db, opts.seasonId ?? kingdom?.season_id ?? null, new Date(now));
  for (;;) {
    const params: unknown[] = [iso(now)];
    let filter = '';
    if (opts.seasonId) {
      params.push(opts.seasonId);
      filter = 'and season_id = $2';
    } else if (opts.kingdomId) {
      params.push(opts.kingdomId);
      if (!kingdom) return handled;
      params.push(kingdom.season_id);
      // A staged clash depends on every kingdom's preceding events, not only the requesting player.
      filter = `and season_id = $3 and (payload->>'kingdomId' = $2 or payload->>'otherKingdomId' = $2
         or payload->>'holderKingdomId' = $2 or exists (select 1 from seasons where id = $3 and ends_at <= $1)
         or exists (select 1 from seasons where id = $3 and config->>'dailyClash' = 'true'))`;
    }
    const [event] = await db.query<EventRow>(
      `select id, season_id, type, payload, fires_at from scheduled_events
       where status = 'pending' and fires_at <= $1 ${filter}
       order by fires_at, (type <> 'season_end'), (type <> 'daily_decree'), (type <> 'army_warning'), (type = 'daily_journal'), id limit 1`,
      params,
    );
    if (!event) return handled;

    try {
      const processed = await db.transaction(async (tx) => {
        await lockPolitics(tx, event.season_id);
        const [pending] = await tx.query<EventRow>(
          "select id, season_id, type, payload, fires_at from scheduled_events where id = $1 and status = 'pending' and fires_at <= $2",
          [event.id, iso(now)],
        );
        if (!pending || pending.fires_at.getTime() !== event.fires_at.getTime()) return false;
        const [season] = await tx.query<{
          status: string;
          ends_at: Date | null;
          config: { dailyClash?: boolean } | null;
        }>('select status, ends_at, config from seasons where id = $1', [event.season_id]);
        if (season?.config?.dailyClash === true) {
          // Serialize a staged season's due events: only its earliest due event runs.
          await tx.query(`select id from seasons where id = $1 for update`, [event.season_id]);
          const [first] = await tx.query<{ id: string }>(
            `select id from scheduled_events where season_id = $1 and status = 'pending' and fires_at <= $2
             order by fires_at, (type <> 'season_end'), (type <> 'daily_decree'), (type <> 'army_warning'), (type = 'daily_journal'), id limit 1`,
            [event.season_id, iso(now)],
          );
          if (first?.id !== event.id) return false;
        }
        if (
          season?.status === 'ended' ||
          (event.type !== SEASON_END_EVENT && season?.ends_at && event.fires_at >= season.ends_at)
        ) {
          await tx.query("update scheduled_events set status = 'cancelled' where id = $1", [event.id]);
          return true;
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
