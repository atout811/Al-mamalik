import { BATTLE_SIM_V6X, type V6xFormat, type V6xType } from '../../config/battleSimV6x.ts';
import { v6xSlotWorld } from './geometry.ts';
import type { V6xSideId, V6xSideInput } from './types.ts';

/** Slot rows: front row first. solo12 = 3 rows x 4, squad8 = 2 rows x 4. */
type Row = readonly V6xType[];
type Comp = readonly Row[];

export interface V6xScenario {
  readonly id: string;
  readonly titleAr: string;
  readonly hintAr: string;
  readonly solo12: { readonly defender: Comp; readonly attacker: Comp };
  readonly squad8: { readonly defender: Comp; readonly attacker: Comp };
}

const S = 'shieldbearer';
const A = 'swordsman';
const P = 'halberdier';
const C = 'cavalry';
const R = 'archer';
const N = 'sapper';
const H = 'hakim';

export const V6X_SCENARIOS: readonly V6xScenario[] = [
  {
    id: 'balanced',
    titleAr: 'توازن ضد توازن',
    hintAr: 'نفس التشكيلة المتوازنة على الجانبين',
    solo12: {
      defender: [
        [S, A, P, S],
        [C, A, P, C],
        [R, N, H, R],
      ],
      attacker: [
        [S, A, P, S],
        [C, A, P, C],
        [R, N, H, R],
      ],
    },
    squad8: {
      defender: [
        [S, A, P, S],
        [C, R, N, H],
      ],
      attacker: [
        [S, A, P, S],
        [C, R, N, H],
      ],
    },
  },
  {
    id: 'wall_vs_dive',
    titleAr: 'حائط ورماة ضد فرسان ونفّاطين',
    hintAr: 'الدفاع دروع وسهام، والهجوم اندفاع ونار',
    solo12: {
      defender: [
        [S, S, S, A],
        [R, A, R, R],
        [R, H, H, A],
      ],
      attacker: [
        [C, A, A, C],
        [C, S, C, N],
        [N, P, N, C],
      ],
    },
    squad8: {
      defender: [
        [S, S, S, A],
        [R, R, R, H],
      ],
      attacker: [
        [C, A, A, C],
        [C, N, N, C],
      ],
    },
  },
  {
    id: 'axe_vs_spear',
    titleAr: 'فؤوس ضد رماح ورماة وحكيم',
    hintAr: 'اندفاع قريب مقابل صف رماح خلفه رماة وعلاج',
    solo12: {
      defender: [
        [S, A, A, S],
        [A, A, A, A],
        [R, H, N, R],
      ],
      attacker: [
        [P, P, S, P],
        [P, R, R, P],
        [P, H, R, H],
      ],
    },
    squad8: {
      defender: [
        [S, A, A, S],
        [A, A, R, H],
      ],
      attacker: [
        [P, P, S, P],
        [R, R, H, P],
      ],
    },
  },
  {
    id: 'backline_vs_dive',
    titleAr: 'خلفية قوية ضد غوّاصين',
    hintAr: 'رماة ونفّاطين وحكماء وراء الدروع ضد فرسان يضربون الظهر',
    solo12: {
      defender: [
        [S, S, P, S],
        [R, N, N, R],
        [N, H, H, R],
      ],
      attacker: [
        [C, C, C, C],
        [C, C, C, C],
        [C, C, A, A],
      ],
    },
    squad8: {
      defender: [
        [S, S, P, R],
        [N, H, N, R],
      ],
      attacker: [
        [C, C, C, C],
        [A, C, A, C],
      ],
    },
  },
];

/** Slot world positions: rows from the front, columns across the diagonal (see `geometry.ts`). */
export function v6xSlotPositions(format: V6xFormat, side: V6xSideId): readonly { x: number; y: number }[][] {
  const rows = BATTLE_SIM_V6X.deploy.rowDepths[format].length;
  return Array.from({ length: rows }, (_, r) =>
    BATTLE_SIM_V6X.deploy.columns.map((_c, c) => v6xSlotWorld(format, side, r, c)),
  );
}

export function buildV6xSide(format: V6xFormat, side: V6xSideId, comp: Comp): V6xSideInput {
  const pos = v6xSlotPositions(format, side);
  const units: { type: V6xType; x: number; y: number }[] = [];
  comp.forEach((row, ri) => {
    row.forEach((type, ci) => {
      const p = pos[ri]?.[ci];
      if (p) units.push({ type, x: p.x, y: p.y });
    });
  });
  return { units };
}

export function buildV6xScenario(
  scenario: V6xScenario,
  format: V6xFormat,
): { attacker: V6xSideInput; defender: V6xSideInput } {
  const c = scenario[format];
  return { attacker: buildV6xSide(format, 'attacker', c.attacker), defender: buildV6xSide(format, 'defender', c.defender) };
}
