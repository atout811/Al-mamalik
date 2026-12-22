/**
 * The "kingdoms and passes" map (direction approved 2026-12-22, off in real rooms). Pure and seeded, same output shape
 * as `generateSeasonMap`.
 *
 * Every kingdom is one big protected capital on its own headland, with bays between the headlands. Around it, the
 * same for every seat: a gate (its own way inland), a border region shared with each neighbour, and a heart region
 * on the ring around the middle. Mountains stand between a gate and the borders beside it, so the coast road and
 * the inland road are separate fronts. A capital always has three ways out.
 */
import { KINGDOM_ROLES, KINGDOMS_MAP, kingdomsLayout, type KingdomRole } from '../config/mapgenKingdoms.ts';
import { MAPGEN, MAP_TERRAINS, type MapTerrain, type Richness } from '../config/mapgen.ts';
import { createRng, type Rng } from '../random.ts';
import {
  adjacencyList,
  banditsFor,
  hops,
  isConnected,
  regularSites,
  siteStars,
  weighted,
  type MapRegionPlan,
  type MapSitePlan,
  type SeasonMapV2,
} from './mapgenV2.ts';

export type Edge = readonly [number, number];
export const pair = (a: number, b: number): Edge => (a < b ? [a, b] : [b, a]);

export const byIndex = (x: Edge, y: Edge) => x[0] - y[0] || x[1] - y[1];

/** Terrain, name, sites, slots and bandits for every region: one draw per role, so every seat gets the same. */
export function fillRegions(
  rng: Rng,
  {
    count,
    roads,
    roleOf,
    seatOf,
    place,
  }: {
    count: number;
    roads: readonly Edge[];
    /** Null = rich land that belongs to nobody's kingdom (the middle, an island's tower land). */
    roleOf: (i: number) => KingdomRole | null;
    /** The seat of a capital region. */
    seatOf: (i: number) => number;
    /** Map position, 0..1. */
    place: (i: number) => [number, number];
  },
): MapRegionPlan[] {
  const adj = adjacencyList(count, roads);
  const tier = (role: KingdomRole | null): Richness =>
    role === null ? 'rich' : role === 'capital' ? MAPGEN.startTier.capital : KINGDOMS_MAP.tiers[role];

  // One draw per role, dealt to every seat: the same kinds, stars and slots for all.
  const sites = new Map<KingdomRole | null, MapSitePlan[]>();
  const slots = new Map<KingdomRole | null, number>();
  for (const role of [...KINGDOM_ROLES, null]) {
    sites.set(role, role === 'capital' ? [...KINGDOMS_MAP.capitalSites] : regularSites(rng, tier(role)));
    slots.set(
      role,
      role === 'capital'
        ? KINGDOMS_MAP.capitalSlots
        : MAPGEN.slots.min + (rng.chance(MAPGEN.secondSlotChance[tier(role)]) ? 1 : 0),
    );
  }

  const terrain: MapTerrain[] = [];
  for (let i = 0; i < count; i++) {
    const near = (adj[i] ?? []).filter((v) => v < i && roleOf(v) !== 'capital').map((v) => terrain[v]);
    const known = near.filter((t): t is MapTerrain => t !== undefined);
    terrain.push(
      roleOf(i) === 'capital' || roleOf(i) === null
        ? 'plains'
        : known.length && rng.chance(MAPGEN.terrainClump)
          ? rng.pick(known)
          : weighted(rng, MAPGEN.terrainWeights, MAP_TERRAINS),
    );
  }

  const used = new Set<string>();
  const nameFor = (t: MapTerrain) => {
    const all = rng.shuffle(
      MAPGEN.namePrefixes[t].flatMap((p) => MAPGEN.nameSuffixes.map((x) => `${p} ${x}`)),
    );
    const n = all.find((x) => !used.has(x)) ?? `${MAPGEN.namePrefixes[t][0]} ${used.size + 1}`;
    used.add(n);
    return n;
  };

  return terrain.map((t, i): MapRegionPlan => {
    const role = roleOf(i);
    const [x, y] = place(i);
    const own = rng.shuffle(sites.get(role) ?? []);
    const seat = role === 'capital' ? seatOf(i) : null;
    return {
      index: i,
      name: nameFor(t),
      terrain: t,
      richness: tier(role),
      x,
      y,
      sites: own,
      slots: slots.get(role) ?? MAPGEN.slots.min,
      capitalOf: seat,
      startOf: seat,
      bandits: seat === null ? banditsFor(tier(role), own) : {},
    };
  });
}

/** Region index of a role in seat `s`'s wedge. `border` and `heart` sit between seat s and seat s + 1. */
export const kingdomRegion = (players: number, role: KingdomRole, s: number): number =>
  KINGDOM_ROLES.indexOf(role) * players + (((s % players) + players) % players);

export function generateKingdomsMap(players: number, seed: string): SeasonMapV2 {
  if (!Number.isInteger(players) || players < MAPGEN.minPlayers || players > MAPGEN.maxPlayers)
    throw new RangeError(`generateKingdomsMap: bad player count ${players}`);
  const rng = createRng(`mapgen-kingdoms:${players}:${seed}`);
  const at = (role: KingdomRole, s: number) => kingdomRegion(players, role, s);
  const middle = players * KINGDOMS_MAP.regionsPerPlayer;
  const seats = Array.from({ length: players }, (_, s) => s);
  const wedge = (2 * Math.PI) / players;
  const layout = kingdomsLayout(players);
  const turn = rng.next() * Math.PI * 2;

  const place = (i: number): [number, number] => {
    if (i === middle) return [0, 0];
    const role = KINGDOM_ROLES[Math.floor(i / players)] as KingdomRole;
    const between = role === 'border' || role === 'heart' ? 0.5 : 0;
    const a = turn + ((i % players) + between) * wedge;
    const r = layout[role];
    return [Math.cos(a) * r, Math.sin(a) * r];
  };

  const roads: Edge[] = [];
  const walls: Edge[] = [];
  for (const s of seats) {
    for (const side of [s, s - 1]) {
      roads.push(pair(at('capital', s), at('border', side)));
      roads.push(pair(at('gate', s), at('heart', side)));
      walls.push(pair(at('gate', s), at('border', side)));
    }
    roads.push(pair(at('capital', s), at('gate', s)));
    roads.push(pair(at('border', s), at('heart', s)));
    roads.push(pair(at('heart', s), at('heart', s + 1)));
    roads.push(pair(at('heart', s), middle));
  }
  roads.sort(byIndex);
  walls.sort(byIndex);
  const regions = fillRegions(rng, {
    count: middle + 1,
    roads,
    roleOf: (i) => (i === middle ? null : (KINGDOM_ROLES[Math.floor(i / players)] as KingdomRole)),
    seatOf: (i) => i % players,
    place: (i) => {
      const [x, y] = place(i);
      return [0.5 + x * MAPGEN.layout.drawRadius, 0.5 + y * MAPGEN.layout.drawRadius];
    },
  });
  return {
    players,
    seed,
    regions,
    roads,
    starts: seats.map((s) => ({ seat: s, capital: at('capital', s), extras: [] })),
    layout: 'kingdoms',
    walls,
  };
}

/** What the prototype must keep; empty = valid. Fairness is checked on the roads, seat against seat. */
export function checkKingdomsMap(map: SeasonMapV2): string[] {
  const bad: string[] = [];
  const n = map.regions.length;
  if (n !== map.players * KINGDOMS_MAP.regionsPerPlayer + 1) bad.push(`region count ${n}`);
  const adj = adjacencyList(n, map.roads);
  if (!isConnected(adj)) bad.push('graph not connected');
  if (new Set(map.regions.map((r) => r.name)).size !== n) bad.push('duplicate region names');
  const roadKeys = new Set(map.roads.map((e) => e.join(':')));
  for (const w of map.walls ?? []) if (roadKeys.has(w.join(':'))) bad.push(`wall on a road ${w.join('-')}`);
  // Every seat reads the same map: at each distance, the same number of regions, stars and rich lands.
  const seen = map.starts.map((s) => {
    const d = hops(adj, s.capital);
    return map.regions
      .map((r) => `${d[r.index] ?? -1}|${r.richness}|${siteStars(r.sites)}|${r.slots}|${r.startOf !== null}`)
      .sort()
      .join(';');
  });
  if (new Set(seen).size > 1) bad.push('seats differ');
  // Nobody can be locked in: with any one region closed, every capital still reaches the middle.
  for (let shut = 0; shut < n - 1; shut++) {
    const open = adjacencyList(
      n,
      map.roads.filter(([a, b]) => a !== shut && b !== shut),
    );
    for (const s of map.starts)
      if (s.capital !== shut && hops(open, s.capital)[n - 1] === Infinity)
        bad.push(`seat ${s.seat} is locked in when region ${shut} closes`);
  }
  return bad;
}
