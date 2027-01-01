/** The assault (2026-12-31) through the real API and event handlers: the wait, the battle, and what follows it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  afterNightTruce,
  assault,
  ASSAULT_RETREAT,
  type AssaultEnd,
  type AssaultOpening,
  type BattleReplayView,
  type DefencePlansView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { regionTroops } from './services/armyRoster.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const MIN = 60_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string]; // C only fills the room.
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
// A: home, spare. B: cap - inner - front - far - farther. `front` touches both of A's regions.
let home = '';
let spare = '';
let cap = '';
let inner = '';
let front = '';
let far = '';
let farther = '';

const getMap = async (who: string) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = (at: number) => {
  clock = at;
  return processDueEvents(db, clock, {});
};
const troops = (region: string) => regionTroops(db, region) as Promise<Record<string, number>>;
async function garrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
const march = (units: Record<string, number>, from = home, how: object = { goal: 'occupy' }, who = A) =>
  post('armies', { fromRegionId: from, targetRegionId: front, units, ...how }, who);
async function attack(units: Record<string, number>, from = home, how?: object, who = A) {
  const r = await march(units, from, how, who);
  expect(r.statusCode, r.body).toBe(200);
  return r.json().army as { arrivesAt: number };
}
async function start(byHand: boolean) {
  clock = T0;
  setBattleSeedSource(() => 'assault');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => clock,
    mapSeed: () => 'assault',
    warRules: true,
    battleKit: true,
    assault: byHand,
    powers: byHand,
  });
  for (const who of [A, B, C]) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: 'لاعب' } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'الشلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  await post('settings', { days: 21, speed: 1, combatV6: true });
  const started = await post('start');
  expect(started.statusCode, started.body).toBe(200);
  kA = (await getMap(A)).myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
  const capital = async (k: string) =>
    (await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id = $1', [k]))[0]
      ?.id ?? '';
  home = await capital(kA);
  cap = await capital(kB);
  const others = await db.query<{ id: string }>(
    `select id from regions where id <> all($1::uuid[])
     and not exists (select 1 from kingdoms k where k.capital_region_id = regions.id) order by map_x, map_y limit 5`,
    [[home, cap]],
  );
  [spare, inner, front, far, farther] = others.map((r) => r.id) as [string, string, string, string, string];
  // A small map of our own on top of the generated one.
  await db.query("update regions set owner_kingdom_id = null, core_of_kingdom_id = null, terrain = 'plains'");
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [kA, [home, spare]]);
  await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [
    kB,
    [cap, inner, front, far, farther],
  ]);
  const [season] = await db.query<{ id: string }>("select id from seasons where status = 'active'");
  await db.query('delete from region_adjacency');
  for (const [a, b] of [
    [home, front],
    [spare, front],
    [cap, inner],
    [inner, front],
    [front, far],
    [far, farther],
  ])
    await db.query(
      `insert into region_adjacency (season_id, region_a, region_b, crosses_river)
       values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), false)`,
      [season?.id, a, b],
    );
  await db.query('delete from garrisons');
  await garrison(home, { swordsman: 150 });
  await garrison(spare, { swordsman: 60 });
  await db.query(
    `update kingdoms set ${['food', 'wood', 'stone', 'iron', 'gold']
      .map((r) => `${r}_amount = 100000, ${r}_cap = 200000`)
      .join(', ')} where id = any($1::uuid[])`,
    [[kA, kB]],
  );
}
beforeEach(() => start(true));
afterEach(async () => {
  setBattleSeedSource(null);
  await app?.close();
  await db?.close();
});

const HOUR = 60 * MIN;
const GUARDS = { shieldbearer: 16, halberdier: 16, swordsman: 16, archer: 16 };
const ARMY = { shieldbearer: 20, swordsman: 30, archer: 20, halberdier: 20 };
const total = (units: Record<string, number>) => Object.values(units).reduce((n, v) => n + v, 0);
const battles = () =>
  db.query<{ id: string; result: string; effect: Record<string, unknown>; log: assault.AssaultLog }>(
    'select id, result, effect, log from battles order by fought_at',
  );
const waiting = async (who = A) => (await getMap(who)).assaults ?? [];
const ownerOf = async (id: string) =>
  (await db.query<{ o: string | null }>('select owner_kingdom_id as o from regions where id = $1', [id]))[0]
    ?.o;
const armies = () =>
  db.query<{ id: string; status: string; n: number }>(
    `select a.id, a.status, coalesce(sum(u.count), 0)::int as n from armies a left join army_units u on u.army_id = a.id
     where a.kingdom_id = $1 and a.status in ('marching', 'fighting', 'returning') group by a.id`,
    [kA],
  );
const put = (body: object, who = B) =>
  app.inject({ method: 'PUT', url: `/rooms/${roomId}/defence`, headers: as(who), payload: body });
/** A's army stands at B's `front`. */
async function atBorder(
  units: Record<string, number> = ARMY,
  guards: Record<string, number> = GUARDS,
  how?: object,
) {
  await db.query('delete from garrisons where region_id = $1', [home]);
  await garrison(home, Object.fromEntries(Object.entries(units).map(([u, n]) => [u, n + 5])));
  await garrison(front, guards);
  const army = await attack(units, home, how);
  await run(army.arrivesAt);
  const [one] = await waiting();
  if (!one) throw new Error('nothing waits');
  return { ...one, at: army.arrivesAt };
}
async function open(assaultId: string, who = A) {
  const r = await post('assaults/start', { assaultId }, who);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as AssaultOpening;
}
/** Leads the battle the way that wins, or the way that loses. */
function leadTo(o: AssaultOpening, won: boolean) {
  for (const h of Object.values(assault.HABITS)) {
    const led = assault.lead(o.setup, o.seed, h);
    if (led.b.won === won) return led;
  }
  throw new Error(`no habit ends with ${won}`);
}

it('the army waits an hour at the border, and both sides see it', async () => {
  const one = await atBorder();
  expect(await battles()).toHaveLength(0);
  expect(one).toMatchObject({ regionId: front, role: 'attacker', otherKingdomId: kB, dueAt: one.at + HOUR });
  expect((await waiting(B))[0]).toMatchObject({ role: 'defender', otherKingdomId: kA, dueAt: one.at + HOUR });
  expect(await waiting(C)).toEqual([]);
  expect((await armies())[0]?.status).toBe('fighting');
  const pushes = await db.query<{ title: string }>(
    "select title from push_outbox where title in ('جيشك وصل', 'جيش على بابك')",
  );
  expect(pushes).toHaveLength(2);
  await run(one.at + HOUR - 1);
  expect(await battles()).toHaveLength(0);
});

it('a region nobody guards is walked into at once', async () => {
  const army = await attack({ swordsman: 20 });
  await run(army.arrivesAt);
  expect([await ownerOf(front), (await waiting()).length, (await battles()).length]).toEqual([kA, 0, 0]);
});

it('the player wins it by hand: the server fights the same battle and the land is his', async () => {
  expect((await put({ regionId: front, plan: assault.CAMPS.gate })).statusCode).toBe(200);
  const one = await atBorder();
  const o = await open(one.id);
  expect(o.setup.plan.gate).toBe(assault.CAMPS.gate.gate);
  expect(o.setup.defence.army).toEqual(GUARDS);
  const { b, orders } = leadTo(o, true);
  clock += 2 * MIN;
  const end = (await post('assaults/finish', { assaultId: one.id, orders })).json() as AssaultEnd;
  expect(end.won).toBe(true);
  expect(await ownerOf(front)).toBe(kA);
  const dead = assault.outcome(b).lost;
  expect(total(await troops(front))).toBe(total(ARMY) - total(dead.attacker as Record<string, number>));
  const [row] = await battles();
  expect([row?.id, row?.result, row?.effect.occupied]).toEqual([end.battleId, 'attacker', true]);
  // Sent again: the same answer, and nothing happens twice. Its own hour passes too.
  expect((await post('assaults/finish', { assaultId: one.id, orders })).json()).toEqual(end);
  await run(one.at + 2 * HOUR);
  expect(await battles()).toHaveLength(1);
  // The new owner does not get the old one's plan.
  const plans = (
    await app.inject({ method: 'GET', url: `/rooms/${roomId}/defence`, headers: as(A) })
  ).json() as DefencePlansView;
  expect([plans.first, plans.regions]).toEqual([true, {}]);
  // Both watch it from the orders.
  for (const who of [A, B]) {
    const view = (
      await app.inject({ method: 'GET', url: `/battles/${end.battleId ?? ''}`, headers: as(who) })
    ).json().battle as BattleReplayView;
    if (!assault.isAssaultLog(view.log)) throw new Error('not an assault');
    expect(assault.replay(view.log.setup, view.log.seed, view.log.orders).won).toBe(true);
  }
});

it('a lost battle keeps the land with its owner, and half of his fallen come back', async () => {
  const one = await atBorder({ swordsman: 30 });
  const o = await open(one.id);
  const { b, orders } = leadTo(o, false);
  await post('assaults/finish', { assaultId: one.id, orders });
  expect(await ownerOf(front)).toBe(kB);
  const fallen = total(assault.outcome(b).lost.defender as Record<string, number>);
  const back = Number((await battles())[0]?.effect.wounded ?? 0);
  expect(total(await troops(front))).toBe(total(GUARDS) - fallen + back);
});

it('nobody comes: the army attacks by itself, once', async () => {
  const one = await atBorder();
  await run(one.at + HOUR);
  const [row] = await battles();
  if (!row) throw new Error('no battle');
  const { setup, seed, orders } = row.log;
  expect(orders.length).toBeGreaterThan(3);
  // Without its player it goes in, and calls none of its skills.
  expect(orders.every((o: { do: string }) => o.do === 'drop')).toBe(true);
  expect(assault.replay(setup, seed, orders).won).toBe(row.result === 'attacker');
  await db.query("update scheduled_events set status = 'pending' where type = 'assault_due'");
  await run(one.at + HOUR + MIN);
  expect(await battles()).toHaveLength(1);
});

it('leaving the game is not a second try: what was done counts, and the rest never happens', async () => {
  const one = await atBorder();
  const o = await open(one.id);
  const { orders } = leadTo(o, true);
  const two = orders.slice(0, 2);
  expect((await post('assaults/orders', { assaultId: one.id, orders: two })).json()).toEqual({ saved: 2 });
  // A late copy of an older message takes nothing back, and another beginning is refused.
  expect((await post('assaults/orders', { assaultId: one.id, orders: two.slice(0, 1) })).json()).toEqual({
    saved: 2,
  });
  const other = [{ do: 'drop', t: 0, card: 1, x: 90, y: 20 }];
  expect((await post('assaults/finish', { assaultId: one.id, orders: other })).json().error).toBe(
    'assault_changed',
  );
  // He opens it again: the same battle, from where he was.
  clock += MIN;
  expect(await open(one.id)).toEqual({ ...o, orders: two });
  await run(one.at + 10 * MIN);
  const [row] = await battles();
  expect(row?.log.orders).toEqual(two);
  expect((await post('assaults/start', { assaultId: one.id })).json().error).toBe('assault_over');
});

it('whoever opens it and does nothing goes home without half of his men', async () => {
  const one = await atBorder();
  await open(one.id);
  await run(one.at + 10 * MIN);
  expect((await battles())[0]?.result).toBe('defender');
  expect(await armies()).toEqual([
    { id: one.armyId, status: 'returning', n: total(ARMY) - Math.ceil(total(ARMY) * ASSAULT_RETREAT) },
  ]);
  expect(await troops(front)).toEqual(GUARDS);
});

it('only its owner opens it', async () => {
  const one = await atBorder();
  for (const who of [B, C])
    expect((await post('assaults/start', { assaultId: one.id }, who)).statusCode).toBe(404);
});

it('what the owner sends in after the battle was opened is not in it', async () => {
  const one = await atBorder();
  const o = await open(one.id);
  await garrison(front, { ...GUARDS, cavalry: 40 });
  const { b, orders } = leadTo(o, true);
  await post('assaults/finish', { assaultId: one.id, orders });
  expect(b.men.theirs).toBe(total(GUARDS));
  // They were not beaten, but the land under them is gone: they walk to the nearest region with room.
  expect((await battles())[0]?.effect.retreated).toBeGreaterThanOrEqual(40);
});

it('another army waits for that battle, then for the protected hour after it', async () => {
  await db.query('update regions set owner_kingdom_id = $1 where id = $2', [
    (await getMap(C)).myKingdomId,
    spare,
  ]);
  const first = await atBorder();
  await db.query("update armies set warned_kingdom_id = $1 where status = 'marching'", [kB]);
  await attack({ swordsman: 20 }, spare, undefined, C);
  // It is there five minutes after the first.
  await db.query(
    "update scheduled_events set fires_at = $1 where type = 'army_arrives' and status = 'pending'",
    [new Date(first.at + 5 * MIN).toISOString()],
  );
  await run(first.at + 6 * MIN);
  expect(await waiting(A)).toHaveLength(1);
  expect(await waiting(C)).toEqual([]);
  await run(first.at + HOUR);
  expect(await battles()).toHaveLength(1);
  // Its turn comes with the end of the protected hour, not before.
  await run(first.at + 2 * HOUR - MIN);
  expect(await waiting(C)).toEqual([]);
  await run(first.at + 2 * HOUR);
  expect(await waiting(C)).toMatchObject([{ role: 'attacker', dueAt: first.at + 3 * HOUR }]);
});

it('at night the army waits for the morning, and nobody opens the battle', async () => {
  const one = await atBorder();
  const night = Date.UTC(2026, 11, 2, 0);
  expect(afterNightTruce(night)).toBeGreaterThan(night);
  await db.query('update assaults set due_at = $1', [new Date(night + HOUR).toISOString()]);
  await db.query("update scheduled_events set fires_at = $1 where type = 'assault_due'", [
    new Date(night + HOUR).toISOString(),
  ]);
  clock = night;
  expect((await post('assaults/start', { assaultId: one.id })).json().error).toBe('assault_truce');
});

it('a raid that wins takes loot and leaves the land', async () => {
  const one = await atBorder(ARMY, GUARDS, { goal: 'raid', raidAction: 'loot' });
  const o = await open(one.id);
  await post('assaults/finish', { assaultId: one.id, orders: leadTo(o, true).orders });
  expect(await ownerOf(front)).toBe(kB);
  expect(Object.keys((await battles())[0]?.effect.loot ?? {}).length).toBeGreaterThan(0);
  expect((await armies())[0]?.status).toBe('returning');
});

it("allied soldiers fight as a squad of their own, and their dead are the ally's", async () => {
  const kC = (await getMap(C)).myKingdomId ?? '';
  const one = await atBorder();
  const [army] = await db.query<{ leg_id: string }>('select leg_id from armies where id = $1', [one.armyId]);
  const at = new Date(clock).toISOString();
  const later = new Date(clock + 72 * HOUR).toISOString();
  for (const [side, friend, unit] of [
    ['attack', kA, 'swordsman'],
    ['defence', kB, 'archer'],
  ] as const) {
    const [treaty] = await db.query<{ id: string }>(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, kind, proposal_ends_at,
         accepted_at, ends_at)
       select season_id, $1, $2, 72, 'active', 'defensive', $3, $3, $4 from kingdoms where id = $1 returning id`,
      [kC, friend, at, later],
    );
    await db.query(
      `insert into allied_aid (season_id, treaty_id, sender_id, recipient_id, target_region_id, unit, count, status,
         side, army_id, leg_id, path, departs_at, arrives_at)
       select season_id, $1, $2, $3, $4, $5, 30, 'defending', $6, $7, $8, array[$4::uuid], $9, $9
       from kingdoms where id = $2`,
      [
        treaty?.id,
        kC,
        friend,
        front,
        unit,
        side,
        side === 'attack' ? one.armyId : null,
        side === 'attack' ? army?.leg_id : null,
        at,
      ],
    );
  }
  const o = await open(one.id);
  expect([o.setup.attack.ally, o.setup.defence.ally]).toEqual([
    { kind: 'swordsman', men: 30, level: 1 },
    { kind: 'archer', men: 30, level: 1 },
  ]);
  const { b, orders } = leadTo(o, true);
  await post('assaults/finish', { assaultId: one.id, orders });
  const { allies, lost } = assault.outcome(b);
  expect((await battles())[0]?.effect.allies).toEqual([
    expect.objectContaining({ side: 'attacker', count: 30, left: allies.attacker }),
    expect.objectContaining({ side: 'defender', count: 30, left: allies.defender }),
  ]);
  expect(total(await troops(front))).toBe(total(ARMY) - total(lost.attacker as Record<string, number>));
});

it('an owner keeps one plan for the kingdom and another where he wants it', async () => {
  const bad = { ...assault.CAMPS.flag, tower: assault.CAMPS.flag.walls[0] };
  expect((await put({ regionId: null, plan: bad })).statusCode).toBe(400);
  expect((await put({ regionId: home, plan: assault.CAMPS.flag })).statusCode).toBe(403);
  expect((await put({ regionId: null, plan: assault.CAMPS.flag })).statusCode).toBe(200);
  await db.query(
    "update region_slots set building = 'fort', level = 2 where region_id = $1 and position = 0",
    [front],
  );
  const plan = {
    ...assault.CAMPS.gate,
    fort: [59, 60, 65].filter((c) => !assault.thingAt(assault.CAMPS.gate, c) && assault.canStand(c)),
  };
  const saved = (await put({ regionId: front, plan })).json() as DefencePlansView;
  expect([saved.first, saved.kingdom.answer, Object.keys(saved.regions)]).toEqual([false, 'stay', [front]]);
  const o = await open((await atBorder()).id);
  expect(o.setup.plan.walls).toHaveLength(plan.walls.length + Math.min(2, plan.fort.length));
  expect((await put({ regionId: front, plan: null })).json()).toMatchObject({ regions: {} });
});

it('the older kind of season does not know any of it', async () => {
  await app.close();
  await db.close();
  await start(false);
  await garrison(front, { swordsman: 60 });
  const army = await attack({ swordsman: 40 });
  await run(army.arrivesAt);
  expect((await getMap(A)).assaults).toBeUndefined();
  expect((await battles())[0]?.log).not.toHaveProperty('assault');
  expect((await put({ regionId: null, plan: assault.CAMPS.flag })).statusCode).toBe(409);
});

const walk = (kingdom: string, power: string, stage: number) =>
  db.query(
    `insert into kingdom_corridors (kingdom_id, power, stage) values ($1, $2, $3)
     on conflict (kingdom_id, power) do update set stage = excluded.stage`,
    [kingdom, power, stage],
  );
const corridor = async (power: string) => (await getMap(A)).corridors?.find((c) => c.power === power);

it('a power goes into a battle only once its corridor is won, or half way, for one battle', async () => {
  expect((await getMap(A)).season.powers).toBe(true);
  expect(await corridor('storm')).toEqual({ power: 'storm', stage: 0, beastLeft: null, tried: false });
  const one = await atBorder();
  const ask = (power: string) => post('assaults/start', { assaultId: one.id, power });
  await walk(kA, 'storm', 2);
  expect((await ask('storm')).json().error).toBe('power_locked');
  // Refused before anything began: the army still waits, and the seed is not out.
  expect((await waiting())[0]?.open).toBeUndefined();
  await walk(kA, 'storm', 3);
  const o = (await ask('storm')).json() as AssaultOpening;
  expect(o.setup.attack.power).toBe('storm');
  expect((await corridor('storm'))?.tried).toBe(true);
  // Opened again with another wish: the same battle.
  await walk(kA, 'dome', 5);
  expect(((await ask('dome')).json() as AssaultOpening).setup).toEqual(o.setup);

  // The power is called among the other orders, and the server fights it the same.
  const led = leadTo(o, true);
  expect(led.orders.some((x) => x.do === 'power')).toBe(true);
  await post('assaults/finish', { assaultId: one.id, orders: led.orders });
  expect((await battles())[0]?.log.setup.attack.power).toBe('storm');
});

it('the trial is one battle; a power that was won stays', async () => {
  await walk(kA, 'net', 4);
  await db.query('update kingdom_corridors set tried_at = now()');
  await walk(kA, 'reaper', 5);
  const one = await atBorder();
  expect((await post('assaults/start', { assaultId: one.id, power: 'net' })).json().error).toBe(
    'power_locked',
  );
  const o = (await post('assaults/start', { assaultId: one.id, power: 'reaper' })).json() as AssaultOpening;
  expect(o.setup.attack.power).toBe('reaper');
  expect((await corridor('reaper'))?.tried).toBe(false);
});

it('an owner puts only his own power in his defence, and an army alone takes none', async () => {
  const plan = { ...assault.CAMPS.gate, power: { id: 'dome', at: null } };
  await walk(kB, 'dome', 4);
  expect((await put({ regionId: front, plan })).json().error).toBe('power_locked');
  await walk(kB, 'dome', 5);
  expect((await put({ regionId: front, plan })).statusCode).toBe(200);
  await walk(kA, 'storm', 5);
  const one = await atBorder();
  await run(one.at + HOUR);
  const { setup } = (await battles())[0]?.log ?? {};
  expect([setup?.plan.power, setup?.attack.power]).toEqual([{ id: 'dome', at: null }, undefined]);
});
