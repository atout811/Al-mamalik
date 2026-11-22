/** Deterministic world map with one eight-region wedge per player or reserve seat. */
import {
  BANDIT_GARRISON,
  BANDIT_TERRAIN_MULTIPLIER,
  CITADEL_NAME,
  HOME_CAMP,
  WEDGE_TERRAIN,
  RESERVE_START_GARRISON_MULTIPLIER,
  reserveWedgeCount,
  citadelGarrison,
  LAYOUT_JITTER,
  MAX_SEASON_PLAYERS,
  MIN_SEASON_PLAYERS,
  PLAYERS_PER_GOLD_MINE,
  REGION_NAME_PREFIXES,
  REGION_NAME_SUFFIXES,
  RING_RADIUS,
  UNCLAIMED_START_GARRISON,
  type Garrison,
  type Ring,
} from '../config/map.ts';
import type { TerrainId } from '../config/terrain.ts';
import type { UnitId } from '../config/units.ts';
import { createRng, type Rng } from '../random.ts';

export interface GeneratedRegion {
  /** Index in `GeneratedMap.regions`; edges and slots refer to regions by this. */
  readonly index: number;
  readonly name: string;
  readonly terrain: TerrainId;
  readonly hasIron: boolean;
  readonly ring: Ring;
  /** 0..1, for drawing. */
  readonly mapX: number;
  readonly mapY: number;
  readonly neutralGarrison: Garrison;
}

export interface GeneratedEdge {
  /** Always a < b. */
  readonly a: number;
  readonly b: number;
  readonly crossesRiver: boolean;
}

export interface GeneratedStartSlot {
  readonly slot: number;
  readonly capital: number;
  readonly extras: readonly [number, number];
  /** Join order: the n-th player to join gets the slot with fillOrder n, so early joiners spread out. */
  readonly fillOrder: number;
  readonly isReserve: boolean;
}

export interface GeneratedMap {
  readonly players: number;
  readonly seed: string;
  readonly reserveWedges: readonly number[];
  readonly regions: readonly GeneratedRegion[];
  readonly edges: readonly GeneratedEdge[];
  readonly startSlots: readonly GeneratedStartSlot[];
}

/** Slot order that keeps early joiners as far apart as possible around the circle. */
export function spreadOrder(n: number): number[] {
  const order = [0];
  const circular = (a: number, b: number) => Math.min(Math.abs(a - b), n - Math.abs(a - b));
  while (order.length < n) {
    let best = -1;
    let bestDist = -1;
    for (let i = 0; i < n; i++) {
      if (order.includes(i)) continue;
      const d = Math.min(...order.map((o) => circular(o, i)));
      if (d > bestDist) {
        best = i;
        bestDist = d;
      }
    }
    order.push(best);
  }
  return order;
}

function deck<T>(pattern: readonly T[], length: number): T[] {
  return Array.from({ length }, (_, i) => pattern[i % pattern.length] as T);
}

function scaleGarrison(g: Garrison, multiplier: number): Garrison {
  const out: Partial<Record<UnitId, number>> = {};
  for (const [unit, n] of Object.entries(g) as [UnitId, number][]) out[unit] = Math.round(n * multiplier);
  return out;
}

class NameGenerator {
  private readonly used = new Set<string>();
  constructor(private readonly rng: Rng) {}

  next(terrain: TerrainId): string {
    if (terrain === 'great_citadel') return CITADEL_NAME;
    const prefixes = REGION_NAME_PREFIXES[terrain];
    const candidates = REGION_NAME_SUFFIXES.flatMap((suffix) =>
      prefixes.map((prefix) => `${prefix} ${suffix}`),
    );
    for (const name of this.rng.shuffle(candidates)) {
      if (!this.used.has(name)) {
        this.used.add(name);
        return name;
      }
    }
    // Pools exhausted (not reachable at MAX_SEASON_PLAYERS, but stay total).
    let n = 2;
    const base = `${prefixes[0]} ${REGION_NAME_SUFFIXES[0]}`;
    while (this.used.has(`${base} ${n}`)) n++;
    this.used.add(`${base} ${n}`);
    return `${base} ${n}`;
  }
}

export function generateMap(
  players: number,
  seed: string,
  reserves = reserveWedgeCount(players),
): GeneratedMap {
  if (!Number.isInteger(players) || players < MIN_SEASON_PLAYERS || players > MAX_SEASON_PLAYERS) {
    throw new RangeError(
      `generateMap: players must be an integer from ${MIN_SEASON_PLAYERS} to ${MAX_SEASON_PLAYERS}, got ${players}`,
    );
  }
  if (!Number.isInteger(reserves) || reserves < 0 || reserves > reserveWedgeCount(players)) {
    throw new RangeError(`generateMap: invalid reserve count ${reserves} for ${players} players`);
  }
  const wedges = players + reserves;
  const rng = createRng(`map:${wedges}:${seed}`);
  const names = new NameGenerator(createRng(`names:${seed}`));
  const h = Math.PI / wedges;
  const angle = (i: number) => 2 * h * i - Math.PI / 2;
  const wrap = (i: number) => (i + wedges) % wedges;

  const order = spreadOrder(wedges);
  const reserveWedges: number[] = [];
  // Save the least preferred seats for late arrivals, with a playing wedge on either side.
  for (const i of [...order].reverse()) {
    if (reserveWedges.length === reserves) break;
    if (!reserveWedges.includes(wrap(i - 1)) && !reserveWedges.includes(wrap(i + 1))) reserveWedges.push(i);
  }
  const fill = order.filter((i) => !reserveWedges.includes(i)).concat(reserveWedges.slice().reverse());
  const goldMines = Math.max(1, Math.round(players / PLAYERS_PER_GOLD_MINE));
  const goldSlots = new Set<number>();
  for (let g = 0; g < goldMines; g++) {
    const ideal = Math.floor((g * wedges) / goldMines);
    goldSlots.add(reserveWedges.includes(ideal) ? wrap(ideal + 1) : ideal);
  }
  const innerTerrain = deck(WEDGE_TERRAIN.inner, wedges - goldMines);
  const frontierTerrain = deck(WEDGE_TERRAIN.frontier, wedges);
  let nonGold = 0;

  const regions: GeneratedRegion[] = [];
  const add = (ring: Ring, theta: number, terrain: TerrainId, neutralGarrison: Garrison, hasIron = false) => {
    const r = RING_RADIUS[ring];
    // Scale the wobble with wedge width so four frontier vertices stay distinct on a large map.
    const jitter = () => (ring === 'citadel' ? 0 : (rng.next() * 2 - 1) * LAYOUT_JITTER * h);
    const index = regions.length;
    regions.push({
      index,
      name: names.next(terrain),
      terrain,
      hasIron,
      ring,
      mapX: 0.5 + 0.5 * r * Math.cos(theta) + jitter(),
      mapY: 0.5 + 0.5 * r * Math.sin(theta) + jitter(),
      neutralGarrison,
    });
    return index;
  };
  const bandits = (ring: Ring, terrain: TerrainId) =>
    scaleGarrison(BANDIT_GARRISON[ring], BANDIT_TERRAIN_MULTIPLIER[terrain] ?? 1);

  const citadel = add('citadel', 0, 'great_citadel', citadelGarrison(players));
  const reserveGarrison = scaleGarrison(UNCLAIMED_START_GARRISON, RESERVE_START_GARRISON_MULTIPLIER);
  const land = Array.from({ length: wedges }, (_, i) => {
    const theta = angle(i);
    const start = reserveWedges.includes(i) ? reserveGarrison : {};
    const [t1, t2] = rng.shuffle(WEDGE_TERRAIN.start) as [TerrainId, TerrainId];
    const inner = goldSlots.has(i) ? 'gold_mine' : innerTerrain[nonGold++];
    const frontier = frontierTerrain[i];
    if (!inner || !frontier) throw new Error('Incomplete wedge terrain deck');
    const { homeWild, homeCamp, middle } = WEDGE_TERRAIN;
    return {
      capital: add('frontier', theta, WEDGE_TERRAIN.capital, start),
      s1: add('middle', theta, t1, start),
      s2: add('outer', theta, t2, start),
      h1: add('frontier', theta - h / 2, homeWild.terrain, {}, homeWild.hasIron),
      h2: add('frontier', theta + h / 2, homeCamp, HOME_CAMP),
      f: add('frontier', theta + h, frontier, bandits('frontier', frontier)),
      m: add('middle', theta + h, middle, bandits('middle', middle)),
      i: add('inner', theta + h, inner, bandits('inner', inner), inner === WEDGE_TERRAIN.innerIronTerrain),
    };
  });

  const edges: GeneratedEdge[] = [];
  const link = (x: number, y: number) => {
    const a = Math.min(x, y);
    const b = Math.max(x, y);
    edges.push({ a, b, crossesRiver: regions[a]?.terrain === 'river' || regions[b]?.terrain === 'river' });
  };
  for (const [index, w] of land.entries()) {
    const next = land[wrap(index + 1)];
    const prev = land[wrap(index - 1)];
    if (!prev || !next) throw new Error('Missing neighbouring wedge');
    link(w.capital, w.s1);
    link(w.capital, w.s2);
    link(w.capital, w.h1);
    link(w.capital, w.h2);
    link(w.s2, w.h1);
    link(w.s2, w.h2);
    link(w.h2, w.f);
    link(w.f, next.h1);
    link(w.f, w.m);
    link(w.m, w.s1);
    link(w.m, next.s1);
    link(w.m, w.i);
    // The middle ring gates the Citadel at four hops. Both inner neighbours keep gold within one hop's spread.
    link(w.m, prev.i);
    link(w.m, next.i);
    link(w.i, next.i);
    link(w.i, citadel);
  }
  edges.sort((a, b) => a.a - b.a || a.b - b.b);

  const startSlots = land.map((w, slot): GeneratedStartSlot => ({
    slot,
    capital: w.capital,
    extras: [w.s1, w.s2],
    fillOrder: fill.indexOf(slot),
    isReserve: reserveWedges.includes(slot),
  }));

  return { players, seed, reserveWedges, regions, edges, startSlots };
}
