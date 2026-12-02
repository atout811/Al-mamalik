import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ARENA,
  BATTLE_SIM,
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  TrainingCommand,
  simulateBattle,
  type JournalData,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { compareTraining, recordBattle } from './services/battles.ts';
import { completeJournal } from './services/journal.ts';
import { seedActiveSeason, type SeededSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 11, 2, 7);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (id: string) => ({ authorization: `Bearer user:${id}` });

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let seeded: SeededSeason;

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, newSeed: () => 'fixed-seed' });
  for (const [id, name] of [
    [A, 'أ'],
    [B, 'ب'],
    [C, 'ج'],
  ] as const) {
    await db.addAuthUser(id);
    await app.inject({ method: 'PUT', url: '/me', headers: as(id), payload: { displayName: name } });
  }
  seeded = await seedActiveSeason(
    db,
    [A, B, C].map((id, i) => ({ id, name: `مملكة ${i + 1}` })),
    STARTS,
  );
});
afterEach(() => db.close());

const train = (id: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: `/rooms/${seeded.roomId}/training`, headers: as(id), payload });

describe('stored battles and their replay', () => {
  it('stores seed and log; the two sides read the replay, nobody else, and never the seed', async () => {
    const { result, log } = simulateBattle(
      SAMPLE_FORMATION,
      DUMMY_ARMIES.archers.side,
      { terrain: 'river' },
      7,
    );
    const id = await recordBattle(db, {
      seasonId: seeded.seasonId,
      kind: 'march',
      regionId: seeded.neutralRegionId,
      attackerKingdomId: seeded.kingdoms[0]?.id ?? '',
      defenderKingdomId: seeded.kingdoms[1]?.id ?? '',
      goal: 'occupy',
      winner: result.winner,
      effect: { occupied: result.winner === 'attacker' },
      seed: 'secret-7',
      log,
      foughtAt: STARTS,
    });
    const [row] = await db.query<{ seed: string; sim_version: number }>(
      'select seed, sim_version from battles where id = $1',
      [id],
    );
    expect(row).toEqual({ seed: 'secret-7', sim_version: BATTLE_SIM.simVersion });

    for (const who of [A, B]) {
      const res = await app.inject({ method: 'GET', url: `/battles/${id}`, headers: as(who) });
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain('secret-7');
      const b = res.json().battle;
      expect(b.regionName).toBe('أرض محايدة');
      expect(b.defender).toEqual({ name: 'مملكة 2', color: 1 });
      expect(b.log).toEqual(JSON.parse(JSON.stringify(log)));
    }
    expect((await app.inject({ method: 'GET', url: `/battles/${id}`, headers: as(C) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/battles/${id}` })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/battles/nope', headers: as(A) })).statusCode).toBe(404);
  });
});

describe('training arena', () => {
  it('compares formations with the same server seed and conditions', async () => {
    const original = [{ unit: 'levy' as const, size: 20, col: 0, row: 0 }];
    const revised = [{ unit: 'levy' as const, size: 20, col: 1, row: 2 }];
    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${seeded.roomId}/training/compare`,
      headers: as(A),
      payload: { dummy: 'balanced', terrain: 'forest', original, revised },
    });
    expect(res.statusCode).toBe(200);
    const result = res.json();
    const stored = await db.query<{ seed: string }>('select seed from battles where id in ($1, $2)', [
      result.original.id,
      result.revised.id,
    ]);
    expect(stored.map((row) => row.seed)).toEqual(['fixed-seed', 'fixed-seed']);
    for (const [key, squads] of [
      ['original', original],
      ['revised', revised],
    ] as const) {
      const expected = simulateBattle(
        { squads },
        DUMMY_ARMIES.balanced.side,
        { terrain: 'forest', fortLevel: 0 },
        'fixed-seed',
      );
      expect(result[key].log).toEqual(JSON.parse(JSON.stringify(expected.log)));
      expect(result[key]).not.toHaveProperty('seed');
    }
    const bad = await app.inject({
      method: 'POST',
      url: `/rooms/${seeded.roomId}/training/compare`,
      headers: as(A),
      payload: { dummy: 'balanced', original, revised: [] },
    });
    expect(bad.statusCode).toBe(400);
    expect(await db.query('select id from battles')).toHaveLength(2);
  });

  it('rolls back both runs if the second insert fails', async () => {
    const command = TrainingCommand.parse({ dummy: 'balanced' });
    let inserts = 0;
    const failingDb = {
      ...db,
      transaction: <T>(fn: Parameters<typeof db.transaction<T>>[0]) =>
        db.transaction((tx) =>
          fn({
            query: async (sql, params) => {
              if (sql.includes('insert into battles') && ++inserts === 2)
                throw new Error('second insert failed');
              return tx.query(sql, params);
            },
          }),
        ),
    };
    await expect(
      compareTraining(failingDb, seeded.kingdoms[0]?.id ?? '', command, command, STARTS, 'seed'),
    ).rejects.toThrow('second insert failed');
    expect(await db.query('select id from battles')).toHaveLength(0);
  });

  it('does not change daily standings or journal battle counts', async () => {
    await db.transaction((tx) => completeJournal(tx, { seasonId: seeded.seasonId }, STARTS));
    const [before] = await db.query<{ data: JournalData }>('select data from chronicle_entries');
    const squads = [{ unit: 'levy', size: 20, col: 0, row: 0 }];
    const res = await app.inject({
      method: 'POST',
      url: `/rooms/${seeded.roomId}/training/compare`,
      headers: as(A),
      payload: { dummy: 'balanced', original: squads, revised: squads },
    });
    expect(res.statusCode).toBe(200);
    await db.transaction((tx) =>
      completeJournal(tx, { seasonId: seeded.seasonId }, STARTS + 24 * 60 * 60 * 1000),
    );
    const rows = await db.query<{ data: JournalData }>(
      'select data from chronicle_entries order by published_at',
    );
    expect(rows[1]?.data.ranking).toEqual(before?.data.ranking);
    expect(rows[1]?.data.battleTotal).toBe(0);
  });

  it('runs the sample army against a dummy and returns a training replay', async () => {
    const res = await train(A, { dummy: 'balanced', terrain: 'forest' });
    expect(res.statusCode).toBe(200);
    const b = res.json().battle;
    expect(b.kind).toBe('training');
    expect(b.regionName).toBeNull();
    expect(b.defender).toEqual({ name: null, color: null });
    expect(b.effect).toEqual({ dummy: 'balanced' });
    const expected = simulateBattle(
      SAMPLE_FORMATION,
      DUMMY_ARMIES.balanced.side,
      { terrain: 'forest', fortLevel: 0 },
      'fixed-seed',
    );
    expect(b.log).toEqual(JSON.parse(JSON.stringify(expected.log)));
    expect(b.winner).toBe(expected.result.winner);

    const [row] = await db.query<{ kind: string; region_id: string | null; seed: string }>(
      'select kind, region_id, seed from battles where id = $1',
      [b.id],
    );
    expect(row).toEqual({ kind: 'training', region_id: null, seed: 'fixed-seed' });

    // Listed, replayable and shareable like any battle.
    const list = (
      await app.inject({ method: 'GET', url: `/rooms/${seeded.roomId}/battles`, headers: as(A) })
    ).json();
    expect(list.battles).toHaveLength(1);
    expect(list.battles[0]).toMatchObject({ id: b.id, kind: 'training', role: 'attacker' });
    expect((await app.inject({ method: 'GET', url: `/battles/${b.id}`, headers: as(A) })).statusCode).toBe(
      200,
    );
    const share = await app.inject({ method: 'POST', url: `/battles/${b.id}/share`, headers: as(A) });
    const shared = await app.inject({ method: 'GET', url: `/shared/${share.json().token}` });
    expect(shared.json().battle.kind).toBe('training');
    const page = await app.inject({ method: 'GET', url: `/s/${share.json().token}` });
    expect(page.body).toContain('ساحة التدريب');
  });

  it('uses my own formation when given, and fort pieces on the walled dummy', async () => {
    const squads = [
      { unit: 'swordsman', size: 30, col: 0, row: 1 },
      { unit: 'swordsman', size: 30, col: 0, row: 2 },
      { unit: 'swordsman', size: 30, col: 0, row: 3 },
      { unit: 'archer', size: 20, col: 1, row: 2 },
      { unit: 'levy', size: 20, col: null, row: null },
    ];
    const b = (await train(A, { dummy: 'walled', squads })).json().battle;
    expect(b.log.squads.filter((s: { side: string }) => s.side === 'attacker')).toHaveLength(5);
    expect(b.log.pieces.map((p: { kind: string }) => p.kind).sort()).toEqual([
      'tower',
      'wall',
      'wall',
      'wall',
    ]);
    expect(b.log.terrain).toBe('plain');
  });

  it('refuses bad formations, unknown dummies, strangers and seasons not running', async () => {
    expect((await train(A, { dummy: 'dragons' })).statusCode).toBe(400);
    const clash = [
      { unit: 'levy', size: 5, col: 0, row: 0 },
      { unit: 'levy', size: 5, col: 0, row: 0 },
    ];
    expect((await train(A, { dummy: 'horde', squads: clash })).statusCode).toBe(400);
    expect(
      (await train(A, { dummy: 'horde', squads: [{ unit: 'levy', size: 5, col: 3, row: 0 }] })).statusCode,
    ).toBe(400);
    expect(
      (await train(A, { dummy: 'horde', squads: [{ unit: 'levy', size: 999, col: 0, row: 0 }] })).statusCode,
    ).toBe(400);
    expect(
      (await train(A, { dummy: 'horde', squads: [{ unit: 'levy', size: 5, col: null, row: null }] }))
        .statusCode,
    ).toBe(400);
    const outsider = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await db.addAuthUser(outsider);
    await app.inject({ method: 'PUT', url: '/me', headers: as(outsider), payload: { displayName: 'د' } });
    expect((await train(outsider, { dummy: 'horde' })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'POST', url: `/rooms/${seeded.roomId}/training`, payload: {} })).statusCode,
    ).toBe(401);
  });

  it('is rate limited per player and keeps only the latest training battles', async () => {
    for (let i = 0; i < ARENA.trainingPerMinute; i++)
      expect((await train(A, { dummy: 'horde' })).statusCode).toBe(200);
    expect((await train(A, { dummy: 'horde' })).statusCode).toBe(429);
    expect((await train(B, { dummy: 'horde' })).statusCode).toBe(200);
    for (let round = 0; round < 4; round++) {
      clock += 61_000;
      for (let i = 0; i < ARENA.trainingPerMinute; i++) await train(A, { dummy: 'horde' });
    }
    const [n] = await db.query<{ n: number }>(
      `select count(*)::int as n from battles where kind = 'training' and attacker_kingdom_id = $1`,
      [seeded.kingdoms[0]?.id],
    );
    expect(n?.n).toBe(ARENA.trainingKept);
  });
});
