import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NORMAL_CLOCK,
  type MarchDrag,
  type SeasonClock,
  type SeasonMapView,
  type MarchKit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { marchBlocker, marchSheet, type MarchUi } from './marchCard.ts';
import { setSeasonClock } from './seasonClock.ts';

vi.mock('phaser', () => {
  class Stub {
    readonly stub = true;
  }
  return { default: { Scene: Stub, GameObjects: { Container: Stub }, Geom: { Rectangle: Stub } } };
});

const NOW = Date.UTC(2026, 11, 15, 12);
const MIN = 60_000;

type Opts = { slow?: MarchDrag; dailyClash?: boolean; redirect?: true };

function draftUi(clock: SeasonClock, opts: Opts = {}): MarchUi {
  const season = { clock, dailyClash: opts.dailyClash ?? false };
  setSeasonClock({ season } as unknown as SeasonMapView);
  const noop = () => undefined;
  const map = {
    season,
    myKingdomId: 'me',
    kingdoms: [{ id: 'foe', name: 'منعم' }],
    armies: [],
    warnings: [],
    regions: [
      {
        id: 'a',
        name: 'تل',
        terrain: 'plains',
        ownerId: 'me',
        garrison: { swordsman: 20, catapult: 2 },
        slots: [],
      },
      { id: 'b', name: 'جبل', terrain: 'mountain', ownerId: 'foe', isCapital: false },
    ],
  } as unknown as SeasonMapView;
  return {
    map,
    draft: {
      from: 'a',
      target: 'b',
      counts: { swordsman: 20, catapult: 2 },
      formation: { kind: 'auto' },
      goal: 'occupy',
      raidAction: 'loot',
      burn: null,
      preview: { arrivesAt: NOW + 58 * MIN, truceHours: 0, ...(opts.slow ? { slow: opts.slow } : {}) },
      previewFailed: null,
      ...(opts.redirect ? { redirect: true } : {}),
    },
    canChangeSource: false,
    canChangeTarget: false,
    templates: [],
    now: NOW,
    busy: false,
    onChooseSource: noop,
    onChooseTarget: noop,
    onCount: noop,
    onFormation: noop,
    onEditFormation: noop,
    onGoal: noop,
    onRaidAction: noop,
    onBurn: noop,
    onExplain: noop,
    onSend: noop,
    onClose: noop,
  } as MarchUi;
}

const lines = (clock: SeasonClock, opts: Opts = {}) =>
  marchSheet(draftUi(clock, opts))
    .blocks.filter((b): b is Extract<Block, { k: 'text' }> => b.k === 'text')
    .map((b) => b.text);

describe('what the army carries (battle kit)', () => {
  const HOUR = 60 * MIN;
  const kitUi = (gold: number, free = 0) => {
    const base = draftUi({ speed: 1, truce: false } as SeasonClock);
    const line = { amount: 0, ratePerHour: 0, cap: 5000 };
    const map = {
      ...base.map,
      season: { ...base.map.season, battleKit: true, endsAt: NOW + 24 * HOUR },
      expedition: { freeKits: free },
      economy: {
        updatedAt: NOW,
        stock: { food: line, wood: line, stone: line, iron: line, gold: { ...line, amount: gold } },
      },
    } as unknown as SeasonMapView;
    const kit: MarchKit = { buff: 'victory_call', prep: 'war_drums' };
    return { ...base, map, draft: { ...base.draft, kit } };
  };
  const words = (ui: MarchUi) =>
    marchSheet(ui)
      .blocks.flatMap((b) => ('text' in b ? [b.text] : []))
      .join('\n');

  it('names the purse and what the preparation costs, or that it is free', () => {
    expect(words(kitUi(400))).toContain(arDigits('معاك 400 دهب'));
    expect(words(kitUi(400))).toContain(arDigits('هتدفع 150 دهب'));
    expect(words(kitUi(400, 2))).toContain(arDigits('معاك 400 دهب و2 ببلاش'));
    expect(words(kitUi(400, 2))).not.toContain('هتدفع');
    expect(marchSheet(kitUi(400)).buffArt).toBe(true);
  });

  it('shows nothing of it in an older season', () => {
    expect(words(draftUi({ speed: 1, truce: false } as SeasonClock))).not.toContain('ميزة الهجوم');
  });
});

describe('side ambush in the march sheet (battle plan)', () => {
  const ambush = { unit: 'cavalry', count: 15, rows: 3, side: 'left' } as const;
  const planUi = (terrain: string, draft: Partial<MarchUi['draft']>): MarchUi => {
    const base = draftUi({ speed: 1, truce: false } as SeasonClock);
    const kit: MarchKit = { buff: 'victory_call', prep: null };
    const map = {
      ...base.map,
      season: { ...base.map.season, battleKit: true, battlePlan: true },
      expedition: { freeKits: 1 },
      regions: base.map.regions.map((r) => (r.id === 'b' ? { ...r, terrain } : r)),
    } as unknown as SeasonMapView;
    return { ...base, map, draft: { ...base.draft, kit, ...draft } };
  };
  const tiles = (ui: MarchUi) =>
    marchSheet(ui)
      .blocks.flatMap((b) => (b.k === 'custom' ? [b.sig] : []))
      .join(' ');
  const labels = (ui: MarchUi) => marchSheet(ui).blocks.flatMap((b) => (b.k === 'button' ? [b.label] : []));

  it('waits for the squad, then names it', () => {
    const bought = planUi('plains', { ambush: true });
    expect(tiles(bought)).toContain('side_ambush');
    expect(marchBlocker(bought.draft, bought.map)).toBe('حدّد فرقة الكمين الأول');
    const ready = planUi('plains', { ambush: true, kit: { buff: 'victory_call', prep: null, ambush } });
    expect(marchBlocker(ready.draft, ready.map)).toBeNull();
    expect(labels(ready)).toContain(arDigits('في الكمين: 15 برق من الشمال'));
  });
});

describe('march sheet timing lines', () => {
  afterEach(() => setSeasonClock({ season: { clock: NORMAL_CLOCK } } as unknown as SeasonMapView));
  const fast = { speed: 8, truce: false } as SeasonClock;

  it('names the unit that slows the army and the arrival without it', () => {
    const text = lines(fast, { slow: { units: ['catapult'], arrivesAt: NOW + 39 * MIN } });
    expect(text).toContain(`الأبطأ: مجانيق. من غيره يوصل بعد ${arDigits(39)} د`);
    expect(lines(fast).some((t) => t.includes('الأبطأ'))).toBe(false);
  });

  it('lists every region on the road with its ground and time, the target last', () => {
    const rows = (over: Partial<MarchUi['draft']>) => {
      const base = draftUi(fast);
      const card = marchSheet({ ...base, draft: { ...base.draft, ...over } }).blocks.find(
        (b): b is Extract<Block, { k: 'card' }> => b.k === 'card',
      );
      const items = card?.children.flatMap((b) => (b.k === 'row' ? [[b.title, b.subtitle, b.value]] : []));
      return { title: card?.title, items };
    };
    const legs = [
      { regionId: 'a', river: false, ms: 26 * MIN },
      { regionId: 'b', river: true, ms: 44 * MIN },
    ];
    expect(rows({ preview: { arrivesAt: NOW + 70 * MIN, truceHours: 0, legs } })).toEqual({
      title: `الطريق: إقليمين (ساعة و${arDigits(10)} د)`,
      items: [
        ['تل', 'سهل', `${arDigits(26)} د`],
        ['جبل (الهدف)', 'جبل · عبور نهر · بيبطّأ الجيش', `${arDigits(44)} د`],
      ],
    });
    // While the soldiers change the road stays and only the times wait.
    expect(rows({ preview: null, road: legs }).items?.map((r) => r[2])).toEqual(['…', '…']);
    expect(rows({ preview: null, road: legs, target: 'a' }).items).toBeUndefined();
  });

  it('says the defender is warned at once for every attack', () => {
    const now = 'منعم هيتحذّر أول ما تأكّد الهجوم، ويقدر يعدّل دفاعه.';
    expect(lines(fast)).toContain(now);
    expect(lines(NORMAL_CLOCK)).toContain(now);
    expect(lines(fast, { redirect: true })).toContain(now);
    expect(lines(fast, { dailyClash: true })).toContain(now);
  });
});
