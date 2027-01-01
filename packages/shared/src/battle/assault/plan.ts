/* eslint-disable @typescript-eslint/no-non-null-assertion -- cells are looked up by their own number. */
/** What the owner prepares: a fixed number of pieces, each on a cell he picks, and one order to his men. Pure. */
import { cell, CELLS, colOf, GRID, rowOf } from './nav.ts';
import type { Kind } from './rules.ts';
import { ASSAULT_PIECES as PIECES } from '../../config/assault.ts';
import { POWER_IDS, type PowerId } from '../../config/powers.ts';

/**
 * How the owner told his men to answer: `run` to whoever comes, wherever he comes; `half`, each to his own side of the
 * land; `stay` by the flag until somebody is well inside.
 */
export type Answer = 'run' | 'half' | 'stay';
export type Guard = Kind;
export const GUARDS: readonly Guard[] = [
  'shieldbearer',
  'halberdier',
  'swordsman',
  'archer',
  'sapper',
  'cavalry',
  'hakim',
];
export interface Plan {
  readonly walls: readonly number[];
  /** Pieces that stand only where there is a fort: one for each of its levels, the first ones first. */
  readonly fort: readonly number[];
  readonly gate: number | null;
  readonly tower: number;
  readonly traps: readonly number[];
  readonly guards: Readonly<Record<Guard, number>>;
  readonly answer: Answer;
  /** The kingdom's power, which works by itself. The storm and the net have a place of their own, the others none. */
  readonly power?: { readonly id: PowerId; readonly at: number | null } | null | undefined;
}
/** These stand on a cell of the plan. */
export const hasPlace = (id: PowerId): boolean => id === 'storm' || id === 'net';
export const FLAG_CELL = cell(3, GRID.rows - 1);

/** The owner builds and posts his men here: behind the front rows, and nothing beside the flag. */
export const canStand = (c: number): boolean =>
  c >= 0 &&
  c < CELLS &&
  rowOf(c) >= GRID.front &&
  !(Math.abs(colOf(c) - colOf(FLAG_CELL)) <= 1 && rowOf(FLAG_CELL) - rowOf(c) <= 1);

export type Thing =
  { what: 'wall' | 'fort' | 'gate' | 'tower' | 'trap' | 'power' } | { what: 'guard'; kind: Guard } | null;
export function thingAt(p: Plan, c: number): Thing {
  if (p.walls.includes(c)) return { what: 'wall' };
  if (p.fort.includes(c)) return { what: 'fort' };
  if (p.gate === c) return { what: 'gate' };
  if (p.tower === c) return { what: 'tower' };
  if (p.traps.includes(c)) return { what: 'trap' };
  if (p.power?.at === c) return { what: 'power' };
  const kind = GUARDS.find((k) => p.guards[k] === c);
  return kind ? { what: 'guard', kind } : null;
}

export function fair(p: Plan): boolean {
  const all = [
    ...p.walls,
    ...p.fort,
    p.tower,
    ...(p.gate === null ? [] : [p.gate]),
    ...p.traps,
    ...GUARDS.map((k) => p.guards[k]),
    ...(p.power && p.power.at !== null ? [p.power.at] : []),
  ];
  return (
    (!p.power || (POWER_IDS.includes(p.power.id) && hasPlace(p.power.id) === (p.power.at !== null))) &&
    p.walls.length <= PIECES.walls &&
    p.fort.length <= PIECES.fort &&
    p.traps.length <= PIECES.traps &&
    all.every(canStand) &&
    new Set(all).size === all.length &&
    ['run', 'half', 'stay'].includes(p.answer)
  );
}

/** A plan drawn as text, the flag's row first. `#` wall, `G` gate, `T` tower, `x` trap, a letter for each guard. */
const LETTER: Record<string, Guard> = {
  s: 'shieldbearer',
  p: 'halberdier',
  h: 'swordsman',
  w: 'archer',
  f: 'sapper',
  b: 'cavalry',
  m: 'hakim',
};
export function draw(answer: Answer, rows: readonly string[]): Plan {
  const walls: number[] = [];
  const traps: number[] = [];
  const guards: Partial<Record<Guard, number>> = {};
  let gate: number | null = null;
  let tower = -1;
  rows.forEach((line, i) =>
    [...line].forEach((ch, col) => {
      const c = cell(col, GRID.rows - 1 - i);
      if (ch === '#') walls.push(c);
      else if (ch === 'x') traps.push(c);
      else if (ch === 'G') gate = c;
      else if (ch === 'T') tower = c;
      else if (LETTER[ch]) guards[LETTER[ch]] = c;
    }),
  );
  return { walls, fort: [], gate, tower, traps, guards: guards as Record<Guard, number>, answer };
}

/** The plan as it stands in one region: a fort's pieces are walls there, and are not there without it. */
export const built = (p: Plan, fortLevel: number): Plan => ({
  ...p,
  walls: [...p.walls, ...p.fort.slice(0, Math.max(0, fortLevel))],
  fort: [],
});

export type CampId = 'gate' | 'both' | 'flag';
/** Easiest first, as measured with attackers led by the computer. */
export const CAMP_IDS: readonly CampId[] = ['both', 'flag', 'gate'];
/** The same men and the same pieces three times. The owner may start his own plan from one of them. */
export const CAMPS: Record<CampId, Plan> = {
  // A wall across the land with a gate on one side and an opening on the other: men run to whoever comes.
  // prettier-ignore
  gate: draw('run', ['...F...', '.......', '.wfbhm.', '.T.....', '.s..p..', '#G###.#', '.x....x', '##..##.']),
  // Two roads with a wall between them, each with its own men.
  both: draw('half', [
    '...F...',
    '.m...b.',
    '..#f#..',
    '.w.#h..',
    '.s.#pT.',
    '#G.#..#',
    'x..#..x',
    '...#...',
  ]),
  // A court round the flag, open at two corners.
  flag: draw('stay', [
    '.#.F.#.',
    '.#...#.',
    'mwpshf.',
    '..###..',
    '.b...T.',
    '.x..x..',
    '##G.#..',
    '.......',
  ]),
};
/** Where a camp may hide its traps: another two each time it is played. */
export const HIDES: Record<CampId, readonly string[]> = {
  gate: ['.......', '.......', '.......', '..x....', '.....x.', '.......', '.x....x', '..x....'],
  both: ['.......', '.......', '.x.....', '..x....', '......x', '..x....', 'x.....x', '.......'],
  flag: ['.......', '.......', '.......', 'x.....x', '..x....', '.x..x..', '...x...', '.......'],
};
export function campPlan(id: CampId, roll: () => number): Plan {
  const spots = [...draw('run', HIDES[id]).traps].filter((c) => {
    const t = thingAt(CAMPS[id], c);
    return !t || t.what === 'trap';
  });
  const traps: number[] = [];
  while (traps.length < PIECES.traps && spots.length)
    traps.push(spots.splice(Math.floor(roll() * spots.length), 1)[0]!);
  return { ...CAMPS[id], traps };
}
