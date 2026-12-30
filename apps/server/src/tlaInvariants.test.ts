/**
 * Regression tests reproducing the 7 game-logic bugs caught by TLA+ (TLC) model checking
 * (`GameMarchGarrison.tla` and `GameEconomyDiplomacy.tla`):
 *   1. Infinite cargo duplication on V6 return overflow (`depositCargo` never cleared `armies.cargo`).
 *   2. V6 18-barracks cap bypass when a second marching army arrives on a now-owned region.
 *   3. V6 18-barracks cap bypass on `moveArmy` and `completeArmyMove` fallback.
 *   4. `regionLoadV6` counting enemy `moving` troops & `completeArrivalV6` dropping occupation overflow.
 *   5. Protection-delayed army leaving `armies.arrives_at` stale (unrecallable & skipped by `recallPactArmies`).
 *   6. `orderUpgrade` spending gold/food without rescheduling `desertion`/`starvation`.
 *   7. `completeTrain` on a lost region calling `advanceBarracks` and starting queued foreign batches.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { setBattleSeedSource } from './services/battles.ts';
import { processDueEvents } from './services/events.ts';
import { armyUnits, regionTroops } from './services/armyRoster.ts';
import { regionLoadV6 } from './services/formationsV6.ts';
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
let kB = '';
let home = '';
let target = '';

async function setup(): Promise<void> {
  clock = T0;
  setBattleSeedSource(() => 'tla-invariants-seed');
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-tla-invariants' });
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
  kB = ((await getMap(B)).myKingdomId as string) ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neutral neighbour');
  home = pair.mine;
  target = pair.other;
}

afterEach(async () => {
  setBattleSeedSource(null);
  await db?.close();
});

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});
const total = (c: Record<string, number | undefined>) =>
  Object.values(c).reduce((n: number, v) => n + (v ?? 0), 0);

async function setGarrison(regionId: string, units: Record<string, number>) {
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}

async function garrisonOnlyTotal(regionId: string): Promise<number> {
  const [r] = await db.query<{ n: number }>(
    'select coalesce(sum(count), 0)::int as n from garrisons where region_id = $1',
    [regionId],
  );
  return r?.n ?? 0;
}

describe('TLA+ game-logic invariants', () => {
  it('1. InvNoCargoDuplication: returning overflow army clears cargo after deposit', async () => {
    await setup();
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, target]);
    await setGarrison(target, {});
    await db.query(
      'update kingdoms set food_amount = 1000, wood_amount = 1000, stone_amount = 1000, iron_amount = 1000, gold_amount = 1000, resources_updated_at = $2 where id = $1',
      [kB, new Date(clock).toISOString()],
    );
    await setGarrison(home, { swordsman: 12 });

    const r1 = await post('armies', {
      fromRegionId: home,
      targetRegionId: target,
      units: { swordsman: 6 },
      goal: 'raid',
      raidAction: 'loot',
    });
    expect(r1.statusCode).toBe(200);
    const { armyId, arrivesAt } = r1.json().army as { armyId: string; arrivesAt: number };

    // Fill all of A's owned regions to 150 so returning army overflows into a standing army.
    const ownRegions = await db.query<{ id: string }>('select id from regions where owner_kingdom_id = $1', [
      kA,
    ]);
    for (const r of ownRegions) await setGarrison(r.id, { shieldbearer: 150 });

    // Raid arrives and loots B.
    clock = arrivesAt + 1000;
    await run();
    const [ret] = await db.query<{ status: string; arrives_at: Date; cargo: Record<string, number> }>(
      'select status, arrives_at, cargo from armies where id = $1',
      [armyId],
    );
    expect(ret?.status).toBe('returning');
    const lootedTotal = Object.values(ret?.cargo ?? {}).reduce((a, b) => a + b, 0);
    expect(lootedTotal).toBeGreaterThan(0);

    // Army returns home; all regions are full, so overflow settles in the capital and cargo is cleared.
    clock =
      (ret as { status: string; arrives_at: Date; cargo: Record<string, number> }).arrives_at.getTime() +
      1000;
    await run();
    const [afterReturn] = await db.query<{ status: string; cargo: Record<string, number> }>(
      'select status, cargo from armies where id = $1',
      [armyId],
    );
    expect(afterReturn?.status).toBe('done');
    expect(afterReturn?.cargo).toEqual({});
    const [capRow] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kA],
    );
    expect(await garrisonOnlyTotal((capRow as { capital_region_id: string }).capital_region_id)).toBe(156);
  });

  it('2. InvGarrisonCap: second marching army arriving on already-occupied own region keeps non-capital <= 150 and overflows to capital', async () => {
    await setup();
    await setGarrison(target, {});
    await setGarrison(home, { swordsman: 150 });

    const m1 = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { swordsman: 60 },
        goal: 'occupy',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    const m2 = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { swordsman: 60 },
        goal: 'occupy',
      })
    ).json().army as { armyId: string; arrivesAt: number };

    // Process m1 first so target becomes owned by A, then fill target to 150 before m2 arrives.
    clock = m1.arrivesAt;
    // Delay m2 by 10s so m1 runs first
    await db.query(
      "update scheduled_events set fires_at = $2 where payload->>'armyId' = $1 and type = 'army_arrives'",
      [m2.armyId, new Date(m1.arrivesAt + 10_000).toISOString()],
    );
    await run();
    await setGarrison(target, { swordsman: 150 });
    // Fill all other A regions to 150 too
    const ownRegions = await db.query<{ id: string }>('select id from regions where owner_kingdom_id = $1', [
      kA,
    ]);
    for (const r of ownRegions) await setGarrison(r.id, { swordsman: 150 });

    clock = m1.arrivesAt + 15_000;
    await run();

    // Non-capital target must NEVER exceed 150 (garrison OR regionTroops); m2's 60 troops overflow into capital!
    const [capRow] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kA],
    );
    const capitalId = (capRow as { capital_region_id: string }).capital_region_id;
    expect(await garrisonOnlyTotal(target)).toBeLessThanOrEqual(150);
    expect(total(await regionTroops(db, target))).toBeLessThanOrEqual(150);
    expect(await garrisonOnlyTotal(capitalId)).toBe(210);
    expect(total(await armyUnits(db, m2.armyId))).toBe(0);
  });

  it('3. InvGarrisonCap: moveArmy checks 150 cap and completeArmyMove fallback overflows only to capital', async () => {
    await setup();
    const [capRow] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kA],
    );
    const capitalId = (capRow as { capital_region_id: string }).capital_region_id;
    const ownRegions = await db.query<{ id: string }>('select id from regions where owner_kingdom_id = $1', [
      kA,
    ]);
    // Find two adjacent own regions where destination `b` is not the capital
    const [adj] = await db.query<{ a: string; b: string }>(
      `select r1.id as a, r2.id as b from regions r1
       join region_adjacency e on r1.id in (e.region_a, e.region_b)
       join regions r2 on r2.id = case when e.region_a = r1.id then e.region_b else e.region_a end
       where r1.owner_kingdom_id = $1 and r2.owner_kingdom_id = $1 and r2.id <> $2 limit 1`,
      [kA, capitalId],
    );
    expect(adj).toBeDefined();
    await setGarrison((adj as { a: string; b: string }).a, { swordsman: 100 });
    await setGarrison((adj as { a: string; b: string }).b, { swordsman: 100 });

    // Move 40 troops from a -> b (allowed: 100 + 40 = 140 <= 150)
    const mv = await post('troops/move', {
      fromRegionId: (adj as { a: string; b: string }).a,
      toRegionId: (adj as { a: string; b: string }).b,
      units: { swordsman: 40 },
    });
    expect(mv.statusCode).toBe(200);
    const { armyId, arrivesAt } = mv.json().move as { armyId: string; arrivesAt: number };

    // While in transit, b is captured by B, and ALL of A's remaining regions are filled to 150!
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [
      kB,
      (adj as { a: string; b: string }).b,
    ]);
    for (const r of ownRegions)
      if (r.id !== (adj as { a: string; b: string }).b) await setGarrison(r.id, { shieldbearer: 150 });

    clock = arrivesAt + 1000;
    await run();

    // Every non-capital region stays <= 150; overflow 40 troops are conserved in capital!
    for (const r of ownRegions) {
      if (r.id !== (adj as { a: string; b: string }).b && r.id !== capitalId) {
        expect(await garrisonOnlyTotal(r.id)).toBeLessThanOrEqual(150);
        expect(total(await regionTroops(db, r.id))).toBeLessThanOrEqual(150);
      }
    }
    expect(await garrisonOnlyTotal(capitalId)).toBe(190);
    expect(total(await armyUnits(db, armyId))).toBe(0);
  });

  it('4. InvTroopConservation: enemy moving troops do not inflate regionLoadV6 or drop occupying attackers', async () => {
    await setup();
    // Give B target and an adjacent region b2
    const [b2] = await db.query<{ id: string }>(
      `select o.id from region_adjacency a join regions o on o.id = case when a.region_a = $1 then a.region_b else a.region_a end
       where $1 in (a.region_a, a.region_b) and o.id <> $2 and o.owner_kingdom_id is null limit 1`,
      [target, home],
    );
    expect(b2).toBeDefined();
    await db.query('update regions set owner_kingdom_id = $1 where id = any($2::uuid[])', [
      kB,
      [target, (b2 as { id: string }).id],
    ]);
    await setGarrison(target, {});
    await setGarrison((b2 as { id: string }).id, { swordsman: 100 });

    // B moves 100 troops from b2 -> target
    const bMove = await post(
      'troops/move',
      { fromRegionId: (b2 as { id: string }).id, toRegionId: target, units: { swordsman: 100 } },
      B,
    );
    expect(bMove.statusCode).toBe(200);

    // A fills all its regions to 150 and occupies target with 100 troops
    const ownRegions = await db.query<{ id: string }>('select id from regions where owner_kingdom_id = $1', [
      kA,
    ]);
    for (const r of ownRegions) await setGarrison(r.id, { swordsman: 150 });
    const aMarch = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { swordsman: 100 },
        goal: 'occupy',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    await setGarrison(home, { swordsman: 150 });

    // A arrives BEFORE B's move finishes
    await db.query("update scheduled_events set fires_at = $2 where payload->>'armyId' = $1", [
      bMove.json().move.armyId,
      new Date(aMarch.arrivesAt + HOUR).toISOString(),
    ]);
    clock = aMarch.arrivesAt + 1000;
    await run();

    // B's enemy moving troops must NOT count toward A's regionLoadV6, and all 100 of A's troops must be in target!
    expect(await regionLoadV6(db, target)).toBe(100);
    expect(total(await regionTroops(db, target))).toBe(100);
  });

  it('5. InvDelayedArmyRecallable: protection-delayed army updates arrives_at and can be recalled', async () => {
    await setup();
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, target]);
    await setGarrison(target, { shieldbearer: 12 });
    await setGarrison(home, { swordsman: 12 });

    const m1 = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { swordsman: 4 },
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string; arrivesAt: number };
    const m2 = (
      await post('armies', {
        fromRegionId: home,
        targetRegionId: target,
        units: { swordsman: 4 },
        goal: 'raid',
        raidAction: 'loot',
      })
    ).json().army as { armyId: string; arrivesAt: number };

    // m2 arrives 10 minutes after m1 (inside the 1h protection window)
    const m2FirstAt = m1.arrivesAt + 10 * 60_000;
    await db.query('update armies set arrives_at = $2 where id = $1', [
      m2.armyId,
      new Date(m2FirstAt).toISOString(),
    ]);
    await db.query(
      "update scheduled_events set fires_at = $2 where payload->>'armyId' = $1 and type = 'army_arrives'",
      [m2.armyId, new Date(m2FirstAt).toISOString()],
    );

    // Process m1 (opens 1h protection) and m2 (gets delayed to m1.arrivesAt + 1h)
    clock = m2FirstAt + 1000;
    await run();

    const [delayed] = await db.query<{ status: string; arrives_at: Date }>(
      'select status, arrives_at from armies where id = $1',
      [m2.armyId],
    );
    expect(delayed?.status).toBe('marching');
    expect((delayed as { status: string; arrives_at: Date }).arrives_at.getTime()).toBeGreaterThan(clock);

    // Player A must be able to recall the delayed army!
    const rec = await post(`armies/${m2.armyId}/recall`);
    expect(rec.statusCode).toBe(200);
  });

  it('6. InvDesertionAlarmAccurate: orderUpgrade reschedules desertion when gold drops under negative net rate', async () => {
    await setup();
    // Give A a large garrison so net gold rate is negative, and set gold to 500
    await setGarrison(home, { cavalry: 18 });
    await db.query(
      'update kingdoms set food_amount = 2000, wood_amount = 2000, stone_amount = 2000, iron_amount = 2000, gold_amount = 200, gold_rate_per_hour = -50, resources_updated_at = $2 where id = $1',
      [kA, new Date(clock).toISOString()],
    );
    // Schedule an initial desertion 4h out (200 / 50 = 4h)
    const [kRow] = await db.query<{ season_id: string }>('select season_id from kingdoms where id = $1', [
      kA,
    ]);
    const initialOut = clock + 4 * HOUR;
    await db.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'desertion', $2::jsonb, $3, $4)`,
      [
        (kRow as { season_id: string }).season_id,
        JSON.stringify({ kingdomId: kA }),
        new Date(initialOut).toISOString(),
        `desert:${kA}:${initialOut}`,
      ],
    );

    const up = await post('units/upgrade', { unit: 'cavalry' });
    expect(up.statusCode).toBe(200);

    const [ev] = await db.query<{ fires_at: Date }>(
      "select fires_at from scheduled_events where type = 'desertion' and status = 'pending' and payload->>'kingdomId' = $1",
      [kA],
    );
    expect(ev).toBeDefined();
    expect((ev as { fires_at: Date }).fires_at.getTime()).toBeLessThan(initialOut);
  });

  it('7. InvNoForeignTrainingStarted: completeTrain on a lost region cancels remaining queued batches instead of starting them', async () => {
    await setup();
    // Ensure home has a barracks
    await db.query(
      `update region_slots set building = 'barracks', level = 1
       where id = (select id from region_slots where region_id = $1 order by position limit 1)`,
      [home],
    );
    await db.query(
      'update kingdoms set food_amount = 5000, wood_amount = 5000, stone_amount = 5000, iron_amount = 5000, gold_amount = 5000, resources_updated_at = $2 where id = $1',
      [kA, new Date(clock).toISOString()],
    );
    await setGarrison(home, {});

    expect((await post('train', { regionId: home, unit: 'halberdier', count: 1 })).statusCode).toBe(200);
    expect((await post('train', { regionId: home, unit: 'halberdier', count: 1 })).statusCode).toBe(200);

    const [running] = await db.query<{ completes_at: Date }>(
      "select completes_at from training_queue where region_id = $1 and kingdom_id = $2 and status = 'in_progress'",
      [home, kA],
    );
    expect(running).toBeDefined();

    // Simulate region ownership changing to B before completeTrain fires
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [kB, home]);

    clock = (running as { completes_at: Date }).completes_at.getTime() + 1000;
    await run();

    const activeForA = await db.query<{ id: string; status: string }>(
      "select id, status from training_queue where region_id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress')",
      [home, kA],
    );
    expect(activeForA).toEqual([]);
  });
});
