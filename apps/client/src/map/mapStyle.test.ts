import { describe, expect, it } from 'vitest';
import type { MapRegion, MapView } from '../api.ts';
import { demoApi } from '../demo.ts';
import { mapPreview } from './mapPreview.ts';
import {
  buildGeometry,
  inset,
  marchFraction,
  NEUTRAL_COLOUR,
  ownerColours,
  pointInPolygon,
  prepareAtlas,
  regionColour,
  regionView,
  scatter,
  territoryStyle,
  toPixels,
  wobble,
  type Point,
} from './mapStyle.ts';

const region = (id: string, owner: string | null): MapRegion => ({
  id,
  name: id,
  terrain: 'plains',
  x: 0.5,
  y: 0.5,
  ownerKingdomId: owner,
  ownerName: owner,
  isCapital: false,
  hasIron: false,
  banditTroops: owner ? 0 : 10,
});

describe('visibility and political style', () => {
  const live = { ...region('r1', 'current-owner'), isCapital: true };
  const old = { ...region('r1', 'old-owner'), name: 'اسم قديم', terrain: 'forest' as const };
  const map: MapView = {
    seasonId: 'season',
    myKingdomId: 'current-owner',
    regions: [live, region('r2', null), region('r3', 'other-owner')],
    edges: [
      { a: 'r1', b: 'r2', crossesRiver: false },
      { a: 'r2', b: 'r3', crossesRiver: false },
    ],
    scores: [],
    season: { startsAt: 0, endsAt: 1 },
  };

  it('exercises fog, a valid live column and both conflicts with the normal demo map', async () => {
    const { map: demo, serverNow } = await demoApi.map();
    const atlas = prepareAtlas(mapPreview(demo, serverNow));
    expect(new Set(atlas.regions.map((r) => r.fog.kind))).toEqual(
      new Set(['visible', 'last-seen', 'unseen']),
    );
    expect(new Set(atlas.regions.flatMap((r) => r.conflict ?? []))).toEqual(new Set(['contested', 'siege']));
    expect(atlas.marches).toHaveLength(1);
    expect(atlas.marches[0]?.arrivesAt).toBeGreaterThan(serverNow);
  });

  it('keeps the legacy full-map response visible', () => {
    const atlas = prepareAtlas(map);
    expect(atlas.regions.every((r) => r.fog.kind === 'visible')).toBe(true);
    expect(atlas.colours.has('current-owner')).toBe(true);
  });

  it('hides region details and owner colours under unseen or missing vision', () => {
    const atlas = prepareAtlas({ ...map, vision: { r2: { kind: 'visible', conflict: 'siege' } } });
    expect(atlas.regions[0]).toEqual({
      id: 'r1',
      x: 0.5,
      y: 0.5,
      fog: { kind: 'unseen' },
      detail: null,
      conflict: null,
    });
    expect(atlas.regions[1]?.conflict).toBe('siege');
    expect(atlas.colours.size).toBe(0);
  });

  it('honours the last-seen snapshot and washes out its terrain and border', () => {
    const remembered = regionView(live, { kind: 'last-seen', seenAt: 900, snapshot: old });
    const colours = ownerColours([live, old]);
    expect(remembered.detail).toMatchObject({
      name: old.name,
      ownerKingdomId: 'old-owner',
      isCapital: false,
    });
    expect(remembered.fog).toEqual({ kind: 'last-seen', seenAt: 900 });
    const normal = territoryStyle(regionView(old), colours);
    const faded = territoryStyle(remembered, colours);
    expect(faded.brush).toBe('trees');
    expect(faded.fill).not.toBe(normal.fill);
    expect(faded.border).not.toBe(normal.border);
    expect(territoryStyle(regionView(live, { kind: 'unseen' }), colours).border).toBeNull();
  });

  it('uses distinctive brushes for plains, forest, mountain, river and dunes', () => {
    const brushes = (['plains', 'forest', 'mountain', 'river', 'ruins'] as const).map(
      (terrain) => territoryStyle(regionView({ ...live, terrain }), new Map()).brush,
    );
    expect(brushes).toEqual(['fields', 'trees', 'hills', 'water', 'dunes']);
  });

  it('renders published marches only along visible graph edges', () => {
    const move = { id: 'ok', ownerKingdomId: 'current-owner', departsAt: 100, arrivesAt: 300 };
    const atlas = prepareAtlas({
      ...map,
      vision: { r1: { kind: 'visible' }, r2: { kind: 'visible' }, r3: { kind: 'unseen' } },
      marches: [
        { ...move, path: ['r2', 'r1'] },
        { ...move, id: 'unseen', path: ['r1', 'r2', 'r3'] },
        { ...move, id: 'wrong-edge', path: ['r1', 'r1'] },
        { ...move, id: 'bad-clock', path: ['r1', 'r2'], arrivesAt: 100 },
      ],
    });
    expect(atlas.marches.map((m) => m.id)).toEqual(['ok']);
    expect(
      [25, 100, 200, 300, 900].map((time) => marchFraction({ ...move, ignoreTruce: true }, time)),
    ).toEqual([0, 0, 0.5, 1, 1]);
  });
});

describe('mapStyle', () => {
  it('assigns the same colours whatever order the regions arrive in', () => {
    const a = [region('r1', 'k2'), region('r2', 'k1'), region('r3', null)];
    const b = [...a].reverse();
    expect(ownerColours(a)).toEqual(ownerColours(b));
    expect(ownerColours(a).size).toBe(2);
  });

  it('colours neutral regions grey and owned ones by owner', () => {
    const owned = region('r1', 'k1');
    const neutral = region('r2', null);
    const colours = ownerColours([owned, neutral]);
    expect(regionColour(neutral, colours)).toBe(NEUTRAL_COLOUR);
    expect(regionColour(owned, colours)).not.toBe(NEUTRAL_COLOUR);
  });

  it('maps 0..1 to pixels inside the margin', () => {
    expect(toPixels({ x: 0, y: 1 }, 400, 20)).toEqual({ x: 20, y: 380 });
    expect(toPixels({ x: 0.5, y: 0.5 }, 400, 20)).toEqual({ x: 200, y: 200 });
  });
});

describe('buildGeometry', () => {
  const regions = [0.2, 0.5, 0.8].flatMap((x) => [0.2, 0.5, 0.8].map((y) => ({ x, y })));

  it('gives every region a territory inside the world circle', () => {
    const g = buildGeometry(regions, 400);
    expect(g.cells).toHaveLength(regions.length);
    for (const cell of g.cells) {
      expect(cell.length).toBeGreaterThan(2);
      for (const [x, y] of cell) expect(Math.hypot(x - 200, y - 200)).toBeLessThanOrEqual(g.radius + 0.001);
    }
  });

  it('finds the region under a point, and nothing outside the island', () => {
    const g = buildGeometry(regions, 400);
    const centre = g.centres[4] as readonly [number, number];
    expect(g.regionAt(centre[0] + 1, centre[1] + 1)).toBe(4);
    expect(g.regionAt(1, 1)).toBeNull();
  });

  it('insets a polygon towards its centre', () => {
    expect(inset([[10, 0]], [0, 0], 0.5)).toEqual([[5, 0]]);
  });

  it('keeps the wavy coast inside the stated radius', () => {
    const g = buildGeometry(regions, 400);
    for (const [x, y] of g.coast) expect(Math.hypot(x - 200, y - 200)).toBeLessThanOrEqual(g.radius + 0.001);
  });
});

describe('decoration helpers', () => {
  const square: Point[] = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
  ];

  it('tests points against a polygon', () => {
    expect(pointInPolygon([50, 50], square)).toBe(true);
    expect(pointInPolygon([150, 50], square)).toBe(false);
  });

  it('scatters the same spots for the same seed, inside the cell and away from the centre', () => {
    const a = scatter(square, [50, 50], 4, 'r1', 12);
    expect(a).toEqual(scatter(square, [50, 50], 4, 'r1', 12));
    expect(a.length).toBeGreaterThan(0);
    for (const p of a) {
      expect(pointInPolygon(p, square)).toBe(true);
      expect(Math.hypot(p[0] - 50, p[1] - 50)).toBeGreaterThanOrEqual(12);
    }
  });

  it('wobbles a point the same way every time, and only a little', () => {
    const p = wobble([12.3, 45.6], 2);
    expect(p).toEqual(wobble([12.3, 45.6], 2));
    expect(Math.abs(p[0] - 12.3)).toBeLessThanOrEqual(1);
  });
});
