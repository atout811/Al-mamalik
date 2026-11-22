import {
  advancePeople,
  FESTIVALS,
  hoursUntilEmpty,
  isUnitId,
  MS_PER_HOUR,
  nextPopularityWatch,
  peopleRates,
  populationUsed,
  popularityView,
  RESOURCE_IDS,
  settle,
  UNITS,
  type FestivalKind,
  type PeopleState,
  type PopularityInputs,
  type PopularityView,
  type RationLevel,
  type ResourceState,
  type TaxLevel,
  type UtcMillis,
  type ResourceId,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { lockKingdom, writeResources } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { refreshEconomy } from './army.ts';
import { enqueuePush } from './push.ts';
import { layoutMod } from './city.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
const time = (value: unknown): UtcMillis | null =>
  value ? new Date(value as string | Date).getTime() : null;

/** Soldiers trained, marching, stationed or waiting in a training order, as population. */
export async function militaryPopulation(tx: Queryable, kingdomId: string): Promise<number> {
  const armies = await tx.query<{ units: Record<string, number> }>(
    'select units from armies where kingdom_id = $1',
    [kingdomId],
  );
  const queued = await tx.query<{ unit_type: string; count: number }>(
    `select unit_type, count from training_queue where kingdom_id = $1 and status in ('queued', 'in_progress')`,
    [kingdomId],
  );
  let total = 0;
  // People working world sites come out of the headcount too (M5 step 5).
  const [crews] = await tx.query<{ total: string | number | null }>(
    'select sum(workers) as total from site_staffing where kingdom_id = $1',
    [kingdomId],
  );
  total += Number(crews?.total ?? 0);
  for (const a of armies) total += populationUsed(cleanUnits(a.units));
  for (const q of queued) {
    if (isUnitId(q.unit_type)) total += q.count * UNITS[q.unit_type].populationCost;
  }
  return total;
}

/** What the people rules need, read from the kingdom row and a little history. */
export async function peopleContext(
  tx: Queryable,
  row: KingdomRow,
  at: UtcMillis,
  military?: number,
): Promise<{ state: PeopleState; inputs: PopularityInputs }> {
  const [defeat] = await tx.query<{ at: Date | null }>(
    `select max(fought_at) as at from battles where status = 'done' and defender_kingdom_id = $1 and result = 'attacker_won'`,
    [row.id],
  );
  const food = resourcesFromRow(row).food;
  const hours = hoursUntilEmpty(food, at);
  const festivalUntil = time(row['festival_until']);
  const kind = row['festival_kind'] as FestivalKind | null;
  const [regions] = await tx.query<{ count: number }>(
    'select count(*)::int as count from regions where owner_kingdom_id = $1',
    [row.id],
  );
  return {
    state: {
      popularity: Number(row['popularity']),
      population: Number(row.population),
      updatedAt: time(row['popularity_updated_at']) ?? at,
    },
    inputs: {
      tax: row['tax_level'] as TaxLevel,
      ration: row['ration_level'] as RationLevel,
      settingsAt: time(row['settings_at']),
      festival: kind && festivalUntil ? { kind, until: festivalUntil } : null,
      lastDefeatAt: defeat?.at ? defeat.at.getTime() : null,
      foodEmptyAt: hours === null ? null : at + Math.ceil(hours * MS_PER_HOUR),
      populationCap: row.population_cap,
      military: military ?? (await militaryPopulation(tx, row.id)),
      ownedRegions: regions?.count ?? 0,
      layoutMod: await layoutMod(tx, row),
    },
  };
}

/** Replays the time since the last settle and stores the result. Returns the settled state. */
export async function settlePeople(
  tx: Queryable,
  row: KingdomRow,
  at: UtcMillis,
): Promise<{ state: PeopleState; inputs: PopularityInputs }> {
  const ctx = await peopleContext(tx, row, at);
  const state = advancePeople(ctx.state, ctx.inputs, at);
  if (state.updatedAt !== ctx.state.updatedAt) {
    await tx.query(
      'update kingdoms set popularity = $2, population = $3, popularity_updated_at = $4 where id = $1',
      [row.id, state.popularity, state.population, iso(state.updatedAt)],
    );
  }
  return { state, inputs: ctx.inputs };
}

/** Gold and food the people move per hour, split the way the economy wants them. */
export function peopleEconomy(state: PeopleState, inputs: PopularityInputs, at: UtcMillis) {
  const rates = peopleRates(state.population, inputs, at);
  return {
    /** Taxes paid in: counted as production. */
    taxGold: Math.max(0, rates.gold),
    /** Gifts and food eaten: counted as expenses. */
    expenses: { gold: Math.max(0, -rates.gold), food: rates.food },
    signedGold: rates.gold,
    food: rates.food,
  };
}

/** Keeps one pending wake-up for the next time something about the people changes. */
export async function schedulePopularityWatch(
  tx: Queryable,
  row: KingdomRow,
  state: PeopleState,
  inputs: PopularityInputs,
  at: UtcMillis,
): Promise<void> {
  const next = nextPopularityWatch(state, inputs, at);
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where type = 'popularity_watch' and status = 'pending' and payload->>'kingdomId' = $1
       and ($2::timestamptz is null or fires_at is distinct from $2::timestamptz)`,
    [row.id, next === null ? null : iso(next)],
  );
  if (next === null || next >= row.ends_at.getTime()) return;
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'popularity_watch', $2::jsonb, $3, $4)
     on conflict (idempotency_key) do update set status = 'pending', attempts = 0
     where scheduled_events.status = 'cancelled'`,
    [
      row.season_id,
      JSON.stringify({ kingdomId: row.id }),
      iso(next),
      `popularity_watch:${row.id}:${iso(next)}`,
    ],
  );
}

/** The worker woke up: settle, refresh the rates for the new headcount, tell the player what changed. */
export async function popularityWatch(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: UtcMillis,
): Promise<void> {
  const row = await lockKingdom(tx, String(payload['kingdomId']));
  if (!row || row.season_status === 'ended' || row.ends_at.getTime() <= at) return;
  const before = popularityView(...(await viewArgs(tx, row, at)));
  const festivalUntil = time(row['festival_until']);
  await refreshEconomy(tx, row, at);
  if (festivalUntil !== null && festivalUntil <= at && festivalUntil > at - 15 * 60_000 - 1) {
    await enqueuePush(tx, row.player_id, { title: 'الممالك', body: `${row.name} · المهرجان خلص`, url: '/' });
  }
  const [after] = await tx.query<KingdomRow>('select * from kingdoms where id = $1', [row.id]);
  if (after && before.mood !== 'angry' && Number(after['popularity']) < 25) {
    await enqueuePush(tx, row.player_id, {
      title: 'الممالك',
      body: `${row.name} · الشعب زعلان والناس بتسيب المملكة`,
      url: '/',
    });
  }
}

async function viewArgs(
  tx: Queryable,
  row: KingdomRow,
  at: UtcMillis,
): Promise<[PeopleState, PopularityInputs, UtcMillis]> {
  const ctx = await peopleContext(tx, row, at);
  return [advancePeople(ctx.state, ctx.inputs, at), ctx.inputs, at];
}

/** The people as the owner sees them at `at`, replayed in memory (nothing is written). */
export async function peopleView(
  db: Queryable,
  row: KingdomRow,
  at: UtcMillis,
  military: number,
): Promise<{
  view: PopularityView;
  state: PeopleState;
  inputs: PopularityInputs;
}> {
  const ctx = await peopleContext(db, row, at, military);
  const state = advancePeople(ctx.state, ctx.inputs, at);
  return { view: popularityView(state, ctx.inputs, at), state, inputs: ctx.inputs };
}

interface SettingsInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly now: UtcMillis;
}

async function openOwn(tx: Queryable, input: SettingsInput): Promise<KingdomRow> {
  const kingdom = await lockKingdom(tx, input.kingdomId);
  if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
  if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now)
    throw new ApiError(409, 'season_closed');
  if (kingdom.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');
  return kingdom;
}

/** Sets taxes and/or rations. People settle under the old settings up to now, then the new ones apply. */
export async function setPopularity(
  db: Db,
  input: SettingsInput & { tax?: TaxLevel | undefined; ration?: RationLevel | undefined },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await openOwn(tx, input);
    await settlePeople(tx, kingdom, input.now);
    await tx.query(
      `update kingdoms set tax_level = coalesce($2, tax_level), ration_level = coalesce($3, ration_level),
         settings_at = $4 where id = $1`,
      [kingdom.id, input.tax ?? null, input.ration ?? null, iso(input.now)],
    );
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
  });
}

/** A festival: pay now, popularity gets a lift for a while, and an event ends it. One at a time. */
export async function holdFestival(db: Db, input: SettingsInput & { kind: FestivalKind }): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await openOwn(tx, input);
    const until = time(kingdom['festival_until']);
    if (until !== null && until > input.now) throw new ApiError(409, 'festival_active');
    const def = FESTIVALS[input.kind];
    const settled = {} as Record<ResourceId, ResourceState>;
    const have = {} as Record<ResourceId, number>;
    for (const [r, state] of Object.entries(resourcesFromRow(kingdom)) as [ResourceId, ResourceState][]) {
      settled[r] = settle(state, input.now);
      have[r] = settled[r].amount;
    }
    const missing = resourceRefusal(have, def.cost);
    if (missing) throw missing;
    for (const r of RESOURCE_IDS)
      settled[r] = { ...settled[r], amount: have[r] - (def.cost[r as 'gold'] ?? 0) };
    await settlePeople(tx, kingdom, input.now);
    await writeResources(
      tx,
      kingdom.id,
      settled,
      Math.max(kingdom.resources_updated_at.getTime(), input.now),
    );
    await tx.query('update kingdoms set festival_kind = $2, festival_until = $3 where id = $1', [
      kingdom.id,
      def.id,
      iso(input.now + def.hours * MS_PER_HOUR),
    ]);
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
  });
}
