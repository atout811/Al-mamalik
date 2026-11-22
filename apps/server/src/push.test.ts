import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildSeconds } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { drainPushOutbox, enqueuePush, type PushSender } from './services/push.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };
const SUB = { endpoint: 'https://push.example/a', keys: { p256dh: 'p', auth: 'a' } };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';

const subscribe = (sub = SUB) =>
  app.inject({ method: 'PUT', url: '/push/subscription', headers, payload: sub });

const pending = async () =>
  (await db.query<{ n: number }>('select count(*)::int as n from push_outbox where sent_at is null'))[0]?.n;

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, vapidPublicKey: 'PUBKEY' });
  await db.addAuthUser(USER);
});

afterEach(async () => {
  await app.close();
  await db.close();
});

async function joinSeason() {
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'p',
  });
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS);
}

describe('push routes', () => {
  it('serves the public key without login', async () => {
    const res = await app.inject({ method: 'GET', url: '/push/key' });
    expect(res.json()).toEqual({ publicKey: 'PUBKEY' });
  });

  it('needs login and a profile, then stores and removes a device', async () => {
    expect((await app.inject({ method: 'PUT', url: '/push/subscription', payload: SUB })).statusCode).toBe(
      401,
    );
    expect((await subscribe()).statusCode).toBe(404);

    await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
    expect((await subscribe()).statusCode).toBe(204);
    expect((await subscribe()).statusCode).toBe(204); // same device again: no duplicate
    expect(await db.query('select 1 from push_subscriptions')).toHaveLength(1);

    const del = await app.inject({
      method: 'DELETE',
      url: '/push/subscription',
      headers,
      payload: { endpoint: SUB.endpoint },
    });
    expect(del.statusCode).toBe(204);
    expect(await db.query('select 1 from push_subscriptions')).toHaveLength(0);
  });

  it('rejects a malformed subscription', async () => {
    await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
    const res = await subscribe({ endpoint: 'nope', keys: { p256dh: '', auth: '' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('outbox', () => {
  beforeEach(joinSeason);

  it('queues a notification when a build finishes, once, even if processed twice', async () => {
    const [region] = await db.query<{ id: string }>(
      `select id from regions where owner_kingdom_id = $1 and terrain = 'plains' and id <> (select capital_region_id from kingdoms where id = $1) limit 1`,
      [kingdomId],
    );
    const started = await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/builds`,
      headers,
      payload: { regionId: region?.id, type: 'farm' },
    });
    expect(started.statusCode).toBe(201);
    expect(await pending()).toBe(0);

    clock = STARTS + (buildSeconds('farm', 1) + 1) * 1000;
    expect(await processDueEvents(db, clock)).toBe(1);
    expect(await processDueEvents(db, clock)).toBe(0);
    const rows = await db.query<{ body: string }>('select body from push_outbox');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.body).toContain('مزرعة');
    expect(rows[0]?.body).toContain('مملكتي');
  });

  it('sends to every device, then marks the message sent', async () => {
    await subscribe();
    await subscribe({ endpoint: 'https://push.example/b', keys: { p256dh: 'p2', auth: 'a2' } });
    await enqueuePush(db, USER, { title: 't', body: 'b', url: '/' });

    const got: string[] = [];
    const send: PushSender = async (sub) => void got.push(sub.endpoint);
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(1);
    expect(got.sort()).toEqual(['https://push.example/a', 'https://push.example/b']);
    expect(await pending()).toBe(0);
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(0);
  });

  it('drops a device the push service says is gone', async () => {
    await subscribe();
    await enqueuePush(db, USER, { title: 't', body: 'b', url: '/' });
    const send: PushSender = async () => {
      throw Object.assign(new Error('gone'), { statusCode: 410 });
    };
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(0);
    expect(await db.query('select 1 from push_subscriptions')).toHaveLength(0);
    expect(await pending()).toBe(0);
  });

  it('retries after a temporary failure and gives up after five tries', async () => {
    await subscribe();
    await enqueuePush(db, USER, { title: 't', body: 'b', url: '/' });
    const failing: PushSender = async () => {
      throw new Error('boom');
    };
    for (let i = 0; i < 5; i += 1) await drainPushOutbox(db, failing, new Date(clock));
    expect(await pending()).toBe(1); // still unsent, but...
    let calls = 0;
    const counting: PushSender = async () => void (calls += 1);
    expect(await drainPushOutbox(db, counting, new Date(clock))).toBe(0);
    expect(calls).toBe(0); // ...no longer tried

    await enqueuePush(db, USER, { title: 't', body: 'b2', url: '/' });
    expect(await drainPushOutbox(db, counting, new Date(clock))).toBe(1);
  });

  it('marks a message done when the player has no devices', async () => {
    await enqueuePush(db, USER, { title: 't', body: 'b', url: '/' });
    const send: PushSender = async () => {
      throw new Error('must not be called');
    };
    await drainPushOutbox(db, send, new Date(clock));
    expect(await pending()).toBe(0);
  });
});
