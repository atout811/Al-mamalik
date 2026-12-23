/**
 * Scarce landmarks (trial, 2026-12-22): one castle and the towers of a landmark season. This file owns the
 * `season_landmarks` rows: who holds what since when, the nightly reading and the castle's daily power.
 * Seasons without `config.landmarks` have no rows, so every function here is a no-op for them.
 */
import {
  LANDMARKS,
  addStock,
  castleOpensAt,
  eraPlanFrom,
  clockOf,
  daySpeed,
  heldLongEnough,
  landmarkPoints,
  marketCut,
  nextScoreReadAt,
  sameScoreDay,
  seasonHasLandmarks,
  seasonSettingsFrom,
  type CastlePower,
  type InboxLandmarkData,
  type LandmarkKind,
  type LandmarksView,
  type SeasonMapV2,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { addInbox } from './inbox.ts';
import { lockCommandSeason } from './seasonCommand.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export async function seasonUsesLandmarks(q: Queryable, seasonId: string): Promise<boolean> {
  const [s] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonHasLandmarks(s?.config);
}

/** Writes the plan's landmarks once the regions exist. */
export async function insertLandmarks(
  tx: Queryable,
  seasonId: string,
  plan: SeasonMapV2,
  regionIds: readonly string[],
): Promise<void> {
  for (const r of plan.regions)
    if (r.landmark)
      await tx.query('insert into season_landmarks (region_id, season_id, kind) values ($1, $2, $3)', [
        regionIds[r.index],
        seasonId,
        r.landmark,
      ]);
}

/** The castle is closed until its era opens. */
export async function assertLandmarkOpen(q: Queryable, regionId: string, now: UtcMillis): Promise<void> {
  const [row] = await q.query<{ starts_at: Date | null; ends_at: Date | null; config: unknown }>(
    `select s.starts_at, s.ends_at, s.config from season_landmarks l join seasons s on s.id = l.season_id
     where l.region_id = $1 and l.kind = 'castle'`,
    [regionId],
  );
  if (!row?.starts_at || !row.ends_at) return;
  if (
    now <
    castleOpensAt({
      startsAt: row.starts_at.getTime(),
      endsAt: row.ends_at.getTime(),
      eraPlan: eraPlanFrom(row.config),
    })
  )
    throw new ApiError(409, 'landmark_sealed');
}

async function payMarketIncome(
  tx: Queryable,
  holderId: string | null,
  gold: number,
  at: UtcMillis,
): Promise<void> {
  if (!holderId || gold <= 0) return;
  await writeStock(tx, holderId, addStock(await lockStock(tx, holderId), { gold }, at));
}

/** A region changed hands: the hold starts over, and a lost castle takes its power with it. */
export async function landmarkTaken(
  tx: Queryable,
  regionId: string,
  at: UtcMillis,
  previousOwnerId: string | null = null,
): Promise<void> {
  const [row] = await tx.query<{ power_holder_id: string | null; market_income: number }>(
    'select power_holder_id, market_income from season_landmarks where region_id = $1 for update',
    [regionId],
  );
  if (!row) return;
  await tx.query(
    `update season_landmarks set held_since = $2, power_holder_id = null, power_until = null, power = null,
       market_income = 0 where region_id = $1`,
    [regionId, iso(at)],
  );
  await payMarketIncome(tx, row.power_holder_id, row.market_income, at);
  const [land] = await tx.query<{ owner: string | null; previous: string | null }>(
    `select r.owner_kingdom_id as owner, p.name as previous
     from regions r left join kingdoms p on p.id = $2 where r.id = $1`,
    [regionId, previousOwnerId],
  );
  // The one who lost it already has the battle card.
  if (land?.owner)
    await landmarkNews(tx, regionId, land.owner, [previousOwnerId], `taken:${regionId}:${at}`, at, {
      event: 'taken',
      fromName: land.previous,
    });
}

/** Tells every kingdom of the season but `by` and `except`. A retried event is one card (`addInbox`). */
async function landmarkNews(
  tx: Queryable,
  regionId: string,
  by: string,
  except: readonly (string | null)[],
  ref: string,
  at: UtcMillis,
  news: { event: 'taken'; fromName: string | null } | { event: 'power'; power: CastlePower },
): Promise<void> {
  const [place] = await tx.query<{ kind: LandmarkKind; name: string; by_name: string; season_id: string }>(
    `select l.kind, r.name, k.name as by_name, l.season_id from season_landmarks l
     join regions r on r.id = l.region_id join kingdoms k on k.id = $2 where l.region_id = $1`,
    [regionId, by],
  );
  if (!place) return;
  const data: InboxLandmarkData = {
    regionId,
    regionName: place.name,
    landmark: place.kind,
    byName: place.by_name,
    ...news,
  };
  const others = await tx.query<{ id: string }>('select id from kingdoms where season_id = $1', [
    place.season_id,
  ]);
  for (const k of others)
    if (k.id !== by && !except.includes(k.id)) await addInbox(tx, k.id, 'landmark', ref, data, at);
}

export interface LandmarkAward {
  readonly kingdomId: string;
  readonly points: number;
  readonly regionId: string;
}

/**
 * The nightly reading: who earns points, and the castle's power passes to its holder until `nextAt` (null at the
 * season's end). A holder under an absence shield earns neither: nobody could have taken the land back.
 */
export async function readLandmarks(
  tx: Queryable,
  seasonId: string,
  at: UtcMillis,
  nextAt: UtcMillis | null,
): Promise<LandmarkAward[]> {
  const rows = await tx.query<{
    region_id: string;
    kind: LandmarkKind;
    held_since: Date | null;
    owner: string | null;
    shield_until: Date | null;
    config: unknown;
    power_holder_id: string | null;
    market_income: number;
  }>(
    `select l.region_id, l.kind, l.held_since, r.owner_kingdom_id as owner, k.shield_until, s.config,
       l.power_holder_id, l.market_income
     from season_landmarks l join regions r on r.id = l.region_id join seasons s on s.id = l.season_id
     left join kingdoms k on k.id = r.owner_kingdom_id
     where l.season_id = $1 order by l.kind, l.region_id for update of l`,
    [seasonId],
  );
  const held = rows.filter(
    (r) =>
      r.owner !== null &&
      heldLongEnough(r.held_since?.getTime() ?? null, at, clockOf(seasonSettingsFrom(r.config))) &&
      !(r.shield_until && r.shield_until.getTime() > at),
  );
  const castle = rows.find((r) => r.kind === 'castle');
  if (castle) {
    const holder = nextAt !== null && held.includes(castle) ? castle.owner : null;
    await tx.query(
      `update season_landmarks set power_holder_id = $2, power_until = $3, power = null, market_income = 0
       where region_id = $1`,
      [castle.region_id, holder, holder && nextAt !== null ? iso(nextAt) : null],
    );
    await payMarketIncome(tx, castle.power_holder_id, castle.market_income, at);
  }
  return [...new Set(held.map((r) => r.owner as string))].flatMap((kingdomId) => {
    const mine = held.filter((r) => r.owner === kingdomId);
    const points = landmarkPoints(
      mine.map((r) => r.kind),
      nextAt === null,
    );
    return points > 0 ? [{ kingdomId, points, regionId: mine[0]?.region_id ?? '' }] : [];
  });
}

/** The power this kingdom has working now, if any. */
export async function activeCastlePower(
  q: Queryable,
  kingdomId: string,
  now: UtcMillis,
): Promise<CastlePower | null> {
  const [row] = await q.query<{ power: CastlePower | null }>(
    'select power from season_landmarks where power_holder_id = $1 and power_until > $2',
    [kingdomId, iso(now)],
  );
  return row?.power ?? null;
}

/** Travel time factor of an attack (1 without the post power). */
export async function castleMarchFactor(q: Queryable, kingdomId: string, now: UtcMillis): Promise<number> {
  return (await activeCastlePower(q, kingdomId, now)) === 'post' ? 1 / LANDMARKS.postSpeed : 1;
}

/** Sets the market holder's cut aside. The buyer's price does not change. */
export async function collectMarketCut(
  tx: Queryable,
  buyerId: string,
  goldSpent: number,
  now: UtcMillis,
): Promise<void> {
  const [row] = await tx.query<{ region_id: string; market_income: number }>(
    `select l.region_id, l.market_income from season_landmarks l join kingdoms b on b.season_id = l.season_id
     where b.id = $1 and l.power = 'market' and l.power_holder_id <> $1 and l.power_until > $2 for update of l`,
    [buyerId, iso(now)],
  );
  const cut = row ? marketCut(goldSpent, row.market_income) : 0;
  if (row && cut > 0)
    await tx.query('update season_landmarks set market_income = market_income + $2 where region_id = $1', [
      row.region_id,
      cut,
    ]);
}

/** The castle's holder announces today's power. One choice per day, and it cannot be changed. */
export async function chooseCastlePower(
  db: Db,
  kingdomId: string,
  power: CastlePower,
  now: UtcMillis,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const [row] = await tx.query<{ region_id: string }>(
      `update season_landmarks set power = $2
       where power_holder_id = $1 and power_until > $3 and power is null returning region_id`,
      [kingdomId, power, iso(now)],
    );
    if (!row) throw new ApiError(409, 'landmark_power_unavailable');
    await landmarkNews(tx, row.region_id, kingdomId, [], `power:${row.region_id}:${now}`, now, {
      event: 'power',
      power,
    });
  });
}

/** What everyone sees of the landmarks (fog never hides them), plus the lighthouse holder's sightings. */
export async function landmarksView(
  db: Queryable,
  seasonId: string,
  kingdomId: string | null,
  now: UtcMillis,
): Promise<LandmarksView | null> {
  const rows = await db.query<{
    region_id: string;
    kind: LandmarkKind;
    name: string;
    owner: string | null;
    held_since: Date | null;
    power_holder_id: string | null;
    power_until: Date | null;
    power: CastlePower | null;
    starts_at: Date;
    ends_at: Date;
    config: unknown;
  }>(
    `select l.region_id, l.kind, r.name, r.owner_kingdom_id as owner, l.held_since, l.power_holder_id,
       l.power_until, l.power, s.starts_at, s.ends_at, s.config
     from season_landmarks l join regions r on r.id = l.region_id join seasons s on s.id = l.season_id
     where l.season_id = $1 order by l.kind, r.name`,
    [seasonId],
  );
  const [first] = rows;
  if (!first) return null;
  const speed = daySpeed(clockOf(seasonSettingsFrom(first.config)));
  const [startsAt, endsAt] = [first.starts_at.getTime(), first.ends_at.getTime()];
  const next = nextScoreReadAt('hold', speed, startsAt, now).at;
  const final = next >= endsAt || sameScoreDay(speed, startsAt, next, endsAt);
  const reading = {
    at: final ? endsAt : next,
    minHeldMs: (LANDMARKS.minHeldHours * 3_600_000) / speed,
    final,
  };
  const places = rows.map((r) => {
    const base = {
      regionId: r.region_id,
      kind: r.kind,
      name: r.name,
      ownerId: r.owner,
      heldSince: r.held_since?.getTime() ?? null,
    };
    if (r.kind === 'tower') return { ...base, opensAt: null };
    const opensAt = castleOpensAt({ startsAt, endsAt, eraPlan: eraPlanFrom(first.config) });
    const live = r.power_until !== null && r.power_until.getTime() > now;
    return {
      ...base,
      opensAt: now < opensAt ? opensAt : null,
      powerHolderId: live ? r.power_holder_id : null,
      powerUntil: live ? (r.power_until?.getTime() ?? null) : null,
      power: live ? r.power : null,
    };
  });
  if (!kingdomId || (await activeCastlePower(db, kingdomId, now)) !== 'lighthouse')
    return { reading, places };
  const attacks = await db.query<{ kingdom_id: string; target_region_id: string }>(
    `select kingdom_id, target_region_id from armies
     where season_id = $1 and status = 'marching' and kingdom_id <> $2 order by arrives_at, id`,
    [seasonId, kingdomId],
  );
  return {
    reading,
    places,
    sightings: attacks.map((a) => ({
      attackerKingdomId: a.kingdom_id,
      targetRegionId: a.target_region_id,
    })),
  };
}
