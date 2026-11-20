/**
 * Deterministic world map generator: same (players, seed) → same map, always.
 *
 * Layout per player i (θ = the player's angle, h = half the angle between players):
 *
 *   ring      at θ                at θ + h
 *   inner     —                   I  (rich, contested, next to the citadel)
 *   middle    Sin (start)         M
 *   frontier  C   (capital)       F  (between two capitals)
 *   outer     Sout (start)        —
 *
 * Edges: citadel–I; I–I ring; I–Sin(i), I–M(i), I–Sin(i+1); Sin–M–Sin ring; Sin–C; M–F;
 * C–F–C ring; Sout–C, Sout–F(i), Sout–F(i−1).
 * So a capital's own regions never touch another player's, and the nearest enemy capital is 2 hops away.
 */
import {
  BANDIT_GARRISON,
  BANDIT_TERRAIN_MULTIPLIER,
  CAPITAL_TERRAIN,
  CITADEL_NAME,
  FRONTIER_RING_TERRAIN,
  INNER_RING_TERRAIN,
  IRON_RINGS,
  LAYOUT_JITTER,
  MAX_SEASON_PLAYERS,
  MIDDLE_RING_TERRAIN,
  MIN_SEASON_PLAYERS,
  PLAYERS_PER_GOLD_MINE,
  REGION_NAME_PREFIXES,
  REGION_NAME_SUFFIXES,
  RING_RADIUS,
  STARTING_REGION_TERRAIN,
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
}

export interface GeneratedMap {
  readonly players: number;
  readonly seed: string;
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
    for (const suffix of this.rng.shuffle(REGION_NAME_SUFFIXES)) {
      const name = `${this.rng.pick(prefixes)} ${suffix}`;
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

export function generateMap(players: number, seed: string): GeneratedMap {
  if (!Number.isInteger(players) || players < MIN_SEASON_PLAYERS || players > MAX_SEASON_PLAYERS) {
    throw new RangeError(
      `generateMap: players must be an integer from ${MIN_SEASON_PLAYERS} to ${MAX_SEASON_PLAYERS}, got ${players}`,
    );
  }
  const rng = createRng(`map:${players}:${seed}`);
  const names = new NameGenerator(createRng(`names:${seed}`));
  const P = players;
  const h = Math.PI / P;
  const angle = (i: number) => (2 * Math.PI * i) / P - Math.PI / 2;

  // ---- terrain decks ----
  const goldMines = Math.max(1, Math.floor(P / PLAYERS_PER_GOLD_MINE));
  const innerTerrain: TerrainId[] = rng.shuffle(deck(INNER_RING_TERRAIN, P));
  // Spread gold mines evenly around the inner ring.
  for (let g = 0; g < goldMines; g++) innerTerrain[Math.floor((g * P) / goldMines)] = 'gold_mine';
  const middleTerrain = rng.shuffle(deck(MIDDLE_RING_TERRAIN, P));
  const frontierTerrain = deck(FRONTIER_RING_TERRAIN, P);
  const startTerrain = Array.from({ length: P }, () => rng.shuffle(STARTING_REGION_TERRAIN));

  // ---- regions ----
  const regions: GeneratedRegion[] = [];
  const add = (ring: Ring, theta: number, terrain: TerrainId, garrison: Garrison): number => {
    const r = RING_RADIUS[ring];
    const jitter = () => (ring === 'citadel' ? 0 : (rng.next() * 2 - 1) * LAYOUT_JITTER);
    const index = regions.length;
    regions.push({
      index,
      name: names.next(terrain),
      terrain,
      hasIron: terrain === 'mountain' && IRON_RINGS.includes(ring),
      ring,
      mapX: 0.5 + 0.5 * r * Math.cos(theta) + jitter(),
      mapY: 0.5 + 0.5 * r * Math.sin(theta) + jitter(),
      neutralGarrison: garrison,
    });
    return index;
  };
  const bandits = (ring: Ring, terrain: TerrainId) =>
    scaleGarrison(BANDIT_GARRISON[ring], BANDIT_TERRAIN_MULTIPLIER[terrain] ?? 1);
  const at = <T>(list: readonly T[], i: number): T => list[((i % P) + P) % P] as T;

  const citadel = add('citadel', 0, 'great_citadel', BANDIT_GARRISON.citadel);
  const I: number[] = [];
  const Sin: number[] = [];
  const M: number[] = [];
  const C: number[] = [];
  const F: number[] = [];
  const Sout: number[] = [];
  for (let i = 0; i < P; i++) {
    const [tIn, tOut] = at(startTerrain, i);
    I.push(add('inner', angle(i) + h, at(innerTerrain, i), bandits('inner', at(innerTerrain, i))));
    Sin.push(add('middle', angle(i), tIn as TerrainId, UNCLAIMED_START_GARRISON));
    M.push(add('middle', angle(i) + h, at(middleTerrain, i), bandits('middle', at(middleTerrain, i))));
    C.push(add('frontier', angle(i), CAPITAL_TERRAIN, UNCLAIMED_START_GARRISON));
    F.push(
      add('frontier', angle(i) + h, at(frontierTerrain, i), bandits('frontier', at(frontierTerrain, i))),
    );
    Sout.push(add('outer', angle(i), tOut as TerrainId, UNCLAIMED_START_GARRISON));
  }

  // ---- edges ----
  const edgeKeys = new Set<string>();
  const edges: GeneratedEdge[] = [];
  const link = (x: number, y: number) => {
    const a = Math.min(x, y);
    const b = Math.max(x, y);
    const key = `${a}-${b}`;
    if (a === b || edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const crossesRiver = regions[a]?.terrain === 'river' || regions[b]?.terrain === 'river';
    edges.push({ a, b, crossesRiver });
  };
  for (let i = 0; i < P; i++) {
    link(citadel, at(I, i));
    link(at(I, i), at(I, i + 1));
    link(at(I, i), at(Sin, i));
    link(at(I, i), at(M, i));
    link(at(I, i), at(Sin, i + 1));
    link(at(Sin, i), at(M, i));
    link(at(M, i), at(Sin, i + 1));
    link(at(Sin, i), at(C, i));
    link(at(M, i), at(F, i));
    link(at(C, i), at(F, i));
    link(at(F, i), at(C, i + 1));
    link(at(Sout, i), at(C, i));
    link(at(Sout, i), at(F, i));
    link(at(Sout, i), at(F, i - 1));
  }
  edges.sort((e1, e2) => e1.a - e2.a || e1.b - e2.b);

  // ---- start slots ----
  const order = spreadOrder(P);
  const startSlots: GeneratedStartSlot[] = Array.from({ length: P }, (_, slot) => ({
    slot,
    capital: at(C, slot),
    extras: [at(Sin, slot), at(Sout, slot)] as const,
    fillOrder: order.indexOf(slot),
  }));

  return { players: P, seed, regions, edges, startSlots };
}
