import {
  ECONOMY_START,
  ERA1_STARTER_UNITS,
  autoFormationRanks,
  banditsToV6,
  simulateCombatRanks,
  toCombatRanksSide,
  type SeasonMapView,
  type V6xTerrain,
} from '@mamalik/shared';
import { describe, expect, it, vi } from 'vitest';
import { bookLines, guideBookSheet } from './guideBook.ts';
import { marchHint, pactHint, regionHint, resultSheet, tipHint, withHint } from './guidePanels.ts';
import { computeGuideStep, FIRST_ARMY, nextOrder } from './guideSteps.ts';
import {
  forSeason,
  GUIDE_KEY,
  guideResult,
  NEW_GUIDE,
  readGuide,
  resultSeen,
  startGuide,
  type GuideState,
} from './guideState.ts';
import { nextTip, pactChoice, type TipId } from './tips.ts';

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
  sites?: unknown[];
  stock?: Record<string, number>;
  season?: object;
  armies?: unknown[];
  /** I hold the bandits' land too. */
  grown?: boolean;
  extra?: object;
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
    season: { id: 's', startsAt: T0, endsAt: T0 + 7 * 86_400_000, kingdomsMap: true, ...o.season },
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
        sites: o.sites ?? [],
        slots: [
          o.barracks ? { building: 'barracks', level: 1 } : { building: null, level: 0 },
          { building: null, level: 0 },
        ],
      }),
      region('b1', { richness: o.richness ?? 'poor', ownerId: o.grown ? 'me' : null }),
      region('b2', {}),
      region('e1', { isCapital: true, ownerId: 'you' }),
    ],
    roads: [
      ['r1', 'b1'],
      ['b1', 'b2'],
      ['b1', 'e1'],
    ],
    armies: o.armies ?? [],
    warnings: [],
    pacts: [],
    agreements: [],
    economy: {
      queue: o.queue ?? [],
      training: o.training ?? [],
      lanes: { main: { active: 0, queued: 0 }, capital: { active: 1, queued: 0 } },
      updatedAt: T0,
      stock: Object.fromEntries(
        ['food', 'wood', 'stone', 'iron', 'gold'].map((id) => [
          id,
          { amount: o.stock?.[id] ?? 500, ratePerHour: 10, cap: 1000 },
        ]),
      ),
    },
    ...o.extra,
  } as unknown as SeasonMapView;
}
const step = (o: Opts, g: Partial<GuideState> = {}) => computeGuideStep(makeMap(o), { ...G, ...g }, T0);

describe('guide steps', () => {
  const barracksQueued = {
    target: 'slot',
    building: 'barracks',
    regionId: 'r1',
    position: 0,
    completesAt: T0 + 5,
    status: 'in_progress',
  };
  const t = { regionId: 'r1', unit: 'shieldbearer', count: 25, completesAt: T0 + 9 };
  const army = { shieldbearer: 25, halberdier: 25 };
  const marching = { mine: true, status: 'marching', targetRegionId: 'b1', arrivesAt: T0 + 99 };

  it("sends the first day's soldiers out while the barracks is being built", () => {
    const each = ECONOMY_START.soldiers / ERA1_STARTER_UNITS.length;
    const garrison = Object.fromEntries(ERA1_STARTER_UNITS.map((u) => [u, each]));
    expect(step({ garrison })).toMatchObject({ id: 'barracks', text: expect.stringContaining('معاك') });
    expect(step({ garrison, queue: [barracksQueued] })).toMatchObject({
      id: 'attack',
      regionId: 'b1',
      send: 50,
    });
    // A land that needs more than he has waits for the barracks: nobody can be trained before it.
    expect(step({ garrison, queue: [barracksQueued], richness: 'rich' })).toMatchObject({
      id: 'barracks_wait',
    });
    expect(
      step(
        { garrison: { shieldbearer: 10 }, queue: [barracksQueued], armies: [marching] },
        { attacked: true },
      ),
    ).toMatchObject({ id: 'defence' });
  });

  it('walks barracks → soldiers → attack → defence → "you can close now" from the real kingdom', () => {
    expect(step({})).toMatchObject({ id: 'barracks', regionId: 'r1', slot: 0 });
    expect(step({ queue: [barracksQueued] })).toMatchObject({ id: 'barracks_wait', until: T0 + 5 });
    expect(step({ barracks: true })).toMatchObject({
      id: 'train',
      order: { unit: 'shieldbearer', count: 25 },
    });
    expect(step({ barracks: true, training: [t] })).toMatchObject({
      id: 'train',
      order: { unit: 'halberdier', count: 25 },
    });
    expect(
      step({ barracks: true, garrison: { shieldbearer: 25 }, training: [{ ...t, unit: 'halberdier' }] }),
    ).toMatchObject({ id: 'train_wait', until: T0 + 9 });
    expect(step({ barracks: true, garrison: army })).toMatchObject({
      id: 'attack',
      regionId: 'b1',
      send: 50,
    });
    const gone = { attacked: true };
    const armies = [marching];
    expect(step({ barracks: true, armies }, gone)).toMatchObject({
      id: 'guard',
      order: { unit: 'shieldbearer', count: 25 },
    });
    expect(step({ barracks: true, armies, training: [t] }, gone)).toMatchObject({ id: 'guard_wait' });
    expect(step({ barracks: true, armies, garrison: { shieldbearer: 25 } }, gone)).toMatchObject({
      id: 'defence',
    });
    expect(step({ barracks: true, armies }, { ...gone, defended: true })).toMatchObject({
      id: 'march_wait',
      regionId: 'b1',
      until: T0 + 99,
    });
  });

  it('fills the barracks wait with a resource upgrade, once, and only when it can be paid', () => {
    const sites = [
      { kind: 'forest', stars: 1, level: 1 },
      { kind: 'farmland', stars: 1, level: 1 },
    ];
    const queue = [barracksQueued];
    expect(step({ queue, sites })).toMatchObject({ id: 'site', regionId: 'r1', site: 1 });
    expect(step({ queue, sites, stock: { wood: 0, stone: 0, iron: 0 } })?.id).toBe('barracks_wait');
    const upgrading = { target: 'site', regionId: 'r1', position: 1, status: 'in_progress' };
    expect(step({ queue: [barracksQueued, upgrading], sites })?.id).toBe('barracks_wait');
    expect(step({ barracks: true, sites })?.id).toBe('site');
    const done = [{ ...sites[0], level: 2 }, sites[1]];
    expect(step({ barracks: true, sites: done })?.id).toBe('train');
  });

  it('comes back with the result, then the second land, then stops', () => {
    const result = { id: 'i1', battleId: 'x', regionId: 'b1', name: 'b1', won: true };
    const home = { attacked: true, defended: true };
    expect(step({ barracks: true, grown: true }, { ...home, result })).toMatchObject({ id: 'result' });
    const next = { ...home, ...resultSeen(result) };
    expect(step({ barracks: true, grown: true }, next)).toMatchObject({ id: 'train' });
    expect(step({ barracks: true, grown: true, garrison: army }, next)).toMatchObject({
      id: 'attack',
      regionId: 'b2',
    });
    expect(step({ barracks: true, grown: true, armies: [marching] }, next)).toBeNull();
    // A lost battle goes back to raising an army.
    const lost = { ...home, ...resultSeen({ ...result, won: false }) };
    expect(lost.attacked).toBe(false);
    expect(step({ barracks: true }, lost)?.id).toBe('train');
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
    const previous = { ...G, battle: true, done: true, attacked: true, defended: true, won: true };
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

describe('the first report', () => {
  const card = (x: object = {}, createdAt = T0) => ({
    unseen: 1,
    items: [
      {
        id: 'i1',
        kind: 'battle',
        createdAt,
        data: {
          battleId: 'x',
          regionId: 'b1',
          regionName: 'b1',
          role: 'attacker',
          opponentName: null,
          won: true,
          ...x,
        },
      },
    ],
  });
  const sent = { ...G, attacked: true, attackedAt: T0 - 5 };
  const read = (inbox: object, g: GuideState = sent) => guideResult(inbox as never, g);
  it('is only my own attack on bandits, once, and never an older one', () => {
    expect(read(card())).toMatchObject({ id: 'i1', battleId: 'x', won: true });
    expect(read(card({ role: 'defender' }))).toBeNull();
    expect(read(card({ opponentName: 'كريم' }))).toBeNull();
    expect(read(card({}, T0 - 9))).toBeNull();
    expect(read(card(), { ...sent, seenResult: 'i1' })).toBeNull();
    expect(read(card(), { ...sent, attacked: false })).toBeNull();
    expect(read(card(), { ...sent, done: true })).toBeNull();
  });
  it('shows points only for a win', () => {
    const result = { id: 'i1', battleId: 'x', regionId: 'b1', name: 'b1', won: true };
    const ui = { points: 117, racePoints: 3, onWatch: vi.fn(), onNext: vi.fn() };
    const text = (won: boolean) => JSON.stringify(resultSheet({ ...result, won }, ui).blocks);
    expect(text(true)).toContain('١١٧');
    expect(text(false)).not.toContain('١١٧');
  });
});

describe('tips', () => {
  const clock = { speed: 3, truce: true, paced: true } as const;
  const H = 3_600_000;
  const quiet: GuideState = { ...G, done: true };
  const tip = (o: Opts, g: Partial<GuideState> = {}, only: TipId | null = null) =>
    nextTip(makeMap(o), { ...quiet, ...g }, { clock, now: T0, only });
  const plan = (hours: number) => ({
    eraPlan: { warAt: T0 + hours * H, castleAt: T0 + 99 * H },
  });

  it('waits for the guide, honours the off switch, and also serves players who skipped', () => {
    const o = { season: plan(10) };
    expect(tip(o)).toMatchObject({ id: 'pact', regionId: 'e1' });
    expect(tip(o, { intro: 'skip', done: false })?.id).toBe('pact');
    expect(tip(o, { done: false })).toBeNull();
    expect(tip(o, { intro: null })).toBeNull();
    expect(tip(o, { tipsOff: true })).toBeNull();
    expect(tip(o, { tips: ['pact'] })).toBeNull();
  });
  it('does not offer a pact long before the war', () => {
    expect(tip({ season: plan(40) })).toBeNull();
  });
  it('keeps to the tip this visit started with', () => {
    const o = { season: plan(10), stock: { food: 5 } };
    expect(tip(o, { tips: ['pact'] })?.id).toBe('market');
    expect(tip(o, { tips: ['pact'] }, 'pact')).toBeNull();
    expect(tip(o, {}, 'market')?.id).toBe('market');
  });
  it('tells once about the camps, an empty place for a skill and the corridor, where there are any', () => {
    const tries = { amount: 6, most: 12, nextAt: null, untilChest: 3 };
    const extra = { camps: { tries, camps: [], open: null }, skills: [] } as never;
    expect(tip({ season: plan(40), extra })?.id).toBe('camps');
    expect(tip({ season: plan(40), extra }, { tips: ['camps'] })).toBeNull();
    const map = makeMap({ season: plan(40), extra });
    const at = (levels: object) => nextTip(map, quiet, { clock, now: T0, levels })?.id;
    expect(at({ shieldbearer: 2 })).toBe('skill');
    expect(at({ shieldbearer: 1, archer: 4 })).toBe('camps');
    const storm = { power: 'storm', stage: 0, beastLeft: null, tried: false };
    const walk = {
      corridors: [storm],
      corridorNow: { open: null, walks: ['storm'], opensAt: [T0], doors: [{}] },
    } as never;
    expect(tip({ season: plan(40), extra: walk })?.id).toBe('power');
  });
  it('lights a pact length that outlives the opening of the war', () => {
    expect(pactChoice(makeMap({ season: plan(20) }), clock, T0)).toBe(2);
    expect(pactChoice(makeMap({ season: plan(5) }), clock, T0)).toBe(1);
    expect(pactChoice(makeMap({}), clock, T0)).toBe(0);
  });
});

describe('the book', () => {
  it('has no page for eras or landmarks in a season without them', () => {
    const ui = { now: T0, page: null, tipsOn: true, onPage: vi.fn(), onTips: vi.fn(), onClose: vi.fn() };
    const list = (o: Opts) => JSON.stringify(guideBookSheet({ map: makeMap(o), ...ui }).blocks);
    expect(list({})).not.toContain('العصور');
    expect(list({ season: { eraPlan: { warAt: 1, castleAt: 3 } } })).toContain('العصور');
    expect(list({})).not.toContain('المعسكرات والقدرات');
    expect(list({ season: { skills: true } })).toContain('المعسكرات والقدرات');
    const quests = (season: object) => bookLines('quests', makeMap({ season })).join();
    expect(quests({ skills: true })).not.toContain('الدهليز');
    expect(quests({ powers: true, activeEconomy: true })).toContain('الدهليز');
    expect(quests({ powers: true, activeEconomy: true })).toMatch(/المرحلتين [1١] و[2٢]، .*الوحش/);
    expect(bookLines('win', makeMap()).join()).not.toContain('القلعة');
    expect(bookLines('win', makeMap({ extra: { landmarks: { places: [] } } })).join()).toContain('القلعة');
  });
});

describe('guide hints', () => {
  it('explains the confirmation on the same button, so the sheet does not jump', () => {
    const model = {
      blocks: [{ k: 'chips', liveKey: 'march-fill', items: [] }],
      bottomBar: [{ k: 'buttons', liveKey: 'march-actions', items: [] }],
    } as never;
    const o = { confirming: false, beforeWar: true, prepGold: 150 };
    expect(marchHint(model, 10, 50, o)?.spot).toMatchObject({ block: 0 });
    const send = marchHint(model, 50, 50, o);
    const confirm = marchHint(model, 50, 50, { ...o, confirming: true });
    expect(send?.spot).toEqual(confirm?.spot);
    expect(send?.text).not.toBe(confirm?.text);
  });
  it('points a followed tip at the button it named', () => {
    const model = { blocks: [{ k: 'button', label: 'ابعت كشّاف · ٤٠ دهب' }] } as never;
    expect(tipHint(model, 'scout')?.spot.block).toBe(0);
    expect(tipHint(model, 'pact')).toBeNull();
    const pact = { blocks: [1, 2, 3].map(() => ({ k: 'button', label: 'ابعت طلب لمدة' })) } as never;
    expect(pactHint(pact, 1, true)?.spot.block).toBe(1);
  });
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
