/**
 * Map generation v2 (GDD §4). Pure and seeded: the same player count and seed always give the same map.
 *
 * One round landmass, rotationally symmetric: one wedge of regions is laid out (seeded, relaxed to even
 * sizes) and copied once per player around a shared middle region. Roads are the Delaunay graph of the region
 * centres (so they match the Voronoi borders the client draws), minus overlong ones. Each player starts with
 * the capital and two neighbours. A wedge's sites are drawn once and dealt to every copy, so every kingdom has
 * the same roads, the same stars and the same kinds of land around it; only terrain, names and site order
 * differ. Rich land sits in the gap between neighbours and in the middle; bandits hold neutral land.
 * Numbers live in `config/mapgen.ts`.
 */
import {
  MAPGEN,
  MAP_SITE_KINDS,
  MAP_TERRAINS,
  V2_UNITS,
  type MapSiteKind,
  type MapTerrain,
  type Richness,
  type V2Unit,
} from '../config/mapgen.ts';
import type { LandmarkKind } from '../config/landmarks.ts';
import { createRng, type Rng } from '../random.ts';

export interface MapSitePlan {
  readonly kind: MapSiteKind;
  readonly stars: 1 | 2 | 3;
}

export interface MapRegionPlan {
  readonly index: number;
  readonly name: string;
  readonly terrain: MapTerrain;
  readonly richness: Richness;
  /** 0..1 drawing position (disk centred at 0.5). Rules use roads, not this. */
  readonly x: number;
  readonly y: number;
  readonly sites: readonly MapSitePlan[];
  /** Free slots for general buildings (capital bonus included). */
  readonly slots: number;
  /** Seat (0-based) whose capital this is. */
  readonly capitalOf: number | null;
  /** Seat that owns this region on day one (capital or start extra). */
  readonly startOf: number | null;
  /** Bandits holding neutral land; empty for start regions. */
  readonly bandits: Readonly<Partial<Record<V2Unit, number>>>;
  /** Landmark seasons only (`withLandmarks`). */
  readonly landmark?: LandmarkKind;
}

export interface StartArea {
  readonly seat: number;
  readonly capital: number;
  readonly extras: readonly number[];
  /** Neutral lands only this seat may take; its protected core from then on (`MAP-02`). */
  readonly reserved?: readonly number[];
}

export interface SeasonMapV2 {
  readonly players: number;
  readonly seed: string;
  readonly regions: readonly MapRegionPlan[];
  /** Region index pairs, a < b, sorted. */
  readonly roads: readonly (readonly [number, number])[];
  /** One per seat, in seat order (seat i goes to the i-th player). */
  readonly starts: readonly StartArea[];
  /** Prototype "kingdoms and passes" map (`mapgenKingdoms.ts`). Absent = the round map. */
  readonly layout?: 'kingdoms';
  /** Touching regions with a mountain ridge between them: no road. Only on a `kingdoms` map. */
  readonly walls?: readonly (readonly [number, number])[];
  /** Only on an "islands" map (`mapgenIslands.ts`): which land each region is on, and the bridges between lands. */
  readonly islands?: MapIslands<number>;
  /** Only on a "districts" map (`mapgenDistricts.ts`). */
  readonly districts?: MapDistricts<number>;
}

/** What the districts map needs to be drawn again. `R` = how a region is named. */
export interface MapDistricts<R> {
  /** Which of the finished drawings (`DISTRICT_LAYOUTS`), and whether it is turned over left to right or top to bottom. */
  readonly players: number;
  readonly flip: readonly [boolean, boolean];
  /** In the order of the drawing's points; the castle last. */
  readonly regions: readonly R[];
  readonly castle: R;
  readonly towers: readonly R[];
}

/** Where the islands of a map lie, in island radii from its middle. `R` = how a region is named. */
export interface MapIslands<R> {
  /** The map square is this many island radii wide. */
  readonly span: number;
  readonly castle: {
    readonly region: R;
    readonly x: number;
    readonly y: number;
    readonly r: number;
    /** Heading and reach of its cape towards each island. */
    readonly arms: readonly (readonly [number, number])[];
  };
  readonly isles: readonly {
    readonly players: number;
    readonly x: number;
    readonly y: number;
    readonly turn: number;
    /** In the order of `islePoints`; the last one is the tower land. */
    readonly regions: readonly R[];
  }[];
  /** One-region islands halfway between two neighbouring islands: each has a tower in a landmark season. */
  readonly islets: readonly {
    readonly region: R;
    readonly x: number;
    readonly y: number;
    readonly r: number;
  }[];
  /** Roads over the sea. They are ordinary roads in every rule. */
  readonly bridges: readonly (readonly [R, R])[];
}

type P = readonly [number, number];
type Edge = [number, number];

const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
const parseKey = (k: string) => k.split(':').map(Number) as Edge;

// ------------------------------------------------------------------ graph helpers

/**
 * Bowyer–Watson Delaunay triangulation; returns the unique edges as index pairs (a < b). An edge whose two
 * triangles share a circumcentre (four points on one circle: its Voronoi border has no length) is left out,
 * so the edges are exactly the pairs of touching Voronoi cells.
 */
export function delaunayEdges(points: readonly P[]): Edge[] {
  const n = points.length;
  if (n < 2) return [];
  if (n === 2) return [[0, 1]];
  const big = 1e3;
  const pts: P[] = [...points, [-big, -big], [big, -big], [0, big]];
  type Tri = { a: number; b: number; c: number; x: number; y: number; r2: number };
  const circum = (a: number, b: number, c: number): Tri => {
    const [ax, ay] = pts[a] as P;
    const [bx, by] = pts[b] as P;
    const [cx, cy] = pts[c] as P;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const a2 = ax * ax + ay * ay;
    const b2 = bx * bx + by * by;
    const c2 = cx * cx + cy * cy;
    const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { a, b, c, x, y, r2: (ax - x) ** 2 + (ay - y) ** 2 };
  };
  const sides = (t: Tri): Edge[] => [
    [t.a, t.b],
    [t.b, t.c],
    [t.c, t.a],
  ];
  let tris: Tri[] = [circum(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i] as P;
    const bad: Tri[] = [];
    const keep: Tri[] = [];
    for (const t of tris) ((px - t.x) ** 2 + (py - t.y) ** 2 < t.r2 - 1e-12 ? bad : keep).push(t);
    const edges = new Map<string, Edge>();
    for (const t of bad) {
      for (const [u, v] of sides(t)) {
        const key = edgeKey(u, v);
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [u, v]);
      }
    }
    tris = keep;
    for (const [u, v] of edges.values()) tris.push(circum(u, v, i));
  }
  const centres = new Map<string, P[]>();
  for (const t of tris) {
    const outer = t.a >= n || t.b >= n || t.c >= n;
    for (const [u, v] of sides(t)) {
      if (u >= n || v >= n) continue;
      const list = centres.get(edgeKey(u, v)) ?? [];
      // A hull triangle marks its real edge as present without a centre: its Voronoi border runs to the sea.
      if (!outer) list.push([t.x, t.y]);
      centres.set(edgeKey(u, v), list);
    }
  }
  const out: Edge[] = [];
  for (const [key, list] of centres) {
    const [c1, c2] = list;
    if (c1 && c2 && Math.hypot(c1[0] - c2[0], c1[1] - c2[1]) < 1e-6) continue;
    out.push(parseKey(key));
  }
  return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

export function adjacencyList(count: number, roads: readonly (readonly [number, number])[]): number[][] {
  const adj = Array.from({ length: count }, () => [] as number[]);
  for (const [a, b] of roads) {
    adj[a]?.push(b);
    adj[b]?.push(a);
  }
  for (const list of adj) list.sort((x, y) => x - y);
  return adj;
}

/** Hops from `from` to every region (Infinity if unreachable). */
export function hops(adj: readonly (readonly number[])[], from: number): number[] {
  const d = adj.map(() => Infinity);
  d[from] = 0;
  const queue = [from];
  for (let q = 0; q < queue.length; q++) {
    const u = queue[q] as number;
    for (const v of adj[u] ?? []) {
      if (d[v] === Infinity) {
        d[v] = (d[u] as number) + 1;
        queue.push(v);
      }
    }
  }
  return d;
}

export const isConnected = (adj: readonly (readonly number[])[]): boolean =>
  adj.length === 0 || hops(adj, 0).every((d) => d < Infinity);

/**
 * Each seat's share of the neutral land around it: every neutral region within `nearHops` roads of its nearest
 * capital counts for that capital, split evenly when several capitals are equally near. Per region: [seat, share].
 */
export function nearShares(
  dist: readonly (readonly number[])[],
  neutral: readonly number[],
): Map<number, [number, number][]> {
  const out = new Map<number, [number, number][]>();
  for (const i of neutral) {
    const d = dist.map((x) => x[i] as number);
    const m = Math.min(...d);
    if (m > MAPGEN.balance.nearHops) continue;
    const seats = d.flatMap((x, s) => (x === m ? [s] : []));
    out.set(
      i,
      seats.map((s) => [s, 1 / seats.length]),
    );
  }
  return out;
}

/** Stars of neutral land near each seat (see `nearShares`). */
export function nearStars(
  seats: number,
  shares: ReadonlyMap<number, readonly [number, number][]>,
  starsOf: (region: number) => number,
): number[] {
  const out = new Array<number>(seats).fill(0);
  for (const [i, list] of shares) for (const [s, w] of list) out[s] = (out[s] as number) + w * starsOf(i);
  return out;
}

// ------------------------------------------------------------------ rolls

export function weighted<K extends string>(
  rng: Rng,
  weights: Readonly<Record<K, number>>,
  keys: readonly K[],
): K {
  const total = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0);
  let roll = rng.next() * total;
  for (const k of keys) {
    roll -= Math.max(0, weights[k]);
    if (roll < 0) return k;
  }
  return keys[keys.length - 1] as K;
}

function starRoll(rng: Rng, tier: Richness): 1 | 2 | 3 {
  const [w1, w2, w3] = MAPGEN.starWeights[tier];
  const r = rng.next() * (w1 + w2 + w3);
  return r < w1 ? 1 : r < w1 + w2 ? 2 : 3;
}

/** Stars a tier's minimum site count would give at 1★ each; bandits grow with every star above it. */
const STAR_FLOOR: Record<Richness, number> = {
  poor: MAPGEN.sitesPerTier.poor.min,
  normal: MAPGEN.sitesPerTier.normal.min,
  rich: MAPGEN.sitesPerTier.rich.min + 2,
};

export function banditsFor(tier: Richness, sites: readonly MapSitePlan[]): Partial<Record<V2Unit, number>> {
  const stars = sites.reduce((s, x) => s + x.stars, 0);
  const extra = Math.max(0, stars - STAR_FLOOR[tier]);
  const out: Partial<Record<V2Unit, number>> = {};
  for (const u of V2_UNITS) {
    const n = (MAPGEN.bandits.base[tier][u] ?? 0) + (MAPGEN.bandits.perStar[u] ?? 0) * extra;
    if (n > 0) out[u] = n;
  }
  return out;
}

/** A neutral region's sites; a rich region's sites include its rare 3★ one. */
export function regularSites(rng: Rng, tier: Richness): MapSitePlan[] {
  const { min, max } = MAPGEN.sitesPerTier[tier];
  const count = rng.int(min, max) - (tier === 'rich' ? 1 : 0);
  const sites: MapSitePlan[] = [];
  const kinds = MAP_SITE_KINDS.filter((k) => MAPGEN.kindWeights[k] > 0);
  for (let i = 0; i < count; i++) {
    // At most two sites of one kind in a region keeps regions varied.
    const allowed = kinds.filter((k) => sites.filter((s) => s.kind === k).length < 2);
    sites.push({ kind: weighted(rng, MAPGEN.kindWeights, allowed), stars: starRoll(rng, tier) });
  }
  if (tier === 'rich') sites.push({ kind: weighted(rng, MAPGEN.rareKindWeights, MAP_SITE_KINDS), stars: 3 });
  return sites;
}

// ------------------------------------------------------------------ layout

const rotate = ([x, y]: P, a: number): P => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
];

/**
 * Region centres in the unit disk. Index `k * players + s` is wedge region k in seat s's wedge; the last
 * index is the middle region at (0, 0).
 */
function symmetricLayout(rng: Rng, players: number): P[] {
  const L = MAPGEN.layout;
  const per = MAPGEN.regionsPerPlayer;
  const w = (2 * Math.PI) / players;
  const turn = rng.next() * Math.PI * 2;
  const copies = (reps: readonly P[]): P[] => {
    const out: P[] = [];
    for (const p of reps) for (let s = 0; s < players; s++) out.push(rotate(p, s * w));
    out.push([0, 0]);
    return out;
  };
  const clampR = ([x, y]: P): P => {
    const r = Math.hypot(x, y);
    const c = Math.min(L.maxRadius, Math.max(L.minRadius, r));
    return r === 0 ? [c, 0] : [(x * c) / r, (y * c) / r];
  };
  // Best-candidate seeding inside one wedge, against every copy placed so far.
  // Big rooms pin the capital near the coast, a gap region on the wedge border and two regions inside the
  // capital, so capitals keep a region between them even when wedges are one region wide.
  const pinned = players >= L.pinFrom ? 4 : 0;
  const reps: P[] = pinned
    ? [
        [L.pinRadius, 0],
        rotate([L.pinRadius, 0], w / 2),
        rotate([L.pinInner, 0], w / 4),
        rotate([L.pinInner, 0], -w / 4),
      ]
    : [];
  while (reps.length < per) {
    const placed = copies(reps);
    let best: P = [0, 0];
    let bestD = -1;
    for (let k = 0; k < 16; k++) {
      const a = rng.next() * w;
      const r = L.minRadius + (L.maxRadius - L.minRadius) * Math.sqrt(rng.next());
      const c: P = [r * Math.cos(a), r * Math.sin(a)];
      const d = placed.reduce((m, p) => Math.min(m, (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2), Infinity);
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    reps.push(best);
  }
  // Symmetric Lloyd relaxation: each sample's pull is turned back into the first wedge before averaging.
  const g = L.relaxGrid;
  const samples: P[] = [];
  for (let i = 0; i < g; i++)
    for (let j = 0; j < g; j++) {
      const x = ((i + 0.5) / g) * 2 - 1;
      const y = ((j + 0.5) / g) * 2 - 1;
      if (x * x + y * y <= 1) samples.push([x, y]);
    }
  for (let pass = 0; pass < L.relaxPasses; pass++) {
    const pts = copies(reps);
    const sum = reps.map(() => [0, 0, 0] as [number, number, number]);
    for (const q of samples) {
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k] as P;
        const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (best === pts.length - 1) continue; // the middle region stays put
      const acc = sum[Math.floor(best / players)] as [number, number, number];
      const [x, y] = rotate(q, -(best % players) * w);
      acc[0] += x;
      acc[1] += y;
      acc[2] += 1;
    }
    sum.forEach(([x, y, n], k) => {
      if (n && k >= pinned) reps[k] = clampR([x / n, y / n]);
    });
  }
  const out: P[] = [];
  for (let k = 0; k < per; k++)
    for (let s = 0; s < players; s++) out.push(rotate(reps[k] as P, turn + s * w));
  out.push([0, 0]);
  return out;
}

/** Roads: Delaunay edges minus overlong ones, dropped a whole rotation orbit at a time so symmetry holds. */
function symmetricRoads(pts: readonly P[], players: number): Edge[] | null {
  const n = pts.length;
  const middle = n - 1;
  const turn = (i: number, t: number) =>
    i === middle ? i : Math.floor(i / players) * players + (((i % players) + t) % players);
  const all = delaunayEdges(pts);
  const present = new Set(all.map(([a, b]) => edgeKey(a, b)));
  // A symmetric layout must give a symmetric graph; a floating-point tie that breaks it fails the attempt.
  for (const [a, b] of all) if (!present.has(edgeKey(turn(a, 1), turn(b, 1)))) return null;
  const len = ([a, b]: Edge) => {
    const p = pts[a] as P;
    const q = pts[b] as P;
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  const median = all.map(len).sort((x, y) => x - y)[Math.floor(all.length / 2)] ?? 0;
  const orbits = new Map<string, Edge[]>();
  for (const e of all) {
    const id = Array.from({ length: players }, (_, t) =>
      edgeKey(turn(e[0], t), turn(e[1], t)),
    ).sort()[0] as string;
    orbits.set(id, [...(orbits.get(id) ?? []), e]);
  }
  let keep = present;
  const long = [...orbits.values()]
    .filter((o) => len(o[0] as Edge) > MAPGEN.layout.maxRoadFactor * median)
    .sort((x, y) => len(y[0] as Edge) - len(x[0] as Edge));
  for (const orbit of long) {
    const next = new Set(keep);
    for (const [a, b] of orbit) next.delete(edgeKey(a, b));
    if (isConnected(adjacencyList(n, [...next].map(parseKey)))) keep = next;
  }
  return [...keep].map(parseKey).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

// ------------------------------------------------------------------ the generator

/** Lexicographic compare of number tuples. */
const lex = (x: readonly number[], y: readonly number[]) => {
  for (let i = 0; i < Math.min(x.length, y.length); i++)
    if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  return 0;
};

function attempt(players: number, seed: string, tryNo: number): SeasonMapV2 | null {
  const L = MAPGEN.layout;
  const per = MAPGEN.regionsPerPlayer;
  const rng = createRng(`mapgen2:${players}:${seed}:${tryNo}`);
  const pts = symmetricLayout(rng, players);
  const total = pts.length;
  const middle = total - 1;
  const roads = symmetricRoads(pts, players);
  if (!roads) return null;
  const adj = adjacencyList(total, roads);
  const at = (k: number, s: number) => k * players + (((s % players) + players) % players);
  const orbitOf = (i: number) => (i === middle ? -1 : Math.floor(i / players));
  const seatOf = (i: number) => (i === middle ? -1 : i % players);
  const radius = (i: number) => Math.hypot(...(pts[i] as P));

  // Capital: the wedge region whose copies are far enough apart, nearest the preferred ring.
  let capitalOrbit = -1;
  let capitalScore = Infinity;
  for (let k = 0; k < per; k++) {
    const r = radius(at(k, 0));
    if (r < L.capitalBand[0] || r > L.capitalBand[1]) continue;
    const d = hops(adj, at(k, 0));
    const apart = Math.min(...Array.from({ length: players - 1 }, (_, s) => d[at(k, s + 1)] as number));
    if (apart < L.minCapitalHops) continue;
    const score = Math.abs(r - L.capitalRing) - apart * 0.05;
    if (score < capitalScore) {
      capitalScore = score;
      capitalOrbit = k;
    }
  }
  if (capitalOrbit < 0) return null;
  const capital = (s: number) => at(capitalOrbit, s);
  const capitalSet = new Set(Array.from({ length: players }, (_, s) => capital(s)));

  // Start extras: two neighbours of the capital from different wedge regions, furthest out, never next to
  // another capital. Every seat gets the same two, turned to its wedge.
  const candidates = (adj[capital(0)] ?? [])
    .filter(
      (v) =>
        v !== middle &&
        !capitalSet.has(v) &&
        (adj[v] ?? []).every((u) => !capitalSet.has(u) || u === capital(0)),
    )
    .sort((a, b) => radius(b) - radius(a) || a - b);
  const picked: number[] = [];
  for (const v of candidates)
    if (picked.length < MAPGEN.startExtras && !picked.some((p) => orbitOf(p) === orbitOf(v))) picked.push(v);
  if (picked.length < MAPGEN.startExtras) return null;
  const offsets = picked.map((v) => [orbitOf(v), seatOf(v)] as const);
  const owner = new Map<number, number>();
  for (let s = 0; s < players; s++) {
    owner.set(capital(s), s);
    for (const [k, o] of offsets) owner.set(at(k, s + o), s);
  }
  const startOf = (i: number) => owner.get(i) ?? null;
  const startOrbits = new Set([capitalOrbit, ...offsets.map(([k]) => k)]);

  // Tiers by wedge region: rich for the gap between neighbours, poor for the furthest out; the middle is rich.
  const dist = Array.from({ length: players }, (_, s) => hops(adj, capital(s)));
  const d0 = dist[0] as number[];
  const d1 = dist[1] as number[];
  const dmin = (i: number) => Math.min(...dist.map((d) => d[i] as number));
  const neutralOrbits = Array.from({ length: per }, (_, k) => k).filter((k) => !startOrbits.has(k));
  const gap = (k: number) =>
    Array.from({ length: players }, (_, s) => at(k, s))
      .map((i) => [
        +(dmin(i) < 2),
        Math.abs((d0[i] as number) - (d1[i] as number)),
        (d0[i] as number) + (d1[i] as number),
      ])
      .sort(lex)[0] as number[];
  const byGap = [...neutralOrbits].sort(
    (a, b) => lex(gap(a), gap(b)) || radius(at(a, 0)) - radius(at(b, 0)) || a - b,
  );
  const orbitTier = new Map<number, Richness>();
  for (const k of byGap.slice(0, MAPGEN.wedgeTiers.rich)) orbitTier.set(k, 'rich');
  const rest = neutralOrbits
    .filter((k) => !orbitTier.has(k))
    .sort((a, b) => radius(at(b, 0)) - radius(at(a, 0)) || a - b);
  for (const k of rest.slice(0, MAPGEN.wedgeTiers.poor)) orbitTier.set(k, 'poor');
  const tierOf = (i: number): Richness => {
    if (i === middle) return 'rich';
    if (capitalSet.has(i)) return MAPGEN.startTier.capital;
    if (startOf(i) !== null) return MAPGEN.startTier.extra;
    return orbitTier.get(orbitOf(i)) ?? 'normal';
  };

  // Sites and slots: one draw per wedge region, dealt to every copy (same kinds, stars and slots).
  const orbitSites = new Map<number, MapSitePlan[]>();
  const orbitSlots = new Map<number, number>();
  for (let k = -1; k < per; k++) {
    const i = k < 0 ? middle : at(k, 0);
    const extra = offsets.findIndex(([o]) => o === k);
    orbitSites.set(
      k,
      k === capitalOrbit
        ? [...MAPGEN.startSites.capital]
        : extra >= 0
          ? [...(MAPGEN.startSites.extras[extra] ?? [])]
          : regularSites(rng, tierOf(i)),
    );
    const second = rng.chance(MAPGEN.secondSlotChance[tierOf(i)]) ? 1 : 0;
    orbitSlots.set(k, MAPGEN.slots.min + second + (k === capitalOrbit ? MAPGEN.slots.capitalBonus : 0));
  }

  // Terrain: capitals on plains; the rest weighted, clumping with already set neighbours.
  const terrain = new Array<MapTerrain | null>(total).fill(null);
  for (const c of capitalSet) terrain[c] = 'plains';
  for (let i = 0; i < total; i++) {
    if (terrain[i]) continue;
    const near = (adj[i] ?? []).map((v) => terrain[v]).filter((t): t is MapTerrain => t !== null);
    terrain[i] =
      near.length && rng.chance(MAPGEN.terrainClump)
        ? rng.pick(near)
        : weighted(rng, MAPGEN.terrainWeights, MAP_TERRAINS);
  }

  // Names: terrain word + suffix, unique.
  const used = new Set<string>();
  const pool = new Map<MapTerrain, string[]>(
    MAP_TERRAINS.map((t) => [
      t,
      rng.shuffle(MAPGEN.namePrefixes[t].flatMap((p) => MAPGEN.nameSuffixes.map((s) => `${p} ${s}`))),
    ]),
  );
  const nameFor = (t: MapTerrain) => {
    const n =
      (pool.get(t) ?? []).find((x) => !used.has(x)) ?? `${MAPGEN.namePrefixes[t][0]} ${used.size + 1}`;
    used.add(n);
    return n;
  };

  const D = L.drawRadius;
  const regions: MapRegionPlan[] = pts.map((p, i) => {
    const r = tierOf(i);
    const seat = startOf(i);
    const sites = rng.shuffle(orbitSites.get(orbitOf(i)) ?? []);
    return {
      index: i,
      name: nameFor(terrain[i] as MapTerrain),
      terrain: terrain[i] as MapTerrain,
      richness: r,
      x: 0.5 + p[0] * D,
      y: 0.5 + p[1] * D,
      sites,
      slots: orbitSlots.get(orbitOf(i)) ?? MAPGEN.slots.min,
      capitalOf: capitalSet.has(i) ? seatOf(i) : null,
      startOf: seat,
      bandits: seat === null ? banditsFor(r, sites) : {},
    };
  });
  const starts: StartArea[] = Array.from({ length: players }, (_, s) => ({
    seat: s,
    capital: capital(s),
    extras: offsets.map(([k, o]) => at(k, s + o)),
  }));
  return { players, seed, regions, roads, starts };
}

/** The season map for `players` (3–20) from `seed`. Throws on a bad player count. */
export function generateSeasonMap(players: number, seed: string): SeasonMapV2 {
  if (!Number.isInteger(players) || players < MAPGEN.minPlayers || players > MAPGEN.maxPlayers) {
    throw new RangeError(
      `generateSeasonMap: players must be an integer from ${MAPGEN.minPlayers} to ${MAPGEN.maxPlayers}, got ${players}`,
    );
  }
  // A layout can miss a rule (capitals too close, a boxed-in capital); try the next variant of the same seed.
  for (let t = 0; t < 60; t++) {
    const map = attempt(players, seed, t);
    if (map && checkSeasonMap(map).length === 0) return map;
  }
  throw new Error(`generateSeasonMap: no valid map for ${players} players and seed ${seed}`);
}

export const siteStars = (sites: readonly MapSitePlan[]) => sites.reduce((s, x) => s + x.stars, 0);

/** Every rule the map must keep; returns the broken ones (empty = valid). Used by the generator and tests. */
export function checkSeasonMap(map: SeasonMapV2): string[] {
  const bad: string[] = [];
  const n = map.regions.length;
  if (n !== map.players * MAPGEN.regionsPerPlayer + 1) bad.push(`region count ${n}`);
  const adj = adjacencyList(n, map.roads);
  if (!isConnected(adj)) bad.push('graph not connected');
  for (const [a, b] of map.roads) if (!(a < b) || b >= n) bad.push(`bad road ${a}-${b}`);
  if (new Set(map.regions.map((r) => r.name)).size !== n) bad.push('duplicate region names');
  for (const r of map.regions) {
    const where = `region ${r.index}`;
    if (r.x < 0 || r.x > 1 || r.y < 0 || r.y > 1) bad.push(`${where} off the map`);
    if (!(adj[r.index]?.length ?? 0)) bad.push(`${where} has no road`);
    if (r.sites.length > 5) bad.push(`${where} has ${r.sites.length} sites`);
    for (const s of r.sites) if (s.stars < 1 || s.stars > 3) bad.push(`${where} bad stars`);
    const bonus = r.capitalOf !== null ? MAPGEN.slots.capitalBonus : 0;
    if (r.slots < MAPGEN.slots.min + bonus || r.slots > MAPGEN.slots.max + bonus || r.slots > 4)
      bad.push(`${where} has ${r.slots} slots`);
    if (r.startOf === null) {
      const { min, max } = MAPGEN.sitesPerTier[r.richness];
      if (r.sites.length < min || r.sites.length > max)
        bad.push(`${where} ${r.richness} with ${r.sites.length} sites`);
      if (r.richness === 'rich' && !r.sites.some((s) => s.stars === 3))
        bad.push(`${where} rich without a 3★`);
      if (!Object.values(r.bandits).some((c) => (c ?? 0) > 0)) bad.push(`${where} neutral without bandits`);
    } else if (Object.keys(r.bandits).length) bad.push(`${where} start region with bandits`);
  }
  if (map.starts.length !== map.players) bad.push('start count');
  const areaStars = map.starts.map((s) =>
    [s.capital, ...s.extras].reduce((sum, i) => sum + siteStars(map.regions[i]?.sites ?? []), 0),
  );
  if (new Set(areaStars).size > 1) bad.push(`start areas differ in stars: ${areaStars.join(',')}`);
  const dist = map.starts.map((s) => hops(adj, s.capital));
  for (const s of map.starts) {
    if (s.extras.length !== MAPGEN.startExtras) bad.push(`seat ${s.seat} has ${s.extras.length} extras`);
    for (const e of s.extras) if (!adj[s.capital]?.includes(e)) bad.push(`seat ${s.seat} extra not adjacent`);
    if (map.regions[s.capital]?.capitalOf !== s.seat) bad.push(`seat ${s.seat} capital mismatch`);
    for (const t of map.starts)
      if (t !== s && (dist[s.seat]?.[t.capital] ?? 0) < MAPGEN.layout.minCapitalHops)
        bad.push(`capitals ${s.seat}/${t.seat} too close`);
  }
  // Evenly spaced: every capital is the same number of roads from the next one around the ring.
  const ring = map.starts.map(
    (s) => dist[s.seat]?.[map.starts[(s.seat + 1) % map.players]?.capital ?? 0] ?? 0,
  );
  if (new Set(ring).size > 1) bad.push(`uneven start spacing: ${ring.join(',')}`);
  const neutral = map.regions.filter((r) => r.startOf === null).map((r) => r.index);
  const near = nearStars(map.players, nearShares(dist, neutral), (i) =>
    siteStars(map.regions[i]?.sites ?? []),
  );
  if (Math.max(...near) - Math.min(...near) > 1e-9)
    bad.push(`near stars uneven: ${near.map((x) => x.toFixed(1)).join(',')}`);
  return bad;
}
