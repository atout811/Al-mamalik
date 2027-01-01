import { describe, expect, it, vi } from 'vitest';
import type { InboxView, KingdomEconomyView, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

const { buildableRegions, freeBuilders, tourStep } = await import('./buildTour.ts');
const { homeUiLayout, HOME_BTN_H } = await import('./mapHomeUi.ts');
const { marchHint } = await import('../guide/guidePanels.ts');
const { inboxStack } = await import('./inboxCard.ts');
const { computeNextAction } = await import('./nextAction.ts');
const { seasonChipText, seasonLeftText } = await import('./seasonInfo.ts');

const T0 = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const s = (amount: number) => ({ amount, ratePerHour: 10, cap: 800 });

function map(o: { amount?: number; busy?: boolean; soldiers?: number } = {}): SeasonMapView {
  const region = (id: string, richness: string, ownerId: string | null, isCapital = false) => ({
    id,
    name: id,
    x: 0,
    y: 0,
    fog: 'visible',
    isCapital,
    ownerId,
    terrain: 'plains',
    richness,
    sites: [],
    slots: [{ building: null, level: 0 }],
    garrison: isCapital && o.soldiers ? { swordsman: o.soldiers } : null,
  });
  const a = s(o.amount ?? 700);
  return {
    myKingdomId: 'k1',
    kingdoms: [{ id: 'k1' }],
    regions: [
      region('poor', 'poor', 'k1'),
      region('rich', 'rich', 'k1'),
      region('cap', 'normal', 'k1', true),
      region('enemy', 'rich', 'k2'),
    ],
    roads: [],
    armies: [],
    warnings: [],
    economy: {
      updatedAt: T0,
      stock: { food: a, wood: a, stone: a, iron: a, gold: a },
      queue: [],
      lanes: {
        main: { active: o.busy ? 2 : 0, queued: 0, maxActive: 2, maxQueued: 3 },
        capital: { active: o.busy ? 1 : 0, queued: 0, maxActive: 1, maxQueued: 3 },
      },
      training: [],
      moves: [],
    } as unknown as KingdomEconomyView,
  } as unknown as SeasonMapView;
}

describe('the build button', () => {
  it('goes to the capital first, then the richer land, and never to land that is not mine', () => {
    expect(buildableRegions(map(), T0)).toEqual(['cap', 'rich', 'poor']);
  });
  it('has nowhere to go without a free builder or without the price', () => {
    expect(buildableRegions(map({ busy: true }), T0)).toEqual([]);
    expect(buildableRegions(map({ amount: 0 }), T0)).toEqual([]);
  });
  it('counts free builders and walks round', () => {
    expect(freeBuilders(map().economy as KingdomEconomyView)).toBe(3);
    expect(tourStep(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(tourStep(['a', 'b', 'c'], 'a', -1)).toBe('c');
    expect(tourStep(['a'], 'a', 1)).toBeNull();
  });
});

it('keeps the map buttons on the screen, apart, and above the bars', () => {
  for (const [w, h] of [
    [360, 640],
    [390, 844],
    [430, 932],
  ] as const) {
    const at = homeUiLayout(w, h, 170, 54);
    expect(at.world.x + at.world.w).toBeLessThanOrEqual(w);
    expect(at.world.y + HOME_BTN_H).toBeLessThanOrEqual(h - 170);
    expect(at.build.y + HOME_BTN_H).toBeLessThan(at.world.y);
    expect(at.camps.y + HOME_BTN_H).toBeLessThan(at.build.y);
    expect(at.camps.y).toBeGreaterThan(at.chip.y + 40);
  }
});

it('says the rank and the time left', () => {
  expect(seasonChipText(1, 5 * 24 * HOUR + 1)).toBe('المركز ١ · باقي ٥ أيام');
  expect(seasonLeftText(47 * HOUR)).toBe('باقي ٤٧ ساعة');
  expect(seasonLeftText(48 * HOUR)).toBe('باقي يومين');
  expect(seasonLeftText(60_000)).toBe('باقي أقل من ساعة');
  expect(seasonChipText(1, 0)).toBeNull();
});

describe('the alert chip', () => {
  const chip = (inbox: unknown) => {
    const b = inboxStack(inbox as InboxView, vi.fn(), vi.fn(), vi.fn(), [], vi.fn()).at(-1);
    return b?.k === 'chips' ? b.items[0]?.label : undefined;
  };
  const news = { id: 'n', kind: 'wages', data: { regionName: 'س' } };
  it('names the news when no card stands above it', () => {
    const label = chip({ unseen: 1, items: [news] });
    expect(label).toBeTruthy();
    expect(label).not.toContain('كمان');
    expect(chip({ unseen: 3, items: [news] })).toContain('(+٢)');
  });
});

it('does not tell a kingdom with soldiers to start its army', () => {
  expect(computeNextAction(map(), T0)?.text).toContain('عشان تبدأ جيشك');
  expect(computeNextAction(map({ soldiers: 50 }), T0)?.text).toContain('جنود جديدة');
  expect(computeNextAction(map({ soldiers: 50, amount: 800 }), T0)?.text).toContain('المخزون مليان');
});

it('lights the send button where it is pinned, under the attack sheet', () => {
  const send = { k: 'buttons' as const, liveKey: 'march-actions', items: [] };
  const o = { confirming: false, beforeWar: false, prepGold: null };
  expect(marchHint({ blocks: [], bottomBar: [send] }, 10, 10, o)?.spot).toMatchObject({
    foot: true,
    block: 0,
    item: 1,
  });
});
