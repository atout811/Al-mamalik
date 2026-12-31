import { describe, expect, it } from 'vitest';
import type { MapArmyView, MapViewRegion, MapWarningView, SeasonMapView } from '@mamalik/shared';
import {
  activeWarnings,
  arrivalText,
  attackOption,
  chipTime,
  liveChipTime,
  settleCardText,
  settleChipText,
  onRoad,
  ROAD_SPAN,
  goalsFor,
  groupArmies,
  liveProgress,
  marchTargets,
  pointAlong,
  roadCurve,
  segmentKey,
  visibleWarningLeg,
  withMapDefaults,
} from './marchView.ts';

const army = (id: string, over: Partial<MapArmyView> = {}): MapArmyView => ({
  id,
  kingdomId: 'k2',
  color: 1,
  mine: false,
  status: 'marching',
  from: 'a',
  to: 'b',
  progress: 0.5,
  legEndsAt: 10_000,
  size: 'small',
  targetRegionId: null,
  arrivesAt: null,
  ...over,
});

const warning = (armyId: string): MapWarningView => ({
  armyId,
  regionId: 'b',
  attackerKingdomId: 'k2',
  warnedAt: 0,
  arrivesAt: 5000,
  size: 'small',
  approxSize: 20,
  units: null,
});

describe('army markers: merging', () => {
  it('armies on the same segment (either direction) become one marker with all of them', () => {
    const groups = groupArmies(
      [army('x'), army('y', { from: 'b', to: 'a' }), army('z', { from: 'b', to: 'c' })],
      [],
    );
    expect(groups).toHaveLength(2);
    const ab = groups.find((g) => g.key === segmentKey('a', 'b'));
    expect(ab?.armies.map((a) => a.id).sort()).toEqual(['x', 'y']);
    expect(ab?.kind).toBe('other');
    expect(ab?.chipAt).toBeNull();
  });

  it('an attack on me leads the group, then my own army, then others', () => {
    const mine = army('m', { mine: true, kingdomId: 'k1', arrivesAt: 9000 });
    const foe = army('f', { arrivesAt: 5000, targetRegionId: 'b' });
    const other = army('o');
    const g = groupArmies([other, mine, foe], [warning('f')])[0];
    expect(g?.lead.id).toBe('f');
    expect(g?.kind).toBe('incoming');
    expect(g?.chipAt).toBe(5000);
    const g2 = groupArmies([other, mine], [])[0];
    expect(g2?.lead.id).toBe('m');
    expect(g2?.kind).toBe('mine');
    expect(g2?.chipAt).toBe(9000);
  });

  it('marks own armies walking home with loot, and skips armies standing on a node', () => {
    const back = army('r', { mine: true, status: 'returning', cargo: { gold: 30 }, arrivesAt: 1 });
    expect(groupArmies([back], [])[0]?.loot).toBe(true);
    expect(groupArmies([army('s', { from: 'a', to: 'a' })], [])).toEqual([]);
  });
});

describe('army markers: positioning', () => {
  it('walks a straight road by length and faces along it', () => {
    const p = pointAlong(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      0.75,
    );
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(5);
    expect(p.angle).toBeCloseTo(Math.PI / 2);
    expect(pointAlong([[3, 4]], 0.5)).toEqual({ x: 3, y: 4, angle: 0 });
  });

  it('stays on the drawn road from end to end', () => {
    const pts = roadCurve([0, 0], [100, 0], 'a|b');
    expect(pointAlong(pts, 0)).toMatchObject({ x: 0, y: 0 });
    const end = pointAlong(pts, 1);
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(0);
  });

  it('walks on toward the end of the leg between reloads', () => {
    // Noon Cairo (10:00 UTC), no truce in the way: half the time left = half the road left.
    const t0 = Date.UTC(2026, 11, 2, 10);
    const a = { progress: 0.5, legEndsAt: t0 + 2 * 3_600_000 };
    expect(liveProgress(a, t0, t0)).toBe(0.5);
    expect(liveProgress(a, t0, t0 + 3_600_000)).toBeCloseTo(0.75);
    expect(liveProgress(a, t0, t0 + 5 * 3_600_000)).toBe(1);
  });
});

const region = (id: string, ownerId: string | null, over: Partial<MapViewRegion> = {}): MapViewRegion => ({
  id,
  x: 0,
  y: 0,
  fog: 'visible',
  seenAt: null,
  isCapital: false,
  ownerId,
  name: id,
  terrain: 'plains',
  richness: null,
  sites: [],
  slotCount: 0,
  slots: null,
  garrison: null,
  economy: null,
  stabilizingUntil: null,
  ...over,
});

describe('incoming attacks', () => {
  const a = warning('x');
  const b = { ...warning('y'), arrivesAt: 6000 };
  const incoming = army('x');
  const map = {
    myKingdomId: 'me',
    kingdoms: [],
    regions: [region('a', 'k2'), region('b', 'me')],
    warnings: [b, a],
    armies: [incoming],
  } as unknown as SeasonMapView;

  it('sorts by arrival and drops an expired warning at its deadline', () => {
    expect(activeWarnings(map, 4999)).toEqual([a, b]);
    expect(activeWarnings(map, 5000)).toEqual([b]);
  });

  it('only outlines the actual leg, while both endpoints are visible', () => {
    expect(visibleWarningLeg(map, a)).toBe(incoming);
    expect(visibleWarningLeg({ ...map, armies: [{ ...incoming, status: 'returning' }] }, a)).toBeUndefined();
    expect(
      visibleWarningLeg(
        { ...map, regions: [region('a', 'k2', { fog: 'remembered' }), region('b', 'me')] },
        a,
      ),
    ).toBeUndefined();
  });
});

describe('march targets and goals', () => {
  const map = {
    myKingdomId: 'me',
    regions: [
      region('home', 'me'),
      region('mine2', 'me'),
      region('bandit', null),
      region('foe', 'k2'),
      region('cap', 'k2', { isCapital: true }),
      region('far', null),
      region('fog', null, { fog: 'unseen' }),
    ],
    roads: [
      ['home', 'bandit'],
      ['home', 'mine2'],
      ['mine2', 'foe'],
      ['bandit', 'far'],
      ['mine2', 'cap'],
      ['home', 'fog'],
    ],
  } as unknown as SeasonMapView;

  it('reaches neighbours and lands behind my own regions, never past a foreign one', () => {
    expect(marchTargets(map, 'home')).toEqual(['bandit', 'cap', 'foe']);
  });

  it('limits staged daily clash orders to one adjacent road', () => {
    const clash = { ...map, season: { id: 's', number: 1, startsAt: 0, endsAt: 100, dailyClash: true } };
    expect(marchTargets(clash, 'home')).toEqual(['bandit']);
    expect(marchTargets(clash, 'mine2')).toEqual(['cap', 'foe']);
  });

  it('uses active full alliances and directional offensive passage as daily-clash transit', () => {
    const clash: SeasonMapView = {
      ...map,
      season: { id: 's', number: 1, startsAt: 0, endsAt: 100, dailyClash: true },
      regions: [
        region('home', 'me'),
        region('pass', 'p'),
        region('allied', 'a'),
        region('ally-back', 'a'),
        region('enemy', 'e'),
      ],
      roads: [
        ['home', 'pass'],
        ['pass', 'allied'],
        ['allied', 'ally-back'],
        ['allied', 'enemy'],
      ],
      pacts: [{ id: 'pact', kind: 'full', kingdoms: ['me', 'a'], endsAt: 50, cancelling: false }],
      agreements: [
        {
          id: 'passage',
          revision: 0,
          proposerId: 'me',
          recipientId: 'p',
          awaitingId: 'p',
          terms: { kind: 'passage', purpose: 'offensive', hours: 1, price: 0 },
          status: 'active',
          expiresAt: 0,
          endsAt: 40,
          shipments: [],
        },
      ],
    };
    expect(marchTargets(clash, 'home', 20)).toEqual(['allied', 'enemy', 'pass']);
    expect(marchTargets(clash, 'home', 40)).toEqual(['pass']);
    const passage = clash.agreements?.[0];
    if (!passage) throw new Error('Missing passage setup');
    expect(
      marchTargets(
        { ...clash, agreements: [{ ...passage, proposerId: 'p', recipientId: 'me' }] },
        'home',
        20,
      ),
    ).toEqual(['pass']);
  });

  it('bandits are occupied, capitals raided, other land either', () => {
    expect(goalsFor(map, 'bandit')).toEqual({ occupy: true, raid: false });
    expect(goalsFor(map, 'cap')).toEqual({ occupy: false, raid: true });
    expect(goalsFor(map, 'foe')).toEqual({ occupy: true, raid: true });
    expect(goalsFor(map, 'mine2')).toEqual({ occupy: false, raid: false });
  });
});

describe('map payload defaults', () => {
  it('an old payload without armies or warnings becomes empty lists, and armies get a leg end', () => {
    const old = { myKingdomId: 'me', regions: [], roads: [], kingdoms: [] } as unknown as SeasonMapView;
    const m = withMapDefaults(old);
    expect(m.armies).toEqual([]);
    expect(m.warnings).toEqual([]);
    expect(groupArmies(m.armies, m.warnings)).toEqual([]);
    const a = withMapDefaults({ ...old, armies: [{ ...army('x'), legEndsAt: undefined }] } as never)
      .armies[0];
    expect(a?.legEndsAt).toBe(0);
    expect(liveProgress(a as MapArmyView, 100, 5000)).toBe(0.5);
  });
});

describe('clock times', () => {
  it('the arrival label uses Arabic-Indic digits only', () => {
    const now = Date.UTC(2026, 11, 2, 8, 46);
    const text = arrivalText(now + 24 * 3_600_000, now);
    expect(text).not.toMatch(/[0-9]/);
    expect(text).toContain('١٠:٤٦');
  });
});

describe('army marker placement', () => {
  it('stands on the road, never inside the town at either end', () => {
    expect(onRoad(0)).toBe(ROAD_SPAN.from);
    expect(onRoad(1)).toBe(ROAD_SPAN.to);
    expect(onRoad(-1)).toBe(ROAD_SPAN.from);
    expect(onRoad(0.5)).toBeCloseTo((ROAD_SPAN.from + ROAD_SPAN.to) / 2);
  });
  it('timer chips use Arabic-Indic digits and change once a minute', () => {
    expect(chipTime(9 * 3_600_000 + 36 * 60_000)).toBe('٩ س و٣٦ د');
    expect(chipTime(45 * 60_000)).toBe('٤٥ د');
    expect(chipTime(10_000)).toBe('١ د');
    expect(chipTime(7_200_000)).toBe('٢ س');
    expect(liveChipTime(86 * 60_000)).toBe('١ س و٢٦ د');
    expect(liveChipTime(45 * 60_000 + 10_000)).toBe('٤٥ د و١٠ ث');
    expect(liveChipTime(9_000)).toBe('٩ ث');
  });
  it('says when taken land settles', () => {
    expect(settleChipText(3 * 3_600_000 + 20 * 60_000)).toBe('هيستقر بعد ٣ س و٢٠ د');
    expect(settleCardText(45 * 60_000)).toBe('بيطلّع نص إنتاجه، هيستقر بعد ٤٥ د');
  });
});

describe('attack action on a foreign card', () => {
  const base = (over: Partial<Record<string, Partial<MapViewRegion>>> = {}) =>
    ({
      myKingdomId: 'me',
      regions: [
        region('home', 'me', over.home),
        region('north', 'me', over.north),
        region('bandit', null),
        region('far', null),
      ],
      roads: [
        ['home', 'bandit'],
        ['north', 'bandit'],
        ['bandit', 'far'],
        ['home', 'north'],
      ],
    }) as unknown as SeasonMapView;

  it('attacks from the reaching region with the most soldiers', () => {
    const map = base({ home: { garrison: { swordsman: 5 } }, north: { garrison: { swordsman: 20 } } });
    const withArmies = {
      ...map,
      armies: [
        army('small', { mine: true, status: 'idle', regionId: 'home', units: { swordsman: 5 } }),
        army('big', { mine: true, status: 'idle', regionId: 'north', units: { swordsman: 20 } }),
        army('away', { mine: true, status: 'returning', regionId: 'home', units: { swordsman: 100 } }),
      ],
    };
    expect(attackOption(withArmies, 'bandit')).toEqual({
      kind: 'attack',
      fromId: 'north',
      fromName: 'north',
    });
  });
  it('allows attacking directly from region forces and flags returning-only forces as unavailable', () => {
    const withRegionForces = {
      ...base({ home: { garrison: { swordsman: 50 } } }),
      armies: [army('away', { mine: true, status: 'returning', units: { swordsman: 50 } })],
    };
    expect(attackOption(withRegionForces, 'bandit')).toEqual({
      kind: 'attack',
      fromId: 'home',
      fromName: 'home',
    });
    const onlyReturning = {
      ...base({}),
      armies: [army('away', { mine: true, status: 'returning', units: { levy: 50 } })],
    };
    expect(attackOption(onlyReturning, 'bandit')).toEqual({ kind: 'armies_unavailable' });
  });
  it('says there are no soldiers, and where to train', () => {
    const map = base({ north: { slots: [{ building: 'barracks', level: 1 }] } });
    expect(attackOption(map, 'bandit')).toEqual({ kind: 'no_troops', trainAt: 'north' });
  });
  it('sends one army at a time to a region, only with the war rules', () => {
    const sent = (status: MapArmyView['status']) => ({
      ...base({ home: { garrison: { swordsman: 50 } } }),
      season: { warRules: true } as SeasonMapView['season'],
      armies: [army('out', { mine: true, status, targetRegionId: 'bandit', arrivesAt: 9000 })],
    });
    expect(attackOption(sent('marching'), 'bandit')).toEqual({ kind: 'army_sent', arrivesAt: 9000 });
    expect(marchTargets(sent('marching'), 'home')).not.toContain('bandit');
    // The battle is over and the army walks home: the next may leave.
    expect(attackOption(sent('returning'), 'bandit')?.kind).toBe('attack');
    const older = { ...sent('marching'), season: {} as SeasonMapView['season'] };
    expect(attackOption(older, 'bandit')?.kind).toBe('attack');
    expect(marchTargets(older, 'home')).toContain('bandit');
  });
  it('leaves a neutral starting land to the kingdom it is kept for', () => {
    const kept = (reservedFor: string) => {
      const map = base({ home: { garrison: { swordsman: 50 } } });
      return {
        ...map,
        kingdoms: [{ id: 'other', name: 'سالم' }],
        regions: map.regions.map((r) => (r.id === 'bandit' ? { ...r, reservedFor } : r)),
      } as unknown as SeasonMapView;
    };
    expect(attackOption(kept('other'), 'bandit')).toEqual({ kind: 'reserved', owner: 'سالم' });
    expect(marchTargets(kept('other'), 'home')).not.toContain('bandit');
    const mine = kept(base().myKingdomId as string);
    expect(attackOption(mine, 'bandit')?.kind).toBe('attack');
    expect(marchTargets(mine, 'home')).toContain('bandit');
  });
  it('says there is no land of mine next to it', () => {
    expect(attackOption(base(), 'far')).toEqual({ kind: 'no_land' });
  });
  it('says so when mountains close the border with land of mine', () => {
    const map = base();
    const walls = (pairs: [string, string][]) => ({
      ...map,
      season: { ...map.season, kingdomsMap: { walls: pairs } },
    });
    expect(attackOption(walls([['far', 'home']]), 'far')).toEqual({ kind: 'mountains' });
    expect(attackOption(walls([['home', 'far']]), 'far')).toEqual({ kind: 'mountains' });
    expect(attackOption(walls([['far', 'bandit']]), 'far')).toEqual({ kind: 'no_land' });
  });
  it('offers nothing on my own or unseen land', () => {
    expect(attackOption(base(), 'home')).toBeNull();
  });
});

import { leavesEmpty, safeSend, stayingHome } from './marchView.ts';

describe('safe send default', () => {
  it('sends 60% of each unit and leaves the rest', () => {
    const g = { swordsman: 10, archer: 5 };
    expect(safeSend(g)).toEqual({ swordsman: 6, archer: 3 });
    expect(stayingHome(g, safeSend(g))).toBe(6);
  });
  it('one soldier still goes (the warning then asks)', () => {
    const g = { swordsman: 1 };
    expect(safeSend(g)).toEqual({ swordsman: 1 });
    expect(leavesEmpty(g, safeSend(g))).toBe(true);
  });
  it('leavesEmpty only when nothing stays', () => {
    expect(leavesEmpty({ swordsman: 4 }, { swordsman: 4 })).toBe(true);
    expect(leavesEmpty({ swordsman: 4 }, { swordsman: 3 })).toBe(false);
    expect(leavesEmpty({}, {})).toBe(false);
  });
});

import { afterEach } from 'vitest';
import { setCombatV6 } from '../rules.ts';
import { capCounts, fillArmy, v6OutcomeHint } from './marchView.ts';
import { countTotal } from './trainView.ts';

describe('Combat V6 march sheet helpers', () => {
  afterEach(() => setCombatV6(false));
  const c = (x: Record<string, number>) => x as never;
  const sum = (c: Record<string, number | undefined>) =>
    Object.values(c).reduce<number>((n, v) => n + (v ?? 0), 0);

  it('fillArmy takes everyone when the garrison is 100 or fewer', () => {
    setCombatV6(true);
    expect(fillArmy(c({ swordsman: 35, hakim: 20 }))).toEqual({ swordsman: 35, hakim: 20 });
  });
  it('fillArmy fills 100 in the garrison mix and never exceeds what is there', () => {
    setCombatV6(true);
    const g = { swordsman: 80, archer: 40, shieldbearer: 20, hakim: 10 };
    const f = fillArmy(c(g)) as Record<string, number>;
    expect(sum(f)).toBe(100);
    for (const [u, n] of Object.entries(f))
      expect(n).toBeLessThanOrEqual((g as Record<string, number>)[u] ?? 0);
    expect(f.swordsman).toBeGreaterThan(f.archer ?? 0);
  });
  it('fillArmy of nothing is empty', () => {
    setCombatV6(true);
    expect(fillArmy({})).toEqual({});
  });
  it('capCounts trims from the largest stack', () => {
    setCombatV6(true);
    expect(capCounts({ swordsman: 80, archer: 50 }, 100)).toEqual({ swordsman: 50, archer: 50 });
  });
  it('safeSend in V6 never passes 100', () => {
    setCombatV6(true);
    expect(countTotal(safeSend(c({ swordsman: 120, halberdier: 80 })))).toBe(100);
  });
  it('stay-home and totals count V6-only ids', () => {
    setCombatV6(true);
    const g = c({ shieldbearer: 4, halberdier: 3, sapper: 2, hakim: 1 });
    expect(stayingHome(g, c({ shieldbearer: 1, sapper: 2 }))).toBe(7);
    expect(countTotal(g)).toBe(10);
    expect(leavesEmpty(g, g)).toBe(true);
  });
  it('outcome hint: occupy for plain land, loot only for a core', () => {
    expect(v6OutcomeHint({ ownerId: 'k2' })).toBe('لو كسبت هتاخد الإقليم');
    expect(v6OutcomeHint({ ownerId: null })).toBe('لو كسبت هتاخد الإقليم');
    expect(v6OutcomeHint({ ownerId: 'k2', isCapital: true })).toBe('أرض محمية: غنيمة بس');
    expect(v6OutcomeHint({ ownerId: 'k2' }, true)).toBe('أرض محمية: غنيمة بس');
  });
});
