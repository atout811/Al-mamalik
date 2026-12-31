/** Where the castle and the towers of a landmark season stand. Pure and seeded, like the map itself. */
import { LANDMARKS } from '../config/landmarks.ts';
import { adjacencyList, hops, type MapRegionPlan, type SeasonMapV2 } from './mapgenV2.ts';

export interface LandmarkSpots {
  readonly castle: number;
  readonly towers: readonly number[];
}

const choose = (items: readonly number[], count: number): number[][] =>
  count === 0
    ? [[]]
    : items.flatMap((x, i) => choose(items.slice(i + 1), count - 1).map((rest) => [x, ...rest]));

/**
 * The middle region, plus one tower set where every player has the same distances to the towers, exactly one
 * tower is nearest to each player, and every tower is nearest to exactly two. Null if the map has no such set.
 * A districts map names its own. On an islands map: the castle island, and one tower on every island and on every islet between two.
 */
export function landmarkSpots(map: SeasonMapV2): LandmarkSpots | null {
  if (map.districts) return { castle: map.districts.castle, towers: map.districts.towers };
  if (map.islands)
    return {
      castle: map.islands.castle.region,
      towers: [
        ...map.islands.isles.map((x) => x.regions.at(-1) as number),
        ...map.islands.islets.map((x) => x.region),
      ],
    };
  const fromMiddle = (r: MapRegionPlan) => Math.hypot(r.x - 0.5, r.y - 0.5);
  const castle = map.regions.reduce((a, b) => (fromMiddle(b) < fromMiddle(a) ? b : a)).index;
  const count = LANDMARKS.towersByPlayers[map.players] ?? 0;
  if (count === 0) return { castle, towers: [] };

  const adj = adjacencyList(map.regions.length, map.roads);
  const spots = map.regions
    .filter((r) => r.richness === 'rich' && r.startOf === null && r.index !== castle)
    .map((r) => r.index);
  const from = new Map(spots.map((i) => [i, hops(adj, i)] as const));
  const distance = (seat: number, spot: number) => {
    const start = map.starts[seat];
    if (!start) return Infinity;
    return Math.min(...[start.capital, ...start.extras].map((r) => from.get(spot)?.[r] ?? Infinity));
  };
  const seats = map.starts.map((s) => s.seat);
  for (const towers of choose(spots, count)) {
    const rows = seats.map((seat) => towers.map((t) => distance(seat, t)));
    const profiles = new Set(rows.map((row) => [...row].sort((a, b) => a - b).join(',')));
    if (profiles.size !== 1) continue;
    const nearest = rows.map((row) => row.flatMap((d, i) => (d === Math.min(...row) ? [i] : [])));
    if (nearest.some((n) => n.length !== 1)) continue;
    if (towers.some((_, i) => nearest.filter((n) => n[0] === i).length !== 2)) continue;
    return { castle, towers };
  }
  return null;
}

/** The season map with landmarks marked and named. Tries variants of `seed` until the towers are fair. */
export function withLandmarks(
  makeMap: (players: number, seed: string) => SeasonMapV2,
  players: number,
  seed: string,
): SeasonMapV2 {
  for (let t = 0; t < LANDMARKS.mapTries; t++) {
    const map = makeMap(players, t === 0 ? seed : `${seed}~${t}`);
    const spots = landmarkSpots(map);
    if (!spots) continue;
    const used = new Set(map.regions.map((r) => r.name));
    return {
      ...map,
      regions: map.regions.map((r) => {
        if (r.index === spots.castle) return { ...r, name: 'القلعة الكبرى', landmark: 'castle' as const };
        if (!spots.towers.includes(r.index)) return r;
        const short = `برج ${r.name.split(' ').slice(1).join(' ')}`;
        const name = used.has(short) ? `برج ${r.name}` : short;
        used.add(name);
        return { ...r, name, landmark: 'tower' as const };
      }),
    };
  }
  throw new Error(`withLandmarks: no fair towers for ${players} players and seed ${seed}`);
}
