import { assert, describe, expect, it, vi } from 'vitest';
import { BUILDING_IDS } from '@mamalik/shared';
import { demoApi } from '../demo.ts';
import { capitalPreview } from './capitalPreview.ts';
import { capitalPlots, constructionProgress, fortHealth, GRID, layoutCapital, plotAt } from './layout.ts';

const all = BUILDING_IDS.map((type) => ({ regionId: 'c', type, level: 1 }));

describe('layoutCapital', () => {
  it('places only capital buildings of level >= 1', () => {
    const out = layoutCapital(
      [
        { regionId: 'c', type: 'castle', level: 1 },
        { regionId: 'x', type: 'houses', level: 3 },
        { regionId: 'c', type: 'farm', level: 0 },
      ],
      'c',
    );
    expect(out.map((p) => p.type)).toEqual(['castle']);
    expect(layoutCapital(all, null)).toEqual([]);
  });

  it('keeps every building inside the grid, without overlaps', () => {
    const out = layoutCapital(all, 'c');
    expect(out).toHaveLength(BUILDING_IDS.length);
    const taken = new Set<string>();
    for (const p of out) {
      expect(p.col).toBeGreaterThanOrEqual(0);
      expect(p.row).toBeGreaterThanOrEqual(0);
      expect(p.col + p.size).toBeLessThanOrEqual(GRID);
      expect(p.row + p.size).toBeLessThanOrEqual(GRID);
      for (let c = p.col; c < p.col + p.size; c++)
        for (let r = p.row; r < p.row + p.size; r++) {
          expect(taken.has(`${c},${r}`)).toBe(false);
          taken.add(`${c},${r}`);
        }
    }
  });
});

describe('capital art state', () => {
  it('shows construction, all building illustrations, damage and the garrison in the demo showcase', async () => {
    const { kingdom } = await demoApi.kingdom();
    const before = kingdom.fort.pieces.length;
    const showcase = capitalPreview(kingdom);
    const plots = capitalPlots(showcase.buildings, showcase.capitalRegionId, showcase.queue);
    expect(plots).toHaveLength(BUILDING_IDS.length);
    expect(plots.every((plot) => plot.level > 0 || plot.order?.status === 'in_progress')).toBe(true);
    expect(plots.find((plot) => plot.type === 'farm')?.order?.status).toBe('queued');
    expect(showcase.fort.order?.place).toHaveLength(1);
    expect(showcase.fort.pieces.some((fort) => fortHealth(fort.kind, fort.hp) < 1)).toBe(true);
    expect(showcase.garrison.wall.archer).toBeGreaterThan(0);
    expect(kingdom.fort.pieces).toHaveLength(before); // the showcase never changes the real kingdom
  });

  it('shows first construction in the reserved footprint and keeps a queued upgrade at its current level', () => {
    const plots = capitalPlots([{ regionId: 'c', type: 'farm', level: 2 }], 'c', [
      {
        type: 'storehouse',
        regionId: 'c',
        targetLevel: 1,
        status: 'in_progress',
        startedAt: 100,
        completesAt: 300,
      },
      { type: 'farm', regionId: 'c', targetLevel: 3, status: 'queued', startedAt: null, completesAt: null },
      {
        type: 'mine',
        regionId: 'elsewhere',
        targetLevel: 1,
        status: 'queued',
        startedAt: null,
        completesAt: null,
      },
    ]);
    expect(plotAt(plots, 15, 10)).toMatchObject({
      type: 'storehouse',
      level: 0,
      order: { status: 'in_progress' },
    });
    expect(plotAt(plots, 16, 10)?.type).not.toBe('storehouse');
    expect(plots.find((p) => p.type === 'farm')).toMatchObject({ level: 2, order: { targetLevel: 3 } });
    expect(plots.find((p) => p.type === 'mine')?.order).toBeUndefined();
  });

  it('retains the keep reservation at high levels', () => {
    expect(layoutCapital([{ regionId: 'c', type: 'castle', level: 8 }], 'c')[0]).toMatchObject({
      col: 8,
      row: 8,
      size: 4,
    });
  });

  it('clips progress and damage to the display range', () => {
    expect(constructionProgress(null, 300, 200)).toBe(0);
    expect(constructionProgress(300, 300, 200)).toBe(0);
    expect(constructionProgress(100, 300, 10)).toBe(0);
    expect(constructionProgress(100, 300, 180)).toBe(0.4);
    expect(constructionProgress(100, 300, 500)).toBe(1);
    expect(fortHealth('wall_stone', 450)).toBe(0.5);
    expect(fortHealth('wall_stone', -1)).toBe(0);
    expect(fortHealth('moat', 0)).toBe(1);
  });
});

it('takes a demo capital build order through construction and into the finished plot', async () => {
  vi.resetModules();
  const clock = vi.spyOn(Date, 'now');
  try {
    const start = Date.now();
    clock.mockReturnValue(start);
    const { demoApi: freshDemo } = await import('../demo.ts');
    const { kingdom } = await freshDemo.kingdom();
    assert(kingdom.capitalRegionId);
    const pending = await freshDemo.build(kingdom.id, kingdom.capitalRegionId, 'castle');
    const order = pending.kingdom.queue.find((entry) => entry.type === 'castle');
    assert(order?.completesAt);
    expect(order).toMatchObject({ status: 'in_progress', targetLevel: 2, startedAt: start });
    clock.mockReturnValue(order.completesAt + 1);
    const finished = await freshDemo.kingdom();
    const plots = capitalPlots(finished.kingdom.buildings, kingdom.capitalRegionId, finished.kingdom.queue);
    expect(plotAt(plots, 8, 8)).toMatchObject({ type: 'castle', level: 2, order: undefined });
    expect(plots.find((plot) => plot.type === 'farm')?.order?.status).toBe('in_progress');
  } finally {
    clock.mockRestore();
  }
});
