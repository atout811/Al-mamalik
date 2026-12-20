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
  it('fits 4 labeled RTL tabs >= 90x64 px across 360/390/430 px screens', () => {
    for (const w of [360, 390, 430]) {
      const geo = bottomNavGeometry(w, false);
      expect(geo.slots).toHaveLength(4);
      expect(geo.slots.map((s) => s.id)).toEqual(['map', 'armies', 'news', 'more']);
      expect(geo.slots[0]?.label).toBe('العالم');
      expect(bottomNavGeometry(w, true).slots[0]?.label).toBe('أرضك');
      geo.slots.forEach((s, i) => {
        expect(s.w).toBeGreaterThanOrEqual(90);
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
});
