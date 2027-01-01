/**
 * The expedition of a season with `config.activeEconomy`: soldiers leave a region for some hours and come back with a
 * chest. They eat and are paid all the while, and nobody else gets their places.
 */
import {
  EXPEDITION,
  expeditionDead,
  expeditionPays,
  findOf,
  fixedHoursMs,
  nextExpeditionAt,
  part,
  prizeAt,
  seasonIsActiveEconomy,
  spendStock,
  stockAt,
  stockShortfall,
  type ExpeditionRoad,
  type ExpeditionView,
  type Find,
  type SendExpeditionCommand,
  type SimCounts,
  type StockCost,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { homeRegion, regionTroops, takeRegionTroops } from './armyRoster.ts';
import { placeWithCapitalOverflow } from './arrivalV6.ts';
import { assaultSeed } from './assaultHold.ts';
import { newSeed } from './battles.ts';
import { lockStock, recomputeEconomy, writeStock } from './build.ts';
import { payPrize } from './chests.ts';
import { kingdomClock } from './clock.ts';
import { addInbox } from './inbox.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

export const EXPEDITION_EVENT = 'expedition_back';
const iso = (t: UtcMillis) => new Date(t).toISOString();
const sum = (c: SimCounts): number => Object.values(c).reduce((n: number, x) => n + (x ?? 0), 0);

interface Row {
  id: string;
  kingdom_id: string;
  region_id: string;
  road: ExpeditionRoad;
  units: SimCounts;
  find: Find;
  pays: StockCost;
  died: SimCounts;
  status: 'away' | 'back';
  left_at: Date;
  back_at: Date;
}

async function seasonOf(q: Queryable, kingdomId: string) {
  const [s] = await q.query<{ id: string; config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    `select s.id, s.config, s.starts_at, s.ends_at from kingdoms k join seasons s on s.id = k.season_id where k.id = $1`,
    [kingdomId],
  );
  if (!s?.starts_at || !s.ends_at || !seasonIsActiveEconomy(s.config)) return null;
  return { id: s.id, startsAt: s.starts_at.getTime(), endsAt: s.ends_at.getTime() };
}
const lastOf = async (q: Queryable, kingdomId: string): Promise<Row | undefined> =>
  (
    await q.query<Row>('select * from expeditions where kingdom_id = $1 order by left_at desc limit 1', [
      kingdomId,
    ])
  )[0];
const times = (r: Row | undefined) =>
  r ? { leftAt: r.left_at.getTime(), backAt: r.back_at.getTime() } : null;

export async function readExpedition(
  q: Queryable,
  kingdomId: string,
  now: UtcMillis,
): Promise<ExpeditionView | undefined> {
  const season = await seasonOf(q, kingdomId);
  if (!season) return undefined;
  const row = await lastOf(q, kingdomId);
  const day = fixedHoursMs(await kingdomClock(q, kingdomId), EXPEDITION.everyHours);
  const at = times(row);
  return {
    away:
      row && at && row.status === 'away'
        ? { road: row.road, regionId: row.region_id, units: row.units as Record<string, number>, ...at }
        : null,
    last:
      row && at && row.status === 'back'
        ? { road: row.road, find: row.find, died: sum(row.died), backAt: at.backAt }
        : null,
    nextAt: nextExpeditionAt(season.startsAt, day, at, now),
    prize: prizeAt(season.startsAt, season.endsAt, now),
  };
}

/** Soldiers leave one region, each kind by its share there. */
export async function sendExpedition(
  db: Db,
  kingdomId: string,
  cmd: SendExpeditionCommand,
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const season = await seasonOf(tx, kingdomId);
    if (!season) throw new ApiError(409, 'not_active_economy');
    const stock = await lockStock(tx, kingdomId);
    const clock = await kingdomClock(tx, kingdomId);
    const next = nextExpeditionAt(
      season.startsAt,
      fixedHoursMs(clock, EXPEDITION.everyHours),
      times(await lastOf(tx, kingdomId)),
      now,
    );
    if (next !== null) throw new ApiError(409, 'expedition_wait');
    const back = now + fixedHoursMs(clock, EXPEDITION.hours);
    if (back >= season.endsAt) throw new ApiError(409, 'expedition_late');
    const [region] = await tx.query(
      'select 1 from regions where id = $1 and owner_kingdom_id = $2 and season_id = $3',
      [cmd.regionId, kingdomId, season.id],
    );
    if (!region) throw new ApiError(404, 'region_not_found');
    // Only an attack he was told of: a refusal must not give away the others.
    const attackers = await tx.query(
      `select 1 from armies where target_region_id = $1 and status = 'marching' and kingdom_id <> $2
         and warned_at is not null limit 1`,
      [cmd.regionId, kingdomId],
    );
    if (attackers.length) throw new ApiError(409, 'expedition_attacked');
    const road = EXPEDITION.roads[cmd.road];
    const there = await regionTroops(tx, cmd.regionId);
    if (sum(there) < road.soldiers) throw new ApiError(409, 'not_enough_troops');
    const missing = stockShortfall(stock, road.costs, now);
    if (missing.length) {
      const have = stockAt(stock, now);
      throw new ApiError(409, 'not_enough_resources', {
        need: { ...road.costs },
        have: Object.fromEntries(missing.map((r) => [r, Math.floor(have[r])])),
      });
    }
    await writeStock(tx, kingdomId, spendStock(stock, road.costs, now));
    const units = part(there as Record<string, number>, road.soldiers) as SimCounts;
    await takeRegionTroops(tx, kingdomId, cmd.regionId, units, now);
    const find = findOf(cmd.road, assaultSeed(newSeed()) / 2 ** 32);
    const [row] = await tx.query<{ id: string }>(
      `insert into expeditions (kingdom_id, region_id, road, units, find, pays, left_at, back_at)
       values ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8) returning id`,
      [
        kingdomId,
        cmd.regionId,
        cmd.road,
        JSON.stringify(units),
        find,
        JSON.stringify(expeditionPays(cmd.road, find, prizeAt(season.startsAt, season.endsAt, now))),
        iso(now),
        iso(back),
      ],
    );
    if (!row) throw new Error('expedition was not written');
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5) on conflict (idempotency_key) do nothing`,
      [
        season.id,
        EXPEDITION_EVENT,
        JSON.stringify({ expeditionId: row.id, kingdomId }),
        iso(back),
        `expedition:${row.id}`,
      ],
    );
    // Who eats has not changed, but what is left to eat has.
    await recomputeEconomy(tx, kingdomId, now);
  });
}

/** Worker handler: they are back, with a chest. Safe to run twice. */
export async function completeExpedition(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const [row] = await tx.query<Row>(
    "select * from expeditions where id = $1 and status = 'away' for update",
    [payload.expeditionId],
  );
  if (!row) return;
  const died = expeditionDead(row.road, row.units as Record<string, number>) as SimCounts;
  const alive = Object.fromEntries(
    Object.entries(row.units).map(([u, n]) => [u, (n ?? 0) - (died[u as keyof SimCounts] ?? 0)]),
  ) as SimCounts;
  // First, so that their own places are free for them.
  await tx.query("update expeditions set status = 'back', died = $2::jsonb where id = $1", [
    row.id,
    JSON.stringify(died),
  ]);
  const [k] = await tx.query<{ season_id: string; player_id: string }>(
    'select season_id, player_id from kingdoms where id = $1',
    [row.kingdom_id],
  );
  const home = await homeRegion(tx, row.kingdom_id, [row.region_id]);
  if (!k || !home) return;
  await placeWithCapitalOverflow(tx, k.season_id, row.kingdom_id, [home], alive, firesAt);
  await payPrize(tx, row.kingdom_id, row.pays, `expedition:${row.id}`, firesAt, { chest: true });
  await recomputeEconomy(tx, row.kingdom_id, firesAt);
  const [region] = await tx.query<{ name: string }>('select name from regions where id = $1', [home]);
  await addInbox(
    tx,
    row.kingdom_id,
    'returned',
    `expedition:${row.id}`,
    { regionName: region?.name ?? '', loot: {} },
    firesAt,
  );
  await enqueuePush(tx, k.player_id, {
    kind: 'army',
    title: 'البعثة رجعت',
    body: 'ومعاها صندوق. افتحه من صفحة المعسكرات.',
    url: '/',
  });
}
