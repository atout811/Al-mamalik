/**
 * The "districts" map. The land itself is one of the finished drawings in `DISTRICT_LAYOUTS` (a phone and the server
 * must agree on every border, so nothing is drawn live). The seed turns it over, seats the players and deals the lands.
 */
import { castleSpread, DISTRICTS_MAP, type DistrictLayout } from '../config/mapgenDistricts.ts';
import layouts from '../config/districtLayouts.json' with { type: 'json' };
import { createRng } from '../random.ts';
import { fillRegions } from './mapgenKingdoms.ts';
import { adjacencyList, hops, type MapDistricts, type SeasonMapV2 } from './mapgenV2.ts';

const LAYOUTS = layouts as unknown as readonly DistrictLayout[];

/** The drawing for a room of `players`. */
export function districtLayout(players: number): DistrictLayout {
  const found = LAYOUTS.find((l) => l.players === players);
  if (!found) throw new RangeError(`districtLayout: no drawing for ${players} players`);
  return found;
}

/** The same map with regions named another way (region ids instead of plan indexes). */
export const nameDistricts = <A, B>(x: MapDistricts<A>, name: (r: A) => B): MapDistricts<B> => ({
  players: x.players,
  flip: x.flip,
  regions: x.regions.map(name),
  castle: name(x.castle),
  towers: x.towers.map(name),
});

/** The districts map for a room of 3 to 20. */
export function generateDistrictsMap(players: number, seed: string): SeasonMapV2 {
  const layout = districtLayout(players);
  const { size, points, capitals, reserved, towers, roads, walls } = layout;
  const rng = createRng(`mapgen-districts:${players}:${seed}`);
  const castle = points.length;
  const flip = [rng.chance(0.5), rng.chance(0.5)] as const;
  const adj = adjacencyList(castle + 1, roads);
  const held = new Set(reserved.flat());
  const beside = new Set(towers.flatMap((t) => adj[t] ?? []));
  // Who sits next to whom is drawn, not the order people joined the room in.
  const seatOf = rng.shuffle(capitals.map((_, k) => k));
  const place = (i: number): [number, number] => {
    const [x, y] = points[i] ?? [size / 2, size / 2];
    return [(flip[0] ? size - x : x) / size, (flip[1] ? size - y : y) / size];
  };
  const regions = fillRegions(rng, {
    count: castle + 1,
    roads,
    seatOf: (i) => seatOf[capitals.indexOf(i)] as number,
    place,
    roleOf: (i) => {
      if (i === castle || towers.includes(i)) return null;
      if (capitals.includes(i)) return 'capital';
      return beside.has(i) && !held.has(i) ? DISTRICTS_MAP.like.besideTower : DISTRICTS_MAP.like.other;
    },
  });
  return {
    players,
    seed,
    regions,
    roads,
    starts: seatOf
      .map((seat, k) => ({
        seat,
        capital: capitals[k] as number,
        extras: [],
        reserved: [...(reserved[k] ?? [])],
      }))
      .sort((a, b) => a.seat - b.seat),
    layout: 'kingdoms',
    walls,
    districts: { players, flip, regions: regions.map((r) => r.index), castle, towers },
  };
}

/** What the map must keep; empty = valid. */
export function checkDistrictsMap(map: SeasonMapV2): string[] {
  const bad: string[] = [];
  const plan = map.districts;
  if (!plan) return ['no districts'];
  const n = map.regions.length;
  const adj = adjacencyList(n, map.roads);
  if (new Set(map.regions.map((r) => r.name)).size !== n) bad.push('duplicate region names');
  const roadKeys = new Set(map.roads.map((e) => e.join(':')));
  if (roadKeys.size !== map.roads.length) bad.push('a road is listed twice');
  for (const w of map.walls ?? []) if (roadKeys.has(w.join(':'))) bad.push(`rocks on a road ${w.join('-')}`);
  const held = map.starts.flatMap((s) => [s.capital, ...(s.reserved ?? [])]);
  if (new Set(held).size !== 3 * map.players) bad.push('three lands per seat, none shared');
  if (held.some((i) => i === plan.castle || plan.towers.includes(i)))
    bad.push('a landmark is held for a kingdom');

  const far: number[] = [];
  for (const s of map.starts) {
    const own = [s.capital, ...(s.reserved ?? [])];
    const closed = held.filter((i) => !own.includes(i));
    // Held lands are never lost, so nobody may need to pass through them; and one enemy land must not shut anybody in.
    const toCastle = (shut: readonly number[]) => {
      const open = adjacencyList(
        n,
        map.roads.filter(([a, b]) => !shut.includes(a) && !shut.includes(b)),
      );
      return hops(open, s.capital)[plan.castle] ?? Infinity;
    };
    far.push(toCastle(closed));
    for (let i = 0; i < n; i++)
      if (i !== plan.castle && !held.includes(i) && toCastle([...closed, i]) === Infinity)
        bad.push(`seat ${s.seat} is locked in when region ${i} closes`);
    const doors = new Set(own.flatMap((i) => adj[i] ?? []).filter((i) => !held.includes(i)));
    if (doors.size < 3) bad.push(`seat ${s.seat} has ${doors.size} ways out`);
    const d = hops(adj, s.capital);
    if (map.starts.some((o) => o !== s && (d[o.capital] ?? 9) < 3))
      bad.push(`seat ${s.seat} is too close to a rival`);
  }
  if (Math.max(...far) - Math.min(...far) > castleSpread(map.players))
    bad.push(`roads to the castle ${far.join(' ')}`);
  return bad;
}
