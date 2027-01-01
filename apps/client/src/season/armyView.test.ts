import { describe, expect, it } from 'vitest';
import type { MapArmyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';
import {
  armyChipText,
  armyRingOptions,
  bannerOffset,
  cycleOrder,
  halfSplit,
  mergePartners,
  moveTargets,
  movePreview,
  nextArmy,
  splitBlocker,
  splitProblem,
  standingArmies,
  stateIcon,
} from './armyView.ts';
import { setSeasonClock } from './seasonClock.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 4, 12);

const region = (id: string, ownerId: string | null): MapViewRegion => ({
  id,
  x: 0,
  y: 0,
  fog: 'visible',
  seenAt: null,
  isCapital: false,
  ownerId,
  name: `إقليم ${id}`,
  terrain: 'plains',
  richness: 'normal',
  sites: [],
  slotCount: 0,
  slots: [],
  garrison: null,
  stabilizingUntil: null,
  economy: null,
});

const army = (id: string, over: Partial<MapArmyView> = {}): MapArmyView => ({
  id,
  kingdomId: 'me',
  color: 0,
  mine: true,
  status: 'idle',
  name: `جيش ${id}`,
  regionId: 'a',
  from: 'a',
  to: 'a',
  progress: 0,
  legEndsAt: T0,
  size: 'small',
  targetRegionId: null,
  arrivesAt: null,
  units: { levy: 10, archer: 4 },
  ...over,
});

/** a - b - c are mine, d is a foreign neighbour of c, e is mine but cut off. */
const map = (armies: MapArmyView[]): SeasonMapView =>
  ({
    myKingdomId: 'me',
    regions: [region('a', 'me'), region('b', 'me'), region('c', 'me'), region('d', 'k2'), region('e', 'me')],
    roads: [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
    ],
    armies,
  }) as unknown as SeasonMapView;

describe('moveTargets and movePreview', () => {
  it('reaches own regions over own land only', () => {
    const m = map([army('1')]);
    expect(moveTargets(m, army('1'))).toEqual(['b', 'c']);
  });
  it('prices a move in roads at the slowest unit, without any truce', () => {
    const m = map([army('1')]);
    const p = movePreview(m, army('1'), 'c', { speed: 1, truce: true }, T0);
    expect(p?.path).toEqual(['a', 'b', 'c']);
    expect(p?.arrivesAt).toBe(T0 + (p?.ms ?? 0));
    expect(p?.ms).toBeGreaterThan(0);
    const one = movePreview(m, army('1'), 'b', { speed: 1, truce: true }, T0);
    expect((p?.ms ?? 0) / (one?.ms ?? 1)).toBeCloseTo(2);
    expect(movePreview(m, army('1'), 'e', { speed: 1, truce: true }, T0)).toBeNull();
    expect(movePreview(m, army('1'), 'd', { speed: 1, truce: true }, T0)).toBeNull();
  });
  it('is faster on a fast test season', () => {
    const m = map([army('1')]);
    const normal = movePreview(m, army('1'), 'b', { speed: 1, truce: true }, T0)?.ms ?? 0;
    const fast = movePreview(m, army('1'), 'b', { speed: 4, truce: true }, T0)?.ms ?? 0;
    expect(fast).toBeCloseTo(normal / 4);
    expect(normal).toBeLessThanOrEqual(HOUR * 2);
  });
});

describe('armyRingOptions', () => {
  it('offers move, attack, split and formation for a lone standing army', () => {
    const a = army('1');
    const opts = armyRingOptions(map([a]), a);
    expect(opts.map((o) => o.id)).toEqual(['move', 'attack', 'split', 'formation']);
    expect(opts.every((o) => !o.blocked)).toBe(true);
  });
  it('has no formation where battles are led by hand', () => {
    const a = army('1');
    setSeasonClock({ season: { assault: true } as SeasonMapView['season'] });
    expect(armyRingOptions(map([a]), a).map((o) => o.id)).toEqual(['move', 'attack', 'split']);
    setSeasonClock({ season: {} as SeasonMapView['season'] });
  });
  it('adds merge only when another army of mine stands in the same region', () => {
    const a = army('1');
    expect(armyRingOptions(map([a, army('2', { regionId: 'b' })]), a).map((o) => o.id)).not.toContain(
      'merge',
    );
    const m = map([a, army('2')]);
    expect(armyRingOptions(m, a).map((o) => o.id)).toContain('merge');
    expect(mergePartners(m, a).map((x) => x.id)).toEqual(['2']);
  });
  it('gives nothing to an army on the road or to someone else`s army', () => {
    const walking = army('1', { status: 'moving', regionId: null });
    expect(armyRingOptions(map([walking]), walking)).toEqual([]);
    const theirs = army('2', { mine: false });
    expect(armyRingOptions(map([theirs]), theirs)).toEqual([]);
  });
  it('switches off orders for an empty army with a reason', () => {
    const a = army('1', { units: {} });
    const opts = armyRingOptions(map([a]), a);
    expect(opts.find((o) => o.id === 'move')?.blocked).toMatch(/فاضي/);
    expect(opts.find((o) => o.id === 'attack')?.blocked).toBeTruthy();
    expect(opts.find((o) => o.id === 'formation')?.blocked).toBeTruthy();
  });
  it('explains a move with nowhere to go and an attack with no target', () => {
    const lone = { ...map([army('1', { regionId: 'e' })]), roads: [] as [string, string][] };
    const a = army('1', { regionId: 'e' });
    const opts = armyRingOptions(lone, a);
    expect(opts.find((o) => o.id === 'move')?.blocked).toMatch(/مفيش/);
    expect(opts.find((o) => o.id === 'attack')?.blocked).toMatch(/مفيش/);
  });
  it('turns split off only with a single soldier (no army cap)', () => {
    const three = [army('1'), army('2', { regionId: 'b' }), army('3', { regionId: 'c' })];
    expect(splitBlocker(map(three), three[0] as MapArmyView)).toBeNull();
    const one = army('1', { units: { levy: 1 } });
    expect(splitBlocker(map([one]), one)).toMatch(/جنديين/);
  });
});

describe('split helpers', () => {
  it('rejects an empty or total split and accepts a partial one', () => {
    const a = army('1');
    expect(splitProblem(a, {})).toBeTruthy();
    expect(splitProblem(a, { levy: 10, archer: 4 })).toBeTruthy();
    expect(splitProblem(a, { levy: 20 })).toBeTruthy();
    expect(splitProblem(a, { levy: 5 })).toBeNull();
  });
  it('proposes half of each type, or one soldier when every type has one', () => {
    expect(halfSplit({ levy: 10, archer: 4 })).toEqual({ levy: 5, archer: 2 });
    expect(halfSplit({ levy: 1, archer: 1 })).toEqual({ levy: 1 });
    expect(halfSplit({ levy: 1 })).toEqual({});
  });
});

describe('cycling and chips', () => {
  it('walks my armies in order and wraps round', () => {
    const list = [army('1'), army('2', { mine: false }), army('3', { status: 'marching', regionId: null })];
    const m = map(list);
    expect(cycleOrder(m).map((a) => a.id)).toEqual(['1', '3']);
    expect(nextArmy(m, null)?.id).toBe('1');
    expect(nextArmy(m, '1')?.id).toBe('3');
    expect(nextArmy(m, '3')?.id).toBe('1');
    expect(nextArmy(map([]), null)).toBeNull();
  });
  it('lists standing armies and names the chip with its count', () => {
    const m = map([army('1'), army('2', { status: 'moving' })]);
    expect(standingArmies(m).map((a) => a.id)).toEqual(['1']);
    expect(armyChipText(army('1'))).toBe('جيش 1 · ١٤');
  });
  it('maps statuses to the four state icons and spreads banners over three spots', () => {
    expect(['idle', 'moving', 'marching', 'fighting', 'returning'].map((s) => stateIcon(s as never))).toEqual(
      ['idle', 'moving', 'moving', 'fighting', 'returning'],
    );
    expect(new Set([0, 1, 2].map((i) => bannerOffset(i).join()))).toHaveProperty('size', 3);
    expect(bannerOffset(9)).toEqual(bannerOffset(2));
  });
});
