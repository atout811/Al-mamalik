/** A corridor through the real API: what a stage takes and pays, the fight played again, and the power at its end. */
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  CORRIDOR,
  STOCK_RESOURCES,
  corridor,
  den,
  doorsFor,
  powersFor,
  scorpion,
  type CorridorEnd,
  type CorridorOpening,
  type PowerId,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const HOUR = 3_600_000;
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

async function setup(activeEconomy = true): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'corridor');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: verifier,
    now: () => clock,
    mapSeed: () => 'test-v6-core',
    eras: true,
    assault: true,
    powers: true,
    activeEconomy,
  });
  for (const [who, name] of [
    [A, 'كريم'],
    [B, 'منى'],
    [C, 'سيف'],
  ] as const) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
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
  await post('start');
  kA = ((await getMap(A)).myKingdomId as string) ?? '';
}
afterEach(async () => {
  setBattleSeedSource(null);
  await db?.close();
});

const setStock = (k: string, amount: number, cap: number) =>
  db.query(
    `update kingdoms set ${STOCK_RESOURCES.map((r) => `${r}_amount = ${amount}, ${r}_rate_per_hour = 0, ${r}_cap = ${cap}`).join(', ')},
       resources_updated_at = $2 where id = $1`,
    [k, new Date(clock).toISOString()],
  );
const amounts = async (k: string) => {
  const [row] = await db.query<Record<string, number>>(
    `select ${STOCK_RESOURCES.map((r) => `${r}_amount::float8 as ${r}`).join(', ')} from kingdoms where id = $1`,
    [k],
  );
  return row ?? {};
};

const ARMY = den.share(den.SQUADS, 100);
const view = async (power: PowerId = 'storm') => {
  const c = (await getMap()).corridors?.find((x) => x.power === power);
  if (!c) throw new Error('no corridors');
  return c;
};
const levels = {} as Parameters<typeof doorsFor>[3];
const enter = (stage: number, more: object = {}) =>
  post('corridors/start', {
    power: 'storm',
    stage,
    door: doorsFor(kA, 'storm', stage, levels)[0]?.kind ?? null,
    army: ARMY,
    ...more,
  });
const open = async (stage: number, more: object = {}): Promise<CorridorOpening> => {
  const res = await enter(stage, more);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const finish = async (o: CorridorOpening, orders: readonly corridor.Order[]): Promise<CorridorEnd> => {
  const res = await post('corridors/finish', { fightId: o.fightId, orders });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
/** By a good hand that looks up; the seed is the fight's, so a fight that was lost is not lost again. */
const played = (o: CorridorOpening, seed: number) =>
  corridor.lead(o.setup, o.seed, corridor.PLAYERS.good, 'watches', scorpion.seeded(seed));
async function win(stage: number): Promise<{ o: CorridorOpening; end: CorridorEnd }> {
  const o = await open(stage);
  for (let i = 1; i < 30; i++) {
    const { orders, result } = played(o, i);
    if (result.won) return { o, end: await finish(o, orders) };
  }
  throw new Error(`stage ${stage} was never won`);
}
const setTries = (n: number) =>
  db.query(
    `insert into kingdom_tries (kingdom_id, amount, counted_at) values ($1, $2, $3)
     on conflict (kingdom_id) do update set amount = excluded.amount, counted_at = excluded.counted_at`,
    [kA, n, new Date(clock).toISOString()],
  );
const tries = async () => (await getMap()).camps?.tries.amount;
const spent = (stage: number) => doorsFor(kA, 'storm', stage, levels)[0]?.tries ?? 0;

it('is walked from the first stage to the power, which is his until the season ends', async () => {
  await setup();
  await setStock(kA, 0, 100_000);
  await setTries(12);
  expect(await view()).toEqual({ power: 'storm', stage: 0, beastLeft: null, tried: false });
  const first = await win(0);
  expect(first.o).toMatchObject({ stage: 0, tries: 1, orders: [] });
  expect(first.end.now.stage).toBe(1);
  expect(first.end.paid).toEqual(first.o.pays);
  // Six tenths of what a camp of one try pays, in every resource.
  expect(await amounts(kA)).toEqual(Object.fromEntries(STOCK_RESOURCES.map((r) => [r, 60])));
  expect(await tries()).toBe(11);
  // The stage that is behind him is closed.
  expect((await enter(0)).json().error).toBe('corridor_changed');
  await win(1);
  // Two stages a day, and the beast on the third.
  const { opensAt } = (await getMap()).corridorNow ?? {};
  expect(opensAt?.map((at) => (at - T0) / HOUR)).toEqual([0, 0, 24, 24, 48]);
  const left = await tries();
  expect((await enter(2)).json().error).toBe('corridor_later');
  expect(await tries()).toBe(left);
  clock = T0 + 24 * HOUR;
  await setTries(12 - spent(0) - spent(1));
  await win(2);
  expect(powersFor([await view()])).toEqual([{ id: 'storm', once: true }]);
  await win(3);
  expect(await tries()).toBe(12 - spent(0) - spent(1) - spent(2) - spent(3));
  // She is not there before the third day.
  await setTries(12);
  expect((await enter(4)).json().error).toBe('corridor_later');
  clock = T0 + 49 * HOUR;
  await setTries(12);
  const last = await win(4);
  expect(last.end.now).toMatchObject({ stage: 5, beastLeft: null });
  expect(powersFor([await view()])).toEqual([{ id: 'storm', once: false }]);
  expect((await enter(4)).json().error).toBe('corridor_changed');
});

it('takes one try for a lost fight, and what the beast lost stays lost', async () => {
  await setup();
  await setTries(6);
  const o = await open(0);
  const end = await finish(o, [{ do: 'leave' }]);
  expect(end).toMatchObject({ result: { won: false, end: 'left' }, back: 0, paid: {} });
  expect(await tries()).toBe(5);
  expect((await view()).stage).toBe(0);

  await db.query("insert into kingdom_corridors (kingdom_id, power, stage) values ($1, 'storm', 4)", [kA]);
  clock = T0 + 49 * HOUR;
  await setTries(6);
  const her = await open(4);
  expect(her.tries).toBe(2);
  expect(await tries()).toBe(4);
  // Half of a good fight, and home.
  const { orders } = played(her, 1);
  const half = orders.slice(0, 7);
  const lost = await finish(her, half);
  expect(lost).toMatchObject({ result: { won: false, end: 'left' }, back: 1 });
  expect(await tries()).toBe(5);
  const { beastLeft } = await view();
  expect(beastLeft).toBe(lost.result.beastLeft);
  expect(beastLeft).toBeLessThan(scorpion.DUEL.health);
  expect((await open(4)).setup.health).toBe(beastLeft);
});

it('keeps a fight as long as he likes, and takes nothing back', async () => {
  await setup();
  await setTries(3);
  const o = await open(0);
  const { orders } = played(o, 1);
  const save = (list: readonly corridor.Order[]) =>
    post('corridors/orders', { fightId: o.fightId, orders: list });
  expect((await save(orders.slice(0, 4))).json()).toEqual({ saved: 4 });
  // An older message that came late changes nothing.
  expect((await save(orders.slice(0, 2))).json()).toEqual({ saved: 4 });
  expect((await save([{ do: 'leave' }])).json().error).toBe('assault_changed');
  expect((await getMap()).corridorNow?.open).toEqual({ power: 'storm', stage: 0 });
  clock = T0 + 30 * HOUR;
  const again = await open(0);
  expect(again.fightId).toBe(o.fightId);
  expect(again.orders).toEqual(orders.slice(0, 4));
  const end = await finish(o, orders);
  // Sent twice: the same answer, paid once.
  expect(await finish(o, orders)).toEqual(end);
  expect((await getMap()).corridorNow?.open).toBeNull();
});

it('gives the tries back when the rules have changed under an open fight', async () => {
  await setup();
  await setTries(3);
  const o = await open(0);
  expect(await tries()).toBe(2);
  await db.query(`update corridor_fights set setup = jsonb_set(setup, '{version}', '"old"')`);
  expect((await post('corridors/finish', { fightId: o.fightId, orders: [] })).json().error).toBe(
    'corridor_changed',
  );
  const next = await open(0);
  expect(next.fightId).not.toBe(o.fightId);
  expect(await tries()).toBe(2);
});

it('is refused without tries, in a corridor that the season does not open, and to strangers', async () => {
  await setup();
  await setTries(0);
  expect((await enter(0)).json().error).toBe('no_tries');
  await setTries(6);
  // A season that started before the others were built has only the storm's.
  expect((await getMap()).corridorNow?.walks).toEqual(CORRIDOR.built);
  await db.query("update seasons set config = config - 'corridors'");
  expect((await getMap()).corridorNow?.walks).toEqual(['storm']);
  expect((await getMap()).corridorNow?.doors.every((d) => d.power === 'storm')).toBe(true);
  expect((await enter(0, { power: 'dome' })).json().error).toBe('corridor_closed');
  expect((await enter(1)).json().error).toBe('corridor_changed');
  expect((await enter(0, { door: 'risk' })).json().error).toBe('corridor_changed');
  expect((await enter(0, { army: den.share(['sanad', 'watar'], 60) })).statusCode).toBe(400);
  const o = await open(0);
  const res = await post('corridors/finish', { fightId: o.fightId, orders: [] }, B);
  expect(res.statusCode).toBe(404);
});

it('takes nothing and pays nothing but the power where there are no camps', async () => {
  await setup(false);
  const { o, end } = await win(0);
  expect(o).toMatchObject({ tries: 0, pays: {} });
  expect(end).toMatchObject({ paid: {}, chests: 0, now: { stage: 1 } });
});
