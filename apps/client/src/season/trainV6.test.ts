import { describe, expect, it, vi } from 'vitest';

// The drawing modules pull Phaser (needs a browser window); these tests only build block data, never draw.
vi.mock('phaser', () => ({ default: {}, Scene: vi.fn(), GameObjects: {}, Math: {} }));
vi.mock('../formation/fighterToken.ts', () => ({ drawFighterToken: vi.fn() }));
vi.mock('../ui/kit/index.ts', () => ({
  COLORS: {},
  WORLD: {},
  Patch: vi.fn(),
  kitText: vi.fn(),
  setKitText: vi.fn(),
  recycleKitTexts: vi.fn(),
}));
vi.mock('./buildUi.ts', () => ({
  ROW_BTN_H: 48,
  costLine: vi.fn(),
  everySecond: vi.fn(),
  patchCostLine: vi.fn(),
  patchRowButton: vi.fn(),
  rowButton: vi.fn(),
}));
vi.mock('../gallery/unitArt.ts', () => ({ unitArt: vi.fn() }));
vi.mock('./seasonBuildings.ts', () => ({ slotBuildingKey: vi.fn() }));
vi.mock('./buildRing.ts', () => ({ offText: vi.fn(), ringOptions: vi.fn(() => []), shortTime: vi.fn() }));

import type { KingdomEconomyView, MapViewRegion, StockResource } from '@mamalik/shared';
import { levelsState, parseLevelsAnswer, setLevelsState, subscribeLevels } from '../formation/levelsV6.ts';
import { setCombatV6 } from '../rules.ts';
import { trainBlocks, type TrainUi } from './trainCard.ts';
import { gridRects, timeText } from './trainCardV6.ts';
import { setSeasonClock } from './seasonClock.ts';
import {
  BARRACKS_MAX,
  affordableV6,
  barracksLoad,
  fitCounts,
  maxOrder,
  roomTo,
  trainBlockerV6,
  upgradeBlocker,
  upgradeGainText,
  upgradeRows,
  upgradeTotalText,
  type UpgradeRow,
} from './trainV6.ts';

const region = (garrison: Record<string, number>) =>
  ({
    id: 'r1',
    isCapital: false,
    garrison,
    slots: [{ building: 'barracks', level: 2 }],
  }) as unknown as MapViewRegion;
const eco = (o: { training?: unknown[]; moves?: unknown[] } = {}) =>
  ({
    updatedAt: Date.now(),
    stock: Object.fromEntries(
      ['food', 'wood', 'stone', 'iron', 'gold'].map((r) => [r, { amount: 500, ratePerHour: 0, cap: 900 }]),
    ),
    queue: [],
    training: o.training ?? [],
    moves: o.moves ?? [],
  }) as unknown as KingdomEconomyView;
const rich = { food: 999, wood: 999, stone: 999, iron: 999, gold: 999 } as Record<StockResource, number>;

describe('fitCounts', () => {
  it('keeps a choice that fits and cuts a bigger one to exactly the room, keeping the mix', () => {
    expect(fitCounts({ archer: 10 }, 10)).toEqual({ archer: 10 });
    expect(fitCounts({ swordsman: 60, archer: 30, cavalry: 10 }, 20)).toEqual({
      swordsman: 12,
      archer: 6,
      cavalry: 2,
    });
    for (let room = 0; room < 101; room++) {
      const cut = fitCounts({ swordsman: 61, archer: 29, cavalry: 11 }, room);
      expect(Object.values(cut).reduce((a, b) => a + b, 0)).toBe(room);
    }
  });
});

describe('barracks load and fill-to-cap', () => {
  it('counts garrison + queued training + troops walking in, as the server does', () => {
    const e = eco({
      training: [
        { regionId: 'r1', count: 15 },
        { regionId: 'other', count: 9 },
      ],
      moves: [
        { toRegionId: 'r1', units: { archer: 10, cavalry: 5 } },
        { toRegionId: 'x', units: { archer: 7 } },
      ],
    });
    const load = barracksLoad(region({ shieldbearer: 40, archer: 20, levy: 50 }), e);
    expect(load).toEqual({ garrison: 60, queued: 15, incoming: 15, total: 90 });
    expect(roomTo(load, 100)).toBe(10);
    expect(roomTo(load, BARRACKS_MAX)).toBe(60);
  });
  it('never goes negative and caps at 150', () => {
    const full = barracksLoad(region({ archer: 160 }), eco());
    expect(roomTo(full, 100)).toBe(0);
    expect(roomTo(full, 150)).toBe(0);
    expect(roomTo(barracksLoad(region({}), eco()), 200)).toBe(150);
  });
  it('max order = min(room, batch size, affordable)', () => {
    const load = barracksLoad(region({ archer: 130 }), eco());
    expect(maxOrder(load, 2, 99)).toBe(20);
    expect(maxOrder(load, 2, 12)).toBe(12);
    expect(maxOrder(barracksLoad(region({}), eco()), 1, 99)).toBe(25);
  });
  it('affordability follows the Ranks scaled V6 train table', () => {
    // cavalry: food 3, iron 2, gold 1
    expect(affordableV6('cavalry', { ...rich, food: 30, iron: 10, gold: 100 })).toBe(5);
    expect(affordableV6('cavalry', { ...rich, gold: 0 })).toBe(0);
  });
});

describe('refusal states', () => {
  const base = {
    barracksLevel: 2,
    load: { garrison: 80, queued: 0, incoming: 0, total: 80 },
    waiting: 0,
    running: false,
    count: 20,
    short: [],
  };
  it('lets one order fill the region with the war rules, at any barracks level', () => {
    const empty = barracksLoad(region({}), eco());
    const big = { ...base, barracksLevel: 1, load: empty, count: 150 };
    expect(trainBlockerV6(big)).toBe('batch_too_big');
    setSeasonClock({ season: { warRules: true } } as unknown as Parameters<typeof setSeasonClock>[0]);
    try {
      expect(trainBlockerV6(big)).toBeNull();
      expect(maxOrder(empty, 1, 999)).toBe(150);
      expect(maxOrder(empty, 0, 999)).toBe(0);
    } finally {
      setSeasonClock({ season: {} } as unknown as Parameters<typeof setSeasonClock>[0]);
    }
  });
  it('allows an order that fits', () => expect(trainBlockerV6(base)).toBeNull());
  it('no barracks', () => expect(trainBlockerV6({ ...base, barracksLevel: 0 })).toBe('no_barracks'));
  it('barracks full counts queued and incoming', () =>
    expect(
      trainBlockerV6({ ...base, load: { garrison: 100, queued: 25, incoming: 20, total: 145 }, count: 10 }),
    ).toBe('garrison_full'));
  it('queue full only when one runs and 3 wait', () => {
    expect(trainBlockerV6({ ...base, running: true, waiting: 3 })).toBe('queue_full');
    expect(trainBlockerV6({ ...base, running: true, waiting: 2 })).toBeNull();
  });
  it('not enough resources', () => expect(trainBlockerV6({ ...base, short: [{}] })).toBe('not_enough'));
  it('full beats not-enough (the server checks room first)', () =>
    expect(
      trainBlockerV6({
        ...base,
        load: { garrison: 140, queued: 0, incoming: 0, total: 140 },
        count: 15,
        short: [{}],
      }),
    ).toBe('garrison_full'));
});

describe('upgrade rows', () => {
  const levels = { shieldbearer: 1, swordsman: 4, halberdier: 2 };
  it('available, short, max with nothing running', () => {
    const rows = upgradeRows(levels, null, { ...rich, wood: 0 }, 0);
    const by = (u: string) => rows.find((r) => r.unit === u) as UpgradeRow;
    expect(by('shieldbearer').state).toBe('short'); // needs wood
    expect(by('swordsman').state).toBe('max');
    expect(by('swordsman').toLevel).toBe(0);
    expect(by('cavalry').state).toBe('available'); // missing row = level 1
    expect(by('halberdier').toLevel).toBe(3);
  });
  it('costs double for 2→3 and quadruple for 3→4', () => {
    const rows = upgradeRows({ archer: 1, halberdier: 2, sapper: 3 }, null, rich, 0);
    const f = (u: string) => (rows.find((r) => r.unit === u) as UpgradeRow).cost.food ?? 0;
    expect(f('archer')).toBe(100);
    expect(f('halberdier')).toBe(240);
    expect(f('sapper')).toBe(520);
  });
  it('one running: that row is running, the others are blocked (max stays max)', () => {
    const up = { unit: 'cavalry' as const, toLevel: 2, completesAt: Date.now() + 5000 };
    const rows = upgradeRows(levels, up, rich, 0);
    expect(rows.find((r) => r.unit === 'cavalry')?.state).toBe('running');
    expect(rows.find((r) => r.unit === 'cavalry')?.completesAt).toBe(up.completesAt);
    expect(rows.find((r) => r.unit === 'archer')?.state).toBe('blocked');
    expect(rows.find((r) => r.unit === 'swordsman')?.state).toBe('max');
    const blocked = rows.find((r) => r.unit === 'archer') as UpgradeRow;
    expect(upgradeBlocker(blocked, 'برق')).toContain('برق');
    expect(upgradeBlocker(rows.find((r) => r.unit === 'cavalry') as UpgradeRow, 'برق')).toBe('بيتطور دلوقتي');
    expect(upgradeBlocker(rows.find((r) => r.unit === 'swordsman') as UpgradeRow, null)).toBe(
      'وصل لأعلى مستوى',
    );
  });
});

describe('upgrade wording', () => {
  // Arabic-Indic digits are converted back so the expectations stay readable.
  const plain = (s: string) =>
    s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\u066a/g, '%');
  it('names the stats a level raises', () => {
    expect(plain(upgradeGainText('archer'))).toBe('+5% صحة وضرب');
    expect(plain(upgradeGainText('hakim'))).toBe('+5% صحة وعلاج');
  });
  it('shows the total now and after the upgrade', () => {
    const at = (level: number, toLevel: number) =>
      plain(upgradeTotalText({ unit: 'archer', level, toLevel }));
    expect(at(1, 2)).toBe('دلوقتي من غير زيادة ← بعد التطوير +5%');
    expect(at(2, 3)).toBe('دلوقتي +5% ← بعد التطوير +10%');
    expect(at(4, 0)).toBe('الزيادة معاك: +15% صحة وضرب');
  });
});

describe('levels source refresh', () => {
  it('parses the server answer and notifies subscribers once per refresh', () => {
    const calls: number[] = [];
    const off = subscribeLevels(() => calls.push(levelsState().levels.archer ?? 0));
    setLevelsState(
      parseLevelsAnswer({
        levels: { archer: 2 },
        upgrade: { unit: 'archer', toLevel: 3, completesAt: '2026-12-19T10:00:00.000Z' },
      }),
    );
    expect(levelsState().upgrade).toEqual({
      unit: 'archer',
      toLevel: 3,
      completesAt: Date.parse('2026-12-19T10:00:00.000Z'),
    });
    // the upgrade finished: the next answer has the new level and no running upgrade
    setLevelsState(parseLevelsAnswer({ levels: { archer: 3 }, upgrade: null }));
    expect(levelsState().upgrade).toBeNull();
    off();
    setLevelsState(parseLevelsAnswer({ levels: {} }));
    expect(calls).toEqual([2, 3]);
  });
});

describe('V6 vs older routing and layout', () => {
  const ui = (v6: boolean) =>
    ({
      economy: eco(),
      faction: 'blue',
      now: Date.now(),
      busy: false,
      unit: null,
      count: 5,
      confirmCancel: null,
      onPick: () => undefined,
      onCount: () => undefined,
      onTrain: () => undefined,
      onCancel: () => undefined,
      onExplain: () => undefined,
      ...(v6
        ? {
            v6: {
              unit: 'archer',
              count: 5,
              levels: {},
              upgrade: null,
              onPick: () => undefined,
              onCount: () => undefined,
              onTrain: () => undefined,
              onUpgrades: () => undefined,
            },
          }
        : {}),
    }) as TrainUi;
  it('a V6 ui gets the V6 tab (load bar first, upgrade door last)', () => {
    setCombatV6(true);
    const blocks = trainBlocks(region({ archer: 4 }), ui(true));
    expect(blocks[0]).toMatchObject({ k: 'bar', label: expect.stringContaining('٤') });
    expect(blocks.at(-1)).toMatchObject({ k: 'button', label: 'تطوير الجنود' });
    setCombatV6(false);
  });
  it('without v6 the older training tab is kept', () => {
    const blocks = trainBlocks(region({}), ui(false));
    expect(blocks[0]?.k).toBe('custom');
    expect(blocks.some((b) => b.k === 'button' && b.label === 'تطوير الجنود')).toBe(false);
  });
  it('type grid: 4 per row, RTL, tiles ≥ 44 px at 360 and 430', () => {
    for (const w of [328, 398]) {
      const g = gridRects(w, 7);
      expect(g.every((r) => r.w >= 44 && r.h >= 44)).toBe(true);
      expect(
        (g[0] as { x: number; y: number; w: number; h: number }).x +
          (g[0] as { x: number; y: number; w: number; h: number }).w,
      ).toBe(w); // first type on the right edge
      expect((g[4] as { x: number; y: number; w: number; h: number }).y).toBeGreaterThan(
        (g[0] as { x: number; y: number; w: number; h: number }).y,
      );
      expect(g.every((r) => r.x >= 0)).toBe(true);
    }
  });
  it('time text covers seconds, minutes, hours', () => {
    expect(timeText(12_000)).toBe('١٢ ث');
    expect(timeText(125_000)).toBe('٢ د و٥ ث');
    expect(timeText(1_307_000)).toBe('٢٢ د');
    expect(timeText(3_600_000)).toBe('١ س');
  });
});
