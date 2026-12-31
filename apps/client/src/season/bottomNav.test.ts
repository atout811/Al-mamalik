import { describe, expect, it, vi } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { BOTTOM_NAV_H, bottomNavGeometry } from './bottomNav.ts';
import { myArmiesSheet } from './myArmiesCard.ts';

const T0 = Date.UTC(2026, 11, 1, 12);

function makeMap(withArmy: boolean): SeasonMapView {
  return {
    season: { id: 's1', day: 1, totalDays: 21, startsAt: T0, endsAt: T0 + 21 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [{ id: 'k1', name: 'مملكتي', color: 0, capitalRegionId: 'cap', regionCount: 1 }],
    regions: [
      {
        id: 'cap',
        x: 0,
        y: 0,
        fog: 'visible',
        seenAt: null,
        isCapital: true,
        ownerId: 'k1',
        name: 'القاهرة',
        terrain: 'plains',
        richness: 'normal',
        sites: [],
        slotCount: 4,
        slots: [{ building: 'barracks', level: 1 }],
        garrison: withArmy ? { swordsman: 5 } : null,
        stabilizingUntil: null,
        economy: null,
      },
    ],
    roads: [],
    armies: withArmy
      ? [
          {
            id: 'a1',
            name: 'الجيش الملكي',
            mine: true,
            color: 0,
            status: 'idle',
            regionId: 'cap',
            from: 'cap',
            to: 'cap',
            targetRegionId: null,
            progress: 0,
            legEndsAt: T0,
            arrivesAt: null,
            units: { swordsman: 20 },
          },
        ]
      : [],
    warnings: [],
    economy: null,
  } as unknown as SeasonMapView;
}

describe('bottomNav & myArmiesSheet', () => {
  it('fits 5 labeled RTL tabs >= 72x64 px across 360/390/430 px screens', () => {
    for (const w of [360, 390, 430]) {
      const geo = bottomNavGeometry(w);
      expect(geo.slots).toHaveLength(5);
      expect(geo.slots.map((s) => s.id)).toEqual(['map', 'armies', 'diwan', 'news', 'more']);
      expect(geo.slots[0]?.label).toBe('الخريطة');
      geo.slots.forEach((s, i) => {
        expect(s.w).toBeGreaterThanOrEqual(72);
        expect(s.h).toBe(BOTTOM_NAV_H);
        if (i > 0) {
          const prev = geo.slots[i - 1];
          expect(prev).toBeDefined();
          if (prev) expect(prev.x).toBeGreaterThanOrEqual(s.x + s.w);
        }
      });
    }
  });

  it('shows a direct training CTA when the kingdom has no armies or reserves', () => {
    const onFocusRegion = vi.fn();
    const sheet = myArmiesSheet({
      map: makeMap(false),
      now: T0,
      onFocusArmy: vi.fn(),
      onFocusRegion,
      onFocusWarning: vi.fn(),
      onAssault: vi.fn(),
      onClose: vi.fn(),
    });
    const btn = sheet.blocks.find((b) => b.k === 'button');
    expect(btn).toBeTruthy();
    if (btn?.k === 'button') {
      expect(btn.label).toBe('روح للتدريب');
      btn.onTap?.();
      expect(onFocusRegion).toHaveBeenCalledWith('cap', 'train');
    }
  });

  it('lists region forces and focuses the region army tab on tap', () => {
    const onFocusRegion = vi.fn();
    const sheet = myArmiesSheet({
      map: makeMap(true),
      now: T0,
      onFocusArmy: vi.fn(),
      onFocusRegion,
      onFocusWarning: vi.fn(),
      onAssault: vi.fn(),
      onClose: vi.fn(),
    });
    const rows = sheet.blocks.filter((b) => b.k === 'row');
    expect(rows).toHaveLength(1);
    if (rows[0]?.k === 'row') {
      expect(rows[0].title).toContain('القاهرة');
      rows[0].onTap?.();
      expect(onFocusRegion).toHaveBeenCalledWith('cap', 'army');
    }
  });

  it('keeps moving army rows concise with destination+count in title and shortUnits in subtitle', () => {
    const map = makeMap(false);
    const baseRegion = map.regions[0];
    if (!baseRegion) throw new Error('expected base region');
    map.regions.push({
      ...baseRegion,
      id: 'r2',
      isCapital: false,
      ownerId: 'k2',
      name: 'نهر العنبر',
      garrison: null,
    });
    map.armies = [
      {
        id: 'm1',
        kingdomId: 'k1',
        size: 'large',
        name: 'جيش ١',
        mine: true,
        color: 0,
        status: 'marching',
        regionId: 'cap',
        from: 'cap',
        to: 'r2',
        targetRegionId: 'r2',
        progress: 0.2,
        legEndsAt: T0 + 3_600_000,
        arrivesAt: T0 + 2 * 3_600_000 + 36 * 60_000,
        units: {
          levy: 19,
          swordsman: 12,
          spearman: 33,
          cavalry: 17,
          archer: 18,
          healer: 12,
        },
      },
    ];
    const onFocusArmy = vi.fn();
    const sheet = myArmiesSheet({
      map,
      now: T0,
      onFocusArmy,
      onFocusRegion: vi.fn(),
      onFocusWarning: vi.fn(),
      onAssault: vi.fn(),
      onClose: vi.fn(),
    });
    const rows = sheet.blocks.filter((b) => b.k === 'row');
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row?.k === 'row') {
      expect(row.title).toBe('هجوم على نهر العنبر (١١١\u00A0جندي)');
      expect(row.subtitle).toContain('غيرهم');
      expect(row.subtitle).not.toContain('بلاسم');
      expect(row.value).toBe('٢ س و٣٦ د');
      row.onTap?.();
      expect(onFocusArmy).toHaveBeenCalledWith(map.armies[0]);
    }
  });
});
