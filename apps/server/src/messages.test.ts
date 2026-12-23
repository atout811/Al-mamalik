import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { MESSAGES, type MessagePage, type MessageThreadsView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { seedActiveSeason, type SeededSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const OUTSIDER = '44444444-4444-4444-8444-444444444444';
const START = Date.UTC(2026, 11, 2, 10);
let db: TestDb;
let app: FastifyInstance;
let season: SeededSeason;
let now: number;
let n = 0;
const uuid = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
const kid = (i: number) => season.kingdoms[i]?.id ?? '';

beforeEach(async () => {
  now = START;
  db = await createTestDb();
  app = buildApp({ db, now: () => now, verifyToken: async (id) => ({ id }) });
  const players = [
    { id: A, name: 'كريم' },
    { id: B, name: 'منى' },
    { id: C, name: 'علي' },
  ];
  for (const p of [...players, { id: OUTSIDER, name: 'غريب' }]) {
    await db.addAuthUser(p.id);
    await db.query('insert into players (id, display_name) values ($1, $2)', [p.id, p.name]);
  }
  season = await seedActiveSeason(db, players, now);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const call = (who: string, method: 'GET' | 'POST', path: string, payload?: object) =>
  app.inject({
    method,
    url: `/rooms/${season.roomId}/messages${path}`,
    headers: { authorization: `Bearer ${who}` },
    ...(payload ? { payload } : {}),
  });
const send = (who: string, to: string, text: string, clientId = uuid()) =>
  call(who, 'POST', `/${to}`, { text, clientId });
const threads = async (who: string) =>
  (await call(who, 'GET', '')).json<{ messages: MessageThreadsView }>().messages;
const page = async (who: string, peer: string, q = '') =>
  (await call(who, 'GET', `/${peer}${q}`)).json<{ page: MessagePage }>().page;
const pushes = () =>
  db.query<{ player_id: string; title: string; body: string; url: string }>(
    'select player_id, title, body, url from push_outbox order by id',
  );

it('delivers a message to both sides and to nobody else', async () => {
  expect((await send(A, kid(1), ' نهجم على علي\nالليلة؟ ')).statusCode).toBe(200);
  await send(B, kid(0), 'موافق');
  expect((await page(B, kid(0))).messages.map((m) => [m.mine, m.text])).toEqual([
    [false, 'نهجم على علي الليلة؟'],
    [true, 'موافق'],
  ]);
  expect((await threads(A)).threads).toMatchObject([{ kingdomId: kid(1), unread: 1, last: { mine: false } }]);
  expect(await threads(C)).toEqual({ threads: [], unread: 0 });
  expect((await page(C, kid(0))).messages).toEqual([]);
  expect((await page(C, kid(1))).messages).toEqual([]);
  for (const path of ['', `/${kid(0)}`]) expect((await call(OUTSIDER, 'GET', path)).statusCode).toBe(404);
  expect((await send(OUTSIDER, kid(0), 'أهلا')).statusCode).toBe(404);
});

it('marks only what I received, up to the message I saw', async () => {
  await send(A, kid(1), 'واحد');
  const seen = (await page(B, kid(0))).messages[0]?.id ?? 0;
  await send(A, kid(1), 'اتنين');
  await send(C, kid(1), 'تلاتة');
  expect((await threads(B)).unread).toBe(3);
  // The sender cannot mark their own message as read by the other side.
  await call(A, 'POST', `/${kid(1)}/read`, { upTo: seen });
  expect((await threads(B)).unread).toBe(3);
  const after = await call(B, 'POST', `/${kid(0)}/read`, { upTo: seen });
  expect(after.json<{ messages: MessageThreadsView }>().messages.unread).toBe(2);
});

it('sends one push per unread burst, without the text, and never twice for a retry', async () => {
  const id = uuid();
  const first = await send(A, kid(1), 'السر', id);
  const again = await send(A, kid(1), 'السر', id);
  expect(again.json()).toEqual(first.json());
  await send(A, kid(1), 'كمان');
  expect((await page(A, kid(1))).messages).toHaveLength(2);
  let out = await pushes();
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ player_id: B, url: `/?chat=${kid(0)}` });
  expect(`${out[0]?.title}${out[0]?.body}`).not.toContain('السر');
  await call(B, 'POST', `/${kid(0)}/read`, { upTo: 1_000_000 });
  await send(A, kid(1), 'تاني');
  out = await pushes();
  expect(out).toHaveLength(2);
});

it('pages back through a long conversation', async () => {
  for (let i = 0; i < MESSAGES.pageSize + 3; i++) {
    if (i % MESSAGES.perMinute === 0) now += 61_000;
    expect((await send(A, kid(1), `م${i}`)).statusCode).toBe(200);
  }
  const latest = await page(A, kid(1));
  expect(latest.more).toBe(true);
  expect(latest.messages).toHaveLength(MESSAGES.pageSize);
  const older = await page(A, kid(1), `?before=${latest.messages[0]?.id}`);
  expect(older.more).toBe(false);
  expect(older.messages.map((m) => m.text)).toEqual(['م0', 'م1', 'م2']);
  expect((await call(A, 'GET', `/${kid(1)}?before=x`)).statusCode).toBe(400);
});

it('refuses bad recipients, bad text, floods and a finished season', async () => {
  expect((await send(A, kid(0), 'لنفسي')).statusCode).toBe(404);
  expect((await send(A, uuid(), 'مين')).statusCode).toBe(404);
  expect((await send(A, kid(1), '  ')).statusCode).toBe(400);
  expect((await send(A, kid(1), 'ا'.repeat(MESSAGES.maxLength + 1))).statusCode).toBe(400);
  now += 61_000;
  for (let i = 0; i < MESSAGES.perMinute; i++) await send(A, kid(1), 'زن');
  expect((await send(A, kid(1), 'زن')).statusCode).toBe(429);
  await db.query('update seasons set ends_at = $2 where id = $1', [
    season.seasonId,
    new Date(now).toISOString(),
  ]);
  expect((await send(B, kid(0), 'متأخر')).statusCode).toBe(409);
  // What was said stays readable.
  expect((await page(B, kid(0))).messages.length).toBeGreaterThan(0);
});
