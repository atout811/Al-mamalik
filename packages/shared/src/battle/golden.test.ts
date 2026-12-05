/**
 * Golden files: fixed battles whose full logs are checked in. Any change to the rules, the config or the log
 * format shows up here as a diff; if it is intended, bump `simVersion` when the log shape changes and update
 * the files with `pnpm vitest run -u`.
 */
import { describe, expect, it } from 'vitest';
import { block, careless, standardArmy } from './scenarios.ts';
import { relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimArena, SimLog, SimSide } from './types.ts';

/** One line per round, so a diff shows which round changed. */
function format(log: SimLog): string {
  const { rounds, ...head } = log;
  return [JSON.stringify(head), ...rounds.map((r, i) => `${i + 1} ${JSON.stringify(r)}`)].join('\n') + '\n';
}

// Fort pieces are placed over the standard army; illegal squads (on walls) are repaired the same way production
// repairs legacy formations, so this case also pins that relocation path.
const fortPieces: NonNullable<SimSide['fortPieces']> = [
  { piece: 'wall', col: 0, row: 1 },
  { piece: 'wall', col: 0, row: 2 },
  { piece: 'wall', col: 0, row: 3 },
  { piece: 'tower', col: 1, row: 1 },
];
const fortified: SimSide = {
  squads: relocateIllegalSquads(standardArmy().squads, fortPieces),
  fortPieces,
};

const withReserves: SimSide = {
  squads: [
    { unit: 'swordsman', size: 12, col: 0, row: 1 },
    { unit: 'spearman', size: 12, col: 0, row: 2 },
    { unit: 'swordsman', size: 12, col: 0, row: 3 },
    { unit: 'archer', size: 12, col: 1, row: 2 },
    { unit: 'healer', size: 6, col: 2, row: 2 },
    { unit: 'levy', size: 20, col: null, row: null },
    { unit: 'swordsman', size: 12, col: null, row: null },
  ],
};

const cases: [string, SimSide, SimSide, SimArena, string][] = [
  ['mirror-plain', standardArmy(), standardArmy(), { terrain: 'plain' }, 'golden-1'],
  ['smart-vs-careless-forest', standardArmy(), careless(), { terrain: 'forest' }, 'golden-2'],
  [
    'assault-on-wall-mountain',
    standardArmy(1.5),
    fortified,
    { terrain: 'mountain', fortLevel: 2 },
    'golden-3',
  ],
  [
    'reserves-river-joint',
    { ...withReserves, jointAttack: true },
    standardArmy(),
    { terrain: 'river', fordKey: 'region-golden' },
    'golden-4',
  ],
  [
    'fence-hold',
    block('swordsman', 12),
    {
      ...block('spearman', 12),
      fortPieces: [0, 1, 2].map((row) => ({ piece: 'fence' as const, col: 0, row })),
    },
    { terrain: 'plain', fortLevel: 1 },
    'golden-5',
  ],
];

describe('golden battles', () => {
  for (const [name, attacker, defender, arena, seed] of cases) {
    it(name, async () => {
      const { log } = simulateBattle(attacker, defender, arena, seed);
      await expect(format(log)).toMatchFileSnapshot(`./__golden__/${name}.txt`);
    });
  }
});
