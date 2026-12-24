import { describe, expect, it, vi } from 'vitest';
import type { KingdomEconomyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { buildTabBlocks, demolishBlock, regionTabsGeometry, siteButtonLabel } from './regionBuildCard.ts';
import { regionCardModel } from './regionCard.ts';
import { trainBlocks, trainStripGeometry } from './trainCard.ts';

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

function makeRegion(hasBarracks: boolean): MapViewRegion {
  return {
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
    sites: [
      { kind: 'farmland', stars: 2, level: 1, ratePerHour: 24 },
      { kind: 'forest', stars: 2, level: 1, ratePerHour: 20 },
    ],
    slotCount: 4,
    slots: [
      { building: 'fort', level: 1 },
      { building: hasBarracks ? 'barracks' : null, level: hasBarracks ? 1 : 0 },
      { building: null, level: 0 },
      { building: null, level: 0 },
    ],
    garrison: { levy: 10 },
    stabilizingUntil: null,
    economy: { supplied: true, production: { food: 24, wood: 20, stone: 0, iron: 0, gold: 0 } },
  };
}

function makeMap(r: MapViewRegion): SeasonMapView {
  return {
    season: { id: 's1', day: 1, totalDays: 21, startsAt: T0, endsAt: T0 + 21 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [{ id: 'k1', name: 'مملكتي', color: 0, capitalRegionId: 'cap', regionCount: 1 }],
    regions: [r],
    roads: [],
    armies: [],
    warnings: [],
    economy,
  } as unknown as SeasonMapView;
}

describe('Unified Region Sheet & Zero-Scroll Trainer', () => {
  it('lays out 3 RTL segmented tabs >= 44 px tall at 360/390/430 px widths', () => {
    for (const innerW of [312, 342, 382]) {
      const tabs = regionTabsGeometry(innerW);
      expect(tabs).toHaveLength(3);
      for (const t of tabs) {
        expect(t.h).toBeGreaterThanOrEqual(44);
        expect(t.w).toBeGreaterThanOrEqual(96);
        expect(t.x).toBeGreaterThanOrEqual(0);
        expect(t.x + t.w).toBeLessThanOrEqual(innerW);
      }
      // RTL order: tab 0 rightmost, tab 2 leftmost, >= 6 px gap
      const [t0, t1, t2] = tabs;
      expect(t0 && t1 && t2).toBeTruthy();
      if (t0 && t1 && t2) {
        expect(t0.x - (t1.x + t1.w)).toBeGreaterThanOrEqual(6);
        expect(t1.x - (t2.x + t2.w)).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('keeps all 5 or 6 unit portrait tiles >= 44 px wide in RTL order at 360/390/430 px', () => {
    for (const innerW of [312, 342, 382]) {
      for (const count of [5, 6]) {
        const tiles = trainStripGeometry(innerW, count);
        expect(tiles).toHaveLength(count);
        tiles.forEach((tile, i) => {
          expect(tile.w).toBeGreaterThanOrEqual(44);
          expect(tile.h).toBeGreaterThanOrEqual(72);
          if (i > 0) {
            const prev = tiles[i - 1];
            expect(prev).toBeDefined();
            if (prev) expect(prev.x - (tile.x + tile.w)).toBeGreaterThanOrEqual(4);
          }
        });
      }
    }
  });

  it('labels lanes chips, the stars hint and the upgrade button clearly', () => {
    const noop = () => undefined;
    const blocks = buildTabBlocks(makeRegion(false), {
      economy,
      faction: 'blue',
      now: T0,
      busy: false,
      expandedSlot: null,
      confirmCancel: null,
      onExpandSlot: noop,
      onOrder: noop,
      onCancelBuild: noop,
      onExplain: noop,
      onOpenTrain: noop,
    });
    const chips = blocks.find((b) => b.k === 'chips');
    const labels = chips && chips.k === 'chips' ? chips.items.map((c) => c.label) : [];
    expect(labels).toContain('كل البنّايين فاضيين');
    expect(labels.some((l) => l.startsWith('بنّا العاصمة'))).toBe(!!makeRegion(false).isCapital);
    expect(blocks.some((b) => b.k === 'text' && b.text.includes('غنى الأرض'))).toBe(true);
  });

  it('shows the settling timer only while the land settles', () => {
    const noop = () => undefined;
    const has = (stabilizingUntil: number | null) =>
      buildTabBlocks(
        { ...makeRegion(false), stabilizingUntil },
        {
          economy,
          faction: 'blue',
          now: T0,
          busy: false,
          expandedSlot: null,
          confirmCancel: null,
          onExpandSlot: noop,
          onOrder: noop,
          onCancelBuild: noop,
          onExplain: noop,
          onOpenTrain: noop,
        },
      ).some((b) => b.k === 'custom' && b.sig.startsWith('timer:settle:'));
    expect(has(T0 + 3_600_000)).toBe(true);
    expect(has(T0)).toBe(false);
    expect(has(null)).toBe(false);
  });

  it('demolishBlock: an incoming attack or a training barracks stops it', () => {
    expect(demolishBlock('cap', 'fort', { economy })).toBeNull();
    expect(demolishBlock('cap', 'fort', { economy, underAttack: true })).toContain('هجوم');
    const training = [{ regionId: 'cap' }] as KingdomEconomyView['training'];
    expect(demolishBlock('cap', 'barracks', { economy: { ...economy, training } })).toContain('التدريب');
    expect(demolishBlock('cap', 'fort', { economy: { ...economy, training } })).toBeNull();
  });

  it('siteButtonLabel names the target level, time, and missing resource', () => {
    const up = { id: 'upgrade', kind: 'upgrade', label: 'رقّي', durationMs: 20 * 60_000 } as const;
    expect(siteButtonLabel(up, 1)).toBe('رقّي لمستوى ٢ (٢٠ د)');
    expect(siteButtonLabel({ ...up, short: [{ id: 'iron', need: 5 }] }, 1)).toBe('ناقص حديد');
    expect(siteButtonLabel({ id: 'build', kind: 'build', label: 'ابني', durationMs: 60_000 }, 0)).toBe(
      'ابني (١ د)',
    );
  });

  it('places slot buildings above resource sites and expands empty slots into a 2x2 grid', () => {
    const r = makeRegion(false);
    const noop = () => undefined;
    const blocks = buildTabBlocks(r, {
      economy,
      faction: 'blue',
      now: T0,
      busy: false,
      expandedSlot: 1,
      confirmCancel: null,
      onExpandSlot: noop,
      onOrder: noop,
      onCancelBuild: noop,
      onExplain: noop,
      onOpenTrain: noop,
    });
    const headings = blocks.filter((b) => b.k === 'heading').map((b) => b.text);
    expect(headings).toEqual(['مباني الإقليم', 'مواقع الموارد']);
    // Empty slot 1 expanded -> custom 2x2 grid block present
    expect(blocks.some((b) => b.k === 'custom' && b.sig.startsWith('sgrid:cap:1'))).toBe(true);
  });

  it('offers direct 1-tap build-barracks CTA when no barracks stands, and auto-selects unit when standing', () => {
    const noop = () => undefined;
    const baseUi = {
      economy,
      faction: 'blue' as const,
      now: T0,
      busy: false,
      unit: null,
      count: 5,
      confirmCancel: null,
      onPick: noop,
      onCount: noop,
      onTrain: noop,
      onCancel: noop,
      onExplain: noop,
      onBuildBarracks: vi.fn(),
    };

    const noBarracks = trainBlocks(makeRegion(false), baseUi);
    expect(noBarracks).toHaveLength(1);
    expect(noBarracks[0]?.k === 'custom' && noBarracks[0].sig.startsWith('nobarracks:')).toBe(true);

    const withBarracks = trainBlocks(makeRegion(true), baseUi);
    expect(withBarracks[0]?.k === 'custom' && withBarracks[0].sig.startsWith('ustrip:')).toBe(true);
    expect(withBarracks[1]?.k === 'custom' && withBarracks[1].sig.startsWith('uorder:')).toBe(true);
    // Total trainer height above queue fits comfortably inside 370 px viewport
    const h0 = withBarracks[0]?.k === 'custom' ? withBarracks[0].h : 0;
    const h1 = withBarracks[1]?.k === 'custom' ? withBarracks[1].h : 0;
    expect(h0 + h1 + 10).toBeLessThanOrEqual(370);
  });

  it('builds unified 3-tab regionCardModel with scrollKey and pinned topBar', () => {
    const r = makeRegion(true);
    const map = makeMap(r);
    const noop = () => undefined;
    const model = regionCardModel(
      map,
      'cap',
      noop,
      { economy, faction: 'blue', now: T0, busy: false },
      {
        economy,
        faction: 'blue',
        now: T0,
        busy: false,
        unit: null,
        count: 5,
        confirmCancel: null,
        onPick: noop,
        onCount: noop,
        onTrain: noop,
        onCancel: noop,
        onExplain: noop,
        onFormation: noop,
      },
      { onAttack: noop },
      { onJump: noop, onNoTroops: noop },
      [],
      {
        tab: 'train',
        onTab: noop,
        buildUi: {
          economy,
          faction: 'blue',
          now: T0,
          busy: false,
          expandedSlot: null,
          confirmCancel: null,
          onExpandSlot: noop,
          onOrder: noop,
          onCancelBuild: noop,
          onExplain: noop,
          onOpenTrain: noop,
        },
      },
    );
    expect(model).not.toBeNull();
    expect(model?.scrollKey).toBe('cap:train');
    expect(model?.topBar).toHaveLength(1);
    expect(model?.title).toContain('القاهرة');
  });
});
