import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { drainPushOutbox, enqueuePush, type PushSender } from './services/push.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };
const SUB = { endpoint: 'https://push.example/a', keys: { p256dh: 'p', auth: 'a' } };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;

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
  beforeEach(async () => {
    await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  });

  it('sends to every device, then marks the message sent', async () => {
    await subscribe();
    await subscribe({ endpoint: 'https://push.example/b', keys: { p256dh: 'p2', auth: 'a2' } });
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'b', url: '/' });

    const got: string[] = [];
    const send: PushSender = async (sub) => void got.push(sub.endpoint);
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(1);
    expect(got.sort()).toEqual(['https://push.example/a', 'https://push.example/b']);
    expect(await pending()).toBe(0);
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(0);
  });

  it('drops a device the push service says is gone', async () => {
    await subscribe();
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'b', url: '/' });
    const send: PushSender = async () => {
      throw Object.assign(new Error('gone'), { statusCode: 410 });
    };
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(0);
    expect(await db.query('select 1 from push_subscriptions')).toHaveLength(0);
    expect(await pending()).toBe(0);
  });

  it('retries after a temporary failure and gives up after five tries', async () => {
    await subscribe();
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'b', url: '/' });
    const failing: PushSender = async () => {
      throw new Error('boom');
    };
    for (let i = 0; i < 5; i += 1) await drainPushOutbox(db, failing, new Date(clock));
    expect(await pending()).toBe(1); // still unsent, but...
    let calls = 0;
    const counting: PushSender = async () => void (calls += 1);
    expect(await drainPushOutbox(db, counting, new Date(clock))).toBe(0);
    expect(calls).toBe(0); // ...no longer tried

    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'b2', url: '/' });
    expect(await drainPushOutbox(db, counting, new Date(clock))).toBe(1);
  });

  it('holds back pushes while the game is open, and sends again once it is closed', async () => {
    await subscribe();
    const presence = (active: boolean) =>
      app.inject({ method: 'PUT', url: '/presence', headers, payload: { active } });
    expect((await presence(true)).statusCode).toBe(204);

    let calls = 0;
    const send: PushSender = async () => void (calls += 1);
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'open', url: '/' });
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(0);
    expect(calls).toBe(0);
    expect(await pending()).toBe(0); // done, not retried later
    const [row] = await db.query<{ last_error: string }>('select last_error from push_outbox');
    expect(row?.last_error).toBe('in_app');

    // A report that stopped arriving (phone killed the app) expires on its own.
    clock += 76_000;
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'stale', url: '/' });
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(1);

    await presence(true);
    await presence(false);
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'closed', url: '/' });
    expect(await drainPushOutbox(db, send, new Date(clock))).toBe(1);
    expect(calls).toBe(2);
  });

  it('needs login to report presence', async () => {
    const res = await app.inject({ method: 'PUT', url: '/presence', payload: { active: true } });
    expect(res.statusCode).toBe(401);
  });

  it('marks a message done when the player has no devices', async () => {
    await enqueuePush(db, USER, { kind: 'other', title: 't', body: 'b', url: '/' });
    const send: PushSender = async () => {
      throw new Error('must not be called');
    };
    await drainPushOutbox(db, send, new Date(clock));
    expect(await pending()).toBe(0);
  });

  const battle = (won: boolean) =>
    enqueuePush(db, USER, { kind: 'battle', title: 'معركة خلصت', body: 'b', url: '/', data: { won } });
  const drainInto = (got: string[], tags: (string | undefined)[] = []) =>
    drainPushOutbox(
      db,
      async (_sub, p) => {
        got.push(p.title);
        tags.push(p.tag);
      },
      new Date(clock),
    );

  it('holds further battles for half an hour, then sends one summary until the game is opened', async () => {
    await subscribe();
    const got: string[] = [];
    const tags: (string | undefined)[] = [];
    await battle(true);
    await drainInto(got, tags);
    await battle(false);
    clock += 10 * 60_000;
    await drainInto(got, tags);
    expect(got).toEqual(['معركة خلصت']);
    expect(await pending()).toBe(1);
    clock += 20 * 60_000;
    await battle(true);
    await drainInto(got, tags);
    expect(got).toEqual(['معركة خلصت', '3 معارك خلصت']);
    expect(tags).toEqual(['battle', 'battle']);

    clock += 60_000;
    for (const active of [true, false])
      await app.inject({ method: 'PUT', url: '/presence', headers, payload: { active } });
    clock += 3_600_000;
    await battle(true);
    await drainInto(got);
    expect(got.at(-1)).toBe('معركة خلصت'); // the count starts over
  });

  it('forgets what was waiting once the game is opened', async () => {
    await subscribe();
    const got: string[] = [];
    await battle(true);
    await drainInto(got);
    await battle(true);
    await drainInto(got);
    for (const active of [true, false])
      await app.inject({ method: 'PUT', url: '/presence', headers, payload: { active } });
    clock += 3_600_000;
    await drainInto(got);
    expect(got).toHaveLength(1);
    expect(await pending()).toBe(0);
  });

  it('keeps the chosen level and applies it', async () => {
    await subscribe();
    const level = (payload?: object) =>
      app.inject({
        method: payload ? 'PUT' : 'GET',
        url: '/push/level',
        headers,
        ...(payload && { payload }),
      });
    const build = () => enqueuePush(db, USER, { kind: 'build', title: 'البنا خلص', body: 'b', url: '/' });
    const got: string[] = [];
    expect((await level()).json()).toEqual({ level: 'important' });
    await build();
    await drainInto(got);
    expect(got).toEqual([]);
    expect(await pending()).toBe(0);
    expect((await level({ level: 'loud' })).statusCode).toBe(400);
    expect((await level({ level: 'all' })).statusCode).toBe(204);
    expect((await level()).json()).toEqual({ level: 'all' });
    await build();
    await drainInto(got);
    expect(got).toEqual(['البنا خلص']);
  });
});
