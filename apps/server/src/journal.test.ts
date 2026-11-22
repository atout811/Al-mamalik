import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildSeconds, nextJournalAt } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { dailyJournal } from './services/journal.ts';
import { seasonEndsAt } from '@mamalik/shared';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const STARTS = Date.UTC(2026, 10, 23, 7); // 09:00 Cairo
const USER = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';
let seasonId = '';

const journals = async () => app.inject({ method: 'GET', url: `/seasons/${seasonId}/journals`, headers });

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await db.addAuthUser(STRANGER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'a',
  }));
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
});

afterEach(async () => {
  await app.close();
  await db.close();
});

const pending = () =>
  db.query<{ fires_at: Date }>(
    `select fires_at from scheduled_events where type = 'daily_journal' and status = 'pending' order by fires_at`,
  );

describe('daily journal', () => {
  it('is scheduled at season creation for the next 09:00 Cairo', async () => {
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fires_at.getTime()).toBe(nextJournalAt(STARTS));
  });

  it('publishes once, tells players, schedules the next day, and is safe to run again', async () => {
    // A bandit region falls to 20 spearmen during the first day.
    const view = (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
    await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/builds`,
      headers,
      payload: { regionId: view.capitalRegionId, type: 'barracks' },
    });
    clock += (buildSeconds('barracks', 1) + 1) * SECOND;
    await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/training`,
      headers,
      payload: { unit: 'spearman', count: 20 },
    });
    clock += (20 * 60 + 1) * SECOND;
    const map = (await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers })).json().map;
    const target = map.regions.find((r: { ownerKingdomId: string | null }) => r.ownerKingdomId === null).id;
    await db.query(`update regions set neutral_garrison = '{"spearman":3}'::jsonb where id = $1`, [target]);
    const march = await app.inject({
      method: 'POST',
      url: `/kingdoms/${kingdomId}/marches`,
      headers,
      payload: { fromRegionId: view.capitalRegionId, targetRegionId: target, units: { spearman: 20 } },
    });
    expect(march.statusCode).toBe(201);

    const at = nextJournalAt(STARTS);
    clock = at;
    await processDueEvents(db, at);

    const res = await journals();
    expect(res.statusCode).toBe(200);
    const list = res.json().journals;
    expect(list).toHaveLength(1);
    expect(list[0].dayNumber).toBe(2);
    expect(list[0].groupText).toContain('جرنال الممالك — اليوم 2');
    expect(list[0].groupText).toContain('مملكة مملكتي');
    expect(list[0].groupText).toContain('واخدت الإقليم');
    expect(list[0].myText).toContain('مملكتي');
    expect(list[0].myText).toContain('خلص تدريب 20 حامل رمح');
    expect(list[0].myText).toContain('🏗️');

    const pushes = await db.query<{ n: number }>(
      `select count(*)::int as n from push_outbox where title = 'جرنال الممالك'`,
    );
    expect(pushes[0]?.n).toBe(3);

    const next = await pending();
    expect(next).toHaveLength(1);
    expect(next[0]?.fires_at.getTime()).toBe(nextJournalAt(at));

    // Retry of the same firing: no second entry, no second push.
    await db.transaction((tx) => dailyJournal(tx, { seasonId }, at));
    expect((await journals()).json().journals).toHaveLength(1);
    const again = await db.query<{ n: number }>(
      `select count(*)::int as n from push_outbox where title = 'جرنال الممالك'`,
    );
    expect(again[0]?.n).toBe(3);
  });

  it('stops scheduling after the season ends', async () => {
    clock = seasonEndsAt(STARTS, 14);
    await processDueEvents(db, clock);
    expect(await pending()).toHaveLength(0);
    expect((await journals()).json().journals.length).toBeGreaterThanOrEqual(2);
  });

  it('hides the journals from people outside the season', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/seasons/${seasonId}/journals`,
      headers: { authorization: `Bearer user:${STRANGER}` },
    });
    expect(res.statusCode).toBe(404);
  });
});
