import { buildResult, type TerrainId, type UtcMillis } from '@mamalik/shared';
import { recomputeExposure } from './city.ts';
import { settlePeople } from './popularity.ts';
import type { Db, Queryable } from '../db.ts';
import { armyArrive, refreshEconomy, trainComplete } from './army.ts';
import { lockKingdom, promoteQueue } from './build.ts';
import { finishBattle } from './battle.ts';
import { repairDone } from './raids.ts';
import { fortComplete } from './fortify.ts';
import { dailyJournal } from './journal.ts';
import { enqueuePush } from './push.ts';
import { siegeFamine, siegeSurrender } from './siege.ts';
import { furyEnd, rebellionFight } from './vassal.ts';
import { economyWatch } from './economyWatch.ts';
import { popularityWatch } from './popularity.ts';
import { resourcesFromRow } from './kingdoms.ts';
import { betrayalEnd, treatyEnd, treatyOfferReminder, treatyWarning } from './treaties.ts';
import { caravanArrive } from './trade.ts';
import { citadelTick, seasonPhase } from './lateGame.ts';
import { seasonStartEvent } from './seasons.ts';
import { settleArrive, settleDone } from './settlements.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const MAX_ATTEMPTS = 5;

interface EventRow {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  fires_at: Date;
}

type Handler = (
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
  eventId: string,
) => Promise<void>;

/**
 * A build finished: the building appears (or levels up), the economy is recomputed from `firesAt`
 * (not from "now", so late processing never shifts the numbers), and the next waiting build starts.
 * Safe to run twice: it does nothing unless the queue entry is still in progress.
 */
const buildComplete: Handler = async (tx, payload, firesAt) => {
  const kingdomId = String(payload['kingdomId']);
  const queueId = String(payload['queueId']);
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!kingdom) return;

  const [entry] = await tx.query<{
    region_id: string;
    building_type: string;
    target_level: number;
    col: number | null;
    row: number | null;
  }>(
    `select region_id, building_type, target_level, col, row from build_queue
     where id = $1 and kingdom_id = $2 and status = 'in_progress'`,
    [queueId, kingdomId],
  );
  if (!entry) return;

  // The people feel the new layout from now on, not from the last time somebody looked.
  await settlePeople(tx, kingdom, firesAt);
  await tx.query(
    `insert into buildings (kingdom_id, region_id, type, level, created_at, updated_at, col, row, outside_walls)
     values ($1, $2, $3, $4, $5, $5, $6, $7, $8)
     on conflict (region_id, type) do update set level = excluded.level, updated_at = excluded.updated_at`,
    [
      kingdomId,
      entry.region_id,
      entry.building_type,
      entry.target_level,
      iso(firesAt),
      entry.col,
      entry.row,
      false,
    ],
  );
  if (entry.region_id === kingdom.capital_region_id) await recomputeExposure(tx, kingdom);
  const after = await refreshEconomy(tx, kingdom, firesAt);
  const [land] = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
    'select id, terrain, has_iron from regions where id = $1',
    [entry.region_id],
  );
  const line = buildResult({
    type: entry.building_type,
    level: entry.target_level,
    before: resourcesFromRow(kingdom),
    after,
    at: firesAt,
    ...(land ? { region: { ...land, hasIron: land.has_iron } } : {}),
  });
  await tx.query(`update build_queue set status = 'done', result_line = $2 where id = $1`, [queueId, line]);
  await promoteQueue(tx, kingdom, firesAt);

  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `${kingdom.name} · ${line}`,
    url: '/',
  });
};

const HANDLERS: Readonly<Record<string, Handler>> = {
  build_complete: buildComplete,
  train_complete: trainComplete,
  army_arrive: armyArrive,
  settle_arrive: settleArrive,
  settle_done: settleDone,
  battle_end: finishBattle,
  repair_done: repairDone,
  daily_journal: dailyJournal,
  fort_complete: fortComplete,
  siege_famine: siegeFamine,
  siege_surrender: siegeSurrender,
  rebellion_fight: rebellionFight,
  fury_end: furyEnd,
  economy_watch: economyWatch,
  popularity_watch: popularityWatch,
  economy_rebalance: async (tx, payload, at) => {
    const kingdom = await lockKingdom(tx, String(payload['kingdomId']));
    if (kingdom && kingdom.season_status !== 'ended') await refreshEconomy(tx, kingdom, at);
  },
  treaty_end: treatyEnd,
  treaty_warning: treatyWarning,
  treaty_offer_reminder: treatyOfferReminder,
  betrayal_end: betrayalEnd,
  caravan_arrive: caravanArrive,
  citadel_tick: citadelTick,
  season_phase: seasonPhase,
  season_start: seasonStartEvent,
};

/**
 * Runs every pending event due at `now`, oldest `fires_at` first (CLAUDE.md rule 3). Handlers are
 * idempotent, so the worker and the API can both call this. With `kingdomId`, only that kingdom's
 * events run (the API does this before reading or changing a kingdom, so it is never stale).
 * Returns how many events were handled.
 */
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
      // Settlement races must see the same event order from either kingdom's request.
      filter = `and (payload->>'kingdomId' = $2 or payload->>'otherKingdomId' = $2 or payload->>'holderKingdomId' = $2
        or (season_id = (select season_id from kingdoms where id = $2::uuid) and (
          type in ('settle_arrive', 'settle_done') or (type = 'army_arrive' and exists (
          select 1 from armies a join settlements s on s.region_id = a.target_region_id
          where a.id::text = payload->>'armyId' and s.status in ('walking', 'building')
        )))))`;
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
