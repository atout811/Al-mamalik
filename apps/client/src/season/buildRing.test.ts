import { describe, expect, it } from 'vitest';
import type { BuildQueueEntryView, KingdomEconomyView, MapViewRegion } from '@mamalik/shared';
import {
  infoLines,
  nextLevelLine,
  levelLook,
  offText,
  ringOptions,
  shortTime,
  slotCanBuild,
  type RingOption,
} from './buildRing.ts';
import { hudCellCenter } from './hudLayout.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 12);

function economy(over: Partial<KingdomEconomyView> = {}): KingdomEconomyView {
  const s = (amount: number, ratePerHour = 0, cap = 800) => ({ amount, ratePerHour, cap });
  return {
    updatedAt: T0,
    stock: { food: s(400, 36), wood: s(500, 100), stone: s(10), iron: s(150), gold: s(790, 10) },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
    ...over,
  };
}

const region: MapViewRegion = {
  id: 'r1',
  x: 0,
  y: 0,
  fog: 'visible',
  seenAt: null,
  isCapital: false,
  ownerId: 'k1',
  name: 'وادي',
  terrain: 'plains',
  richness: 'normal',
  sites: [
    { kind: 'farmland', stars: 2, level: 0, ratePerHour: 0 },
    { kind: 'forest', stars: 1, level: 5, ratePerHour: 42 },
    { kind: 'quarry', stars: 1, level: 2, ratePerHour: 9 },
  ],
  slotCount: 3,
  slots: [
    { building: 'fort', level: 1 },
    { building: null, level: 0 },
    { building: null, level: 0 },
  ],
  garrison: null,
  stabilizingUntil: null,
  economy: { supplied: true, production: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 } },
};

const entry = (over: Partial<BuildQueueEntryView>): BuildQueueEntryView => ({
  id: 'q',
  regionId: 'r1',
  target: 'site',
  position: 0,
  building: 'farmland',
  targetLevel: 1,
  lane: 'main',
  status: 'in_progress',
  queuePosition: null,
  startedAt: T0,
  completesAt: T0 + HOUR,
  durationMs: HOUR,
  costPaid: {},
  ...over,
});

describe('ringOptions', () => {
  it('an unbuilt site offers build + info, with the cost and what is short', () => {
    const o = ringOptions(region, { target: 'site', position: 0 }, economy(), T0);
    expect(o.map((x) => x.id)).toEqual(['build', 'info']);
    expect(o[0]?.action?.command).toBe('build_site');
    expect(o[0]?.short?.map((s) => s.id)).toEqual(['stone']);
    expect(offText(o[0] as never)).toBe('ناقصك ١٠ حجر');
  });
  it('rechecks an old build or upgrade option against live stock at tap time', () => {
    const base = economy();
    const e = economy({ stock: { ...base.stock, stone: { amount: 10, ratePerHour: 1000, cap: 800 } } });
    for (const target of [
      { target: 'site', position: 0 },
      { target: 'site', position: 2 },
      { target: 'slot', position: 0 },
      { target: 'slot', position: 1 },
    ] as const) {
      const option = ringOptions(region, target, e, T0)[0] as RingOption;
      expect(offText(option)).not.toBeNull();
      expect(offText(option, e, T0 + HOUR)).toBeNull();
      expect(offText(option, e, T0)).not.toBeNull();
    }
  });
  it('a built site offers upgrade + info; the top level offers info only', () => {
    const up = ringOptions(region, { target: 'site', position: 2 }, economy(), T0);
    expect(up.map((x) => x.kind)).toEqual(['upgrade', 'info']);
    expect(ringOptions(region, { target: 'site', position: 1 }, economy(), T0).map((x) => x.id)).toEqual([
      'info',
    ]);
  });
  it('applies the decree multiplier to the shown time', () => {
    const a = ringOptions(region, { target: 'site', position: 2 }, economy(), T0, 1)[0];
    const b = ringOptions(region, { target: 'site', position: 2 }, economy(), T0, 0.5)[0];
    expect((b?.durationMs ?? 0) * 2).toBeCloseTo(a?.durationMs ?? 0);
  });
  it('a running or queued order offers cancel + info (no build button)', () => {
    const e = economy({ queue: [entry({})] });
    const o = ringOptions(region, { target: 'site', position: 0 }, e, T0);
    expect(o.map((x) => x.id)).toEqual(['cancel', 'info']);
    expect(o[0]?.entry?.id).toBe('q');
  });
  it('an empty slot offers the slot buildings that can still go there, as pictures, incl. watchtower', () => {
    const o = ringOptions(region, { target: 'slot', position: 1 }, economy(), T0);
    // The fort already stands here, so it is not offered again.
    expect(o.map((x) => x.building)).toEqual([
      'barracks',
      'watchtower',
      'storehouse',
      'farmland',
      'forest',
      'quarry',
      'iron_mine',
    ]);
    expect(o.every((x) => x.kind === 'build')).toBe(true);
  });
  it('a full queue turns the buttons off with the reason instead of hiding them', () => {
    const full = economy({
      lanes: {
        main: { active: 2, queued: 3, maxActive: 2, maxQueued: 3 },
        capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
      },
    });
    const o = ringOptions(region, { target: 'slot', position: 1 }, full, T0);
    expect(o.length).toBeGreaterThan(0);
    expect(o.every((x) => !x.action && !!offText(x))).toBe(true);
  });
  it('a built slot offers upgrade + info', () => {
    const o = ringOptions(region, { target: 'slot', position: 0 }, economy(), T0);
    expect(o.map((x) => x.id)).toEqual(['upgrade', 'info']);
  });
  it('an empty slot never offers the same building twice', () => {
    const ids = ringOptions(region, { target: 'slot', position: 1 }, economy(), T0).map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('slotCanBuild: an empty slot yes, a slot with an order no', () => {
    expect(slotCanBuild(region, 1, economy(), T0)).toBe(true);
    const e = economy({ queue: [entry({ target: 'slot', position: 1, building: 'barracks' })] });
    expect(slotCanBuild(region, 1, e, T0)).toBe(false);
  });
});

describe('nextLevelLine', () => {
  const at = (sites: MapViewRegion['sites'], slots: MapViewRegion['slots'] = []) =>
    ({ ...region, sites, slots }) as MapViewRegion;
  const site = { target: 'site', position: 0 } as const;
  const slot = { target: 'slot', position: 0 } as const;

  it('gives the rate after the upgrade and a gain that matches the two rounded rates', () => {
    const r = at([{ kind: 'farmland', stars: 2, level: 2, ratePerHour: 193.6, nextRatePerHour: 279.6 }]);
    expect(nextLevelLine(r, site)).toBe('بعد الترقية: +٢٨٠ في الساعة (زيادة ٨٦)');
  });
  it('tells what an unbuilt site will make, and nothing at the top level', () => {
    expect(
      nextLevelLine(
        at([{ kind: 'farmland', stars: 2, level: 0, ratePerHour: 0, nextRatePerHour: 28 }]),
        site,
      ),
    ).toBe('لما تبنيه: +٢٨ في الساعة');
    expect(nextLevelLine(at([{ kind: 'forest', stars: 1, level: 5, ratePerHour: 42 }]), site)).toBeNull();
  });
  it('covers every slot building below its top level', () => {
    const line = (building: string, level: number, more = {}) =>
      nextLevelLine(at([], [{ building, level, ...more }]), slot);
    expect(line('farmland', 1, { ratePerHour: 14, nextRatePerHour: 25.2 })).toBe(
      'بعد الترقية: +٢٥ في الساعة (زيادة ١١)',
    );
    expect(line('barracks', 1)).toBe('بعد الترقية: دفعة لحد ٥٠، ووقت التدريب أقل ٢٠٪');
    expect(line('barracks', 2)).toBe('بعد الترقية: دفعة لحد ١٠٠، ووقت التدريب أقل ٢٥٪');
    expect(line('fort', 1)).toBe('بعد الترقية: المدافعين بيخسروا معنويات أقل ٢٠٪');
    expect(line('watchtower', 1)).toBe('بعد الترقية: يكشف أنواع الجيش اللي جاي');
    expect(line('storehouse', 1)).toContain('زيادة');
    for (const [b, top] of [
      ['barracks', 3],
      ['fort', 3],
      ['watchtower', 2],
      ['storehouse', 3],
    ] as const)
      expect(line(b, top)).toBeNull();
    expect(nextLevelLine(at([], [{ building: null, level: 0 }]), slot)).toBeNull();
  });
});

describe('infoLines and looks', () => {
  it('describes a built site and an empty slot', () => {
    expect(infoLines(region, { target: 'site', position: 1 })[0]).toBe('حطّاب، مستوى ٥');
    expect(infoLines(region, { target: 'slot', position: 1 })).toEqual(['خانة فاضية']);
  });
  it('level look grows per level and flies a flag from level 3', () => {
    const k = [1, 2, 3, 4].map((l) => levelLook(l).scale);
    expect(k[0]).toBeLessThan(k[1] as number);
    expect(k[1]).toBeLessThan(k[2] as number);
    expect(levelLook(2).flag).toBe(false);
    expect(levelLook(3).flag).toBe(true);
    expect(levelLook(0).scale).toBeLessThan(levelLook(2).scale);
  });
  it('short times read in Arabic digits', () => {
    expect(shortTime(200_000)).toBe('٣ د ٢٠ ث');
    expect(shortTime(3 * 60_000)).toBe('٣ د');
    expect(shortTime(150 * 60_000)).toBe('٢ س ٣٠ د');
  });
});

describe('hudCellCenter', () => {
  it('puts the first resource at the right and the five cells inside the bar', () => {
    const xs = [0, 1, 2, 3, 4].map((i) => hudCellCenter(i, 360)[0]);
    expect(xs[0]).toBeGreaterThan(xs[1] as number);
    expect(xs[0]).toBeLessThan(360);
    expect(xs[4]).toBeGreaterThan(0);
  });
});
