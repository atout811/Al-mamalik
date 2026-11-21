import {
  currentAmount,
  hoursUntilEmpty,
  MS_PER_HOUR,
  RESOURCE_IDS,
  RESOURCES,
  STARVATION_LOSS_PER_HOUR,
  starveArmy,
  unitTotal,
  UPKEEP_WARNING_HOURS,
  VASSALAGE,
  type ResourceId,
  type ResourceState,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { lockKingdom } from './build.ts';
import { refreshEconomy } from './army.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';
import { warnExposure } from './exposure.ts';
import { endSiege } from './siege.ts';

type Stocks = Readonly<Record<ResourceId, ResourceState>>;
type Stage = 'forecast' | 'empty' | 'starve';
const starvationRate = new Intl.NumberFormat('ar-EG', { style: 'percent' }).format(STARVATION_LOSS_PER_HOUR);

async function schedule(tx: Queryable, k: KingdomRow, resource: ResourceId, stage: Stage, at: number) {
  if (at >= k.ends_at.getTime()) return;
  const stamp = new Date(at).toISOString();
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'economy_watch', $2::jsonb, $3, $4)
     on conflict (idempotency_key) do update set status = 'pending', attempts = 0
     where scheduled_events.status = 'cancelled'`,
    [
      k.season_id,
      JSON.stringify({ kingdomId: k.id, resource, stage }),
      stamp,
      `economy_watch:${k.id}:${resource}:${stage}:${stamp}`,
    ],
  );
}

async function warn(tx: Queryable, k: KingdomRow, resource: ResourceId, message: string) {
  const name = RESOURCES.find((r) => r.id === resource)?.nameAr ?? resource;
  await enqueuePush(tx, k.player_id, { title: 'إنذار الموارد', body: `${name} · ${message}`, url: '/' });
}

export async function syncEconomyWatch(tx: Queryable, k: KingdomRow, next: Stocks, at: number) {
  const previous = resourcesFromRow(k);
  for (const resource of RESOURCE_IDS) {
    const oldHours = hoursUntilEmpty(previous[resource], at);
    const hours = hoursUntilEmpty(next[resource], at);
    const oldNegative = previous[resource].ratePerHour < 0;
    const negative = next[resource].ratePerHour < 0;
    if (negative && !oldNegative) await warn(tx, k, resource, 'الصرف أعلى من الدخل في الساعة.');
    const near = hours !== null && hours <= UPKEEP_WARNING_HOURS;
    if (near && (oldHours === null || oldHours > UPKEEP_WARNING_HOURS)) {
      await warn(
        tx,
        k,
        resource,
        hours === 0 ? 'المخزون خلص.' : `المخزون هيخلص خلال ${Math.ceil(hours)} ساعة.`,
      );
    }
    if (hours === 0 && oldHours !== 0 && resource === 'food') {
      await warn(tx, k, resource, `الجيش هيفقد ${starvationRate} من جنوده كل ساعة طول ما الأكل خلصان.`);
    }
    const emptyAt = hours !== null && hours > 0 ? at + Math.ceil(hours * MS_PER_HOUR) : null;
    const forecastAt = emptyAt !== null && !near ? emptyAt - UPKEEP_WARNING_HOURS * MS_PER_HOUR : null;
    await tx.query(
      `update scheduled_events set status = 'cancelled'
       where type = 'economy_watch' and status = 'pending' and fires_at > $3
         and payload->>'kingdomId' = $1 and payload->>'resource' = $2 and (
           (payload->>'stage' = 'forecast' and fires_at is distinct from $4::timestamptz) or
           (payload->>'stage' = 'empty' and fires_at is distinct from $5::timestamptz) or
           (payload->>'stage' = 'starve' and $6))`,
      [
        k.id,
        resource,
        new Date(at).toISOString(),
        forecastAt === null ? null : new Date(forecastAt).toISOString(),
        emptyAt === null ? null : new Date(emptyAt).toISOString(),
        hours !== 0,
      ],
    );
    if (forecastAt !== null) await schedule(tx, k, resource, 'forecast', forecastAt);
    if (emptyAt !== null) await schedule(tx, k, resource, 'empty', emptyAt);
    if (hours === 0 && resource === 'food') {
      const [pending] = await tx.query(
        `select 1 from scheduled_events where type = 'economy_watch' and status = 'pending'
         and payload->>'kingdomId' = $1 and payload->>'stage' = 'starve' limit 1`,
        [k.id],
      );
      const [army] = await tx.query('select 1 from armies where kingdom_id = $1 limit 1', [k.id]);
      if (!pending && army) await schedule(tx, k, resource, 'starve', at + MS_PER_HOUR);
    }
  }
}

export async function economyWatch(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: number,
  eventId: string,
) {
  const k = await lockKingdom(tx, String(payload['kingdomId']));
  if (!k || k.season_status === 'ended' || k.ends_at.getTime() <= at) return;
  const [pending] = await tx.query(
    "select 1 from scheduled_events where id = $1 and status = 'pending' for update",
    [eventId],
  );
  if (!pending) return;
  const resource = RESOURCE_IDS.find((r) => r === payload['resource']);
  if (!resource) return;
  const stage = payload['stage'];
  const stock = resourcesFromRow(k)[resource];
  const hours = hoursUntilEmpty(stock, at);
  if (stage === 'forecast') {
    if (hours !== null && hours > 0 && hours <= UPKEEP_WARNING_HOURS)
      await warn(tx, k, resource, `المخزون هيخلص خلال ${UPKEEP_WARNING_HOURS} ساعة.`);
    return;
  }
  if (hours === null || currentAmount(stock, at) > 0) return;
  if (stage === 'empty') {
    await warn(
      tx,
      k,
      resource,
      resource === 'food' ? `المخزون خلص. الجيش هيفقد ${starvationRate} من جنوده كل ساعة.` : 'المخزون خلص.',
    );
    if (resource === 'food') {
      const [army] = await tx.query('select 1 from armies where kingdom_id = $1 limit 1', [k.id]);
      if (army) await schedule(tx, k, resource, 'starve', at + MS_PER_HOUR);
    }
    return;
  }
  if (stage !== 'starve' || resource !== 'food') return;
  const armies = await tx.query<{ id: string; units: Record<string, number>; region_id: string | null }>(
    'select id, units, region_id from armies where kingdom_id = $1',
    [k.id],
  );
  if (!armies.length) return;
  let lost = 0;
  let vulnerableSurvivors = 0;
  for (const army of armies) {
    const before = cleanUnits(army.units);
    const reserve =
      k.overlord_kingdom_id && army.region_id === k.capital_region_id
        ? VASSALAGE.capitalFoodReserveTroops
        : 0;
    const after = starveArmy(before, reserve);
    const losses = unitTotal(before) - unitTotal(after);
    vulnerableSurvivors += Math.max(0, unitTotal(after) - reserve);
    if (!losses) continue;
    lost += losses;
    if (unitTotal(after))
      await tx.query('update armies set units = $2::jsonb where id = $1', [army.id, JSON.stringify(after)]);
    else {
      await tx.query('delete from armies where id = $1', [army.id]);
      const [siege] = await tx.query<{ id: string }>(
        "select id from sieges where region_id = $1 and besieger_kingdom_id = $2 and status = 'active'",
        [army.region_id, k.id],
      );
      if (siege) await endSiege(tx, siege.id, 'lifted', at);
      if (army.region_id) await warnExposure(tx, k, army.region_id);
    }
  }
  const resources = await refreshEconomy(tx, k, at);
  if (hoursUntilEmpty(resources.food, at) === 0 && vulnerableSurvivors > 0)
    await schedule(tx, k, resource, 'starve', at + MS_PER_HOUR);
  if (lost > 0) await warn(tx, k, resource, `الجيش فقد ${lost} من الجنود بسبب الجوع.`);
}
