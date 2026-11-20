/**
 * Three starter layouts (design rule 3: nobody is punished for not designing). They only use the
 * border ring and the free rows next to it, which no building slot covers. Costs still apply.
 */
import type { FortKind } from '../config/fortify.ts';
import { GRID } from '../kingdom/capitalGrid.ts';
import type { FortPiece } from './fortify.ts';

export interface StarterLayout {
  readonly id: 'ring' | 'keep' | 'moat';
  readonly nameAr: string;
  readonly descriptionAr: string;
  readonly pieces: readonly FortPiece[];
}

const LAST = GRID - 1;
const GATE_COLS = [9, 10];
type Cell = readonly [number, number];

function ring(kind: FortKind): FortPiece[] {
  const out: FortPiece[] = [];
  for (let i = 0; i <= LAST; i++) {
    out.push({ kind, col: i, row: 0 }, { kind, col: i, row: LAST });
    if (i > 0 && i < LAST) out.push({ kind, col: 0, row: i }, { kind, col: LAST, row: i });
  }
  return out;
}

/** Puts `kind` on the given cells, replacing whatever the ring had there. */
function swap(pieces: readonly FortPiece[], kind: FortKind, cells: readonly Cell[]): FortPiece[] {
  const at = new Set(cells.map(([c, r]) => `${c},${r}`));
  return [
    ...pieces.filter((p) => !at.has(`${p.col},${p.row}`)),
    ...cells.map(([col, row]) => ({ kind, col, row })),
  ];
}

const corners: readonly Cell[] = [
  [0, 0],
  [LAST, 0],
  [0, LAST],
  [LAST, LAST],
];
const southGate: readonly Cell[] = GATE_COLS.map((c) => [c, LAST] as const);

const ringPieces = swap(swap(ring('wall_wood'), 'gate', southGate), 'tower', corners);

const keepPieces: FortPiece[] = [
  ...swap(swap(ring('wall_stone'), 'gate', southGate), 'tower', [...corners, [7, LAST], [12, LAST]]),
  { kind: 'oil', col: 9, row: LAST - 1 },
  { kind: 'spikes', col: 10, row: LAST - 1 },
  { kind: 'spikes', col: 8, row: LAST - 1 },
  { kind: 'spikes', col: 11, row: LAST - 1 },
];

const moatPieces: FortPiece[] = [];
for (let i = 0; i < GRID; i++) {
  if (!GATE_COLS.includes(i)) moatPieces.push({ kind: 'moat', col: i, row: LAST });
  if (i > 0 && i < LAST)
    moatPieces.push({ kind: 'moat', col: 0, row: i }, { kind: 'moat', col: LAST, row: i });
}
for (let col = 1; col < LAST; col++) {
  moatPieces.push({ kind: GATE_COLS.includes(col) ? 'gate' : 'wall_wood', col, row: LAST - 1 });
}
moatPieces.push(
  { kind: 'tower', col: 3, row: LAST - 1 - 1 },
  { kind: 'tower', col: LAST - 3, row: LAST - 2 },
  { kind: 'spikes', col: 9, row: LAST - 2 },
  { kind: 'spikes', col: 10, row: LAST - 2 },
);

export const STARTER_LAYOUTS: readonly StarterLayout[] = [
  {
    id: 'ring',
    nameAr: 'الحلقة الخشبية',
    descriptionAr: 'سور خشب حوالين العاصمة، بوابة جنوبية وأربع أبراج. رخيصة وسريعة.',
    pieces: ringPieces,
  },
  {
    id: 'keep',
    nameAr: 'القلعة الحجرية',
    descriptionAr: 'سور حجر، أبراج على الأركان والبوابة، زيت وخوازيق قدام البوابة.',
    pieces: keepPieces,
  },
  {
    id: 'moat',
    nameAr: 'الخندق والسور',
    descriptionAr: 'خندق حوالين الأطراف وسور جنوبي ببوابة وخوازيق وراها. الجناحين مفتوحين.',
    pieces: moatPieces,
  },
];
