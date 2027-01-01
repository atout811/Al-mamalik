/** The scorpion event through the real API and event handlers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  BEAST,
  beastCoats,
  beastLossShare,
  rukh,
  scorpion,
  type BeastEventView,
  type BeastKind,
  type InboxItemView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { placeBeast } from './services/beastEvent.ts';
import { processDueEvents } from './services/events.ts';
import { setPresence } from './services/push.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 10);
/** Placed a day in, so the storm rises 21 hours after the start. */
const OPENS = 24;
/** Two who count, before anything was learnt. */
const FULL = 2 * BEAST.healthPerPlayer.scorpion;
const person = (i: number) => `${String(i + 1).padStart(8, '0')}-0000-4000-8000-000000000000`;
const people = [0, 1, 2].map(person);
const as = (who: number) => ({ authorization: `Bearer user:${person(who)}` });
const ARMY = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
] as const;
type Shown = Exclude<BeastEventView, { stage: 'omen' }>;

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let seasonId = '';
const getMap = async (who = 0) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const beast = async (who = 0) => (await getMap(who)).beast as Shown;
const cards = async (who: number) =>
  (
    (await app.inject({ method: 'GET', url: `/rooms/${roomId}/inbox`, headers: as(who) })).json().inbox
      .items as InboxItemView[]
  ).flatMap((i) => (i.kind === 'beast' ? [i.data] : []));
const post = async (who: number, path: string, payload: object) =>
  (
    await app.inject({ method: 'POST', url: `/rooms/${roomId}/beast/${path}`, headers: as(who), payload })
  ).json();
const start = (who: number, army: unknown = ARMY) => post(who, 'start', { army });
/** What the phone does: fights, then sends its orders. */
function lead(fight: { seed: number; health: number }, hand: 'good' | 'average' = 'average') {
  const setup = scorpion.setupOf(ARMY, beastCoats(seasonId, 'scorpion'), fight.health);
  const { hunt, orders } = scorpion.lead(
    setup,
    fight.seed,
    scorpion.HANDS[hand],
    scorpion.reads,
    scorpion.seeded(7),
  );
  return { damage: scorpion.resultOf(hunt, setup).damage, orders };
}
const fight = async (who: number, hand: 'good' | 'average' = 'average') => {
  const begun = await start(who);
  const { damage, orders } = lead(begun, hand);
  const end = await post(who, 'finish', { fightId: begun.fightId, orders });
  return { begun, damage, orders, end };
};
const wood = async (who: number) => {
  const [k] = await db.query<{ wood: number }>(
    `select greatest(wood_amount, least(wood_cap, wood_amount + wood_rate_per_hour * h))::float as wood
     from (select *, extract(epoch from $2::timestamptz - resources_updated_at) / 3600 as h
           from kingdoms where id = $1) k`,
    [(await getMap(who)).myKingdomId, new Date(clock).toISOString()],
  );
  return k?.wood ?? 0;
};
const go = async (hours: number) => {
  clock = T0 + hours * HOUR;
  await processDueEvents(db, clock, { seasonId });
  const broken = await db.query('select type, last_error from scheduled_events where last_error is not null');
  expect(broken).toEqual([]);
};
const seen = (who: number, hours: number) =>
  setPresence(db, people[who] as string, true, new Date(T0 + hours * HOUR));

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    now: () => clock,
    mapSeed: () => 'beast',
    landmarks: true,
    eras: true,
  });
  for (const [i, who] of people.entries()) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(i), payload: { displayName: `لاعب${i}` } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(0), payload: { name: 'شلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const i of [1, 2])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(i),
      payload: { code: room.inviteCode },
    });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(0), payload: {} });
  seasonId = (await getMap()).season.id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const place = (hours = OPENS, kind: BeastKind = 'scorpion') =>
  placeBeast(db, seasonId, { opensAt: T0 + hours * HOUR, kind });

describe('a season she visits by herself', () => {
  it('has her on two evenings, and only with the flag', async () => {
    const on = buildApp({
      db,
      verifyToken: async (token) => ({ id: token.slice(5) }),
      now: () => clock,
      mapSeed: () => 'beast',
      landmarks: true,
      eras: true,
      beasts: true,
    });
    expect(await db.query('select 1 from season_beasts')).toEqual([]);
    const ask = async (who: number, url: string, payload: object) =>
      (await on.inject({ method: 'POST', url, headers: as(who), payload })).json();
    for (const i of [3, 4, 5]) {
      await db.addAuthUser(person(i));
      await on.inject({ method: 'PUT', url: '/me', headers: as(i), payload: { displayName: `ضيف${i}` } });
    }
    const { room } = await ask(3, '/rooms', { name: 'شلة تانية' });
    for (const i of [4, 5]) await ask(i, '/rooms/join', { code: room.inviteCode });
    await ask(3, `/rooms/${room.id}/start`, {});
    const placed = await db.query<{ opens_at: Date; kind: string }>(
      'select opens_at, kind from season_beasts order by 1',
    );
    expect(placed.map((r) => r.kind)).toEqual(['scorpion', 'rukh']);
    // The season starts on the first of December at noon in Cairo.
    expect(placed.map((r) => r.opens_at.toISOString())).toEqual([
      '2026-12-03T18:00:00.000Z',
      '2026-12-05T18:00:00.000Z',
    ]);
    await on.close();
  });
});

describe('scorpion event', () => {
  it('is a secret, then a storm that says nothing, then here with health for the active players', async () => {
    expect(await beast()).toBeUndefined();
    await place();
    await place();
    await go(20.9);
    expect(await beast()).toBeUndefined();
    await go(21);
    const storm = await beast();
    expect(storm).toEqual({ stage: 'omen', id: storm.id });
    expect(await cards(0)).toEqual([{ event: 'omen' }]);
    expect((await start(0)).error).toBe('beast_gone');
    // Two opened the game in the last day; the third was last here just before it.
    await seen(0, 5);
    await seen(1, 23);
    await seen(2, -0.1);
    await go(OPENS);
    expect(await beast()).toMatchObject({
      stage: 'here',
      players: 2,
      health: 2 * BEAST.healthPerPlayer.scorpion,
      left: 2 * BEAST.healthPerPlayer.scorpion,
      tries: 1,
      nextAt: T0 + (OPENS + 1) * HOUR,
      coats: beastCoats(seasonId, 'scorpion'),
      closesAt: T0 + (OPENS + 24) * HOUR,
    });
    // Whoever comes back later does not change it.
    await seen(2, OPENS + 1);
    await go(OPENS + 1);
    expect((await beast()).health).toBe(2 * BEAST.healthPerPlayer.scorpion);
    expect(await db.query(`select 1 from push_outbox where title = 'أم العقارب ظهرت!'`)).toHaveLength(3);
  });

  it('counts the damage itself, once, from one shared health', async () => {
    await place();
    await go(OPENS);
    const a = await fight(0);
    expect(a.damage).toBeGreaterThan(300);
    expect(a.end).toEqual({ damage: a.damage, left: FULL - a.damage, slain: false });
    const again = await post(0, 'finish', { fightId: a.begun.fightId, orders: [] });
    expect(again).toMatchObject({ damage: a.damage, left: FULL - a.damage });
    // Another player cannot finish it, and an invented fight is not one.
    expect((await post(1, 'finish', { fightId: a.begun.fightId, orders: [] })).error).toBe('not_found');
    const b = await fight(1);
    expect(b.begun.health).toBe(FULL - a.damage);
    expect(b.begun.seed).not.toBe(a.begun.seed);
    const now = await beast(2);
    expect(now.left).toBe(FULL - a.damage - b.damage);
    expect(now.fighters.map((f) => f.damage).sort()).toEqual([a.damage, b.damage].sort());
  });

  it('gives a try every hour, spent when it starts, and keeps four', async () => {
    await place();
    await go(OPENS);
    await start(0);
    expect((await start(0)).error).toBe('beast_wait');
    expect(await beast()).toMatchObject({ tries: 0, nextAt: T0 + (OPENS + 1) * HOUR });
    expect((await beast(1)).tries).toBe(1);
    clock = T0 + (OPENS + 0.5) * HOUR;
    expect((await start(0)).error).toBe('beast_wait');
    clock = T0 + (OPENS + 1) * HOUR;
    expect((await start(0)).fightId).toBeTruthy();
    expect((await start(0, [{ squad: 'watar', men: 90 }])).error).toBe('bad_request');
    clock = T0 + (OPENS + 12) * HOUR;
    expect(await beast(1)).toMatchObject({ tries: 4, nextAt: null });
    for (let i = 0; i < 4; i++) expect((await start(1)).fightId).toBeTruthy();
    expect((await start(1)).error).toBe('beast_wait');
  });

  it('two at once: neither the health nor a try is counted twice', async () => {
    await place();
    await go(OPENS);
    const tries = await Promise.all([start(0), start(0)]);
    expect(tries.filter((t) => t.fightId)).toHaveLength(1);
    const other = await start(1);
    const [x, y] = [lead(tries.find((t) => t.fightId)), lead(other)];
    const mine = tries.find((t) => t.fightId).fightId;
    await Promise.all([
      post(0, 'finish', { fightId: mine, orders: x.orders }),
      post(0, 'finish', { fightId: mine, orders: x.orders }),
      post(1, 'finish', { fightId: other.fightId, orders: y.orders }),
    ]);
    expect((await beast()).left).toBe(FULL - x.damage - y.damage);
  });

  it('falls once: paid by damage, nothing to who stayed away, no land lost', async () => {
    await place();
    await go(OPENS);
    await fight(0);
    await db.query('update season_beasts set health_left = 300');
    const [w0, w1, w2] = [await wood(0), await wood(1), await wood(2)];
    const last = await fight(1, 'good');
    expect(last.end).toEqual({ damage: 300, left: 0, slain: true });
    const { stage, mine, fighters } = await beast();
    expect(stage).toBe('slain');
    expect(fighters).toHaveLength(2);
    expect((await wood(0)) - w0).toBeCloseTo(mine?.reward?.wood ?? 0, 0);
    const other = (await beast(1)).mine?.reward?.wood ?? 0;
    expect((await wood(1)) - w1).toBeCloseTo(other, 0);
    // Whoever hurt her more gets more.
    expect((mine?.reward?.wood ?? 0) > other).toBe(fighters[0]?.kingdomId === (await getMap()).myKingdomId);
    expect((await wood(2)) - w2).toBeCloseTo(0, 0);
    expect((await beast(2)).mine).toEqual({ reward: null, lost: [] });
    expect((await start(2)).error).toBe('beast_gone');
    expect((await cards(1)).filter((c) => c.event === 'slain')).toHaveLength(1);
    // The planned end passes without a second one.
    await go(OPENS + 23.9);
    expect((await beast()).stage).toBe('slain');
    await go(OPENS + 24.2);
    expect((await db.query<{ status: string }>('select status from season_beasts'))[0]?.status).toBe('slain');
    await go(OPENS + 25);
    expect(await beast()).toBeUndefined();
  });

  it('with resources from playing, all of the prize waits in a chest', async () => {
    await db.query(`update seasons set config = config || '{"activeEconomy": true}'`);
    await place();
    await go(OPENS);
    await db.query('update season_beasts set health_left = 300');
    const w0 = await wood(0);
    expect((await fight(0, 'good')).end.slain).toBe(true);
    const reward = (await beast()).mine?.reward;
    const chests = await db.query<{ source: string; holds: { wood?: number } }>(
      'select source, holds from chests',
    );
    expect(chests.map((c) => c.source)).toEqual([`beast:${(await beast()).id}`]);
    expect(chests[0]?.holds.wood).toBe(reward?.wood);
    // Alone he is the average: five of the camps' prizes, in equal parts.
    expect(reward?.wood).toBeGreaterThanOrEqual(500);
    expect(reward?.wood).toBeLessThanOrEqual(900);
    expect(reward?.gold).toBe(reward?.wood);
    expect((await wood(0)) - w0).toBeCloseTo(0, 0);
  });

  it('survives: everybody loses what he took, the less from whoever hurt her, and nobody dies', async () => {
    await place();
    const before = await getMap();
    const me = before.myKingdomId as string;
    const capital = before.kingdoms.find((k) => k.id === me)?.capitalRegionId;
    const free = before.regions
      .filter((r) => !before.kingdoms.some((k) => k.capitalRegionId === r.id))
      .map((r) => r.id);
    const neutral = (
      await db.query<{ id: string }>(
        `select r.id from regions r left join season_landmarks l on l.region_id = r.id
         where r.season_id = $1 and owner_kingdom_id is null and r.id = any($2::uuid[]) and l.region_id is null
         order by r.id limit 4`,
        [seasonId, free],
      )
    ).map((r) => r.id);
    const [castle] = await db.query<{ region_id: string }>(
      `select region_id from season_landmarks where kind = 'castle'`,
    );
    const taken = [...neutral, castle?.region_id as string];
    await go(OPENS);
    await db.query('delete from garrisons where region_id = any($1::uuid[])', [taken]);
    await db.query('update regions set owner_kingdom_id = $2 where id = any($1::uuid[])', [taken, me]);
    for (const id of taken)
      await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 30)`, [id]);
    const men = async () =>
      (
        await db.query<{ n: number }>(
          `select coalesce(sum(g.count), 0)::int as n from garrisons g join regions r on r.id = g.region_id
           where r.owner_kingdom_id = $1`,
          [me],
        )
      )[0]?.n;
    const had = await men();
    const { damage } = await fight(0);
    // Counted for two players: my part of her is half. Without a fight it would be two lands of five.
    const loses = Math.floor(5 * beastLossShare(damage, FULL, 2));
    expect(loses).toBe(1);
    // A fight begun before the end still counts in the minutes after it.
    clock = T0 + (OPENS + 24) * HOUR - 30_000;
    const late = await start(1);
    clock = T0 + (OPENS + 24) * HOUR + 60_000;
    await processDueEvents(db, clock, { seasonId });
    expect((await start(2)).error).toBe('beast_gone');
    expect(
      (await post(1, 'finish', { fightId: late.fightId, orders: lead(late).orders })).damage,
    ).toBeGreaterThan(0);
    await go(OPENS + 24.2);
    const after = await beast();
    expect(after.stage).toBe('survived');
    expect(after.mine?.reward).toBeNull();
    expect(after.mine?.lost).toHaveLength(loses);
    const owned = await db.query<{ id: string; core: string | null }>(
      'select id, core_of_kingdom_id as core from regions where owner_kingdom_id = $1',
      [me],
    );
    expect(owned.filter((r) => r.core === me)).toHaveLength(3);
    expect(owned.filter((r) => r.core !== me)).toHaveLength(5 - loses);
    expect(owned.some((r) => r.id === capital)).toBe(true);
    expect(await men()).toBe(had);
    const gone = taken.filter((id) => !owned.some((r) => r.id === id));
    for (const id of gone) {
      const [g] = await db.query<{ n: number }>(
        'select coalesce(sum(count), 0)::int as n from garrisons where region_id = $1',
        [id],
      );
      expect(g?.n).toBeGreaterThanOrEqual(35);
      // I still know that it is nobody's now.
      const shown = (await getMap()).regions.find((r) => r.id === id);
      expect(shown?.fog).not.toBe('unseen');
      expect(shown?.ownerId).toBeNull();
    }
    // Whoever took nothing keeps his three.
    expect((await beast(1)).mine).toEqual({ reward: null, lost: [] });
    expect(await cards(0)).toContainEqual({ event: 'survived', beast: 'scorpion', lost: after.mine?.lost });
  });

  it('takes nothing from a kingdom under an absence shield, however late it was raised', async () => {
    await place();
    const shield = async (who: number) =>
      (
        await app.inject({
          method: 'POST',
          url: `/rooms/${roomId}/shield`,
          headers: as(who),
          payload: { action: 'activate' },
        })
      ).statusCode;
    const free = (
      await db.query<{ id: string }>(
        `select r.id from regions r left join season_landmarks l on l.region_id = r.id
         where r.season_id = $1 and owner_kingdom_id is null and core_of_kingdom_id is null and l.region_id is null
         order by r.id limit 6`,
        [seasonId],
      )
    ).map((r) => r.id);
    expect(free).toHaveLength(6);
    const ids = await Promise.all([0, 1, 2].map(async (who) => (await getMap(who)).myKingdomId as string));
    await db.query('delete from garrisons where region_id = any($1::uuid[])', [free]);
    for (const [i, id] of free.entries()) {
      await db.query('update regions set owner_kingdom_id = $2 where id = $1', [id, ids[i % 3]]);
      await db.query(`insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 30)`, [id]);
    }
    // One shield is over before the end, one goes up in the last minute, one kingdom has none.
    await go(OPENS - 1);
    expect(await shield(1)).toBe(200);
    await go(OPENS);
    clock = T0 + (OPENS + 24) * HOUR - 60_000;
    await processDueEvents(db, clock, { seasonId });
    expect(await shield(0)).toBe(200);
    await go(OPENS + 24.2);
    expect((await beast()).stage).toBe('survived');
    const lost = await Promise.all([0, 1, 2].map(async (who) => (await beast(who)).mine?.lost.length));
    expect(lost).toEqual([0, 1, 1]);
    const held = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id = any($2::uuid[])',
      [ids[0], free],
    );
    expect(held).toHaveLength(2);
    expect(await cards(0)).toContainEqual({ event: 'survived', beast: 'scorpion', lost: [] });
  });

  it('learns from the room: a quick defeat makes the next one stronger, a poor one weaker', async () => {
    await db.query(`update seasons set config = config || '{"beasts": true}'`);
    await place();
    await go(OPENS);
    await db.query('update season_beasts set health_left = 200');
    clock = T0 + (OPENS + 20) * HOUR;
    expect((await fight(0, 'good')).end.slain).toBe(true);
    await place(72);
    await go(72);
    expect((await beast()).health).toBe(2_800);
    await db.query(`update season_beasts set health_left = 2100 where status = 'here'`);
    await go(96.2);
    expect((await beast()).stage).toBe('survived');
    await place(120);
    await go(120);
    // Only a quarter was taken off; one step goes down to 0.6 at most.
    expect((await beast()).health).toBe(1_700);
  });

  it('brings the rukh as the second one, with its own health, rules and words', async () => {
    await place(OPENS, 'rukh');
    await go(21);
    // The storm does not say who comes.
    expect(await beast()).toEqual({ stage: 'omen', id: (await beast()).id });
    await go(OPENS);
    const full = 2 * BEAST.healthPerPlayer.rukh;
    const coats = beastCoats(seasonId, 'rukh');
    expect(await beast()).toMatchObject({ kind: 'rukh', health: full, coats });
    const begun = await start(0);
    const setup = scorpion.setupOf(ARMY, coats, begun.health, rukh.FOE);
    const { average } = scorpion.HANDS;
    const { hunt, orders } = rukh.lead(setup, begun.seed, average, rukh.reader(), scorpion.seeded(7));
    const { damage } = scorpion.resultOf(hunt, setup);
    expect(damage).toBeGreaterThan(300);
    const end = await post(0, 'finish', { fightId: begun.fightId, orders });
    expect(end).toEqual({ damage, left: full - damage, slain: false });
    await go(OPENS + 24.2);
    expect((await beast()).stage).toBe('survived');
    expect(await cards(0)).toContainEqual({ event: 'survived', beast: 'rukh', lost: [] });
    const told = await db.query<{ title: string }>('select distinct title from push_outbox');
    const titles = told.map((t) => t.title);
    expect(titles).toEqual(expect.arrayContaining(['الرخ ظهر!', 'الرخ كسب']));
    expect(titles.join()).not.toContain('العقارب');
  });

  it('is refused where it could not end', async () => {
    await expect(place(24 * 7 - 5)).rejects.toThrow('season ends');
  });
});
