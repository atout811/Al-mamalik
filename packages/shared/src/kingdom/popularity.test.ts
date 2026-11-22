import { describe, expect, it } from 'vitest';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import { FESTIVALS, POPULARITY } from '../config/popularity.ts';
import {
  advancePeople,
  effectiveSettings,
  nextPopularityWatch,
  peopleRates,
  popularityReasons,
  popularityView,
  recruitHeadroom,
  targetPopularity,
  type PeopleState,
  type PopularityInputs,
} from './popularity.ts';

const T0 = Date.UTC(2026, 10, 21, 9, 0);
const base: PopularityInputs = {
  tax: 'normal',
  ration: 'normal',
  settingsAt: null,
  festival: null,
  lastDefeatAt: null,
  foodEmptyAt: null,
  populationCap: 200,
  military: 0,
};
const start: PeopleState = { popularity: 50, population: 40, updatedAt: T0 };
const after = (h: number) => T0 + h * MS_PER_HOUR;

describe('target popularity', () => {
  it('is neutral with normal taxes and rations', () => {
    expect(targetPopularity(base, 40, T0)).toBe(POPULARITY.neutral);
  });
  it('rises with gifts and a double ration, falls with harsh taxes', () => {
    expect(targetPopularity({ ...base, tax: 'gifts', ration: 'double' }, 40, T0)).toBe(80);
    expect(targetPopularity({ ...base, tax: 'harsh' }, 40, T0)).toBe(22);
  });
  it('counts a festival while it lasts, a recent defeat, famine and crowding', () => {
    const i: PopularityInputs = {
      ...base,
      festival: { kind: 'games', until: after(4) },
      lastDefeatAt: T0 - MS_PER_HOUR,
      foodEmptyAt: T0,
    };
    expect(popularityReasons(i, 190, T0).map((r) => r.kind)).toEqual([
      'festival',
      'defeat',
      'famine',
      'crowding',
    ]);
    expect(popularityReasons(i, 190, after(5)).map((r) => r.kind)).toEqual(['defeat', 'famine', 'crowding']);
    expect(popularityReasons(i, 190, after(25)).map((r) => r.kind)).toEqual(['famine', 'crowding']);
  });
});

describe('grace for absent players', () => {
  const harsh: PopularityInputs = { ...base, tax: 'harsh', ration: 'none', settingsAt: T0 };
  it('keeps harsh settings for 12 hours, then falls back to normal', () => {
    expect(effectiveSettings(harsh, after(11))).toEqual({ tax: 'harsh', ration: 'none' });
    expect(effectiveSettings(harsh, after(12))).toEqual({ tax: 'normal', ration: 'normal' });
  });
  it('never touches gifts or double rations', () => {
    const kind: PopularityInputs = { ...base, tax: 'gifts', ration: 'double', settingsAt: T0 };
    expect(effectiveSettings(kind, after(100))).toEqual({ tax: 'gifts', ration: 'double' });
  });
  it('cannot empty the capital: people stop leaving at the floor', () => {
    const s = advancePeople(
      { popularity: 5, population: 100, updatedAt: T0 },
      { ...base, tax: 'harsh' },
      after(500),
    );
    expect(s.population).toBe(POPULARITY.minPopulation);
  });
  it('lets popularity recover on its own once the grace lapses', () => {
    const s = advancePeople(start, harsh, after(48));
    expect(s.popularity).toBeCloseTo(50, 5);
  });
});

describe('settling', () => {
  it('grows by at least one person per hour at default settings through the housing cap', () => {
    const inputs = { ...base, populationCap: 60, military: 16 };
    expect(popularityView(start, inputs, T0).populationChangePerHour).toBe(1);
    for (let h = 1; h <= 24; h++) {
      const state = advancePeople(start, inputs, after(h));
      if (state.population < inputs.populationCap)
        expect(popularityView(state, inputs, after(h)).populationChangePerHour).toBeGreaterThanOrEqual(1);
    }
    const full = advancePeople(start, inputs, after(24));
    expect(full.population).toBe(inputs.populationCap);
    expect(popularityView(full, inputs, after(24)).populationChangePerHour).toBe(0);
  });
  it('moves popularity toward its target by at most the limit per hour', () => {
    const s = advancePeople(start, { ...base, tax: 'gifts' }, after(2));
    expect(s.popularity).toBeCloseTo(50 + 2 * POPULARITY.maxChangePerHour, 5);
  });
  it('is the same however the time is split (lazy, no ticking)', () => {
    const inputs: PopularityInputs = { ...base, tax: 'gifts', ration: 'double' };
    const once = advancePeople(start, inputs, after(30));
    let split = start;
    for (const h of [0.4, 3.3, 3.31, 11, 20, 30]) split = advancePeople(split, inputs, after(h));
    expect(split.updatedAt).toBe(once.updatedAt);
    expect(split.population).toBeCloseTo(once.population, 9);
    expect(split.popularity).toBeCloseTo(once.popularity, 9);
  });
  it('grows when happy, only up to the cap', () => {
    const s = advancePeople(start, { ...base, tax: 'gifts', ration: 'double' }, after(24 * 10));
    expect(s.population).toBeLessThanOrEqual(200);
    expect(s.population).toBeGreaterThan(150);
  });
  it('shrinks when unhappy, but not below the soldiers', () => {
    const s = advancePeople(
      { popularity: 10, population: 120, updatedAt: T0 },
      { ...base, tax: 'harsh', military: 90 },
      after(24 * 5),
    );
    expect(s.population).toBe(90);
  });
  it('a festival lifts popularity for its length and then lets it settle', () => {
    const f = FESTIVALS.games;
    const inputs: PopularityInputs = { ...base, festival: { kind: 'games', until: after(f.hours) } };
    const during = advancePeople(start, inputs, after(f.hours));
    expect(during.popularity).toBeGreaterThan(70);
    const later = advancePeople(during, inputs, after(f.hours + 24));
    expect(later.popularity).toBeCloseTo(50, 5);
  });
  it('does not change when called again with no new step', () => {
    const s = advancePeople(start, base, after(1));
    expect(advancePeople(s, base, s.updatedAt + 60_000)).toEqual(s);
  });
});

describe('rates and headroom', () => {
  it('taxes bring gold, gifts cost gold, rations eat food', () => {
    expect(peopleRates(100, base, T0)).toEqual({ gold: 6, food: 10 });
    expect(peopleRates(100, { ...base, tax: 'gifts', ration: 'double' }, T0)).toEqual({ gold: -3, food: 20 });
    expect(peopleRates(100, { ...base, ration: 'none' }, T0).food).toBe(0);
  });
  it('lets recruits come from the people, keeping some workers', () => {
    expect(recruitHeadroom(40, 0)).toBe(20);
    expect(recruitHeadroom(40.9, 15)).toBe(5);
  });
});

describe('worker wake-ups', () => {
  it('names the festival end, the grace end and a re-check while people move', () => {
    const inputs: PopularityInputs = {
      ...base,
      tax: 'harsh',
      settingsAt: T0,
      festival: { kind: 'feast', until: after(5) },
    };
    expect(nextPopularityWatch(start, inputs, T0)).toBe(after(3));
    expect(nextPopularityWatch({ ...start, popularity: 20 }, { ...base, tax: 'normal' }, T0)).toBe(after(3));
  });
  it('wakes for the festival end when that comes before a re-check', () => {
    const steady: PeopleState = { popularity: 50, population: 40, updatedAt: T0 };
    const i: PopularityInputs = { ...base, festival: { kind: 'feast', until: after(2) } };
    expect(nextPopularityWatch(steady, i, T0)).toBe(after(2));
  });
  it('sleeps when everything is steady', () => {
    const steady: PeopleState = { popularity: 45, population: 200, updatedAt: T0 };
    expect(nextPopularityWatch(steady, base, T0)).toBeNull();
  });
});
