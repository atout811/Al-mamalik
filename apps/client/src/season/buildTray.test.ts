import { describe, expect, it } from 'vitest';
import type { KingdomEconomyView, MapViewRegion } from '@mamalik/shared';
import { buildTrayModel, TRAY_CARDS_PER_PAGE, TRAY_H, trayGeometry } from './buildTray.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const s = (amount: number, ratePerHour = 10, cap = 800) => ({ amount, ratePerHour, cap });

const economy: KingdomEconomyView = {
  updatedAt: T0,
  stock: { food: s(400), wood: s(500), stone: s(400), iron: s(100), gold: s(300) },
  queue: [],
  lanes: {
    main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
    capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
  },
  upkeep: { food: 0, gold: 0 },
  training: [],
  moves: [],
};

const region: MapViewRegion = {
  id: 'cap',
  x: 0,
  y: 0,
  fog: 'visible',
  seenAt: null,
  isCapital: true,
  ownerId: 'k1',
  name: 'مرج التين',
  terrain: 'plains',
  richness: 'normal',
  sites: [
    { kind: 'farmland', stars: 2, level: 1, ratePerHour: 24 },
    { kind: 'forest', stars: 3, level: 1, ratePerHour: 24 },
    { kind: 'quarry', stars: 1, level: 0, ratePerHour: 0 },
  ],
  slotCount: 4,
  slots: [
    { building: 'fort', level: 1 },
    { building: null, level: 0 },
    { building: null, level: 0 },
    { building: null, level: 0 },
  ],
  garrison: null,
  stabilizingUntil: null,
  economy: { supplied: true, production: { food: 24, wood: 24, stone: 0, iron: 0, gold: 0 } },
};

describe('buildTray geometry & view model', () => {
  it('fits 3 RTL cards cleanly with >= 8 px gaps and >= 100 px width across 360/390/430 px', () => {
    for (const w of [360, 390, 430]) {
      const g = trayGeometry(w, 640);
      expect(g.y).toBe(640 - TRAY_H);
      expect(g.x).toBeGreaterThanOrEqual(0);
      expect(g.x + g.w).toBeLessThanOrEqual(w);
      const cards = [0, 1, 2].map((i) => g.cardRect(i, TRAY_CARDS_PER_PAGE));
      for (const c of cards) {
        expect(c.w).toBeGreaterThanOrEqual(104);
        expect(c.h).toBeGreaterThanOrEqual(120);
        expect(c.x).toBeGreaterThanOrEqual(g.x + 8);
        expect(c.x + c.w).toBeLessThanOrEqual(g.x + g.w - 8);
      }
      // RTL order: card 0 is rightmost, card 2 is leftmost, >= 8 px clear gap between neighbours
      const [c0, c1, c2] = cards;
      expect(c0 && c1 && c2).toBeTruthy();
      if (c0 && c1 && c2) {
        expect(c0.x - (c1.x + c1.w)).toBeGreaterThanOrEqual(8);
        expect(c1.x - (c2.x + c2.w)).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('builds overview, empty slot build picker (incl. watchtower), and site inspector models', () => {
    const ov = buildTrayModel(region, null, economy, T0);
    expect(ov.mode).toBe('overview');
    if (ov.mode === 'overview') expect(ov.items).toHaveLength(7);

    const pick = buildTrayModel(region, { regionId: 'cap', target: 'slot', position: 1 }, economy, T0);
    expect(pick.mode).toBe('slot_pick');
    if (pick.mode === 'slot_pick') {
      expect(pick.options.map((o) => o.building)).toEqual([
        'barracks',
        'watchtower',
        'storehouse',
        'farmland',
        'forest',
        'quarry',
        'iron_mine',
      ]);
    }

    const insp = buildTrayModel(region, { regionId: 'cap', target: 'site', position: 0 }, economy, T0);
    expect(insp.mode).toBe('inspect');
    if (insp.mode === 'inspect') {
      expect(insp.primary?.kind).toBe('upgrade');
    }
  });
});
