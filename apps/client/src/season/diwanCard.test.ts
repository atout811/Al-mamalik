import { describe, expect, it, vi } from 'vitest';
import type { InboxView, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { diwanSheet, diwanSubtitle, rankDiwanKingdoms } from './diwanCard.ts';

const NOW = Date.UTC(2026, 11, 10, 12);

function makeMap(over: Partial<SeasonMapView> = {}): SeasonMapView {
  return {
    season: { id: 's1', number: 1, startsAt: NOW - 86_400_000, endsAt: NOW + 10 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [
      {
        id: 'k1',
        name: 'مصر',
        color: 0,
        capitalRegionId: 'r1',
        regionCount: 3,
        shieldUntil: null,
        betrayalUntil: null,
      },
      {
        id: 'k2',
        name: 'الشام',
        color: 1,
        capitalRegionId: 'r2',
        regionCount: 5,
        shieldUntil: NOW + 3_600_000,
        betrayalUntil: null,
      },
      {
        id: 'k3',
        name: 'النوبة',
        color: 2,
        capitalRegionId: 'r3',
        regionCount: 3,
        shieldUntil: null,
        betrayalUntil: NOW + 3_600_000,
      },
    ],
    regions: [
      {
        id: 'r1',
        x: 0.2,
        y: 0.2,
        fog: 'visible',
        seenAt: NOW,
        isCapital: true,
        ownerId: 'k1',
        name: 'القاهرة',
        terrain: 'plains',
        richness: 'normal',
        sites: [],
        slotCount: 2,
        slots: [],
        garrison: {},
        economy: null,
        stabilizingUntil: null,
      },
      {
        id: 'r2',
        x: 0.5,
        y: 0.5,
        fog: 'visible',
        seenAt: NOW,
        isCapital: false,
        ownerId: 'k2',
        name: 'دمشق',
        terrain: 'plains',
        richness: 'rich',
        sites: [],
        slotCount: 2,
        slots: null,
        garrison: null,
        economy: null,
        stabilizingUntil: null,
      },
      {
        id: 'r3',
        x: 0.8,
        y: 0.8,
        fog: 'remembered',
        seenAt: NOW,
        isCapital: false,
        ownerId: 'k3',
        name: 'دنقلا',
        terrain: 'plains',
        richness: 'rich',
        sites: [],
        slotCount: 2,
        slots: null,
        garrison: null,
        economy: null,
        stabilizingUntil: null,
      },
    ],
    roads: [['r1', 'r2']],
    economy: null,
    armies: [],
    warnings: [],
    pacts: [{ id: 'p1', kingdoms: ['k1', 'k2'], endsAt: NOW + 7_200_000, cancelling: false }],
    rank: { rank: 2, points: 120, total: 3 },
    ...over,
  };
}

describe('diwanCard', () => {
  it('ranks kingdoms by regionCount then richRegionCount and detects pact, shield, and oathbreaker badges', () => {
    const inbox: InboxView = {
      unseen: 1,
      items: [
        {
          id: 'in1',
          kind: 'pact_offer',
          createdAt: NOW - 1000,
          data: { treatyId: 't2', proposerName: 'النوبة', hours: 24, expiresAt: NOW + 3_600_000 },
        },
      ],
    };
    const rows = rankDiwanKingdoms(makeMap(), NOW, inbox, [
      { name: 'الشام', points: 210 },
      { name: 'مصر', points: 120 },
    ]);
    expect(rows.map((r) => [r.rank, r.kingdom.name])).toEqual([
      [1, 'الشام'],
      [2, 'النوبة'],
      [3, 'مصر'],
    ]);
    expect(rows[0]).toMatchObject({
      pactStatus: 'active',
      shieldActive: true,
      oathbreaker: false,
      points: 210,
      focusRegionId: 'r2',
    });
    expect(rows[1]).toMatchObject({
      pactStatus: 'pending',
      oathbreaker: true,
      richRegionCount: 1,
      focusRegionId: 'r3',
    });
    expect(rows[2]).toMatchObject({
      isMe: true,
      points: 120,
      pactStatus: null,
    });
  });

  it('formats Arabic-Indic subtitles with all active status tags', () => {
    const [top, second] = rankDiwanKingdoms(makeMap(), NOW);
    if (!top || !second) throw new Error('expected at least 2 rows');
    expect(diwanSubtitle(top)).toContain('٥ أقاليم');
    expect(diwanSubtitle(top)).toContain('عهد قائم');
    expect(diwanSubtitle(top)).toContain('درع غياب');
    expect(diwanSubtitle(second)).toContain('ناقض العهد');
  });

  it('builds a PanelModel with 3-tab topBar when wired into News and clickable kingdom rows', () => {
    const onSelectKingdom = vi.fn();
    const onSwitchInbox = vi.fn();
    const onSwitchJournal = vi.fn();
    const sheet = diwanSheet({
      map: makeMap(),
      now: NOW,
      onSelectKingdom,
      onClose: vi.fn(),
      onSwitchInbox,
      onSwitchJournal,
    });
    expect(sheet.title).toBe('الأخبار');
    const chips = sheet.topBar?.[0];
    expect(chips?.k).toBe('chips');
    if (chips?.k === 'chips') {
      expect(chips.items.map((i) => [i.label, !!i.on])).toEqual([
        ['التقارير', false],
        ['الجرنال', false],
        ['الديوان', true],
      ]);
    }
    const customRows = sheet.blocks.filter((b) => b.k === 'custom');
    expect(customRows).toHaveLength(3);
    const firstTap = customRows[0]?.k === 'custom' ? (customRows[0].data as (() => void) | null) : null;
    firstTap?.();
    expect(onSelectKingdom).toHaveBeenCalledTimes(1);
    expect(onSelectKingdom.mock.calls[0]?.[0]?.kingdom.name).toBe('الشام');
  });
});
