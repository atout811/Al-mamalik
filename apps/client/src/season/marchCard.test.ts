import { afterEach, describe, expect, it, vi } from 'vitest';
import { NORMAL_CLOCK, type MarchDrag, type SeasonClock, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { marchSheet, type MarchUi } from './marchCard.ts';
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

  it('gives the warning in real time for the season speed', () => {
    expect(lines(fast)).toContain(`منعم هيعرف قبل ما توصل بـ ${arDigits(23)} د، وممكن يعدّل دفاعه.`);
    expect(lines(NORMAL_CLOCK)).toContain(`منعم هيعرف قبل ما توصل بـ ${arDigits(3)} س، وممكن يعدّل دفاعه.`);
  });

  it('says the defender is warned at once for a redirect and in clash seasons', () => {
    const now = 'منعم هيتحذّر أول ما تأكّد الهجوم، ويقدر يعدّل دفاعه.';
    expect(lines(fast, { redirect: true })).toContain(now);
    expect(lines(fast, { dailyClash: true })).toContain(now);
  });
});
