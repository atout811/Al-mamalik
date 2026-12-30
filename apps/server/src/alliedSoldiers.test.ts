/** Allied soldiers in defence and attack (owner decision 2026-12-23), through the real API and event handlers. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  simulateCombatRanks,
  type CombatRanksLog,
  type InboxView,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import { aidInBattle, aidSquad } from './services/aid.ts';
import { armyUnits, regionTroops } from './services/armyRoster.ts';
import { resolveArmyAttackV6, resolveRegionDefenceV6 } from './services/formationsV6.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const MIN = 60_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
// A attacks B. C is A's ally, D is B's.
const [A, B, C, D] = [1, 2, 3, 4].map(id) as [string, string, string, string];
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let k: Record<string, string> = {};
let home = '';
let target = '';
let homeC = '';
let homeD = '';

const getMap = async (who: string) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = (at: number) => {
  clock = at;
  return processDueEvents(db, clock, {});
};
const inbox = async (who: string) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/inbox`, headers: as(who) })).json()
    .inbox as InboxView;
const aidOf = async (who: string) => (await getMap(who)).aid ?? [];
const troops = (region: string) => regionTroops(db, region) as Promise<Record<string, number>>;

async function garrison(region: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [region]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [region, u, n]);
}
async function pact(x: string, y: string, kind = 'defensive') {
  const at = new Date(clock).toISOString();
  await db.query(
    `insert into treaties (season_id,proposer_id,recipient_id,duration_hours,status,kind,proposal_ends_at,accepted_at,ends_at)
     select season_id,$1,$2,72,'active',$3,$4,$4,$5 from kingdoms where id=$1`,
    [k[x], k[y], kind, at, new Date(clock + 72 * 60 * MIN).toISOString()],
  );
}
async function march(units: Record<string, number>, goal: 'occupy' | 'raid' = 'occupy') {
  const r = await post('armies', {
    fromRegionId: home,
    targetRegionId: target,
    units,
    goal,
    ...(goal === 'raid' ? { raidAction: 'loot' } : {}),
  });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().army as { armyId: string; arrivesAt: number };
}
/** C's 30 soldiers ride with A's army. */
async function joinAttack(armyId: string, count = 30) {
  const force = { armyId, unit: 'swordsman', count };
  const ask = await post('aid/request', { ...force, allyId: k[C] });
  expect(ask.statusCode, ask.body).toBe(200);
  const send = await post('aid/dispatch', { ...force, fromRegionId: homeC }, C);
  expect(send.statusCode, send.body).toBe(200);
}
const defend = (who = D, from = homeD, count = 30) =>
  post('aid/dispatch', { targetRegionId: target, unit: 'swordsman', count, fromRegionId: from }, who);
const battle = async () =>
  (
    await db.query<{ id: string; result: string; log: CombatRanksLog; effect: Record<string, unknown> }>(
      "select id, result, log, effect from battles where kind = 'march' order by created_at desc limit 1",
    )
  )[0];

beforeEach(async () => {
  clock = T0;
  setBattleSeedSource(() => 'allied-soldiers');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => clock,
    mapSeed: () => 'allied-soldiers',
  });
  for (const [who, name] of [
    [A, 'كريم'],
    [B, 'منى'],
    [C, 'سيف'],
    [D, 'ليلى'],
  ] as const) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'الشلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C, D])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  await post('settings', { days: 21, speed: 1, combatV6: true });
  await post('start');
  k = {};
  for (const who of [A, B, C, D]) k[who] = (await getMap(who)).myKingdomId ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
    [k[A]],
  );
  if (!pair) throw new Error('no neutral neighbour');
  home = pair.mine;
  target = pair.other;
  await db.query("update regions set owner_kingdom_id = $1, terrain = 'plains' where id = $2", [
    k[B],
    target,
  ]);
  const capital = async (who: string) =>
    (await db.query<{ id: string }>('select capital_region_id as id from kingdoms where id=$1', [k[who]]))[0]
      ?.id ?? '';
  homeC = await capital(C);
  homeD = await capital(D);
  await garrison(homeC, { swordsman: 40 });
  await garrison(homeD, { swordsman: 40 });
  await garrison(home, { shieldbearer: 40, archer: 40 });
  await garrison(target, { swordsman: 50 });
});
afterEach(async () => {
  setBattleSeedSource(null);
  await app?.close();
  await db?.close();
});

it('stands in the ally region after half an hour, fights on top of the garrison, and only the sender pays for its dead', async () => {
  expect((await defend()).json().error).toBe('aid_requires_alliance');
  await pact(B, D, 'nonAggression');
  expect((await defend()).json().error).toBe('aid_requires_alliance');
  await db.query('delete from treaties');
  await pact(B, D);
  expect((await defend(D, homeD, 31)).statusCode).toBe(400);
  expect((await defend(D, homeC)).statusCode).toBe(409);
  const sent = await defend();
  expect(sent.statusCode, sent.body).toBe(200);
  expect(await troops(homeD)).toEqual({ swordsman: 10 });
  expect((await defend()).json().error).toBe('aid_taken');
  expect(await aidOf(D)).toMatchObject([{ status: 'marching', arrivesAt: T0 + 30 * MIN, side: 'defence' }]);
  expect(await aidOf(A)).toEqual([]);

  const army = await march({ shieldbearer: 40, archer: 40 });
  await run(T0 + 30 * MIN);
  expect(await aidOf(B)).toMatchObject([{ status: 'defending', count: 30 }]);
  // The same battle, simulated here from the same inputs.
  const guard = await aidInBattle(db, 'defence', target, clock);
  if (!guard) throw new Error('no allied soldiers');
  const defence = await resolveRegionDefenceV6(db, target);
  const expected = simulateCombatRanks({
    attacker: (await resolveArmyAttackV6(db, army.armyId, k[A] ?? '', 'plain')).squads,
    defender: [...defence.squads, await aidSquad(db, guard)],
    terrain: 'plain',
    seed: 'allied-soldiers',
    defenderFortLevel: defence.fortLevel,
  });
  await run(army.arrivesAt);

  const b = await battle();
  expect(b?.result).toBe(expected.result.winner);
  const allied = b?.log.squads.filter((s) => s.allied && !s.born);
  expect(allied).toMatchObject([{ side: 'defender', unit: 'swordsman', startN: 30 }]);
  const [ally] = b?.effect.allies as { left: number; count: number; kingdomId: string }[];
  expect(ally).toMatchObject({ count: 30, kingdomId: k[D] });
  // Same unit type on both rosters: the two losses add up to what the battle says, and are never mixed.
  const dead = expected.result.defender.byType.swordsman.lost;
  const guests = expected.allied?.defender ?? -1;
  expect(ally?.left).toBe(guests);
  if (b?.result === 'defender') {
    expect((await troops(target)).swordsman ?? 0).toBe(50 - (dead - (30 - guests)));
    // They stay for the next battle.
    expect((await aidOf(D)).filter((x) => x.status === 'defending')).toHaveLength(guests ? 1 : 0);
  }
  const news = (await inbox(D)).items.find((i) => i.kind === 'aid');
  expect(news?.data).toMatchObject({ event: 'battle', side: 'defence', count: 30, left: guests });
  // The ally can watch it; a stranger still cannot.
  const watch = (who: string) => app.inject({ method: 'GET', url: `/battles/${b?.id}`, headers: as(who) });
  const seen = await watch(D);
  expect(seen.statusCode).toBe(200);
  expect(seen.json().battle.effect.allies).toEqual([
    { side: 'defender', name: expect.any(String), unit: 'swordsman', count: 30, left: guests },
  ]);
  expect((await watch(C)).statusCode).toBe(404);
});

it('goes home when withdrawn, tells the ally, and is not there for the battle', async () => {
  await pact(B, D);
  await defend();
  const army = await march({ shieldbearer: 40, archer: 40 });
  await run(T0 + 30 * MIN);
  const [aid] = await aidOf(D);
  expect((await post(`aid/${aid?.id}/withdraw`, {}, A)).statusCode).toBe(404);
  clock = army.arrivesAt - MIN;
  expect((await post(`aid/${aid?.id}/withdraw`, {}, D)).statusCode).toBe(200);
  expect((await post(`aid/${aid?.id}/withdraw`, {}, D)).statusCode).toBe(409);
  expect((await inbox(B)).items.find((i) => i.kind === 'aid')?.data).toMatchObject({
    event: 'withdrawn',
    count: 30,
  });
  await run(army.arrivesAt);
  expect((await battle())?.log.squads.some((s) => s.allied)).toBe(false);
  await run(army.arrivesAt + 29 * MIN);
  expect(await troops(homeD)).toEqual({ swordsman: 40 });
  expect(await aidOf(D)).toEqual([]);
});

it('turns back from the road in the time it already walked, and when the alliance ends', async () => {
  await pact(B, D);
  await defend();
  const [aid] = await aidOf(D);
  clock = T0 + 10 * MIN;
  await post(`aid/${aid?.id}/withdraw`, {}, D);
  await run(T0 + 20 * MIN);
  expect(await troops(homeD)).toEqual({ swordsman: 40 });

  await defend();
  await run(clock + 30 * MIN);
  const lapse = clock + 5 * MIN;
  await db.query('update treaties set ends_at=$1', [new Date(lapse).toISOString()]);
  const army = await march({ shieldbearer: 40, archer: 40 });
  await run(army.arrivesAt);
  expect((await battle())?.log.squads.some((s) => s.allied)).toBe(false);
});

it('joins an attack only when asked, warns the defender, and splits the loot by survivors', async () => {
  await garrison(target, { archer: 10 });
  const stock = (who: string) =>
    db
      .query<{ wood: number }>('select wood_amount as wood from kingdoms where id=$1', [k[who]])
      .then((r) => Number(r[0]?.wood));
  await db.query('update kingdoms set wood_amount=4000, wood_cap=5000, resources_updated_at=$1 where id=$2', [
    new Date(T0).toISOString(),
    k[B],
  ]);
  const army = await march({ shieldbearer: 40, archer: 40 }, 'raid');
  const force = { armyId: army.armyId, unit: 'swordsman', count: 30 };
  expect((await post('aid/request', { ...force, allyId: k[C] })).json().error).toBe('aid_requires_alliance');
  await pact(A, C);
  expect((await post('aid/dispatch', { ...force, fromRegionId: homeC }, C)).json().error).toBe(
    'aid_unavailable',
  );
  await joinAttack(army.armyId);
  expect((await getMap(B)).warnings).toMatchObject([{ ally: { kingdomId: k[C], count: 30 } }]);
  const woodC = await stock(C);
  await run(army.arrivesAt);

  const b = await battle();
  expect(b?.result).toBe('attacker');
  const [ally] = b?.effect.allies as { left: number }[];
  const loot = b?.effect.loot as Record<string, number>;
  const own = Object.values(await armyUnits(db, army.armyId)).reduce((n, v) => n + (v ?? 0), 0);
  const share = Math.floor(((loot.wood ?? 0) * (ally?.left ?? 0)) / ((ally?.left ?? 0) + own));
  expect(share).toBeGreaterThan(0);
  const mine = (await inbox(A)).items.find((i) => i.kind === 'battle')?.data as unknown as {
    loot: { wood: number };
  };
  expect(mine.loot.wood).toBe((loot.wood ?? 0) - share);
  expect((await inbox(C)).items.find((i) => i.kind === 'aid')?.data).toMatchObject({
    event: 'battle',
    side: 'attack',
    won: true,
    loot: { wood: share },
  });
  await run(army.arrivesAt + 30 * MIN);
  expect(await stock(C)).toBeGreaterThanOrEqual(woodC + share);
  expect(await troops(homeC)).toEqual({ swordsman: 10 + (ally?.left ?? 0) });
  expect(await aidOf(C)).toEqual([]);
});

it('gives the land to the attacker, with allied soldiers on both sides', async () => {
  await garrison(target, { archer: 5 });
  await pact(A, C);
  await pact(B, D);
  const army = await march({ shieldbearer: 40, archer: 40 });
  await joinAttack(army.armyId);
  await defend();
  await run(army.arrivesAt);
  const b = await battle();
  expect(b?.log.squads.filter((s) => s.allied && !s.born).map((s) => s.side)).toEqual([
    'attacker',
    'defender',
  ]);
  const [region] = await db.query<{ o: string }>('select owner_kingdom_id as o from regions where id=$1', [
    target,
  ]);
  expect(region?.o).toBe(b?.result === 'attacker' ? k[A] : k[B]);
  // Nobody's guests stay behind in a region that changed hands.
  if (b?.result === 'attacker') expect((await aidOf(D)).every((x) => x.status === 'returning')).toBe(true);
  expect((await aidOf(C)).every((x) => x.status === 'returning')).toBe(true);
});

it('returning allied soldiers respect the 150 cap on non-capital regions and overflow only to the capital', async () => {
  await pact(B, D);
  const [capRow] = await db.query<{ capital_region_id: string }>(
    'select capital_region_id from kingdoms where id=$1',
    [k[D]],
  );
  const capitalD = (capRow as { capital_region_id: string }).capital_region_id;
  const [outpost] = await db.query<{ id: string }>(
    'select id from regions where owner_kingdom_id is null and id <> $1 order by id limit 1',
    [target],
  );
  const outpostId = (outpost as { id: string }).id;
  await db.query('update regions set owner_kingdom_id=$1 where id=$2', [k[D], outpostId]);
  await garrison(outpostId, { swordsman: 30 });
  const req = await post(
    'aid/request',
    { targetRegionId: target, unit: 'swordsman', count: 30, allyId: k[D] },
    B,
  );
  expect(req.statusCode).toBe(200);
  const send = await post(
    'aid/dispatch',
    { targetRegionId: target, fromRegionId: outpostId, unit: 'swordsman', count: 30 },
    D,
  );
  expect(send.statusCode).toBe(200);
  const [aid] = await aidOf(D);

  // Fill every region of D to 150 before the allied soldiers return to outpostId.
  const ownD = await db.query<{ id: string }>('select id from regions where owner_kingdom_id=$1', [k[D]]);
  for (const r of ownD) await garrison(r.id, { shieldbearer: 150 });

  clock = T0 + 10 * MIN;
  expect((await post(`aid/${aid?.id}/withdraw`, {}, D)).statusCode).toBe(200);
  await run(T0 + 20 * MIN);

  const sumOf = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
  expect(sumOf(await troops(outpostId))).toBe(150);
  expect(sumOf(await troops(capitalD))).toBe(180);
});

it('refuses an attack on a pact partner, a late join, and leaves when the army is recalled', async () => {
  await pact(A, C);
  await pact(B, C, 'nonAggression');
  const army = await march({ shieldbearer: 40, archer: 40 });
  const ask = () => post('aid/request', { armyId: army.armyId, unit: 'swordsman', count: 30, allyId: k[C] });
  expect((await ask()).json().error).toBe('aid_pact_with_target');
  await db.query("delete from treaties where kind='nonAggression'");
  clock = army.arrivesAt - 39 * MIN;
  expect((await ask()).json().error).toBe('aid_too_late');
  clock = T0;
  await joinAttack(army.armyId);
  clock = T0 + 5 * MIN;
  expect((await post(`armies/${army.armyId}/recall`)).statusCode).toBe(200);
  expect(await aidOf(C)).toMatchObject([{ status: 'returning', arrivesAt: T0 + 10 * MIN }]);
  await run(T0 + 10 * MIN);
  expect(await troops(homeC)).toEqual({ swordsman: 40 });
});

it('leaves the attack when its kingdom signs a pact with the defender', async () => {
  await pact(A, C);
  const army = await march({ shieldbearer: 40, archer: 40 });
  await joinAttack(army.armyId);
  clock = T0 + 5 * MIN;
  const offer = await post('pacts', { regionId: target, hours: 48, kind: 'nonAggression' }, C);
  expect(offer.statusCode, offer.body).toBe(200);
  expect((await post(`pacts/${offer.json().pactId}`, { action: 'accept' }, B)).statusCode).toBe(200);
  expect(await aidOf(C)).toMatchObject([{ status: 'returning' }]);
});

it('refusing a request closes it and tells the one who asked', async () => {
  await pact(B, D);
  const ask = await post(
    'aid/request',
    { targetRegionId: target, unit: 'archer', count: 20, allyId: k[D] },
    B,
  );
  expect(ask.statusCode, ask.body).toBe(200);
  const [aid] = await aidOf(D);
  expect(aid).toMatchObject({ status: 'requested', senderId: k[D] });
  await post(`aid/${aid?.id}/withdraw`, {}, D);
  expect(await aidOf(D)).toEqual([]);
  expect((await inbox(B)).items.find((i) => i.kind === 'aid')?.data).toMatchObject({ event: 'declined' });
});
