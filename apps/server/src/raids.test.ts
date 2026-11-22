/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures read known rows */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildSeconds,
  currentAmount,
  FORTS,
  MS_PER_HOUR,
  repairQuote,
  SITE_DEFS,
  type SiegeLog,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { finishBattle } from './services/battle.ts';
import { processDueEvents } from './services/events.ts';
import { persistSiegeDamage } from './services/raids.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { settleBattles } from './test/battles.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 10, 23, 7);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const auth = (u: string) => ({ authorization: `Bearer user:${u}` });

interface Res {
  updatedAt: number;
  amount: number;
  ratePerHour: number;
  cap: number;
}
interface View {
  capitalRegionId: string;
  resources: Record<string, Res>;
  regions: { id: string }[];
  armies: { id: string; arrivesAt: number | null; status: string }[];
  battles: {
    goal?: string;
    effect?: { goal: string; total?: number; level?: number; taken?: Record<string, number> } | null;
  }[];
  buildings: { type: string; damage?: number; repairUntil?: number | null }[];
}
interface MapRegion {
  id: string;
  ownerKingdomId: string | null;
  isCapital: boolean;
  sites: {
    key: string;
    kind: keyof typeof SITE_DEFS;
    ratePerHour: number;
    damage?: number;
    idleUntil: number | null;
  }[];
}

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let seasonId = '';
const kingdoms: Record<string, string> = {};

const cur = (v: View, r: string, at = clock) => currentAmount({ ...v.resources[r]! }, at);
const get = async (u: string): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdoms[u]}`, headers: auth(u) })).json().kingdom;
const mapOf = async (u: string): Promise<MapRegion[]> =>
  (await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: auth(u) })).json().map.regions;
const post = (u: string, path: string, payload: object) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdoms[u]}${path}`, headers: auth(u), payload });
const staff = (u: string, regionId: string, siteKey: string, workers: number) =>
  app.inject({
    method: 'PUT',
    url: `/kingdoms/${kingdoms[u]}/sites`,
    headers: auth(u),
    payload: { regionId, siteKey, workers },
  });

async function ownSite(u: string) {
  const regions = await mapOf(u);
  const mine = new Set((await get(u)).regions.map((r) => r.id));
  const region = regions.find((r) => mine.has(r.id) && !r.isCapital && r.sites.length > 0);
  if (!region || !region.sites[0]) throw new Error('no site');
  return { region, site: region.sites[0] };
}

async function armyFor(u: string, n: number) {
  const v = await get(u);
  expect((await post(u, '/builds', { regionId: v.capitalRegionId, type: 'barracks' })).statusCode).toBe(201);
  clock += (buildSeconds('barracks', 1) + 1) * 1000;
  expect((await post(u, '/training', { unit: 'spearman', count: n })).statusCode).toBe(201);
  clock += (n * 60 + 1) * 1000;
  return get(u);
}

/** Sends an army and lets the arrival, the live fight and its end all happen. */
async function attack(goal: object, regionId: string, n = 20) {
  const trained = await armyFor(A, n);
  const march = await post(A, '/marches', {
    fromRegionId: trained.capitalRegionId,
    targetRegionId: regionId,
    units: { spearman: n },
    ...goal,
  });
  if (march.statusCode !== 201) return march;
  const arrives = (await get(A)).armies.find((a) => a.status === 'marching')!.arrivesAt!;
  clock = arrives + 1000;
  await processDueEvents(db, clock);
  expect((await get(A)).battles).toHaveLength(0);
  const [running] = await db.query<{ effect: unknown }>(
    "select effect from battles where status = 'running'",
  );
  expect(running?.effect).toBeNull();
  clock = await settleBattles(db, clock, async () => {});
  await processDueEvents(db, clock);
  return march;
}

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  ({ seasonId } = await createSeason(db, {
    name: 'S',
    seatsMax: 4,
    startsAt: STARTS,
    seed: 's',
  }));
  for (const u of [A, B]) {
    await db.addAuthUser(u);
    await app.inject({
      method: 'PUT',
      url: '/me',
      headers: auth(u),
      payload: { displayName: u.slice(0, 4) },
    });
    const res = await app.inject({
      method: 'POST',
      url: `/seasons/${seasonId}/join`,
      headers: auth(u),
      payload: { kingdomName: u === A ? 'ألفا' : 'بيتا' },
    });
    kingdoms[u] = res.json().kingdomId;
  }
  await startTestSeason(db, seasonId, STARTS, 'no-starting-army');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('attack goals', () => {
  it('plunder takes a share of the stored resources, keeps the region with its owner, and says so in the report', async () => {
    const { region } = await ownSite(B);
    clock += 6 * MS_PER_HOUR;
    const bBefore = await get(B);
    const res = await attack({ goal: 'plunder' }, region.id);
    expect(res.statusCode).toBe(201);
    const bAfter = await get(B);
    const aAfter = await get(A);
    expect((await mapOf(A)).find((r) => r.id === region.id)!.ownerKingdomId).toBe(kingdoms[B]);
    const report = aAfter.battles[0]!;
    expect(report.goal).toBe('plunder');
    expect(report.effect?.goal).toBe('plunder');
    expect(report.effect?.total).toBeGreaterThan(0);
    // The owner lost stock (it is never emptied: part stays).
    const loot = Object.entries(report.effect?.taken ?? {});
    expect(loot.length).toBeGreaterThan(0);
    for (const [resource, amount] of loot) {
      expect(cur(bBefore, resource, clock) - cur(bAfter, resource, clock)).toBeCloseTo(amount, 0);
      expect(cur(bAfter, resource)).toBeGreaterThan(0);
    }
    const [battle] = await db.query<{ id: string }>("select id from battles where status = 'done'");
    await db.transaction((tx) => finishBattle(tx, { battleId: battle?.id }, clock));
    expect((await get(B)).resources).toEqual(bAfter.resources);
    expect((await get(A)).resources).toEqual(aAfter.resources);
  });

  it('burn a site: output drops, the site is idle then works at reduced output until repaired', async () => {
    const { region, site } = await ownSite(B);
    const def = SITE_DEFS[site.kind];
    expect((await staff(B, region.id, site.key, def.maxWorkers)).statusCode).toBe(200);
    clock += MS_PER_HOUR;
    const full = (await mapOf(B)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect((await attack({ goal: 'burn', burnTarget: site.key }, region.id)).statusCode).toBe(201);
    const burned = (await mapOf(A)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(burned.damage).toBeGreaterThan(0);
    expect((await get(A)).battles[0]!.effect).toMatchObject({ goal: 'burn' });

    // After the idle hours the site works again, but below full output (and never at zero).
    clock = burned.idleUntil! + 1000;
    await processDueEvents(db, clock);
    const back = (await mapOf(B)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(back.ratePerHour).toBeGreaterThan(0);
    expect(back.ratePerHour).toBeLessThan(full.ratePerHour);

    // Repair: pay stone and wood, wait, and it is whole again.
    const before = await get(B);
    const r = await post(B, '/repairs', { kind: 'site', regionId: region.id, siteKey: site.key });
    expect(r.statusCode).toBe(201);
    const quote = repairQuote(
      burned.damage ?? 0,
      (before as unknown as { bonuses: { catchUp: boolean } }).bonuses.catchUp,
    );
    const after = await get(B);
    for (const [k, n] of Object.entries(quote.cost)) {
      expect(cur(before, k) - cur(after, k)).toBeCloseTo(n ?? 0, 0);
    }
    expect(
      (await post(B, '/repairs', { kind: 'site', regionId: region.id, siteKey: site.key })).json().error,
    ).toBe('repair_in_progress');
    clock += 24 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    const fixed = (await mapOf(B)).find((x) => x.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(fixed.damage).toBe(0);
    expect(fixed.ratePerHour).toBeCloseTo(full.ratePerHour);
  });

  it('refuses a goal that cannot work', async () => {
    const { region, site } = await ownSite(B);
    const trained = await armyFor(A, 20);
    const go = (extra: object, target = region.id) =>
      post(A, '/marches', {
        fromRegionId: trained.capitalRegionId,
        targetRegionId: target,
        units: { spearman: 20 },
        ...extra,
      });
    // Burn needs a target; an empty site is no target; an own region is not foreign.
    expect((await go({ goal: 'burn' })).statusCode).toBe(400);
    expect((await go({ goal: 'burn', burnTarget: site.key })).json().error).toBe('burn_no_target');
    const mine = (await get(A)).regions.find((r) => r.id !== trained.capitalRegionId)!.id;
    expect((await go({ goal: 'plunder' }, mine)).json().error).toBe('goal_not_foreign');
  });

  it('a capital burn hits only a building outside the walls, and repair restores its output', async () => {
    const [kRow] = await db.query<{ capital_region_id: string }>(
      'select capital_region_id from kingdoms where id = $1',
      [kingdoms[B]],
    );
    const capital = kRow!.capital_region_id;
    await db.query(
      `insert into buildings (kingdom_id, region_id, type, level, col, row, outside_walls)
       values ($1, $2, 'woodcutter', 1, 2, 2, true) on conflict do nothing`,
      [kingdoms[B], capital],
    );
    const { burnableBuildings, applyGoal } = await import('./services/raids.ts');
    const { lockKingdom } = await import('./services/build.ts');
    expect((await burnableBuildings(db, kingdoms[B]!, capital)).map((b) => b.type)).toContain('woodcutter');
    await db.transaction(async (tx) => {
      const a = (await lockKingdom(tx, kingdoms[A]!))!;
      const b = (await lockKingdom(tx, kingdoms[B]!))!;
      const e = await applyGoal(tx, {
        goal: 'burn',
        burnTarget: 'woodcutter',
        attacker: a,
        owner: b,
        regionId: capital,
        isCapital: true,
        survivors: 20,
        sent: 20,
        at: clock,
      });
      expect(e).toMatchObject({ goal: 'burn', kind: 'building', target: 'woodcutter', level: 2 });
    });
    const burned = (await get(B)).buildings.find((b) => b.type === 'woodcutter')!;
    expect(burned.damage).toBe(2);
    // Twice is not possible: a burned building is no longer a target.
    expect((await burnableBuildings(db, kingdoms[B]!, capital)).map((b) => b.type)).not.toContain(
      'woodcutter',
    );
    expect((await post(B, '/repairs', { kind: 'building', type: 'woodcutter' })).statusCode).toBe(201);
    clock += 12 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect((await get(B)).buildings.find((b) => b.type === 'woodcutter')!.damage).toBe(0);
  });

  it('a siege keeps its damage on the walls until they are repaired', async () => {
    await db.query(
      `insert into fortifications (kingdom_id, col, row, kind, hp) values ($1, 5, 5, 'wall_stone', $2)`,
      [kingdoms[B], FORTS.wall_stone.hp],
    );
    const log = {
      structures: [
        {
          col: 5,
          row: 5,
          kind: 'wall_stone',
          maxHp: FORTS.wall_stone.hp,
          hp: 200,
          damageTaken: 700,
          damageDealt: 0,
        },
      ],
    } as unknown as SiegeLog;
    await db.transaction((tx) => persistSiegeDamage(tx, kingdoms[B]!, log));
    const hp = async () =>
      (
        await db.query<{ hp: number }>('select hp from fortifications where kingdom_id = $1', [kingdoms[B]])
      )[0]!.hp;
    expect(await hp()).toBe(200);
    const before = await get(B);
    expect((await post(B, '/repairs', { kind: 'fort', col: 5, row: 5 })).statusCode).toBe(201);
    expect(cur(await get(B), 'stone')).toBeLessThan(cur(before, 'stone'));
    clock += 24 * MS_PER_HOUR;
    await processDueEvents(db, clock);
    expect(await hp()).toBe(FORTS.wall_stone.hp);
    expect((await post(B, '/repairs', { kind: 'fort', col: 5, row: 5 })).json().error).toBe(
      'nothing_to_repair',
    );
  });

  it('a stranger cannot repair, and an undamaged building has nothing to repair', async () => {
    expect((await post(B, '/repairs', { kind: 'building', type: 'castle' })).json().error).toBe(
      'nothing_to_repair',
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/kingdoms/${kingdoms[B]}/repairs`,
          headers: auth(A),
          payload: { kind: 'building', type: 'castle' },
        })
      ).statusCode,
    ).toBe(404);
  });
});
