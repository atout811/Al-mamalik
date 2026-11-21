import { describe, expect, it } from 'vitest';
import type { MapRegion, MapView } from '../api.ts';
import { buildGeometry, prepareAtlas } from './mapStyle.ts';
import {
  CELL,
  WORLD,
  buildGrid,
  cellAt,
  cloudsFor,
  decorFor,
  factionMap,
  groundTile,
  isShore,
  roadSegments,
} from './worldGround.ts';

const region = (
  id: string,
  x: number,
  y: number,
  terrain: MapRegion['terrain'],
  owner: string | null,
): MapRegion => ({
  id,
  name: id,
  terrain,
  x,
  y,
  ownerKingdomId: owner,
  ownerName: owner,
  isCapital: false,
  hasIron: false,
  banditTroops: owner ? 0 : 10,
});

const map: MapView = {
  seasonId: 's',
  myKingdomId: 'k-b',
  regions: [
    region('a', 0.2, 0.5, 'plains', 'k-a'),
    region('b', 0.5, 0.5, 'mountain', 'k-b'),
    region('c', 0.8, 0.5, 'river', null),
    region('d', 0.5, 0.15, 'forest', null),
    region('e', 0.5, 0.85, 'gold_mine', 'k-a'),
  ],
  edges: [
    { a: 'a', b: 'b', crossesRiver: false },
    { a: 'b', b: 'c', crossesRiver: true },
    { a: 'b', b: 'd', crossesRiver: false },
    { a: 'b', b: 'e', crossesRiver: false },
  ],
} as MapView;

describe('ground plan', () => {
  const atlas = prepareAtlas(map);
  const geo = buildGeometry(atlas.regions, WORLD);
  const grid = buildGrid(atlas, geo, WORLD);

  it('makes an island: land in the middle, sea at the corners', () => {
    const mid = Math.floor(grid.cols / 2);
    expect(cellAt(grid, mid, mid, 'land')).toBe(true);
    expect(cellAt(grid, 0, 0, 'land')).toBe(false);
    expect(grid.cols * CELL).toBeGreaterThanOrEqual(WORLD);
  });

  it('carves a river with fords where roads cross', () => {
    expect(grid.river.some(Boolean)).toBe(true);
    for (let i = 0; i < grid.river.length; i++) expect(grid.river[i] && grid.land[i]).toBeFalsy();
  });

  it('raises plateaus only on mountain land, never as lone cells', () => {
    expect(grid.high.some(Boolean)).toBe(true);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!cellAt(grid, c, r, 'high')) continue;
        expect(cellAt(grid, c, r, 'land')).toBe(true);
        const sides =
          +cellAt(grid, c - 1, r, 'high') +
          +cellAt(grid, c + 1, r, 'high') +
          +cellAt(grid, c, r - 1, 'high') +
          +cellAt(grid, c, r + 1, 'high');
        expect(sides).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('picks edge, corner and lone tiles from the pack sheet', () => {
    const g = {
      cols: 5,
      rows: 5,
      land: new Array<boolean>(25).fill(false),
      high: new Array<boolean>(25).fill(false),
      river: new Array<boolean>(25).fill(false),
    };
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) g.land[r * 5 + c] = true;
    expect(groundTile(g, 1, 1)).toEqual([0, 0]);
    expect(groundTile(g, 2, 1)).toEqual([1, 0]);
    expect(groundTile(g, 3, 1)).toEqual([2, 0]);
    expect(groundTile(g, 2, 2)).toEqual([1, 1]);
    expect(groundTile(g, 3, 3)).toEqual([2, 2]);
    expect(groundTile(g, 0, 0)).toBeNull();
    g.land.fill(false);
    g.land[12] = true;
    expect(groundTile(g, 2, 2)).toEqual([3, 3]);
    expect(isShore(g, 2, 2)).toBe(true);
  });

  it('hangs a cliff face under a plateau and uses the raised sheet', () => {
    const g = {
      cols: 5,
      rows: 6,
      land: new Array<boolean>(30).fill(true),
      high: new Array<boolean>(30).fill(false),
      river: new Array<boolean>(30).fill(false),
    };
    for (let r = 1; r <= 2; r++) for (let c = 1; c <= 3; c++) g.high[r * 5 + c] = true;
    expect(groundTile(g, 1, 1)).toEqual([5, 0]);
    expect(groundTile(g, 2, 2)?.[1]).toBe(3);
    expect(groundTile(g, 2, 3)).toEqual([6, 4]);
  });

  it('puts roads between visible neighbours and decorations off them', () => {
    const roads = roadSegments(atlas, geo);
    expect(roads.length).toBe(4);
    const i = atlas.regions.findIndex((r) => r.id === 'd');
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || !centre) throw new Error('missing');
    const a = decorFor('d', 'forest', cell, centre, grid, roads);
    const b = decorFor('d', 'forest', cell, centre, grid, roads);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(3);
    expect(a.every((d) => d.kind === 'tree' && d.key.startsWith('ts:tree:'))).toBe(true);
    expect(cloudsFor('d', cell, centre).every((c) => /^ts:cloud:[1-8]$/.test(c.key))).toBe(true);
  });
});

describe('faction colours', () => {
  it('gives my kingdom blue and the others the next colours in id order', () => {
    const atlas = prepareAtlas(map);
    const f = factionMap(atlas);
    expect(f.get('k-b')).toBe('blue');
    expect(f.get('k-a')).toBe('red');
  });
});
