/**
 * The "islands and bridges" map (prototype, owner asked for it 2026-12-22, off in real rooms): 10 and more players
 * share two to four islands of 4–6 kingdoms round one castle island. Numbers for `map/mapgenIslands.ts`; lengths are
 * in island radii. Both tables were found by a numeric search: the most room in the tightest region of an island, then
 * the smallest phone-shaped map with clear water between islands and short bridges.
 */
interface IsleLayout {
  /** Angle between neighbouring kingdoms; the rest of the circle is the bay that faces the castle. */
  readonly wedge: number;
  readonly pad: number;
  readonly capital: number;
  readonly gate: number;
  readonly border: number;
  /** The two end borders, on the points beside the bay: a bridge to the next island starts there. */
  readonly jaw: number;
  readonly jawTurn: number;
  readonly heart: number;
  readonly tower: number;
  /** Coast radius between two headlands, on the points, and in the bay (a headland reaches 1). */
  readonly bay: number;
  readonly point: number;
  readonly mouth: number;
  /** Size of the island, so a region is as large on a 6-player island as on a 4-player one. */
  readonly scale: number;
}

export interface IslandsRow {
  readonly players: number;
  readonly w: number;
  readonly h: number;
  readonly castle: { readonly x: number; readonly y: number; readonly r: number };
  /**
   * `turn` = where the island's back points (away from the castle). `arm` = heading and reach of the castle island's
   * cape towards this island.
   */
  readonly isles: readonly {
    readonly players: number;
    readonly x: number;
    readonly y: number;
    readonly turn: number;
    readonly arm: readonly [number, number];
  }[];
  /** The islet between each island and the next one, in clear water near both ends. */
  readonly islets: readonly (readonly [number, number])[];
}

export const ISLANDS_MAP = {
  /** Below this the kingdoms map stays one island. */
  minPlayers: 10,
  /** Sea left round the land, in island radii. */
  margin: 0.35,
  /** Half width of a castle cape, in radians. */
  armWidth: 0.3,
  /** Radius of an islet: one region, with room for its tower. */
  isletRadius: 0.13,
  layout: {
    4: {
      wedge: 0.943,
      pad: 0.143,
      capital: 0.767,
      gate: 0.532,
      border: 0.589,
      jaw: 0.687,
      jawTurn: 0.001,
      heart: 0.274,
      tower: 0.03,
      bay: 0.86,
      point: 0.914,
      mouth: 0.262,
      scale: 0.98,
    },
    5: {
      wedge: 0.899,
      pad: 0.17,
      capital: 0.77,
      gate: 0.543,
      border: 0.602,
      jaw: 0.711,
      jawTurn: 0.032,
      heart: 0.292,
      tower: 0.004,
      bay: 0.86,
      point: 0.921,
      mouth: 0.248,
      scale: 1,
    },
    6: {
      wedge: 0.797,
      pad: 0.199,
      capital: 0.775,
      gate: 0.555,
      border: 0.622,
      jaw: 0.73,
      jawTurn: 0.066,
      heart: 0.312,
      tower: 0.014,
      bay: 0.853,
      point: 0.916,
      mouth: 0.259,
      scale: 1.035,
    },
  } as Readonly<Record<number, IsleLayout>>,
  rows: [
    {
      players: 10,
      w: 2.231,
      h: 3.512,
      castle: { x: -0.01, y: -0.004, r: 0.3 },
      isles: [
        { players: 5, x: 0.187, y: 0.778, turn: 1.331, arm: [1.321, 0.3] },
        { players: 5, x: -0.188, y: -0.777, turn: -1.805, arm: [-1.793, 0.3] },
      ],
      islets: [
        [-0.856, 0.204],
        [0.864, -0.196],
      ],
    },
    {
      players: 11,
      w: 1.994,
      h: 3.605,
      castle: { x: -0.006, y: -0.055, r: 0.3 },
      isles: [
        { players: 6, x: 0.014, y: 0.827, turn: 1.548, arm: [1.312, 0.3] },
        { players: 5, x: -0.022, y: -0.803, turn: -1.593, arm: [-1.593, 0.3] },
      ],
      islets: [
        [-0.878, 0.017],
        [0.862, -0.023],
      ],
    },
    {
      players: 12,
      w: 1.955,
      h: 3.694,
      castle: { x: -0.001, y: -0.002, r: 0.3 },
      isles: [
        { players: 6, x: 0.001, y: 0.879, turn: 1.569, arm: [1.806, 0.3] },
        { players: 6, x: -0.001, y: -0.879, turn: -1.572, arm: [-1.81, 0.3] },
      ],
      islets: [
        [-0.837, -0.008],
        [0.843, -0.008],
      ],
    },
    {
      players: 13,
      w: 3.327,
      h: 3.72,
      castle: { x: -0.17, y: -0.153, r: 0.36 },
      isles: [
        { players: 5, x: -0.631, y: 0.921, turn: 1.971, arm: [1.832, 0.646] },
        { players: 4, x: -0.745, y: -0.897, turn: -2.257, arm: [-2.226, 0.411] },
        { players: 4, x: 0.736, y: -0.287, turn: -0.096, arm: [-0.148, 0.387] },
      ],
      islets: [
        [-0.803, -0.1],
        [0.097, -0.82],
        [0.577, 0.86],
      ],
    },
    {
      players: 14,
      w: 3.411,
      h: 3.927,
      castle: { x: 0.051, y: 0.124, r: 0.36 },
      isles: [
        { players: 5, x: 0.655, y: -1.022, turn: -1.066, arm: [-0.962, 0.77] },
        { players: 5, x: 0.706, y: 0.992, turn: 0.941, arm: [1.079, 0.564] },
        { players: 4, x: -0.804, y: 0.085, turn: 3.139, arm: [-3.096, 0.36] },
      ],
      islets: [
        [1.395, -0.043],
        [-0.485, 1.197],
        [-0.205, -0.503],
      ],
    },
    {
      players: 15,
      w: 3.767,
      h: 3.884,
      castle: { x: 0.33, y: -0.007, r: 0.36 },
      isles: [
        { players: 5, x: 0.801, y: 1.01, turn: 1.097, arm: [0.995, 0.593] },
        { players: 5, x: -0.885, y: -0.061, turn: -3.09, arm: [-2.96, 0.693] },
        { players: 5, x: 0.888, y: -0.985, turn: -1.004, arm: [-0.913, 0.596] },
      ],
      islets: [
        [-0.424, 1.077],
        [-0.324, -1.143],
        [1.556, 0.037],
      ],
    },
    {
      players: 16,
      w: 3.756,
      h: 3.844,
      castle: { x: 0.032, y: 0.075, r: 0.5 },
      isles: [
        { players: 4, x: 0.94, y: -0.974, turn: -0.811, arm: [-0.857, 0.859] },
        { players: 4, x: 0.922, y: 0.897, turn: 0.751, arm: [0.746, 0.682] },
        { players: 4, x: -0.918, y: 0.985, turn: 2.385, arm: [2.378, 0.786] },
        { players: 4, x: -0.935, y: -0.893, turn: -2.355, arm: [-2.355, 0.839] },
      ],
      islets: [
        [1.001, -0.064],
        [-0.039, 1.036],
        [-0.999, 0.016],
        [0.021, -1.004],
      ],
    },
    {
      players: 17,
      w: 3.702,
      h: 4.015,
      castle: { x: -0.208, y: -0.062, r: 0.36 },
      isles: [
        { players: 6, x: 0.883, y: -0.06, turn: 0, arm: [-0.17, 0.476] },
        { players: 6, x: -0.842, y: 0.994, turn: 2.194, arm: [2.227, 0.603] },
        { players: 5, x: -0.855, y: -1.05, turn: -2.139, arm: [-2.01, 0.658] },
      ],
      islets: [
        [0.449, 1.152],
        [-1.591, -0.048],
        [0.369, -1.248],
      ],
    },
    {
      players: 18,
      w: 3.711,
      h: 4.11,
      castle: { x: -0.185, y: -0.027, r: 0.36 },
      isles: [
        { players: 6, x: 0.887, y: -0.034, turn: 0, arm: [0.166, 0.458] },
        { players: 6, x: -0.839, y: 1.036, turn: 2.155, arm: [2.254, 0.627] },
        { players: 6, x: -0.854, y: -1.049, turn: -2.23, arm: [-2.267, 0.593] },
      ],
      islets: [
        [0.444, 1.185],
        [-1.596, -0.015],
        [0.424, -1.235],
      ],
    },
    {
      players: 19,
      w: 3.98,
      h: 4.089,
      castle: { x: -0.004, y: -0.073, r: 0.42 },
      isles: [
        { players: 5, x: 1.005, y: -1.046, turn: -0.698, arm: [-0.635, 0.863] },
        { players: 5, x: 1.008, y: 0.986, turn: 0.683, arm: [0.736, 0.917] },
        { players: 5, x: -0.991, y: 1.073, turn: 2.2, arm: [2.168, 0.971] },
        { players: 4, x: -0.944, y: -0.883, turn: -2.385, arm: [-2.455, 0.706] },
      ],
      islets: [
        [0.7, -0.045],
        [0.1, 0.78],
        [-0.91, 0.035],
        [-0.055, -0.94],
      ],
    },
    {
      players: 20,
      w: 4.024,
      h: 4.019,
      castle: { x: 0.135, y: -0.052, r: 0.42 },
      isles: [
        { players: 5, x: -1.051, y: 1.012, turn: 2.556, arm: [2.501, 1.043] },
        { players: 5, x: -0.987, y: -1.014, turn: -2.367, arm: [-2.611, 0.966] },
        { players: 5, x: 1.013, y: -0.989, turn: -0.891, arm: [-0.971, 0.747] },
        { players: 5, x: 0.949, y: 1.011, turn: 0.829, arm: [1.133, 0.834] },
      ],
      islets: [
        [-0.695, -0.045],
        [-0.065, -0.72],
        [1.745, 0.035],
        [-0.19, 0.87],
      ],
    },
  ] as readonly IslandsRow[],
} as const;

export function isleLayout(players: number): IsleLayout {
  const l = ISLANDS_MAP.layout[players];
  if (!l) throw new RangeError(`isleLayout: no island for ${players} players`);
  return l;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const angleGap = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

/** Coast radius of an island (in its own radii) at `angle` from its back. */
export function isleCoast(players: number, angle: number): number {
  const l = isleLayout(players);
  const half = (players / 2) * l.wedge;
  const t = angleGap(angle);
  const mid = (1 + l.bay) / 2;
  const wave = mid + (1 - mid) * Math.cos(2 * Math.PI * (t / l.wedge + (players % 2 ? 0 : 0.5)));
  const land = wave + (Math.max(l.bay, l.point) - wave) * smooth(half - 0.25 * l.wedge, half, t);
  return land + (l.mouth - land) * smooth(half + l.pad - 0.12, half + l.pad + 0.3, t);
}

/** Coast radius of the castle island at `angle`: round, with a cape towards every island. */
export function castleCoast(r: number, arms: readonly (readonly [number, number])[], angle: number): number {
  return arms.reduce(
    (best, [at, reach]) =>
      Math.max(best, r + (reach - r) * Math.exp(-((angleGap(angle - at) / ISLANDS_MAP.armWidth) ** 2))),
    r,
  );
}
