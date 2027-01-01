/**
 * Soldiers' upkeep (GDD §5, §7). Upkeep is part of the stockpile's lazy rate (see `recomputeEconomy`):
 * these helpers count who eats, and schedule the starvation event for when food is projected to hit 0.
 */
import {
  ACTIVE_ECONOMY,
  GOLD_WARNING_HOURS,
  decreeMultiplier,
  type DailyDecree,
  fixedHoursMs,
  runsOutAt,
  upkeepPerHour,
  type SimCounts,
  type Stockpile,
  type UpkeepPerHour,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { kingdomClock, kingdomIsActive, seasonIsCombatV6 } from './clock.ts';

export const STARVATION_EVENT = 'starvation';
export const DESERTION_EVENT = 'desertion';
export const GOLD_WARNING_EVENT = 'gold_low';
const iso = (t: UtcMillis) => new Date(t).toISOString();

function addTo(acc: SimCounts, unit: string, n: number): void {
  const k = unit as keyof SimCounts;
  acc[k] = (acc[k] ?? 0) + n;
}

/** Food and gold per hour the kingdom's soldiers cost now: garrisons and walkers at home, marchers abroad. */
export async function kingdomUpkeep(
  tx: Queryable,
  kingdomId: string,
  decree?: DailyDecree | null,
): Promise<UpkeepPerHour> {
  const home: SimCounts = {};
  const abroad: SimCounts = {};
  const garrisons = await tx.query<{ unit_type: string; n: number }>(
    `select g.unit_type, sum(g.count)::int as n from garrisons g
     join regions r on r.id = g.region_id where r.owner_kingdom_id = $1 group by g.unit_type`,
    [kingdomId],
  );
  for (const g of garrisons) addTo(home, g.unit_type, g.n);
  const moves = await tx.query<{ units: Record<string, number> }>(
    `select units from garrison_moves where kingdom_id = $1 and status = 'moving'`,
    [kingdomId],
  );
  for (const m of moves) for (const [u, n] of Object.entries(m.units)) addTo(home, u, n);
  const armies = await tx.query<{ unit_type: string; n: number; abroad: boolean }>(
    `select u.unit_type, a.abroad, sum(u.count)::int as n from army_units u join armies a on a.id = u.army_id
     where a.kingdom_id = $1 and a.status <> 'done' group by u.unit_type, a.abroad`,
    [kingdomId],
  );
  for (const a of armies) addTo(a.abroad ? abroad : home, a.unit_type, a.n);
  const sent = await tx.query<{ units: Record<string, number> }>(
    "select units from expeditions where kingdom_id = $1 and status = 'away'",
    [kingdomId],
  );
  for (const e of sent) for (const [u, n] of Object.entries(e.units)) addTo(home, u, n);
  const aid = await tx.query<{ unit: string; count: number }>(
    "select unit, count from allied_aid where sender_id = $1 and status <> 'requested'",
    [kingdomId],
  );
  for (const a of aid) addTo(abroad, a.unit, a.count);
  const [ks] = await tx.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  const upkeep = upkeepPerHour(home, abroad, ks ? await seasonIsCombatV6(tx, ks.season_id) : false);
  const share = (await kingdomIsActive(tx, kingdomId)) ? ACTIVE_ECONOMY.upkeep : 1;
  return { food: upkeep.food * share * decreeMultiplier(decree, 'foodUpkeep'), gold: upkeep.gold * share };
}

/**
 * Keeps exactly one pending starvation event per kingdom: at the moment food is projected to reach 0, and
 * never sooner than an hour after the last loss.
 */
export async function scheduleStarvation(
  tx: Queryable,
  kingdomId: string,
  stock: Stockpile,
  now: UtcMillis,
): Promise<void> {
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where type = $1 and status = 'pending' and payload->>'kingdomId' = $2`,
    [STARVATION_EVENT, kingdomId],
  );
  const food = stock.food;
  const out = runsOutAt(food, now);
  if (out === null) return;
  const [k] = await tx.query<{ season_id: string; last_starved_at: Date | null }>(
    'select season_id, last_starved_at from kingdoms where id = $1',
    [kingdomId],
  );
  if (!k) return;
  const HOUR = fixedHoursMs(await kingdomClock(tx, kingdomId), 1);
  const earliest = k.last_starved_at ? k.last_starved_at.getTime() + HOUR : 0;
  const at = Math.max(out, earliest, now);
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3, $4, $5)
     on conflict (idempotency_key) do update set status = 'pending', fires_at = excluded.fires_at
       where scheduled_events.status = 'cancelled'`,
    [
      k.season_id,
      STARVATION_EVENT,
      JSON.stringify({ kingdomId }),
      iso(at),
      `starve:${kingdomId}:${Math.round(at)}`,
    ],
  );
}

/**
 * Keeps one pending desertion event (gold projected at 0, never sooner than an hour after the last loss) and one
 * pending gold warning (GOLD_WARNING_HOURS before gold runs out) per kingdom.
 */
export async function scheduleDesertion(
  tx: Queryable,
  kingdomId: string,
  stock: Stockpile,
  now: UtcMillis,
): Promise<void> {
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where type = any($1::text[]) and status = 'pending' and payload->>'kingdomId' = $2`,
    [[DESERTION_EVENT, GOLD_WARNING_EVENT], kingdomId],
  );
  const out = runsOutAt(stock.gold, now);
  if (out === null) return;
  const [k] = await tx.query<{ season_id: string; last_deserted_at: Date | null }>(
    'select season_id, last_deserted_at from kingdoms where id = $1',
    [kingdomId],
  );
  if (!k) return;
  const HOUR = fixedHoursMs(await kingdomClock(tx, kingdomId), 1);
  const earliest = k.last_deserted_at ? k.last_deserted_at.getTime() + HOUR : 0;
  const plan: [string, number, string][] = [
    [
      DESERTION_EVENT,
      Math.max(out, earliest, now),
      `desert:${kingdomId}:${Math.round(Math.max(out, earliest, now))}`,
    ],
  ];
  // Warn only while some gold is left; once it is gone the desertion card says so. The key is per hour of the
  // projected run-out, so small recomputes reuse one event instead of piling up new ones.
  if (out > now)
    plan.push([
      GOLD_WARNING_EVENT,
      Math.max(out - GOLD_WARNING_HOURS * HOUR, now),
      `goldlow:${kingdomId}:${Math.floor(out / HOUR)}`,
    ]);
  for (const [type, at, key] of plan)
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5)
       on conflict (idempotency_key) do update set status = 'pending', fires_at = excluded.fires_at
         where scheduled_events.status = 'cancelled'`,
      [k.season_id, type, JSON.stringify({ kingdomId }), iso(at), key],
    );
}
