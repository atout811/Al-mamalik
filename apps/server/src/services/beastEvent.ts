/**
 * A monster's visit (the scorpion, then the rukh): one health for the whole season, a try for every kingdom every hour, and an end that pays
 * everybody who hurt her or takes lands from everybody, the less from whoever did his part. A season without a
 * `season_beasts` row never sees any of it. The fight is in turns and led by hand on the phone; here it is fought again
 * from the orders alone.
 */
import { randomBytes } from 'node:crypto';
import {
  BEAST,
  BEAST_FOES,
  BEAST_WORDS,
  banditsFor,
  banditsToV6,
  beastCoats,
  beastHealth,
  beastLandsLost,
  beastLossShare,
  beastReward,
  beastTries,
  nextBeastStrength,
  scorpion,
  LANDMARKS,
  type BeastEventView,
  type BeastFinishCommand,
  type BeastKind,
  type BeastOpening,
  type BeastStartCommand,
  type InboxBeastData,
  type LandmarkKind,
  type MapSitePlan,
  type Richness,
  type StockAmounts,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { addToReserve } from './armyRoster.ts';
import { assaultSeed } from './assaultHold.ts';
import { beastPrize } from './camps.ts';
import { payPrize } from './chests.ts';
import { addInbox } from './inbox.ts';
import { loseLands } from './march.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

export const BEAST_EVENT = 'beast_event';
const MOMENTS = ['omen', 'opens', 'ends'] as const;
type Moment = (typeof MOMENTS)[number];
const HOUR = 3_600_000;
const iso = (t: UtcMillis) => new Date(t).toISOString();

interface Outcome {
  readonly reward: StockAmounts | null;
  readonly lost: readonly string[];
}
interface BeastRow {
  id: string;
  season_id: string;
  kind: BeastKind;
  opens_at: Date;
  closes_at: Date;
  status: 'waiting' | 'omen' | 'here' | 'slain' | 'survived';
  players: number | null;
  strength: number | null;
  health: number | null;
  health_left: number | null;
  ended_at: Date | null;
  outcome: Record<string, Outcome>;
}

/** Puts her in a season and schedules her three moments. The same hour twice changes nothing. */
export async function placeBeast(
  tx: Queryable,
  seasonId: string,
  at: { opensAt: UtcMillis; kind: BeastKind; omenAt?: UtcMillis; closesAt?: UtcMillis },
): Promise<void> {
  const omenAt = at.omenAt ?? at.opensAt - BEAST.omenHours * HOUR;
  const closesAt = at.closesAt ?? at.opensAt + BEAST.hours * HOUR;
  const endsAt = closesAt + BEAST.graceMinutes * 60_000;
  const [season] = await tx.query<{ ends_at: Date | null; castle: boolean }>(
    `select ends_at, exists (select 1 from season_landmarks l where l.season_id = s.id and l.kind = 'castle') as castle
     from seasons s where id = $1`,
    [seasonId],
  );
  if (!season?.castle) throw new Error('a monster needs a season with a castle');
  if (season.ends_at && endsAt >= season.ends_at.getTime())
    throw new Error('the season ends before the monster is gone');
  const [placed] = await tx.query<{ id: string }>(
    `insert into season_beasts (season_id, omen_at, opens_at, closes_at, kind) values ($1, $2, $3, $4, $5)
     on conflict (season_id, opens_at) do nothing returning id`,
    [seasonId, iso(omenAt), iso(at.opensAt), iso(closesAt), at.kind],
  );
  if (!placed) return;
  const when: Record<Moment, UtcMillis> = { omen: omenAt, opens: at.opensAt, ends: endsAt };
  for (const moment of MOMENTS)
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
      [
        seasonId,
        BEAST_EVENT,
        JSON.stringify({ beastId: placed.id, moment }),
        iso(when[moment]),
        `${BEAST_EVENT}:${placed.id}:${moment}`,
      ],
    );
}

const fightersOf = async (q: Queryable, beastId: string) =>
  (
    await q.query<{ kingdom_id: string; damage: number }>(
      `select kingdom_id, sum(damage)::int as damage from beast_fights where beast_id = $1 and finished_at is not null
       group by kingdom_id order by 2 desc, 1`,
      [beastId],
    )
  ).map((r) => ({ kingdomId: r.kingdom_id, damage: r.damage }));

const triesOf = async (q: Queryable, row: BeastRow, kingdomId: string, now: UtcMillis) => {
  const spent = await q.query<{ at: Date }>(
    'select started_at as at from beast_fights where beast_id = $1 and kingdom_id = $2',
    [row.id, kingdomId],
  );
  return beastTries(
    row.opens_at.getTime(),
    spent.map((r) => new Date(r.at).getTime()),
    now,
  );
};

/** The latest event that has begun. Before the storm nothing at all is sent. */
export async function readBeast(
  q: Queryable,
  seasonId: string,
  kingdomId: string | null,
  now: UtcMillis,
): Promise<BeastEventView | undefined> {
  const [row] = await q.query<BeastRow>(
    `select * from season_beasts where season_id = $1 and status <> 'waiting' order by opens_at desc limit 1`,
    [seasonId],
  );
  if (!row) return undefined;
  if (row.status === 'omen' || row.status === 'waiting') return { stage: 'omen', id: row.id };
  if (row.ended_at && now >= row.ended_at.getTime() + BEAST.afterHours * HOUR) return undefined;
  const mine = kingdomId ? row.outcome[kingdomId] : undefined;
  return {
    stage: row.status,
    id: row.id,
    kind: row.kind,
    closesAt: row.closes_at.getTime(),
    players: row.players ?? 0,
    health: row.health ?? 0,
    left: row.health_left ?? 0,
    fighters: await fightersOf(q, row.id),
    ...(kingdomId ? await triesOf(q, row, kingdomId, now) : { tries: 0, nextAt: null }),
    coats: beastCoats(seasonId, row.kind),
    ...(mine ? { mine } : {}),
  };
}

/** Holds her row, so tries and blows are counted one after another. */
const lockHere = async (tx: Queryable, seasonId: string): Promise<BeastRow> => {
  const [row] = await tx.query<BeastRow>(
    `select * from season_beasts where season_id = $1 and status = 'here' for update`,
    [seasonId],
  );
  if (!row) throw new ApiError(409, 'beast_gone');
  return row;
};

export async function startBeastFight(
  db: Db,
  kingdomId: string,
  cmd: BeastStartCommand,
  at: UtcMillis,
): Promise<BeastOpening> {
  return db.transaction(async (tx) => {
    const row = await lockHere(tx, await lockCommandSeason(tx, kingdomId, at));
    if (at >= row.closes_at.getTime()) throw new ApiError(409, 'beast_gone');
    if ((await triesOf(tx, row, kingdomId, at)).tries < 1) throw new ApiError(409, 'beast_wait');
    // A new secret for every try: her blows cannot be learnt by heart.
    const seed = randomBytes(16).toString('hex');
    const health = row.health_left ?? 0;
    const [fight] = await tx.query<{ id: string }>(
      `insert into beast_fights (beast_id, kingdom_id, seed, units, health, started_at)
       values ($1, $2, $3, $4::jsonb, $5, $6) returning id`,
      [row.id, kingdomId, seed, JSON.stringify(cmd.army), health, iso(at)],
    );
    if (!fight) throw new Error('beast fight was not written');
    return { fightId: fight.id, seed: assaultSeed(seed), health };
  });
}

export async function finishBeastFight(
  db: Db,
  kingdomId: string,
  cmd: BeastFinishCommand,
  at: UtcMillis,
): Promise<{ damage: number; left: number; slain: boolean }> {
  const [fight] = await db.query<{
    beast_id: string;
    season_id: string;
    kind: BeastKind;
    seed: string;
    units: unknown;
    health: number;
  }>(
    `select f.beast_id, b.season_id, b.kind, f.seed, f.units, f.health
     from beast_fights f join season_beasts b on b.id = f.beast_id where f.id = $1 and f.kingdom_id = $2`,
    [cmd.fightId, kingdomId],
  );
  if (!fight) throw new ApiError(404, 'not_found');
  // Fought before anything is locked: it takes some time, and the others may be sending theirs.
  if (!scorpion.isArmy(fight.units)) throw new ApiError(409, 'beast_gone');
  const foe = BEAST_FOES[fight.kind];
  const setup = scorpion.setupOf(fight.units, beastCoats(fight.season_id, fight.kind), fight.health, foe);
  const { damage: dealt } = scorpion.resultOf(
    scorpion.replay(setup, assaultSeed(fight.seed), cmd.orders, foe),
    setup,
  );
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const [row] = await tx.query<BeastRow>('select * from season_beasts where id = $1 for update', [
      fight.beast_id,
    ]);
    const [done] = await tx.query<{ damage: number | null }>(
      'select damage from beast_fights where id = $1',
      [cmd.fightId],
    );
    if (!row || !done) throw new ApiError(404, 'not_found');
    const had = row.health_left ?? 0;
    // Sent twice (a weak connection): the same answer, counted once.
    if (done.damage !== null) return { damage: done.damage, left: had, slain: row.status === 'slain' };
    if (row.status !== 'here') throw new ApiError(409, 'beast_gone');
    const damage = Math.min(had, dealt);
    const left = had - damage;
    await tx.query(
      'update beast_fights set finished_at = $2, damage = $3, orders = $4::jsonb where id = $1',
      [cmd.fightId, iso(at), damage, JSON.stringify(cmd.orders)],
    );
    await tx.query('update season_beasts set health_left = $2 where id = $1', [row.id, left]);
    if (left === 0) await settle(tx, seasonId, row, at, true);
    return { damage, left, slain: left === 0 };
  });
}

interface KingdomRow {
  id: string;
  player_id: string;
  capital_region_id: string | null;
  shield_until: Date | null;
}
const kingdomsOf = (tx: Queryable, seasonId: string) =>
  tx.query<KingdomRow>(
    'select id, player_id, capital_region_id, shield_until from kingdoms where season_id = $1 order by id for update',
    [seasonId],
  );

/** Tells everybody, in the inbox and on the phone. */
async function announce(
  tx: Queryable,
  k: KingdomRow,
  ref: string,
  data: InboxBeastData,
  push: { title: string; body: string; expiresAt?: UtcMillis },
  at: UtcMillis,
) {
  await addInbox(tx, k.id, 'beast', ref, data, at);
  await enqueuePush(tx, k.player_id, { kind: 'era', url: '/', ...push });
}

/** The end, once. The caller holds her row. */
async function settle(
  tx: Queryable,
  seasonId: string,
  { id: beastId, kind }: Pick<BeastRow, 'id' | 'kind'>,
  at: UtcMillis,
  slain: boolean,
) {
  const words = BEAST_WORDS[kind];
  const kingdoms = await kingdomsOf(tx, seasonId);
  const outcome: Record<string, Outcome> = {};
  if (slain) {
    const fighters = (await fightersOf(tx, beastId)).filter((f) => f.damage > 0);
    const total = fighters.reduce((n, f) => n + f.damage, 0);
    const average = await beastPrize(tx, seasonId, at);
    for (const k of kingdoms) {
      const damage = fighters.find((f) => f.kingdomId === k.id)?.damage ?? 0;
      const reward = beastReward(damage, total, fighters.length, average);
      if (reward) await payPrize(tx, k.id, reward, `beast:${beastId}`, at, { chest: true });
      outcome[k.id] = { reward, lost: [] };
    }
  } else {
    const roads = (
      await tx.query<{ a: string; b: string }>(
        'select region_a as a, region_b as b from region_adjacency where season_id = $1',
        [seasonId],
      )
    ).map((r) => [r.a, r.b] as const);
    const [her] = await tx.query<BeastRow>('select * from season_beasts where id = $1', [beastId]);
    const fighters = await fightersOf(tx, beastId);
    const share = (k: KingdomRow) =>
      beastLossShare(
        fighters.find((f) => f.kingdomId === k.id)?.damage ?? 0,
        her?.health ?? 1,
        her?.players ?? 1,
      );
    // What everybody loses is settled before anything moves, so no kingdom's loss depends on another's.
    const plans: { k: KingdomRow; lost: string[] }[] = [];
    for (const k of kingdoms) {
      // Under an absence shield nothing is taken, whenever it was raised (owner decision, 2026-12-25).
      if (k.shield_until && k.shield_until.getTime() > at) {
        plans.push({ k, lost: [] });
        continue;
      }
      const taken = await tx.query<{ id: string }>(
        `select id from regions r where owner_kingdom_id = $1 and core_of_kingdom_id is distinct from $1
           and not exists (select 1 from kingdoms c where c.capital_region_id = r.id) order by id`,
        [k.id],
      );
      plans.push({
        k,
        lost: k.capital_region_id
          ? beastLandsLost(
              k.capital_region_id,
              taken.map((r) => r.id),
              roads,
              share(k),
            )
          : [],
      });
    }
    for (const { k, lost } of plans) {
      const names = await loseLands(tx, seasonId, k.id, k.capital_region_id, lost, at);
      for (const id of lost) await addToReserve(tx, id, await squatters(tx, id), at);
      outcome[k.id] = { reward: null, lost: names };
    }
  }
  await tx.query(
    `update season_beasts set status = $2, ended_at = $3, outcome = $4::jsonb where id = $1 and status = 'here'`,
    [beastId, slain ? 'slain' : 'survived', iso(at), JSON.stringify(outcome)],
  );
  for (const k of kingdoms) {
    const mine = outcome[k.id] ?? { reward: null, lost: [] };
    await announce(
      tx,
      k,
      `${beastId}:end`,
      slain
        ? { event: 'slain', beast: kind, reward: mine.reward }
        : { event: 'survived', beast: kind, lost: mine.lost },
      slain
        ? {
            title: words.slain,
            body: mine.reward ? 'نصيبك من الغنيمة وصل' : words.others,
          }
        : {
            title: words.survived,
            body: mine.lost.length ? `خسرت ${mine.lost.join('، ')}` : 'أقاليمك سليمة المرة دي',
          },
      at,
    );
  }
}

/** Bandits move into land nobody holds any more, as many as the map gives such land at the start. */
async function squatters(tx: Queryable, regionId: string): Promise<Record<string, number>> {
  const [r] = await tx.query<{ richness: Richness; landmark: LandmarkKind | null }>(
    `select r.richness, l.kind as landmark from regions r left join season_landmarks l on l.region_id = r.id
     where r.id = $1`,
    [regionId],
  );
  const sites = await tx.query<MapSitePlan>('select kind, stars from region_sites where region_id = $1', [
    regionId,
  ]);
  if (!r) return {};
  return banditsToV6(banditsFor(r.richness, sites), r.landmark ? LANDMARKS.guards[r.landmark] : undefined);
}

/** Worker handler of her three moments. */
export async function completeBeastEvent(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const moment = MOMENTS.find((m) => m === payload.moment);
  if (typeof payload.beastId !== 'string' || !moment) throw new Error(`${BEAST_EVENT}: bad payload`);
  const [row] = await tx.query<BeastRow>('select * from season_beasts where id = $1 for update', [
    payload.beastId,
  ]);
  if (!row) return;
  if (moment === 'ends') {
    if (row.status === 'here') await settle(tx, row.season_id, row, firesAt, false);
    return;
  }
  if (moment === 'omen') {
    if (row.status !== 'waiting') return;
    await tx.query(`update season_beasts set status = 'omen' where id = $1`, [row.id]);
    for (const k of await kingdomsOf(tx, row.season_id))
      await announce(
        tx,
        k,
        `${row.id}:omen`,
        { event: 'omen' },
        {
          title: 'دوامة رمل عند القلعة',
          body: 'الظاهر إن في حاجة هتحصل هناك',
          expiresAt: row.opens_at.getTime(),
        },
        firesAt,
      );
    return;
  }
  if (row.status !== 'omen' && row.status !== 'waiting') return;
  const players = await activePlayers(tx, row.season_id, firesAt);
  const strength = await learntStrength(tx, row);
  const health = beastHealth(row.kind, players, strength);
  await tx.query(
    `update season_beasts set status = 'here', players = $2, strength = $3, health = $4, health_left = $4
     where id = $1`,
    [row.id, players, strength, health],
  );
  const closesAt = row.closes_at.getTime();
  const words = BEAST_WORDS[row.kind];
  for (const k of await kingdomsOf(tx, row.season_id))
    await announce(
      tx,
      k,
      `${row.id}:opens`,
      { event: 'here', beast: row.kind, closesAt, health },
      { title: words.here, body: words.call, expiresAt: closesAt },
      firesAt,
    );
}

/** Players who had the game open in the last day. The rest do not make her any stronger. */
async function activePlayers(tx: Queryable, seasonId: string, at: UtcMillis): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from kingdoms k join players p on p.id = k.player_id
     where k.season_id = $1 and greatest(p.app_seen_at, p.app_active_until) >= $2`,
    [seasonId, iso(at - BEAST.activeHours * HOUR)],
  );
  return Math.max(BEAST.minPlayers, row?.n ?? 0);
}

/** From the last event this room finished, in this season or an earlier one of the same fight (not the trials of 2026). */
async function learntStrength(tx: Queryable, row: BeastRow): Promise<number> {
  const [last] = await tx.query<BeastRow>(
    `select b.* from season_beasts b join seasons s on s.id = b.season_id
     where s.room_id = (select room_id from seasons where id = $1) and b.id <> $2 and b.ended_at is not null
       and s.config->>'beasts' = 'true'
     order by b.ended_at desc limit 1`,
    [row.season_id, row.id],
  );
  if (!last?.ended_at || !last.health) return nextBeastStrength(null);
  return nextBeastStrength({
    strength: last.strength ?? 1,
    health: last.health,
    left: last.health_left ?? 0,
    opensAt: last.opens_at.getTime(),
    closesAt: last.closes_at.getTime(),
    // The few minutes after the end are not a sign of weakness.
    endedAt: Math.min(last.ended_at.getTime(), last.closes_at.getTime()),
  });
}
