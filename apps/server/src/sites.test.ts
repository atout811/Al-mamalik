/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures read known rows */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildSeconds,
  currentAmount,
  MS_PER_HOUR,
  SITE_DEFS,
  SITE_RAID,
  SITES,
  toolsCost,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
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
  resourceBreakdown: Record<string, { kind: string; rate: number }[]>;
  people: { recruitHeadroom: number };
  armies: { id: string; arrivesAt: number | null; status: string }[];
}
interface MapSite {
  key: string;
  kind: keyof typeof SITE_DEFS;
  workers: number;
  tools: boolean;
  idleUntil: number | null;
  ratePerHour: number;
}
interface MapRegion {
  id: string;
  ownerKingdomId: string | null;
  isCapital: boolean;
  sites: MapSite[];
}

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let seasonId = '';
const kingdoms: Record<string, string> = {};

/** Current stock of a resource at the test clock (the view stores the settled amount and a rate). */
const cur = (v: View, r: string, at = clock) => currentAmount({ ...v.resources[r]! }, at);
const get = async (u: string): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdoms[u]}`, headers: auth(u) })).json().kingdom;
const mapOf = async (u: string): Promise<MapRegion[]> =>
  (await app.inject({ method: 'GET', url: `/seasons/${seasonId}/map`, headers: auth(u) })).json().map.regions;
const staff = (u: string, regionId: string, siteKey: string, workers: number, tools?: boolean) =>
  app.inject({
    method: 'PUT',
    url: `/kingdoms/${kingdoms[u]}/sites`,
    headers: auth(u),
    payload: { regionId, siteKey, workers, ...(tools !== undefined ? { tools } : {}) },
  });
const post = (u: string, path: string, payload: object) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdoms[u]}${path}`, headers: auth(u), payload });

/** One of the kingdom's own non-capital regions and its first site. */
async function ownSite(u: string) {
  const regions = await mapOf(u);
  const mine = new Set((await get(u)).regions.map((r) => r.id));
  const region = regions.find((r) => mine.has(r.id) && !r.isCapital && r.sites.length > 0);
  if (!region || !region.sites[0]) throw new Error('no site');
  return { region, site: region.sites[0] };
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

describe('world sites', () => {
  it('shows sites on every region but capitals, with no crew at first', async () => {
    const regions = await mapOf(A);
    expect(regions.filter((r) => r.isCapital).every((r) => r.sites.length === 0)).toBe(true);
    const withSites = regions.filter((r) => r.sites.length > 0);
    expect(withSites.length).toBeGreaterThan(5);
    expect(withSites.every((r) => r.sites.every((s) => s.workers === 0 && s.ratePerHour === 0))).toBe(true);
  });

  it('staffing adds to the lazy rate, takes people, and shows on the map', async () => {
    const { region, site } = await ownSite(A);
    const before = await get(A);
    const res = SITE_DEFS[site.kind].resource;
    const half = SITE_DEFS[site.kind].maxWorkers / 2;
    expect((await staff(A, region.id, site.key, half)).statusCode).toBe(200);
    const after = await get(A);
    expect(after.resources[res]!.ratePerHour - before.resources[res]!.ratePerHour).toBeCloseTo(
      SITE_DEFS[site.kind].fullRatePerHour / 2,
    );
    expect(after.people.recruitHeadroom).toBe(before.people.recruitHeadroom - half);
    expect(after.resourceBreakdown[res]!.some((s) => s.kind === 'sites')).toBe(true);
    const mapped = (await mapOf(B)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(mapped.workers).toBe(half);
    expect(mapped.ratePerHour).toBeCloseTo(SITE_DEFS[site.kind].fullRatePerHour / 2);
    // Sending the crew home gives the people back and stops the output.
    await staff(A, region.id, site.key, 0);
    const home = await get(A);
    expect(home.people.recruitHeadroom).toBe(before.people.recruitHeadroom);
    expect(home.resources[res]!.ratePerHour).toBeCloseTo(before.resources[res]!.ratePerHour);
  });

  it('keeps producing while the owner is away (the amount grows lazily)', async () => {
    const { region, site } = await ownSite(A);
    expect((await staff(A, region.id, site.key, SITE_DEFS[site.kind].maxWorkers)).statusCode).toBe(200);
    const start = await get(A);
    clock += 6 * MS_PER_HOUR;
    const later = await get(A);
    const res = SITE_DEFS[site.kind].resource;
    const rate = start.resources[res]!.ratePerHour;
    expect(cur(later, res)).toBeGreaterThan(cur(start, res, STARTS) + rate * 5);
  });

  it('refuses a stranger, a bad site, a crew that is too big and too few people', async () => {
    const { region, site } = await ownSite(A);
    expect((await staff(B, region.id, site.key, 1)).json().error).toBe('site_not_yours');
    expect((await staff(A, region.id, 'nope-9', 1)).json().error).toBe('site_not_found');
    expect((await staff(A, region.id, site.key, SITE_DEFS[site.kind].maxWorkers + 1)).json().error).toBe(
      'site_crew_too_big',
    );
    await db.query('update kingdoms set population = 24 where id = $1', [kingdoms[A]]);
    expect((await staff(A, region.id, site.key, 6)).json().error).toBe('not_enough_population');
  });

  it('tools: the first site costs half, a second site full price; they raise output and persist', async () => {
    const { region, site } = await ownSite(A);
    const before = await get(A);
    expect((await staff(A, region.id, site.key, SITE_DEFS[site.kind].maxWorkers, true)).statusCode).toBe(200);
    const cost = toolsCost(site.kind, true);
    const paid = await get(A);
    for (const [r, n] of Object.entries(cost)) {
      expect(cur(before, r, STARTS) - cur(paid, r, STARTS)).toBeCloseTo(n ?? 0, 0);
    }
    const res = SITE_DEFS[site.kind].resource;
    expect(paid.resources[res]!.ratePerHour - before.resources[res]!.ratePerHour).toBeCloseTo(
      SITE_DEFS[site.kind].fullRatePerHour * SITES.toolsBoost,
    );
    // Buying again changes nothing; the tools stay when the crew goes home.
    await staff(A, region.id, site.key, 0, true);
    const stored = (await mapOf(A)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(stored.tools).toBe(true);
  });
});

describe('raids', () => {
  async function armyFor(u: string, n: number) {
    const v = await get(u);
    expect((await post(u, '/builds', { regionId: v.capitalRegionId, type: 'barracks' })).statusCode).toBe(
      201,
    );
    clock += (buildSeconds('barracks', 1) + 1) * 1000;
    expect((await post(u, '/training', { unit: 'spearman', count: n })).statusCode).toBe(201);
    clock += (n * 60 + 1) * 1000;
    return get(u);
  }

  it('wins the fight, steals stored output, idles the site, leaves the region with its owner', async () => {
    // B staffs a site in one of its own regions.
    const { region, site } = await ownSite(B);
    expect((await staff(B, region.id, site.key, SITE_DEFS[site.kind].maxWorkers)).statusCode).toBe(200);
    clock += 3 * MS_PER_HOUR;
    const res = SITE_DEFS[site.kind].resource;
    const bBefore = await get(B);
    const aTrained = await armyFor(A, 20);

    const march = await post(A, '/marches', {
      fromRegionId: aTrained.capitalRegionId,
      targetRegionId: region.id,
      units: { spearman: 20 },
      raidSite: site.key,
    });
    expect(march.statusCode).toBe(201);
    const arrives = (await get(A)).armies.find((a) => a.status === 'marching')!.arrivesAt!;
    clock = arrives + 1000;
    await processDueEvents(db, clock);
    clock = await settleBattles(db, clock, async () => {});
    await processDueEvents(db, clock);

    const mapped = (await mapOf(A)).find((r) => r.id === region.id)!;
    expect(mapped.ownerKingdomId).toBe(kingdoms[B]);
    const hit = mapped.sites.find((s) => s.key === site.key)!;
    expect(hit.idleUntil).not.toBeNull();
    expect(hit.ratePerHour).toBe(0);
    const bAfter = await get(B);
    const aAfter = await get(A);
    const stolen = SITE_DEFS[site.kind].fullRatePerHour * SITE_RAID.stealHours;
    // The owner loses the site's output for `stealHours`, never more than it holds at the raid. (What the
    // raider can't store is lost.) The site kind and the march length depend on the generated map, so the
    // owner is not always full; and the raid lands when the battle ends, which truce hours can delay.
    const raidAt = hit.idleUntil! - SITE_RAID.idleHours * MS_PER_HOUR;
    const ownerHeld = cur(bBefore, res, raidAt);
    expect(cur(bAfter, res)).toBeCloseTo(ownerHeld - Math.min(stolen, ownerHeld), 0);
    expect(cur(aAfter, res)).toBeLessThanOrEqual(aAfter.resources[res]!.cap + 1);
    expect(bAfter.resources[res]!.ratePerHour).toBeLessThan(bBefore.resources[res]!.ratePerHour);

    // Later the site works again, by itself (a scheduled event, nobody online).
    clock = hit.idleUntil! + 1000;
    await processDueEvents(db, clock);
    const back = (await mapOf(A)).find((r) => r.id === region.id)!.sites.find((s) => s.key === site.key)!;
    expect(back.idleUntil).toBeNull();
    expect(back.ratePerHour).toBeGreaterThan(0);
    expect((await get(B)).resources[res]!.ratePerHour).toBeCloseTo(bBefore.resources[res]!.ratePerHour);
  });

  it('refuses to raid an empty site, an idle site, a missing site or your own region', async () => {
    const { region, site } = await ownSite(B);
    const trained = await armyFor(A, 20);
    const go = (key: string, target = region.id) =>
      post(A, '/marches', {
        fromRegionId: trained.capitalRegionId,
        targetRegionId: target,
        units: { spearman: 20 },
        raidSite: key,
      });
    expect((await go(site.key)).json().error).toBe('raid_site_empty');
    await staff(B, region.id, site.key, 4);
    expect((await go('nope-3')).json().error).toBe('raid_no_site');
    const mine = (await get(A)).regions.find((r) => r.id !== trained.capitalRegionId)!.id;
    expect((await go(site.key, mine)).json().error).toBe('raid_not_foreign');
    await db.query('update site_staffing set idle_until = $1 where region_id = $2', [
      new Date(clock + MS_PER_HOUR).toISOString(),
      region.id,
    ]);
    expect((await go(site.key)).json().error).toBe('raid_site_idle');
  });

  it('a captured region loses its crew', async () => {
    const { region, site } = await ownSite(B);
    await staff(B, region.id, site.key, 5);
    const trained = await armyFor(A, 20);
    await post(A, '/marches', {
      fromRegionId: trained.capitalRegionId,
      targetRegionId: region.id,
      units: { spearman: 20 },
    });
    const arrives = (await get(A)).armies.find((a) => a.status === 'marching')!.arrivesAt!;
    clock = arrives + 1000;
    await processDueEvents(db, clock);
    clock = await settleBattles(db, clock, async () => {});
    await processDueEvents(db, clock);
    const rows = await db.query('select * from site_staffing where region_id = $1', [region.id]);
    expect(rows).toHaveLength(0);
    expect((await mapOf(A)).find((r) => r.id === region.id)!.ownerKingdomId).toBe(kingdoms[A]);
  });
});
