import { describe, expect, it, vi } from 'vitest';
import { buyPrice, type KingdomEconomyView, type MarketView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { marketSheet, tradeLook, MARKET_QUANTITIES } from './marketCard.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const s = (amount: number, cap = 800) => ({ amount, ratePerHour: 0, cap });
const economy = (over: Partial<KingdomEconomyView['stock']> = {}): KingdomEconomyView =>
  ({
    updatedAt: T0,
    stock: { food: s(400), wood: s(500), stone: s(400), iron: s(5), gold: s(300), ...over },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
  }) as unknown as KingdomEconomyView;
const market = (bought = 0, sizeFactor = 1): MarketView => ({
  sizeFactor,
  day: '2026-12-01',
  resetsAt: T0 + 7 * 3_600_000,
  maxQuantity: 20,
  lines: (['food', 'wood', 'stone', 'iron'] as const).map((resource, i) => ({
    resource,
    bundle: i < 2 ? 20 : 10,
    buyPrice: buyPrice('food', bought, sizeFactor),
    sellPayout: 7,
    bought,
    sold: 0,
  })),
});
const opts = (e = economy(), m: MarketView | null = market(), extra = {}) => ({
  economy: e,
  market: m,
  now: T0,
  quantity: 1,
  busy: false,
  setQuantity: vi.fn(),
  trade: vi.fn(),
  onClose: vi.fn(),
  ...extra,
});

describe('marketSheet', () => {
  it('shows a loading note until the prices arrive', () => {
    const sheet = marketSheet(opts(economy(), null));
    expect(sheet.title).toBe('السوق');
    expect(sheet.blocks).toEqual([{ k: 'text', text: 'بنفتح السوق...', center: true }]);
  });

  it('has one card per resource with buy and sell buttons that trade the chosen quantity', () => {
    const o = opts(economy(), market(), { quantity: 5 });
    const sheet = marketSheet(o);
    const cards = sheet.blocks.filter((b) => b.k === 'card');
    expect(cards).toHaveLength(4);
    const first = cards[0];
    if (first?.k !== 'card') throw new Error('no card');
    const row = first.children.find((c) => c.k === 'row');
    expect(row).toMatchObject({
      title: expect.stringContaining('أكل'),
      icon: 'ts:ui:icon4',
    });
    // Prices sit on their own line, never beside the resource name where they overlap it.
    expect(row).not.toHaveProperty('value');
    expect(first.children[1]).toMatchObject({ k: 'text', text: expect.stringMatching(/شراء .+ · بيع .+/) });
    const buttons = first.children.find((c) => c.k === 'buttons');
    if (buttons?.k !== 'buttons') throw new Error('no buttons');
    const [buy, sell] = buttons.items;
    expect(buy?.disabled).toBe(false);
    expect(buy?.color).toBe('blue');
    expect(sell?.color).toBe('blue');
    expect(buy?.label).toContain('اشتري');
    buy?.onTap?.();
    sell?.onTap?.();
    expect(o.trade).toHaveBeenNthCalledWith(1, 'food', 'buy', 5, 53);
    expect(o.trade).toHaveBeenNthCalledWith(2, 'food', 'sell', 5, 33);
  });

  it('says why buying is dearer or cheaper for this kingdom, and nothing at average size', () => {
    const texts = (f: number) =>
      marketSheet(opts(economy(), market(0, f))).blocks.flatMap((b) => (b.k === 'text' ? [b.text] : []));
    expect(texts(1)).toHaveLength(1);
    expect(texts(1.25)[1]).toContain('أغلى');
    expect(texts(0.8)[1]).toContain('أرخص');
    expect(tradeLook(economy(), market(0, 1.5), T0, 'food', 'buy', 1).gold).toBe(15);
  });

  it('quantity chips switch the bundle count', () => {
    const o = opts();
    const chips = marketSheet(o).blocks.find((b) => b.k === 'chips');
    if (chips?.k !== 'chips') throw new Error('no chips');
    expect(chips.items).toHaveLength(MARKET_QUANTITIES.length);
    expect(chips.items.map((c) => c.on)).toEqual([true, false, false]);
    chips.items[2]?.onTap?.();
    expect(o.setQuantity).toHaveBeenCalledWith(10);
  });

  it('disables buttons while busy', () => {
    const sheet = marketSheet(opts(economy(), market(), { busy: true }));
    const card = sheet.blocks.find((b) => b.k === 'card');
    const buttons = card?.k === 'card' ? card.children.find((c) => c.k === 'buttons') : undefined;
    if (buttons?.k !== 'buttons') throw new Error('no buttons');
    expect(buttons.items.every((b) => b.disabled)).toBe(true);
  });

  it('shows refusal reason when either buy or sell is blocked (not only both)', () => {
    const sheet = marketSheet(opts(economy({ gold: s(5) }), market()));
    const cards = sheet.blocks.filter((b) => b.k === 'card');
    const foodCard = cards[0];
    if (foodCard?.k !== 'card') throw new Error('no food card');
    // Gold is too low to buy food, while selling food is still allowed -> buy.why alone must still render.
    const note = foodCard.children.find((c) => c.k === 'text' && c.tone === 'muted');
    expect(note).toMatchObject({ k: 'text', text: 'الدهب مش كفاية.' });
  });
});

describe('tradeLook', () => {
  it('prices the whole quantity bundle by bundle', () => {
    const t = tradeLook(economy(), market(0), T0, 'food', 'buy', 3);
    expect(t).toMatchObject({ ok: true, gold: 10 + 10 + 11, units: 60, why: null });
  });
  it('explains why a trade is not tappable', () => {
    expect(tradeLook(economy({ gold: s(5) }), market(), T0, 'food', 'buy', 1)).toMatchObject({
      ok: false,
      why: 'الدهب مش كفاية.',
    });
    expect(tradeLook(economy(), market(), T0, 'iron', 'sell', 1)).toMatchObject({
      ok: false,
      why: 'مفيش كفاية في المخزن.',
    });
    expect(tradeLook(economy({ food: s(790) }), market(), T0, 'food', 'buy', 1)).toMatchObject({
      ok: false,
      why: 'المخزن مش هيشيل الكمية دي.',
    });
    expect(tradeLook(economy({ gold: s(799) }), market(), T0, 'wood', 'sell', 1)).toMatchObject({
      ok: false,
      why: 'خزنة الدهب مش هتشيل الكمية دي.',
    });
  });
});
