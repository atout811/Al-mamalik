/** The scorpion event through the real API and event handlers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  BEAST,
  BeastFight,
  type BeastEventView,
  type BeastOrderRecord,
  type InboxItemView,
  type SeasonMapView,
  type V6xType,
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
const people = [1, 2, 3].map((n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`);
const as = (who: number) => ({ authorization: `Bearer user:${people[who]}` });
const UNITS: V6xType[] = ['shieldbearer', 'halberdier', 'cavalry', 'archer'];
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
const start = (who: number, units = UNITS) => post(who, 'start', { units });
/** What the phone does: fights live, then sends its orders. */
function lead(fight: { fightId: string; seed: string; health: number }) {
  const live = new BeastFight({ units: UNITS, seed: fight.seed, health: fight.health });
  while (!live.done) {
    if (live.tick === 0) UNITS.forEach((_, i) => live.order(i, { kind: 'attack', side: 'front' }));
    if (live.tick % 100 === 50) live.order(2, { kind: 'skill', at: { x: 200, y: 130 } });
    live.step();
  }
  return { damage: live.log.beast.damage, orders: live.orders as readonly BeastOrderRecord[] };
}
const fight = async (who: number) => {
  const begun = await start(who);
  const { damage, orders } = lead(begun);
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
const place = (hours = OPENS) => placeBeast(db, seasonId, { opensAt: T0 + hours * HOUR });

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
      health: 2 * BEAST.event.healthPerPlayer,
      left: 2 * BEAST.event.healthPerPlayer,
      nextAt: null,
      closesAt: T0 + (OPENS + 24) * HOUR,
    });
    // Whoever comes back later does not change it.
    await seen(2, OPENS + 1);
    await go(OPENS + 1);
    expect((await beast()).health).toBe(2 * BEAST.event.healthPerPlayer);
    expect(await db.query(`select 1 from push_outbox where title = 'أم العقارب ظهرت!'`)).toHaveLength(3);
  });

  it('counts the damage itself, once, from one shared health', async () => {
    await place();
    await go(OPENS);
    const a = await fight(0);
    expect(a.damage).toBeGreaterThan(1000);
    expect(a.end).toEqual({ damage: a.damage, left: 100_000 - a.damage, slain: false });
    const again = await post(0, 'finish', { fightId: a.begun.fightId, orders: [] });
    expect(again).toMatchObject({ damage: a.damage, left: 100_000 - a.damage });
    // Another player cannot finish it, and an invented fight is not one.
    expect((await post(1, 'finish', { fightId: a.begun.fightId, orders: [] })).error).toBe('not_found');
    const b = await fight(1);
    expect(b.begun.health).toBe(100_000 - a.damage);
    expect(b.begun.seed).not.toBe(a.begun.seed);
    const now = await beast(2);
    expect(now.left).toBe(100_000 - a.damage - b.damage);
    expect(now.fighters.map((f) => f.damage).sort()).toEqual([a.damage, b.damage].sort());
  });

  it('gives a try every hour, spent when it starts', async () => {
    await place();
    await go(OPENS);
    await start(0);
    expect((await start(0)).error).toBe('beast_wait');
    expect((await beast()).nextAt).toBe(T0 + (OPENS + 1) * HOUR);
    expect((await beast(1)).nextAt).toBeNull();
    clock = T0 + (OPENS + 0.5) * HOUR;
    expect((await start(0)).error).toBe('beast_wait');
    clock = T0 + (OPENS + 1) * HOUR;
    expect((await start(0)).fightId).toBeTruthy();
    expect((await start(0, ['archer', 'archer', 'cavalry', 'hakim'])).error).toBe('bad_request');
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
    expect((await beast()).left).toBe(100_000 - x.damage - y.damage);
  });

  it('falls once: paid by damage, nothing to who stayed away, no land lost', async () => {
    await place();
    await go(OPENS);
    await fight(0);
    await db.query('update season_beasts set health_left = 1500');
    const [w0, w1, w2] = [await wood(0), await wood(1), await wood(2)];
    const last = await fight(1);
    expect(last.end).toEqual({ damage: 1500, left: 0, slain: true });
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
    await go(OPENS + 24.1);
    expect((await db.query<{ status: string }>('select status from season_beasts'))[0]?.status).toBe('slain');
    await go(OPENS + 25);
    expect(await beast()).toBeUndefined();
  });

  it('survives: everybody loses half of what he took, and nobody dies', async () => {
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
    await fight(0);
    // A fight begun before the end still counts in the minutes after it.
    clock = T0 + (OPENS + 24) * HOUR - 30_000;
    const late = await start(1);
    clock = T0 + (OPENS + 24) * HOUR + 60_000;
    await processDueEvents(db, clock, { seasonId });
    expect((await start(2)).error).toBe('beast_gone');
    expect(
      (await post(1, 'finish', { fightId: late.fightId, orders: lead(late).orders })).damage,
    ).toBeGreaterThan(0);
    await go(OPENS + 24.05);
    const after = await beast();
    expect(after.stage).toBe('survived');
    expect(after.mine?.reward).toBeNull();
    expect(after.mine?.lost).toHaveLength(2);
    const owned = await db.query<{ id: string; core: string | null }>(
      'select id, core_of_kingdom_id as core from regions where owner_kingdom_id = $1',
      [me],
    );
    expect(owned.filter((r) => r.core === me)).toHaveLength(3);
    expect(owned.filter((r) => r.core !== me)).toHaveLength(3);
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
    expect(await cards(0)).toContainEqual({ event: 'survived', lost: after.mine?.lost });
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
    await go(OPENS + 24.1);
    expect((await beast()).stage).toBe('survived');
    const lost = await Promise.all([0, 1, 2].map(async (who) => (await beast(who)).mine?.lost.length));
    expect(lost).toEqual([0, 1, 1]);
    const held = await db.query<{ id: string }>(
      'select id from regions where owner_kingdom_id = $1 and id = any($2::uuid[])',
      [ids[0], free],
    );
    expect(held).toHaveLength(2);
    expect(await cards(0)).toContainEqual({ event: 'survived', lost: [] });
  });

  it('learns from the room: a quick defeat makes the next one stronger, a poor one weaker', async () => {
    await place();
    await go(OPENS);
    await db.query('update season_beasts set health_left = 1000');
    clock = T0 + (OPENS + 20) * HOUR;
    expect((await fight(0)).end.slain).toBe(true);
    await place(72);
    await go(72);
    expect((await beast()).health).toBe(120_000);
    await db.query(`update season_beasts set health_left = 90000 where status = 'here'`);
    await go(96.1);
    expect((await beast()).stage).toBe('survived');
    await place(120);
    await go(120);
    // Only a quarter was taken off; one step goes down to 0.6 at most.
    expect((await beast()).health).toBe(72_000);
  });

  it('is refused where it could not end', async () => {
    await expect(place(24 * 7 - 5)).rejects.toThrow('season ends');
  });
});
