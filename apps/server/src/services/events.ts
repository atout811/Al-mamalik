import {
  BUILDINGS,
  deriveEconomy,
  type BuildingId,
  settle,
  type ResourceId,
  type ResourceState,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { lockKingdom, promoteQueue, writeResources } from './build.ts';
import { enqueuePush } from './push.ts';
import { resourcesFromRow } from './kingdoms.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const MAX_ATTEMPTS = 5;

interface EventRow {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  fires_at: Date;
}

type Handler = (tx: Queryable, payload: Record<string, unknown>, firesAt: UtcMillis) => Promise<void>;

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

  const [entry] = await tx.query<{ region_id: string; building_type: string; target_level: number }>(
    `select region_id, building_type, target_level from build_queue
     where id = $1 and kingdom_id = $2 and status = 'in_progress'`,
    [queueId, kingdomId],
  );
  if (!entry) return;

  await tx.query(
    `insert into buildings (kingdom_id, region_id, type, level) values ($1, $2, $3, $4)
     on conflict (region_id, type) do update set level = excluded.level, updated_at = now()`,
    [kingdomId, entry.region_id, entry.building_type, entry.target_level],
  );
  await tx.query(`update build_queue set status = 'done' where id = $1`, [queueId]);

  const regions = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
    'select id, terrain, has_iron from regions where owner_kingdom_id = $1',
    [kingdomId],
  );
  const buildings = await tx.query<{ region_id: string; type: string; level: number }>(
    'select region_id, type, level from buildings where kingdom_id = $1',
    [kingdomId],
  );
  const economy = deriveEconomy(
    regions.map((r) => ({ id: r.id, terrain: r.terrain, hasIron: r.has_iron })),
    buildings.map((b) => ({ regionId: b.region_id, type: b.type, level: b.level })),
  );

  const settled = {} as Record<ResourceId, ResourceState>;
  for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
    settled[r] = settle(state, firesAt);
  }
  await writeResources(
    tx,
    kingdomId,
    settled,
    Math.max(kingdom.resources_updated_at.getTime(), firesAt),
    economy,
  );
  await promoteQueue(tx, kingdom, firesAt);

  const name = BUILDINGS[entry.building_type as BuildingId]?.nameAr ?? entry.building_type;
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `خلص ${name} (مستوى ${entry.target_level}) في ${kingdom.name}`,
    url: '/',
  });
};

const HANDLERS: Readonly<Record<string, Handler>> = { build_complete: buildComplete };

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
      filter = `and payload->>'kingdomId' = $2`;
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
        await handler(tx, event.payload, event.fires_at.getTime());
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
         where id = $1`,
        [event.id, err instanceof Error ? err.message : String(err), MAX_ATTEMPTS],
      );
      // Stop this run so a broken event can't spin; the next call retries it.
      return handled;
    }
  }
}
