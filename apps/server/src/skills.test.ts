/** The characters' skills through the real API: what may be picked, and that a camp and its fight take them along. */
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { den, type CampOpening, type SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

vi.setConfig({ testTimeout: 60_000 });

const T0 = Date.UTC(2026, 11, 1, 10);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let roomId = '';
let kA = '';

const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;

async function setup(skills = true): Promise<void> {
  setBattleSeedSource(() => 'skills');
  db = await createTestDb();
  app = buildApp({
    db,
    verifyToken: async (t) => ({ id: t.slice(5) }),
    now: () => T0,
    mapSeed: () => 'test-v6-core',
    eras: true,
    assault: true,
    activeEconomy: true,
    skills,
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
  await post('start');
  kA = (await getMap()).myKingdomId ?? '';
}
afterEach(async () => {
  setBattleSeedSource(null);
  await app?.close();
  await db?.close();
});

const level = (n: number) =>
  db.query(
    `insert into kingdom_unit_levels (kingdom_id, unit_type, level) values ($1, 'shieldbearer', $2)
     on conflict (kingdom_id, unit_type) do update set level = excluded.level`,
    [kA, n],
  );
const pick = async (slot: number, skill: string, unit = 'shieldbearer') => {
  const r = await post('units/skill', { unit, slot, skill });
  if (r.statusCode === 200) expect(r.json().skills).toEqual((await getMap()).skills);
  return r.statusCode === 200 ? 'ok' : (r.json().error as string);
};

it('a place opens with its level, a picked skill is changed once, and no more', async () => {
  await setup();
  expect((await getMap()).season.skills).toBe(true);
  expect((await getMap()).skills).toEqual([]);
  expect(await pick(0, 'cover')).toBe('skill_closed');
  await level(2);
  expect(await pick(0, 'cover')).toBe('ok');
  expect(await pick(1, 'banner')).toBe('skill_closed');
  await level(4);
  expect(await pick(1, 'cover')).toBe('skill_taken');
  expect(await pick(1, 'banner')).toBe('ok');
  expect(await pick(1, 'stop')).toBe('ok');
  expect(await pick(0, 'shove')).toBe('skill_fixed');
  expect(await pick(0, 'cover', 'archer')).toBe('skill_unknown');
  expect((await getMap()).skills).toEqual([{ unit: 'shieldbearer', picks: ['cover', 'stop'], changes: 1 }]);
  // Nobody else has them.
  expect((await getMap(B)).skills).toEqual([]);
});

it('a fight takes the skills he had when he entered', async () => {
  await setup();
  await level(4);
  await pick(0, 'shove');
  const camp = (await getMap()).camps?.camps[0];
  if (!camp) throw new Error('no camps');
  const r = await post('camps/start', { slot: camp.slot, goal: camp.goal, army: den.share(den.SQUADS, 100) });
  expect(r.statusCode, r.body).toBe(200);
  const shields = (r.json() as CampOpening).setup.troops.find((t) => t.squad === den.DEN_SQUAD.shieldbearer);
  expect(shields?.skills).toEqual(['shove']);
});

it('a season without them has no such thing', async () => {
  await setup(false);
  await level(4);
  const map = await getMap();
  expect([map.skills, map.season.skills]).toEqual([undefined, undefined]);
  expect(await pick(0, 'cover')).toBe('skill_closed');
});
