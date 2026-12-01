import { buildResult, type TerrainId, type UtcMillis } from '@mamalik/shared';

import type { Db, Queryable } from '../db.ts';
import { armyArrive, refreshEconomy, trainComplete } from './army.ts';
import { lockKingdom, promoteQueue } from './build.ts';
import { finishBattle } from './battle.ts';
import { repairDone } from './raids.ts';
import { fortComplete } from './fortify.ts';
import { dailyJournal } from './journal.ts';
import { enqueuePush } from './push.ts';
import { economyWatch } from './economyWatch.ts';
import { resourcesFromRow } from './kingdoms.ts';
import { seasonPhase } from './lateGame.ts';
import { seasonStartEvent } from './seasons.ts';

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

/**
 * Events of parked features (treaties, caravans, vassals; see docs/progress.md) and of features deleted in
 * v2-cleanup (settlements, long siege, popularity, citadel). Old rows are marked done without effect.
 */
const ignored: Handler = async () => {};
const IGNORED_TYPES = [
  'settle_arrive',
  'settle_done',
  'siege_famine',
  'siege_surrender',
  'popularity_watch',
  'citadel_tick',
  'rebellion_fight',
  'fury_end',
  'treaty_end',
  'treaty_warning',
  'treaty_offer_reminder',
  'betrayal_end',
  'caravan_arrive',
] as const;

const HANDLERS: Readonly<Record<string, Handler>> = {
  ...Object.fromEntries(IGNORED_TYPES.map((t) => [t, ignored])),
  build_complete: buildComplete,
  train_complete: trainComplete,
  army_arrive: armyArrive,
  battle_end: finishBattle,
  repair_done: repairDone,
  daily_journal: dailyJournal,
  fort_complete: fortComplete,
  economy_watch: economyWatch,
  economy_rebalance: async (tx, payload, at) => {
    const kingdom = await lockKingdom(tx, String(payload['kingdomId']));
    if (kingdom && kingdom.season_status !== 'ended') await refreshEconomy(tx, kingdom, at);
  },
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
