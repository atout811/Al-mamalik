import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { BATTLE_LIVE, type SiegeLog } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { finishBattle } from './services/battle.ts';
import { processDueEvents } from './services/events.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7); // 09:00 Cairo
const MIN = 60_000;
const USERS = {
  a: '11111111-1111-4111-8111-111111111111',
  b: '22222222-2222-4222-8222-222222222222',
  c: '33333333-3333-4333-8333-333333333333',
  d: '44444444-4444-4444-8444-444444444444',
};
type Who = keyof typeof USERS;

const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (user: string) => ({ authorization: `Bearer user:${user}` });

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let seasonId = '';
const ids: Record<Who, string> = { a: '', b: '', c: '', d: '' };

interface View {
  capitalRegionId: string;
  armies: { id: string; status: string; arrivesAt: number | null }[];
  battles: { id: string; result: string }[];
  vassalage: unknown;
  liveBattles: { id: string; role: string; capital: boolean; startedAt: number; endsAt: number }[];
}
const get = async (k: Who): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${ids[k]}`, headers: as(USERS[k]) })).json().kingdom;
const live = (k: Who, battleId: string) =>
  app.inject({ method: 'GET', url: `/battles/${battleId}/live`, headers: as(USERS[k]) });

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  for (const [k, id] of Object.entries(USERS)) {
    await db.addAuthUser(id);
    await app.inject({ method: 'PUT', url: '/me', headers: as(id), payload: { displayName: k } });
  }
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 'a',
  }));
  for (const [k, id] of Object.entries(USERS)) {
    ids[k as Who] = (
      await app.inject({
        method: 'POST',
        url: `/seasons/${seasonId}/join`,
        headers: as(id),
        payload: { kingdomName: `مملكة ${k}` },
      })
    ).json().kingdomId as string;
  }
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
});

afterEach(async () => {
  await app.close();
  await db.close();
});

/** A sends an army at B's capital and the clock moves just past its arrival: the fight has started. */
async function startFight(): Promise<{ battleId: string; startedAt: number; endsAt: number }> {
  const a = await get('a');
  const b = await get('b');
  const units = { spearman: 80, archer: 20 };
  await db.query(
    `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
    [seasonId, ids.b, b.capitalRegionId, JSON.stringify({ spearman: 50, archer: 30 })],
  );
  await db.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
    ids.a,
    a.capitalRegionId,
  ]);
  await db.query(
    `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
    [seasonId, ids.a, a.capitalRegionId, JSON.stringify(units)],
  );
  await db.query('delete from region_adjacency where season_id = $1', [seasonId]);
  const pair = [a.capitalRegionId, b.capitalRegionId].sort();
  await db.query('insert into region_adjacency (season_id, region_a, region_b) values ($1, $2, $3)', [
    seasonId,
    ...pair,
  ]);
  const res = await app.inject({
    method: 'POST',
    url: `/kingdoms/${ids.a}/marches`,
    headers: as(USERS.a),
    payload: { fromRegionId: a.capitalRegionId, targetRegionId: b.capitalRegionId, units },
  });
  expect(res.statusCode).toBe(201);
  const arrives = (await get('a')).armies.find((x) => x.status === 'marching')?.arrivesAt ?? 0;
  clock = arrives + 1000;
  const view = await get('a');
  const battle = view.liveBattles[0];
  if (!battle) throw new Error('no live battle');
  return { battleId: battle.id, startedAt: battle.startedAt, endsAt: battle.endsAt };
}

describe('live battles', () => {
  it('computes the whole log at the start and holds the outcome until the end', async () => {
    const { battleId, startedAt, endsAt } = await startFight();
    const [row] = await db.query<{ status: string; captured: boolean; log: SiegeLog }>(
      'select status, captured, log from battles where id = $1',
      [battleId],
    );
    expect(row?.status).toBe('running');
    expect(row?.captured).toBe(false);
    expect(row?.log.version).toBe(2);
    expect(row?.log.events.length).toBeGreaterThan(5);
    // A capital siege lasts at least the configured minimum of game time (the truce may stretch it).
    expect(endsAt - startedAt).toBeGreaterThanOrEqual(BATTLE_LIVE.capital.minMinutes * MIN);
    // Nothing applied yet: B is no vassal, A's army is still in the field, no report exists.
    const b = await get('b');
    expect(b.vassalage).toBeNull();
    expect(b.battles).toHaveLength(0);
    expect((await get('a')).armies.some((x) => x.status === 'marching')).toBe(true);
    expect(b.liveBattles[0]).toMatchObject({ id: battleId, role: 'defender', capital: true });
  });

  it('serves the log only up to the clock, with no outcome', async () => {
    const { battleId, startedAt, endsAt } = await startFight();
    clock = startedAt + Math.floor((endsAt - startedAt) / 3);
    const early = (await live('b', battleId)).json();
    expect(early.battle.done).toBe(false);
    expect(early.log.live).toBe(true);
    expect(early.result).toBeUndefined();
    expect(early.log.attackerAfter).toEqual(early.log.attackerBefore);
    expect((early.log.events as { t: number }[]).every((e) => e.t <= early.tick)).toBe(true);
    expect((early.log.events as { type: string }[]).some((e) => e.type === 'end')).toBe(false);
    clock = startedAt + Math.floor(((endsAt - startedAt) * 2) / 3);
    const later = (await live('b', battleId)).json();
    expect(later.tick).toBeGreaterThan(early.tick);
    expect(later.tick).toBeLessThan(later.log.endTick);
    expect(later.log.events.length).toBeGreaterThanOrEqual(early.log.events.length);
  });

  it('shows a running battle to the attacker, the defender and pact partners, never to strangers', async () => {
    const { battleId } = await startFight();
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, offered_until, accepted_at, ends_at, created_at)
       values ($1, $2, $3, 48, 'active', $4, $5, $6, $5)`,
      [
        seasonId,
        ids.d,
        ids.b,
        new Date(STARTS).toISOString(),
        new Date(STARTS).toISOString(),
        new Date(STARTS + 10 * 24 * 3_600_000).toISOString(),
      ],
    );
    expect((await live('a', battleId)).statusCode).toBe(200);
    expect((await live('b', battleId)).statusCode).toBe(200);
    const ally = await live('d', battleId);
    expect(ally.statusCode).toBe(200);
    expect(ally.json().battle.role).toBe('ally');
    expect((await get('d')).liveBattles.map((x) => x.id)).toEqual([battleId]);
    // A stranger sees nothing, not even that the battle exists.
    expect((await live('c', battleId)).statusCode).toBe(404);
    expect((await get('c')).liveBattles).toEqual([]);
  });

  it('applies the result at the end, once, and the same view then serves the whole replay', async () => {
    const { battleId, endsAt } = await startFight();
    const [before] = await db.query<{ log: SiegeLog; result: string }>(
      'select log, result from battles where id = $1',
      [battleId],
    );
    clock = endsAt + 1000;
    const b = await get('b'); // processes the due battle_end
    expect(b.liveBattles).toEqual([]);
    expect(b.battles).toHaveLength(1);
    expect(b.battles[0]?.result).toBe(before?.result);
    expect(b.vassalage !== null).toBe(before?.result === 'attacker_won');
    const [done] = await db.query<{ status: string; log: SiegeLog; pending: unknown }>(
      'select status, log, pending from battles where id = $1',
      [battleId],
    );
    expect(done?.status).toBe('done');
    expect(done?.log).toEqual(before?.log); // computed once, never recomputed
    expect(done?.pending).toBeNull();

    // Running the end again changes nothing.
    await processDueEvents(db, clock);
    await db.transaction((tx) => finishBattle(tx, { battleId }, clock));
    expect(await db.query('select 1 from battles where id = $1', [battleId])).toHaveLength(1);
    expect((await get('b')).battles).toHaveLength(1);

    const replay = (await live('a', battleId)).json();
    expect(replay.battle.done).toBe(true);
    expect(replay.result).toBe(before?.result);
    expect(replay.log.live).toBeUndefined();
    expect(replay.log.events.at(-1).type).toBe('end');
    expect((await live('c', battleId)).statusCode).toBe(404);
  });
});
