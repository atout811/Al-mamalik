/** Fixed layouts × armies for tests and balance checks (not used by the game). */
import { DEFENCE_RULES, type DefenceRuleId } from '../config/garrison.ts';
import { STARTER_LAYOUTS } from '../fortify/layouts.ts';
import type { UnitCounts } from '../army/march.ts';
import type { DefenceGarrison } from '../garrison/garrison.ts';
import type { SimPiece } from './types.ts';

export const layoutOf = (id: 'ring' | 'keep' | 'moat'): SimPiece[] => [
  ...(STARTER_LAYOUTS.find((l) => l.id === id) as { pieces: readonly SimPiece[] }).pieces,
];

export const garrisonOf = (
  wall: UnitCounts,
  gate: UnitCounts,
  reserve: UnitCounts,
  rule: DefenceRuleId = 'reserve_to_breach',
): DefenceGarrison => ({ wall, gate, reserve, rule, params: DEFENCE_RULES[rule].params });

/** Stone ring, gate in the south, towers at the corners and spread along every side, traps before the gate. */
export function fortressLayout(): SimPiece[] {
  const towerCells = new Set([
    '0,0',
    '19,0',
    '0,19',
    '19,19',
    '6,0',
    '13,0',
    '6,19',
    '13,19',
    '0,6',
    '0,13',
    '19,6',
    '19,13',
  ]);
  const out = layoutOf('keep').map((p) => (p.kind === 'tower' ? { ...p, kind: 'wall_stone' as const } : p));
  return out
    .map((p) => (towerCells.has(`${p.col},${p.row}`) ? { ...p, kind: 'tower' as const } : p))
    .concat(
      [...towerCells]
        .filter((k) => !out.some((p) => `${p.col},${p.row}` === k))
        .map((k) => ({ kind: 'tower' as const, col: Number(k.split(',')[0]), row: Number(k.split(',')[1]) })),
    );
}
