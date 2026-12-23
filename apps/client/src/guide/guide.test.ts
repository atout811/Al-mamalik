import {
  ERA1_STARTER_UNITS,
  autoFormationRanks,
  banditsToV6,
  simulateCombatRanks,
  toCombatRanksSide,
  type SeasonMapView,
  type V6xTerrain,
} from '@mamalik/shared';
import { describe, expect, it, vi } from 'vitest';
import { regionHint, withHint } from './guidePanels.ts';
import { computeGuideStep, FIRST_ARMY, nextOrder } from './guideSteps.ts';
import { forSeason, GUIDE_KEY, NEW_GUIDE, readGuide, startGuide, type GuideState } from './guideState.ts';
import { fightLesson, LESSON_ARCHERS, LESSON_SPOT, lessonArmy, lessonReady } from './trainingBattle.ts';

// Nothing here draws: the modules only need Phaser's names to exist while they load.
vi.mock('phaser', () => {
  const Stub = vi.fn();
  return { default: { Scene: Stub, GameObjects: { Container: Stub, Zone: Stub } } };
});

const T0 = Date.UTC(2026, 11, 21, 12);
const G: GuideState = { ...NEW_GUIDE, intro: 'yes', seasonId: 's' };

type Opts = {
  barracks?: boolean;
  queue?: unknown[];
  training?: unknown[];
  garrison?: Record<string, number>;
  richness?: 'poor' | 'normal' | 'rich';
};
/** Capital r1 (mine) next to neutral b1; e1 is a rival's capital behind it. */
function makeMap(o: Opts = {}): SeasonMapView {
  const region = (id: string, x: object) => ({
    id,
    x: 0,
    y: 0,
    fog: 'visible',
    seenAt: null,
    isCapital: false,
    ownerId: null,
    name: id,
    terrain: 'plain',
    richness: 'poor',
    sites: [],
    slotCount: 2,
    slots: null,
    garrison: null,
    economy: null,
    ...x,
  });
  return {
    season: { id: 's', startsAt: T0, endsAt: T0 + 7 * 86_400_000 },
    myKingdomId: 'me',
    kingdoms: [
      { id: 'me', name: 'أنا' },
      { id: 'you', name: 'كريم' },
    ],
    regions: [
      region('r1', {
        isCapital: true,
        ownerId: 'me',
        garrison: o.garrison ?? {},
        slots: [
          o.barracks ? { building: 'barracks', level: 1 } : { building: null, level: 0 },
          { building: null, level: 0 },
        ],
      }),
      region('b1', { richness: o.richness ?? 'poor' }),
      region('e1', { isCapital: true, ownerId: 'you' }),
    ],
    roads: [
      ['r1', 'b1'],
      ['b1', 'e1'],
    ],
    armies: [],
    warnings: [],
    pacts: [],
    agreements: [],
    economy: { queue: o.queue ?? [], training: o.training ?? [] },
  } as unknown as SeasonMapView;
}
const step = (o: Opts, g: Partial<GuideState> = {}) => computeGuideStep(makeMap(o), { ...G, ...g }, T0);

describe('guide steps', () => {
  it('walks barracks → soldiers → attack → defence → pact from the real kingdom', () => {
    expect(step({})).toMatchObject({ id: 'barracks', regionId: 'r1', slot: 0 });
    const q = {
      target: 'slot',
      building: 'barracks',
      regionId: 'r1',
      position: 0,
      completesAt: T0 + 5,
      status: 'in_progress',
    };
    expect(step({ queue: [q] })).toMatchObject({ id: 'barracks_wait', until: T0 + 5 });
    expect(step({ barracks: true })).toMatchObject({
      id: 'train',
      order: { unit: 'shieldbearer', count: 25 },
    });
    const t = { regionId: 'r1', unit: 'shieldbearer', count: 25, completesAt: T0 + 9 };
    expect(step({ barracks: true, training: [t] })).toMatchObject({
      id: 'train',
      order: { unit: 'halberdier', count: 25 },
    });
    expect(
      step({ barracks: true, garrison: { shieldbearer: 25 }, training: [{ ...t, unit: 'halberdier' }] }),
    ).toMatchObject({ id: 'train_wait', until: T0 + 9 });
    const army = { shieldbearer: 25, halberdier: 25 };
    expect(step({ barracks: true, garrison: army })).toMatchObject({
      id: 'attack',
      regionId: 'b1',
      send: 50,
    });
    const gone = { attacked: true };
    expect(step({ barracks: true }, gone)).toMatchObject({
      id: 'guard',
      order: { unit: 'shieldbearer', count: 25 },
    });
    expect(step({ barracks: true, training: [t] }, gone)).toMatchObject({ id: 'guard_wait' });
    expect(step({ barracks: true, garrison: { shieldbearer: 25 } }, gone)).toMatchObject({ id: 'defence' });
    const def = { ...gone, defended: true };
    expect(step({ barracks: true }, def)).toMatchObject({ id: 'pact', regionId: 'e1' });
    expect(step({ barracks: true }, { ...def, pacted: true })).toBeNull();
  });

  it('asks for more soldiers when only a stronger land is in reach', () => {
    const army = { shieldbearer: 25, halberdier: 25 };
    expect(step({ barracks: true, garrison: army, richness: 'normal' })).toMatchObject({ id: 'train' });
  });

  it('is silent before the answer, after skipping and when finished', () => {
    expect(step({}, { intro: null })).toBeNull();
    expect(step({}, { intro: 'skip' })).toBeNull();
    expect(step({}, { done: true })).toBeNull();
  });

  it('asks for spears even when the shields come with archers, who lose to the same bandits', () => {
    expect(nextOrder({ shieldbearer: 50 }, FIRST_ARMY.poor)).toEqual({ unit: 'halberdier', count: 25 });
    expect(nextOrder({ shieldbearer: 25, archer: 25 }, FIRST_ARMY.poor)).toEqual({
      unit: 'halberdier',
      count: 25,
    });
    expect(nextOrder({ shieldbearer: 10, halberdier: 22 }, FIRST_ARMY.poor)?.count).toBe(25);
  });
});

describe('guide memory', () => {
  it('replays training and resets one-off lessons while reading existing buildings from the map', () => {
    const previous = { ...G, battle: true, done: true, attacked: true, defended: true, pacted: true };
    const restarted = startGuide(previous, true);
    expect(restarted).toEqual(G);
    expect(step({ barracks: true }, restarted)?.id).toBe('train');
    expect(startGuide({ ...G, battle: true }, false).battle).toBe(true);
  });
  const store = (v: string | null) => ({
    getItem: (k: string) => (k === GUIDE_KEY ? v : null),
    setItem: () => {},
  });
  it('starts fresh, stays off when storage is blocked or broken, and forgets last season', () => {
    expect(readGuide(store(null)).intro).toBeNull();
    expect(readGuide(null).done).toBe(true);
    expect(readGuide(store('{oops')).done).toBe(true);
    expect(forSeason({ ...G, attacked: true }, 's').attacked).toBe(true);
    expect(forSeason({ ...G, attacked: true }, 'next').attacked).toBe(false);
  });
});

describe('guide hints', () => {
  const ui = {
    expandedSlot: null,
    unit: 'shieldbearer',
    count: 1,
    season: { startsAt: T0, endsAt: T0 + 1 },
    now: T0,
  } as const;
  it('points at the tab, the slot and then the order button', () => {
    const model = {
      blocks: [
        { k: 'text', text: 'x' },
        { k: 'row', title: 'خانة فاضية ١' },
      ],
    } as never;
    const s = step({});
    if (!s) throw new Error('a new kingdom starts with a step');
    expect(regionHint(model, s, { ...ui, tab: 'train' })?.spot.bar).toBe(true);
    const hint = regionHint(model, s, { ...ui, tab: 'build' });
    expect(hint?.spot).toMatchObject({ block: 1 });
    const shown = withHint(model, hint);
    expect(shown.topBar).toHaveLength(1);
    expect(withHint(model, null)).toBe(model);
    expect(regionHint(model, { ...s, id: 'barracks_wait' }, { ...ui, tab: 'build' })).toBeNull();
  });
});

describe('training battle', () => {
  it('is lost with the archers in front and won behind the shields, whatever the seed', () => {
    const start = lessonArmy();
    expect(lessonReady(start)).toBe(false);
    const fixed = start.map((s, i) => (i === LESSON_ARCHERS ? { ...s, ...LESSON_SPOT } : s));
    expect(lessonReady(fixed)).toBe(true);
    for (let i = 0; i < 8; i++) {
      expect(fightLesson(start, `t${i}`).winner).not.toBe('attacker');
      expect(fightLesson(fixed, `t${i}`).winner).toBe('attacker');
    }
  });

  it('is won from every place the board accepts as "behind the shields"', () => {
    const start = lessonArmy();
    for (const x of [70, 130, 200, 270, 330])
      for (const y of [440, 475, 505]) {
        const squads = start.map((s, i) => (i === LESSON_ARCHERS ? { ...s, x, y } : s));
        expect(lessonReady(squads)).toBe(true);
        expect(fightLesson(squads).winner, `${x},${y}`).toBe('attacker');
      }
  });
});

describe('first army', () => {
  it('asks only for soldiers a new season can train', () => {
    for (const army of Object.values(FIRST_ARMY))
      for (const unit of Object.keys(army)) expect(ERA1_STARTER_UNITS).toContain(unit);
  });

  // The bandits of a land with no resource stars: what season maps place next to a new kingdom.
  it.each([
    ['poor', { levy: 12, spearman: 4 }],
    ['normal', { levy: 14, swordsman: 6, spearman: 4, archer: 4 }],
  ] as const)('beats the bandits of a %s land on every terrain', (land, bandits) => {
    const side = (army: object, t: V6xTerrain) => toCombatRanksSide(autoFormationRanks(army, t), {});
    for (const terrain of ['plain', 'forest', 'mountain', 'river'] as V6xTerrain[])
      for (let i = 0; i < 3; i++) {
        const { result } = simulateCombatRanks({
          attacker: side(FIRST_ARMY[land], terrain),
          defender: side(banditsToV6(bandits), terrain),
          terrain,
          seed: `g${i}`,
        });
        expect(result.winner, `${land} ${terrain} ${i}`).toBe('attacker');
      }
  });
});
