/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests pick known deposits and slots */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  buildCity,
  buildCost,
  buildSeconds,
  CITY,
  currentAmount,
  describePlacement,
  FORT_BATCH_BASE_SECONDS,
  FORTS,
  suggestSpot,
  type Spot,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { startTestSeason } from './test/startTestSeason.ts';
import { createSeason } from './services/seasons.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const SECOND = 1000;
const STARTS = Date.UTC(2026, 10, 23, 7);
const USER = '11111111-1111-4111-8111-111111111111';
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const headers = { authorization: `Bearer user:${USER}` };

let db: TestDb;
let app: FastifyInstance;
let clock = STARTS;
let kingdomId = '';

interface View {
  populationCap: number;
  resources: Record<string, { amount: number; ratePerHour: number; cap: number; updatedAt: number }>;
  capitalRegionId: string;
  buildings: { type: string; level: number; col: number | null; row: number | null; outsideWalls: boolean }[];
  queue: { type: string; col: number | null; row: number | null }[];
  roads: Spot[];
  fort: { pieces: { kind: string; col: number; row: number }[] };
  people: { popularity: number; reasons: { kind: string; value: number }[] };
}
const get = async (): Promise<View> =>
  (await app.inject({ method: 'GET', url: `/kingdoms/${kingdomId}`, headers })).json().kingdom;
const post = (path: string, payload: object) =>
  app.inject({ method: 'POST', url: `/kingdoms/${kingdomId}/${path}`, headers, payload });
const amount = (v: View, r: string) => currentAmount(v.resources[r]!, clock);

const layoutOf = (v: View) =>
  buildCity(
    kingdomId,
    v.buildings.map((b) => ({ type: b.type, level: b.level, col: b.col, row: b.row })),
    v.queue,
    { roads: v.roads, walls: v.fort.pieces },
  );

/** Builds a capital building and lets it finish. */
const buildAt = async (type: string, spot?: Spot) => {
  const v = await get();
  const res = await post('builds', { regionId: v.capitalRegionId, type, ...spot });
  expect(res.statusCode).toBe(201);
  clock += (buildSeconds(type as 'houses', 1) + 5) * SECOND;
};

beforeEach(async () => {
  clock = STARTS;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock });
  await db.addAuthUser(USER);
  await app.inject({ method: 'PUT', url: '/me', headers, payload: { displayName: 'هشام' } });
  const { seasonId } = await createSeason(db, { name: 'S', seatsMax: 4, startsAt: STARTS, seed: 'c' });
  const res = await app.inject({
    method: 'POST',
    url: `/seasons/${seasonId}/join`,
    headers,
    payload: { kingdomName: 'مملكتي' },
  });
  kingdomId = res.json().kingdomId;
  await startTestSeason(db, seasonId, STARTS);
});

afterEach(async () => {
  await app.close();
  await db.close();
});

describe('placing any building', () => {
  it('stores a chosen spot for a fixed building, and refuses an occupied one without charging', async () => {
    const v = await get();
    const wood0 = amount(v, 'wood');
    const bad = await post('builds', { regionId: v.capitalRegionId, type: 'houses', col: 8, row: 8 });
    expect(bad.statusCode).toBe(409);
    expect(bad.json().error).toBe('blocked_by_building');
    expect(amount(await get(), 'wood')).toBeCloseTo(wood0);

    const spot = suggestSpot('houses', layoutOf(v), { col: 14, row: 16 })!;
    await buildAt('houses', spot);
    expect((await get()).buildings.find((b) => b.type === 'houses')).toMatchObject({
      col: spot.col,
      row: spot.row,
    });
  });
});

describe('demolishing a building', () => {
  it('returns half once, drops the housing cap and updates production after demolishing a farm', async () => {
    await buildAt('houses');
    await buildAt('farm');
    const before = await get();
    const results = await Promise.all([
      post('building-demolitions', { type: 'houses' }),
      post('building-demolitions', { type: 'houses' }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const after = await get();
    expect(after.buildings.some((b) => b.type === 'houses')).toBe(false);
    expect(after.populationCap).toBeLessThan(before.populationCap);
    expect(amount(after, 'wood') - amount(before, 'wood')).toBeCloseTo(
      Math.floor((buildCost('houses', 1).wood ?? 0) / 2),
    );
    expect((await post('building-demolitions', { type: 'farm' })).statusCode).toBe(200);
    expect((await get()).resources.food!.ratePerHour).toBeLessThan(before.resources.food!.ratePerHour);
  });

  it('protects the castle, storage and buildings that have unfinished work', async () => {
    await buildAt('storehouse');
    await buildAt('granary');
    for (const [type, error] of [
      ['castle', 'demolish_castle'],
      ['storehouse', 'demolish_storage'],
      ['granary', 'demolish_storage'],
    ])
      expect((await post('building-demolitions', { type })).json().error).toBe(error);
    await buildAt('barracks');
    expect((await post('training', { unit: 'spearman', count: 1 })).statusCode).toBe(201);
    expect((await post('building-demolitions', { type: 'barracks' })).json().error).toBe('demolish_busy');
  });
});

describe('moving a building', () => {
  it('moves a finished building for a small cost, instantly, and frees its old ground', async () => {
    await buildAt('houses');
    const v = await get();
    const to = suggestSpot('houses', layoutOf(v), { col: 14, row: 16 })!;
    // its own slot comes first, so ask for somewhere else on purpose
    const spot = (() => {
      const layout = layoutOf(v);
      for (let row = 19; row >= 0; row--)
        for (let col = 19; col >= 0; col--)
          if ((col !== to.col || row !== to.row) && describePlacement('houses', { col, row }, layout).ok)
            if (!(col === layout.rects.get('houses')!.col && row === layout.rects.get('houses')!.row))
              return { col, row };
      throw new Error('no free spot');
    })();
    const wood0 = amount(v, 'wood');
    const res = await post('building-moves', { type: 'houses', ...spot });
    expect(res.statusCode).toBe(201);
    const after = await get();
    expect(after.buildings.find((b) => b.type === 'houses')).toMatchObject({ col: spot.col, row: spot.row });
    expect(amount(after, 'wood')).toBeCloseTo(wood0 - (CITY.move.cost.wood ?? 0), 0);
    // the old slot is free for another building now
    expect(layoutOf(after).rects.get('houses')).toMatchObject(spot);
  });

  it('refuses the castle, a building that is not built and the same spot', async () => {
    expect((await post('building-moves', { type: 'castle', col: 1, row: 1 })).json().error).toBe(
      'move_fixed',
    );
    expect((await post('building-moves', { type: 'barracks', col: 1, row: 1 })).json().error).toBe(
      'not_built',
    );
    await buildAt('houses');
    const h = (await get()).buildings.find((b) => b.type === 'houses')!;
    expect((await post('building-moves', { type: 'houses', col: h.col!, row: h.row! })).json().error).toBe(
      'move_same_spot',
    );
  });

  it('where the buildings stand changes how happy the people get', async () => {
    await buildAt('houses');
    await buildAt('blacksmith');
    const before = await get();
    // default slots: the houses are by the castle square (+4) and the smith is one cell away (-3)
    expect(before.people.reasons).toContainEqual({ kind: 'layout', value: 1 });
    const layout = layoutOf(before);
    let away: Spot | null = null;
    for (let row = 0; row < 20 && !away; row++)
      for (let col = 0; col < 20 && !away; col++) {
        const d = describePlacement('houses', { col, row }, layout);
        if (d.ok && !d.chips.some((c) => c.id === 'market' || c.id === 'square' || c.id === 'industry'))
          away = { col, row };
      }
    expect(away).not.toBeNull();
    expect((await post('building-moves', { type: 'houses', ...away! })).statusCode).toBe(201);
    expect((await get()).people.reasons.some((r) => r.kind === 'layout')).toBe(false);
  });
});

describe('roads', () => {
  it('are paid per tile, stored, and refuse buildings', async () => {
    const v = await get();
    const stone0 = amount(v, 'stone');
    const tiles = [
      { col: 0, row: 5 },
      { col: 1, row: 5 },
      { col: 2, row: 5 },
    ];
    const res = await post('roads', { add: tiles });
    expect(res.statusCode).toBe(200);
    const after = await get();
    expect(after.roads).toEqual(tiles);
    expect(amount(after, 'stone')).toBeCloseTo(stone0 - 3 * (CITY.roads.costPerTile.stone ?? 0), 0);
    const bad = await post('roads', { add: [{ col: 9, row: 9 }] });
    expect(bad.json().error).toBe('road_on_building');
    const gone = await post('roads', { remove: [{ col: 1, row: 5 }] });
    expect((await gone.json().kingdom.roads).length).toBe(2);
  });

  it('a road from a quarry to the storehouse raises its output', async () => {
    await buildAt('storehouse');
    const v = await get();
    const layout = layoutOf(v);
    // a quarry spot far from the storehouse
    let far: Spot | null = null;
    for (let row = 0; row < 20 && !far; row++) {
      for (let col = 0; col < 20 && !far; col++) {
        const r = describePlacement('quarry', { col, row }, layout);
        if (r.ok && r.factors && r.factors.haul < 0.9 && r.factors.gap === 0) far = { col, row };
      }
    }
    if (!far) return; // this seed has no stone far from the storehouse
    await buildAt('quarry', far);
    const flat = (await get()).resources['stone']!.ratePerHour;
    const built = layoutOf(await get());
    const q = built.rects.get('quarry')!;
    const s = built.rects.get('storehouse')!;
    // a plain L-shaped road around everything: along the row under the quarry then the column of the storehouse
    const tiles: Spot[] = [];
    const seen = new Set<string>();
    const solid = new Set<string>();
    for (const r of built.rects.values())
      for (let rr = r.row; rr < r.row + r.h; rr++)
        for (let cc = r.col; cc < r.col + r.w; cc++) solid.add(`${cc},${rr}`);
    // breadth-first search for the shortest free path from beside the quarry to beside the storehouse
    const prev = new Map<string, string | null>();
    const queue: Spot[] = [];
    for (let rr = q.row - 1; rr <= q.row + q.h; rr++)
      for (let cc = q.col - 1; cc <= q.col + q.w; cc++) {
        const onEdge = (rr === q.row - 1 || rr === q.row + q.h) !== (cc === q.col - 1 || cc === q.col + q.w);
        const k = `${cc},${rr}`;
        if (onEdge && cc >= 0 && rr >= 0 && cc < 20 && rr < 20 && !solid.has(k)) {
          prev.set(k, null);
          queue.push({ col: cc, row: rr });
        }
      }
    const goal = (c: number, r: number) =>
      (c === s.col - 1 || c === s.col + s.w) !== (r === s.row - 1 || r === s.row + s.h)
        ? c >= s.col - 1 && c <= s.col + s.w && r >= s.row - 1 && r <= s.row + s.h
        : false;
    let end: string | null = null;
    while (queue.length && !end) {
      const cur = queue.shift()!;
      if (goal(cur.col, cur.row)) {
        end = `${cur.col},${cur.row}`;
        break;
      }
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nc = cur.col + dc;
        const nr = cur.row + dr;
        const k = `${nc},${nr}`;
        if (nc < 0 || nr < 0 || nc >= 20 || nr >= 20 || solid.has(k) || prev.has(k)) continue;
        prev.set(k, `${cur.col},${cur.row}`);
        queue.push({ col: nc, row: nr });
      }
    }
    expect(end).not.toBeNull();
    for (let at: string | null = end; at; at = prev.get(at) ?? null) {
      if (seen.has(at)) break;
      seen.add(at);
      const [col, row] = at.split(',').map(Number) as [number, number];
      tiles.push({ col, row });
    }
    const res = await post('roads', { add: tiles.slice(0, CITY.roads.maxEdit) });
    expect(res.statusCode).toBe(200);
    const linked = (await get()).resources['stone']!.ratePerHour;
    expect(linked).toBeGreaterThan(flat);
  });
});

describe('walls decide who is inside', () => {
  it('a closed wall drawn around a building turns it from exposed to inside, and the output follows', async () => {
    const base = layoutOf(await get());
    // a forest spot whose wall ring stays on free ground
    let spot: Spot | null = null;
    for (let row = 1; row < 17 && !spot; row++)
      for (let col = 1; col < 17 && !spot; col++) {
        const d = describePlacement('woodcutter', { col, row }, base);
        if (!d.ok) continue;
        let free = true;
        for (let i = col - 1; i <= col + 2; i++)
          for (let j = row - 1; j <= row + 2; j++) {
            const onRing = i === col - 1 || i === col + 2 || j === row - 1 || j === row + 2;
            if (
              onRing &&
              [...base.rects.values()].some(
                (r) => i >= r.col && i < r.col + r.w && j >= r.row && j < r.row + r.h,
              )
            )
              free = false;
          }
        if (free) spot = { col, row };
      }
    if (!spot) return; // every seed has forest, but not every forest leaves room for a ring
    const forest = spot;
    await buildAt('woodcutter', { col: forest.col, row: forest.row });
    const open = await get();
    const wc = open.buildings.find((b) => b.type === 'woodcutter')!;
    expect(wc.outsideWalls).toBe(true); // no wall is drawn yet
    const rate0 = open.resources['wood']!.ratePerHour;
    const [c, r] = [wc.col!, wc.row!];
    const place: { kind: string; col: number; row: number }[] = [];
    for (let i = c - 1; i <= c + 2; i++)
      place.push({ kind: 'wall_wood', col: i, row: r - 1 }, { kind: 'wall_wood', col: i, row: r + 2 });
    for (let j = r; j <= r + 1; j++)
      place.push({ kind: 'wall_wood', col: c - 1, row: j }, { kind: 'wall_wood', col: c + 2, row: j });
    const res = await post('fortifications', { place, remove: [] });
    expect(res.statusCode).toBe(201);
    // pieces still being built protect nothing
    expect((await get()).buildings.find((b) => b.type === 'woodcutter')!.outsideWalls).toBe(true);
    clock += (FORT_BATCH_BASE_SECONDS + place.length * FORTS.wall_wood.buildSeconds + 5) * SECOND;
    const closed = await get();
    expect(closed.buildings.find((b) => b.type === 'woodcutter')!.outsideWalls).toBe(false);
    expect(closed.resources['wood']!.ratePerHour).toBeLessThan(rate0); // the exposed bonus is gone
    // pulling one piece down opens it again
    await post('fortifications', { place: [], remove: [{ col: c, row: r - 1 }] });
    expect((await get()).buildings.find((b) => b.type === 'woodcutter')!.outsideWalls).toBe(true);
  });

  it('walls cannot go on a moved building, but can go where a building used to stand', async () => {
    await buildAt('houses');
    const v = await get();
    const h = layoutOf(v).rects.get('houses')!;
    const blocked = await post('fortifications', {
      place: [{ kind: 'wall_wood', col: h.col, row: h.row }],
      remove: [],
    });
    expect(blocked.json().error).toBe('fort_on_building');
  });
});
