/**
 * The royal garden (owner decision 2026-12-30): where the trees, rocks, flowers and old arches of the districts map
 * stand. Pure, and each region is planned by itself, so a piece stands in the same place in every visit and land
 * nobody has seen gives nothing away.
 */
import { createRng, districtLayout, type MapDistricts } from '@mamalik/shared';
import frames from './garden.json';
import { innerRadius, type Pt, type SeasonGeometry } from './mapGeometry.ts';
import { mapRoad, sharedBorder } from './mapPasses.ts';

export type GardenKind = keyof typeof frames;
export interface GardenPiece {
  readonly kind: GardenKind;
  /** Middle of its foot. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

/** Widths in world units (a kingdom's capital is about 58 high). */
const WIDTH: Readonly<Record<GardenKind, number>> = {
  grove: 165,
  clump: 84,
  orchard: 160,
  orange: 82,
  cypress: 84,
  cypress2: 66,
  range: 180,
  range2: 172,
  peaks: 118,
  peak: 74,
  boulders: 60,
  flowers: 96,
  flowers2: 66,
  hedge: 74,
  blossom: 116,
  blossom1: 74,
  bush: 56,
  arches: 122,
  columns: 78,
  aqueduct: 158,
  gate: 96,
  fountain: 82,
};
const tall = (kind: GardenKind, w: number) => {
  const [, , fw, fh] = frames[kind] as [number, number, number, number];
  return (w * fh) / fw;
};

/** Old places beside the towers, two in each district, so every district has marks people can name. */
const MARKS: readonly (readonly GardenKind[])[] = [
  ['arches', 'blossom', 'flowers'],
  ['fountain', 'blossom1', 'columns', 'blossom1'],
  ['gate', 'blossom', 'flowers'],
  ['aqueduct', 'blossom', 'flowers2'],
];
const marksOf = new Map<number, ReadonlyMap<number, readonly GardenKind[]>>();
/** Which lands of a drawing carry an old place. */
export function oldPlaces(players: number): ReadonlyMap<number, readonly GardenKind[]> {
  const have = marksOf.get(players);
  if (have) return have;
  const { towers, roads, capitals, reserved, counts } = districtLayout(players);
  const held = new Set([...capitals, ...reserved.flat(), ...towers]);
  const lands = counts.reduce((s, n) => s + n, 0);
  const out = new Map<number, readonly GardenKind[]>();
  towers.forEach((t, d) => {
    const beside = roads
      .filter((e) => e.includes(t))
      .map(([a, b]) => (a === t ? b : a))
      .filter((i) => i < lands && !held.has(i) && !out.has(i));
    beside.slice(0, 2).forEach((i, k) => out.set(i, MARKS[(d * 2 + k) % MARKS.length] ?? []));
  });
  marksOf.set(players, out);
  return out;
}
const MIDDLE_FOREST: readonly GardenKind[] = [
  'orchard',
  'orange',
  'cypress',
  'orchard',
  'orange',
  'flowers',
  'cypress2',
];
const FOREST: readonly GardenKind[] = ['grove', 'clump', 'grove', 'clump', 'cypress', 'clump', 'clump'];
const MOUNTAIN: readonly GardenKind[] = ['range', 'peaks', 'range2', 'peak', 'peak', 'boulders'];

function wanted(terrain: string, middle: boolean, capital: boolean): readonly GardenKind[] {
  if (terrain === 'forest') return middle ? MIDDLE_FOREST : FOREST;
  if (terrain === 'mountain') return MOUNTAIN;
  if (terrain === 'river') return ['cypress2', 'flowers', 'bush'];
  if (capital) return ['clump', 'cypress2', 'flowers2', 'orange'];
  return middle ? ['flowers', 'cypress', 'hedge', 'orange'] : ['clump', 'flowers2', 'cypress2'];
}

const STEP = 11;
/** Room for a building with its name, and for a tower's height above it. */
const HOUSE = { capital: 58, other: 50, tower: 165 };

/** The pieces of region `i`. `keep` = points that must stay open (sites and building slots), `water` = its stream. */
export function planGardenRegion(
  geo: SeasonGeometry,
  plan: MapDistricts<string>,
  region: { readonly id: string; readonly terrain: string | null; readonly isCapital: boolean },
  i: number,
  roads: readonly (readonly [string, string])[],
  indexOf: ReadonlyMap<string, number>,
  keep: readonly Pt[],
  water: readonly { readonly x: number; readonly y: number; readonly half: number }[] = [],
): GardenPiece[] {
  const cell = geo.cells[i];
  const centre = geo.centres[i];
  if (!region.terrain || region.id === plan.castle || !cell || cell.length < 3 || !centre) return [];
  const [cx, cy] = centre;
  const tower = plan.towers.includes(region.id);
  const marks = oldPlaces(plan.players).get(plan.regions.indexOf(region.id));
  // The royal trees grow around the towers and beside the castle's lake.
  const middle =
    tower ||
    roads.some((e) => e.includes(region.id) && e.some((r) => r === plan.castle || plan.towers.includes(r)));
  const paths = roads
    .filter((e) => e.includes(region.id))
    .map(([a, b]) => mapRoad(geo, indexOf.get(a) ?? i, indexOf.get(b) ?? i, `${a}|${b}`));
  const rng = createRng(`${region.id}:garden`);
  const inside = (x: number, y: number) => geo.regionAt(x, y) === i;

  const spots: { x: number; y: number; edge: number; road: number; luck: number }[] = [];
  const xs = cell.map((p) => p[0]);
  const ys = cell.map((p) => p[1]);
  const [x1, y1] = [Math.max(...xs), Math.max(...ys)];
  for (let y = Math.min(...ys); y < y1; y += STEP)
    for (let x = Math.min(...xs); x < x1; x += STEP) {
      const luck = rng.next();
      if (!inside(x, y)) continue;
      let road = Infinity;
      for (const line of paths)
        for (const [u, v] of line) road = Math.min(road, Math.hypot(u - x, (v - y) * 1.35));
      if (road < 24) continue;
      spots.push({ x, y, edge: innerRadius(cell, [x, y]), road, luck });
    }

  const out: GardenPiece[] = [];
  const fits = (x: number, y: number, w: number, h: number, edge: number, road: number) => {
    if (edge < w * 0.3 || road < w * 0.42 + 6) return false;
    // The building and its name.
    const house = region.isCapital ? HOUSE.capital : HOUSE.other;
    if (Math.hypot(x - cx, (y - h * 0.35 - cy) * 1.1) < w * 0.42 + house) return false;
    if (y > cy && y - h * 0.9 < cy + 34 && Math.abs(x - cx) < w / 2 + 34) return false;
    if (tower && y <= cy + 10 && y > cy - HOUSE.tower && Math.abs(x - cx) < w / 2 + 40) return false;
    // Sites with their stars, and buildings.
    if (keep.some(([u, v]) => Math.abs(u - x) < w * 0.46 + 16 && v > y - h - 14 && v < y + 26)) return false;
    if (
      water.some(
        (p) => Math.abs(p.x - x) < w * 0.46 + p.half && p.y > y - h * 0.9 - p.half && p.y < y + p.half + 6,
      )
    )
      return false;
    // The castle's lake keeps an open shore.
    const lake = geo.garden?.lake;
    if (
      lake &&
      [-0.5, 0, 0.5].some((k) =>
        [0, 0.8].some(
          (up) =>
            Math.hypot(
              (x + w * k - lake.centre[0]) / (lake.rx + 46),
              (y - h * up - lake.centre[1]) / (lake.ry + 37),
            ) < 1,
        ),
      )
    )
      return false;
    // Its foot is on this land, and nothing of it hangs over water.
    if (![-0.42, 0.42].every((k) => inside(x + w * k, y))) return false;
    for (const k of [-0.5, 0, 0.5])
      for (const up of [0, 0.5, 0.92]) if (geo.regionAt(x + w * k, y - h * up) === null) return false;
    return out.every(
      (o) =>
        Math.abs(o.x - x) >= (w + o.w) * (middle ? 0.52 : 0.46) ||
        Math.abs(o.y - y) >= Math.max(h, tall(o.kind, o.w)) * (middle ? 0.85 : 0.6),
    );
  };
  for (const kind of marks ?? wanted(region.terrain, middle, region.isCapital))
    for (const grow of [1, 0.8, 0.62]) {
      const w = WIDTH[kind] * grow;
      const h = tall(kind, w);
      let best: GardenPiece | null = null;
      let most = -Infinity;
      for (const s of spots) {
        const score = s.luck * 16 - s.edge * 0.25 + Math.min(s.road, 90) * 0.15;
        if (score <= most || !fits(s.x, s.y, w, h, s.edge, s.road)) continue;
        most = score;
        best = { kind, x: s.x, y: s.y, w };
      }
      if (!best) continue;
      out.push(best);
      break;
    }
  return out;
}

/** Rocks along a border no road crosses. */
export function planGardenWall(geo: SeasonGeometry, a: number, b: number): GardenPiece[] {
  const line = sharedBorder(geo, a, b);
  const out: GardenPiece[] = [];
  let run = 30;
  for (let k = 1; k < line.length - 1; k++) {
    const [p, q] = [line[k - 1] as Pt, line[k] as Pt];
    run += Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (run <= 40) continue;
    run = 0;
    const kind = out.length % 3 === 2 ? 'boulders' : 'peak';
    out.push({ kind, x: q[0], y: q[1] + 10, w: WIDTH[kind] * 0.72 });
  }
  return out;
}
