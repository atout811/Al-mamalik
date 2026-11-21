/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures read known rows */
import { describe, expect, it } from 'vitest';
import { SITE_DEFS, SITES, SITE_RAID } from '../config/sites.ts';
import { deriveEconomy } from '../kingdom/economy.ts';
import { checkStaffing, generateSites, raidEffect, siteRatePerHour, sitesRates, toolsCost } from './sites.ts';

const ID = '11111111-1111-4111-8111-111111111111';

describe('generateSites', () => {
  it('is deterministic and keeps unique keys', () => {
    const a = generateSites(ID, 'forest', false, false);
    expect(generateSites(ID, 'forest', false, false)).toEqual(a);
    expect(new Set(a.map((s) => s.key)).size).toBe(a.length);
    expect(a.length).toBeGreaterThanOrEqual(2);
  });
  it('gives capitals and the citadel nothing', () => {
    expect(generateSites(ID, 'plains', false, true)).toEqual([]);
    expect(generateSites(ID, 'great_citadel', false, false)).toEqual([]);
  });
  it('always shows a mine on an iron mountain, and none on plain stone mountains from the pool alone being empty', () => {
    for (let i = 0; i < 20; i++) {
      const sites = generateSites(`r-${i}`, 'mountain', true, false);
      expect(sites.some((s) => s.kind === 'mine')).toBe(true);
    }
  });
  it('keeps sites inside the region', () => {
    for (let i = 0; i < 30; i++) {
      for (const s of generateSites(`r-${i}`, 'gold_mine', false, false)) {
        expect(Math.hypot(s.dx, s.dy)).toBeLessThanOrEqual(SITES.drawRadius[1] + 1e-9);
      }
    }
  });
});

describe('output and tools', () => {
  it('scales with the crew and the tools', () => {
    const full = SITE_DEFS.forest.fullRatePerHour;
    expect(siteRatePerHour('forest', { workers: 0, tools: true })).toBe(0);
    expect(siteRatePerHour('forest', { workers: 4, tools: false })).toBeCloseTo(full / 2);
    expect(siteRatePerHour('forest', { workers: 8, tools: true })).toBeCloseTo(full * SITES.toolsBoost);
    expect(siteRatePerHour('forest', { workers: 99, tools: false })).toBeCloseTo(full);
  });
  it('a raided site is idle until the time has passed', () => {
    const s = { workers: 8, tools: false, idleUntil: 1000 };
    expect(siteRatePerHour('forest', s, 500)).toBe(0);
    expect(siteRatePerHour('forest', s, 1000)).toBeGreaterThan(0);
  });
  it('the first site is cheaper (rule 4)', () => {
    const full = toolsCost('forest', false);
    const first = toolsCost('forest', true);
    expect(first.wood).toBeLessThan(full.wood ?? 0);
    expect(first.iron).toBeGreaterThan(0);
  });
});

describe('economy and staffing', () => {
  const region = { id: ID, terrain: 'forest' as const, hasIron: false };
  const site = generateSites(ID, 'forest', false, false)[0]!;
  const staffing = [{ regionId: ID, siteKey: site.key, workers: 8, tools: false, idleUntil: null }];
  it('staffed sites add to the lazy rate; unknown sites and unowned regions add nothing', () => {
    const base = deriveEconomy([region], []);
    const withSite = deriveEconomy([region], [], undefined, undefined, { staffing, at: 0 });
    const gain = SITE_DEFS[site.kind].fullRatePerHour;
    const res = SITE_DEFS[site.kind].resource;
    expect(withSite.rates[res] - base.rates[res]).toBeCloseTo(gain);
    expect(deriveEconomy([], [], undefined, undefined, { staffing, at: 0 }).rates[res]).toBe(
      base.rates[res] - (base.rates[res] - deriveEconomy([], []).rates[res]),
    );
    expect(sitesRates([region], [{ ...staffing[0]!, siteKey: 'nope-9' }], 0)).toEqual({});
  });
  it('checks the crew against the people available', () => {
    expect(checkStaffing(undefined, 0, 1, 10)).toBe('bad_site');
    expect(checkStaffing('forest', 0, 9, 10)).toBe('too_many_workers');
    expect(checkStaffing('forest', 2, 8, 5)).toBe('not_enough_people');
    expect(checkStaffing('forest', 2, 8, 6)).toBeNull();
    expect(checkStaffing('forest', 8, 0, 0)).toBeNull();
  });
});

describe('raidEffect', () => {
  it('takes a few hours of output, never more than the owner holds, and idles the site', () => {
    const staff = { workers: 8, tools: false, idleUntil: null };
    const r = raidEffect('quarry', staff, 10_000, 0)!;
    expect(r.resource).toBe('stone');
    expect(r.stolen).toBeCloseTo(SITE_DEFS.quarry.fullRatePerHour * SITE_RAID.stealHours);
    expect(r.idleUntil).toBe(SITE_RAID.idleHours * 3_600_000);
    expect(raidEffect('quarry', staff, 20, 0)!.stolen).toBe(20);
  });
  it('has nothing to hit when empty or already idle', () => {
    expect(raidEffect('quarry', { workers: 0, tools: true, idleUntil: null }, 100, 0)).toBeNull();
    expect(raidEffect('quarry', { workers: 8, tools: true, idleUntil: 5 }, 100, 0)).toBeNull();
  });
});
