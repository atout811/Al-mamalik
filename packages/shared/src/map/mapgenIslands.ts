/**
 * The "islands and bridges" map (prototype, off in real rooms). Pure and seeded, same output shape as
 * `generateSeasonMap`.
 *
 * An island is the kingdoms map opened on one side: 4–6 capitals on the outer coast, each with a gate behind it, a
 * border shared with each neighbour, hearts inside, and the island's tower land in the middle, on a bay that faces the
 * castle. The two end borders stand on the points of the bay. Bridges are ordinary roads between neutral lands: tower
 * land to the castle island, and end border to an islet that the next island's end border also reaches.
 */
import { ISLANDS_MAP, isleLayout, type IslandsRow } from '../config/mapgenIslands.ts';
import type { KingdomRole } from '../config/mapgenKingdoms.ts';
import { createRng } from '../random.ts';
import { byIndex, fillRegions, generateKingdomsMap, pair, type Edge } from './mapgenKingdoms.ts';
import {
  adjacencyList,
  hops,
  isConnected,
  siteStars,
  type MapIslands,
  type SeasonMapV2,
} from './mapgenV2.ts';

/** Regions of one island: capitals, gates, borders (first and last on the bay's points), hearts, tower land. */
const isleIndex = (m: number) => ({
  capital: (i: number) => i,
  gate: (i: number) => m + i,
  border: (i: number) => 2 * m + i,
  /** Hearts 1..m-1, each inland of the border with the same number. */
  heart: (i: number) => 3 * m + i,
  tower: 4 * m,
  size: 4 * m + 1,
});

/** Region points of an island, in its own radii, with its back at angle 0. */
export function islePoints(m: number): [number, number][] {
  const l = isleLayout(m);
  const at = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const seats = Array.from({ length: m }, (_, i) => (i - (m - 1) / 2) * l.wedge);
  const between = Array.from({ length: m + 1 }, (_, i) => (i - m / 2) * l.wedge);
  return [
    ...seats.map((a) => at(a, l.capital)),
    ...seats.map((a) => at(a, l.gate)),
    ...between.map((a, i) =>
      i === 0 ? at(a - l.jawTurn, l.jaw) : i === m ? at(a + l.jawTurn, l.jaw) : at(a, l.border),
    ),
    ...between.slice(1, m).map((a) => at(a, l.heart)),
    [-l.tower, 0],
  ];
}

/** Roads and mountain walls inside an island. */
export function isleLinks(m: number): { roads: Edge[]; walls: Edge[] } {
  const at = isleIndex(m);
  const roads: Edge[] = [];
  const walls: Edge[] = [];
  for (let i = 0; i < m; i++) {
    roads.push(pair(at.capital(i), at.gate(i)));
    for (const j of [i, i + 1]) {
      roads.push(pair(at.capital(i), at.border(j)));
      const end = j === 0 || j === m;
      // An end kingdom has one heart less behind its gate, so its gate also opens to the point beside it.
      (end ? roads : walls).push(pair(at.gate(i), at.border(j)));
      if (!end) roads.push(pair(at.gate(i), at.heart(j)));
    }
  }
  for (let i = 1; i < m; i++) {
    roads.push(pair(at.border(i), at.heart(i)), pair(at.heart(i), at.tower));
    if (i + 1 < m) roads.push(pair(at.heart(i), at.heart(i + 1)));
  }
  return { roads, walls };
}

/** The same islands with regions named another way (region ids instead of plan indexes). */
export const nameIslands = <A, B>(x: MapIslands<A>, name: (r: A) => B): MapIslands<B> => ({
  ...x,
  castle: { ...x.castle, region: name(x.castle.region) },
  isles: x.isles.map((i) => ({ ...i, regions: i.regions.map(name) })),
  islets: x.islets.map((i) => ({ ...i, region: name(i.region) })),
  bridges: x.bridges.map(([a, b]) => [name(a), name(b)] as const),
});

/** Islands from `ISLANDS_MAP.minPlayers` players up; the one-island kingdoms map below that. */
export function generateIslandsMap(players: number, seed: string): SeasonMapV2 {
  if (players < ISLANDS_MAP.minPlayers) return generateKingdomsMap(players, seed);
  const row: IslandsRow | undefined = ISLANDS_MAP.rows.find((r) => r.players === players);
  if (!row) throw new RangeError(`generateIslandsMap: bad player count ${players}`);
  const rng = createRng(`mapgen-islands:${players}:${seed}`);
  // The same sea upside down for half of the seeds; more turns would not fit a phone.
  const flip = rng.chance(0.5) ? -1 : 1;
  const half = flip < 0 ? Math.PI : 0;
  // Who shares an island is drawn, not the order people joined the room in.
  const seatOf = rng.shuffle(Array.from({ length: players }, (_, s) => s));

  const roads: Edge[] = [];
  const walls: Edge[] = [];
  const roles: (KingdomRole | null)[] = [];
  const spots: [number, number][] = [];
  const capitals: number[] = [];
  const isles = row.isles.map((isle) => {
    const m = isle.players;
    const at = isleIndex(m);
    const from = spots.length;
    const turn = isle.turn + half;
    const [cos, sin] = [Math.cos(turn) * isleLayout(m).scale, Math.sin(turn) * isleLayout(m).scale];
    islePoints(m).forEach(([x, y], i) => {
      spots.push([flip * isle.x + x * cos - y * sin, flip * isle.y + x * sin + y * cos]);
      roles.push(
        i < at.gate(0)
          ? 'capital'
          : i < at.border(0)
            ? 'gate'
            : i < at.heart(1)
              ? 'border'
              : i < at.tower
                ? 'heart'
                : null,
      );
      if (i < m) capitals.push(from + i);
    });
    const links = isleLinks(m);
    roads.push(...links.roads.map(([a, b]) => pair(from + a, from + b)));
    walls.push(...links.walls.map(([a, b]) => pair(from + a, from + b)));
    return {
      players: m,
      x: flip * isle.x,
      y: flip * isle.y,
      turn,
      regions: Array.from({ length: at.size }, (_, i) => from + i),
    };
  });
  const castle = spots.length;
  spots.push([flip * row.castle.x, flip * row.castle.y]);
  roles.push(null);
  const islets = row.islets.map(([x, y], i) => {
    spots.push([flip * x, flip * y]);
    roles.push(null);
    return { region: castle + 1 + i, x: flip * x, y: flip * y, r: ISLANDS_MAP.isletRadius };
  });
  const bridges: Edge[] = isles.flatMap((isle, i) => {
    const next = isles[(i + 1) % isles.length] as (typeof isles)[number];
    const here = isleIndex(isle.players);
    const islet = castle + 1 + i;
    return [
      pair(isle.regions[here.tower] as number, castle),
      pair(isle.regions[here.border(isle.players)] as number, islet),
      pair(next.regions[isleIndex(next.players).border(0)] as number, islet),
    ];
  });
  bridges.sort(byIndex);
  roads.push(...bridges);
  roads.sort(byIndex);
  walls.sort(byIndex);

  const span = Math.max(row.w, row.h) + 2 * ISLANDS_MAP.margin;
  const regions = fillRegions(rng, {
    count: spots.length,
    roads,
    roleOf: (i) => roles[i] ?? null,
    seatOf: (i) => seatOf[capitals.indexOf(i)] as number,
    place: (i) => {
      const [x, y] = spots[i] as [number, number];
      return [0.5 + x / span, 0.5 + y / span];
    },
  });
  return {
    players,
    seed,
    regions,
    roads,
    starts: capitals
      .map((capital, i) => ({ seat: seatOf[i] as number, capital, extras: [] }))
      .sort((a, b) => a.seat - b.seat),
    layout: 'kingdoms',
    walls,
    islands: {
      span,
      castle: {
        region: castle,
        x: flip * row.castle.x,
        y: flip * row.castle.y,
        r: row.castle.r,
        arms: row.isles.map(({ arm }) => [arm[0] + half, arm[1]] as const),
      },
      isles,
      islets,
      bridges,
    },
  };
}

/** What the prototype must keep; empty = valid. */
export function checkIslandsMap(map: SeasonMapV2): string[] {
  const bad: string[] = [];
  const n = map.regions.length;
  const { islands } = map;
  if (!islands) return ['no islands'];
  if (n !== map.players * 4 + islands.isles.length * 2 + 1) bad.push(`region count ${n}`);
  const adj = adjacencyList(n, map.roads);
  if (!isConnected(adj)) bad.push('graph not connected');
  if (new Set(map.regions.map((r) => r.name)).size !== n) bad.push('duplicate region names');
  const roadKeys = new Set(map.roads.map((e) => e.join(':')));
  for (const w of map.walls ?? []) if (roadKeys.has(w.join(':'))) bad.push(`wall on a road ${w.join('-')}`);
  for (const b of islands.bridges)
    if (b.some((i) => map.regions[i]?.startOf !== null)) bad.push(`bridge ${b.join('-')} ends at a capital`);
  // The same first choices for every seat, and the same way to the island's tower and to the castle.
  const seen = map.starts.map((s) => {
    const d = hops(adj, s.capital);
    const first = map.regions
      .filter((r) => (d[r.index] ?? 9) <= 1)
      .map((r) => `${d[r.index]}|${r.richness}|${siteStars(r.sites)}|${r.slots}`)
      .sort();
    const isle = islands.isles.find((x) => x.regions.includes(s.capital));
    return `${first.join(';')} tower ${d[isle?.regions.at(-1) ?? -1]} castle ${d[islands.castle.region]}`;
  });
  if (new Set(seen).size > 1) bad.push('seats differ');
  // Nobody can be locked in: with any one region closed, every capital still reaches the castle.
  for (let shut = 0; shut < n; shut++) {
    if (shut === islands.castle.region) continue;
    const open = adjacencyList(
      n,
      map.roads.filter(([a, b]) => a !== shut && b !== shut),
    );
    for (const s of map.starts)
      if (s.capital !== shut && hops(open, s.capital)[islands.castle.region] === Infinity)
        bad.push(`seat ${s.seat} is locked in when region ${shut} closes`);
  }
  return bad;
}
