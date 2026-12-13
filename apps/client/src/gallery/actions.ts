import { guardMoves, type GuardMove } from './guardMotion.ts';
import { moves as cavalryMoves } from './horseMotion.ts';
import { drawSoldier, type SoldierAction } from './soldiers.ts';
import { drawCart, type CartAction } from './cart.ts';
import { drawGuard } from './guard.ts';
import type { Role } from './atlas.ts';

export type Action = SoldierAction;
type Clip = readonly [Action, string, number, number, number];

export function clipsFor(role: Role): readonly Clip[] {
  if (role === 'cavalry') return cavalryMoves;
  if (role === 'swordsman') return guardMoves;
  if (role === 'catapult')
    return [
      ['idle', 'ثبات', 1.6, 0, 1],
      ['walk', 'تحرّك', 1.6, 44, 1],
      ['run', 'نقل سريع', 0.92, 44, 2],
      ['ready', 'استعداد', 1.25, 0, 1],
      ['strike', 'إطلاق', 1.25, 0, 2],
      ['block', 'ثبات دفاعي', 1, 0, 2],
      ['hit', 'تلقّي ضربة', 0.95, 0, 2],
      ['fall', 'انهيار', 1.6, 0, 1],
    ];
  return [
    ['idle', 'وقوف', 1.7, 0, 1],
    ['walk', 'مشي', 0.86, 20, 2],
    ['run', 'جري', 0.62, 38, 3],
    role === 'healer'
      ? ['cast', 'تجهيز', 1.15, 0, 2]
      : role === 'archer'
        ? ['ready', 'استعداد', 1.15, 0, 2]
        : ['charge', 'اندفاع', 0.52, 42, 4],
    role === 'healer'
      ? ['heal', 'علاج', 1.25, 0, 2]
      : role === 'archer'
        ? ['shoot', 'رمي', 1.12, 0, 2]
        : ['strike', 'هجوم', 1.05, 0, 2],
    ['block', 'دفاع', 1, 0, 2],
    ['hit', 'تلقّي ضربة', 0.95, 0, 2],
    ['fall', 'سقوط', 1.6, 0, 1],
  ];
}
export function actionFor(role: Role, action: Action): Action {
  if (action === 'strike' && role === 'archer') return 'shoot';
  if (action === 'strike' && role === 'healer') return 'heal';
  if (action === 'charge' && role === 'catapult') return 'run';
  if (action === 'block' && role === 'cavalry') return 'idle';
  return action;
}
export function drawAction(
  c: CanvasRenderingContext2D,
  role: Role,
  color: string,
  action: Action,
  phase: number,
) {
  const move = actionFor(role, action);
  if (role === 'catapult') drawCart(c, color, phase, move as CartAction);
  else if (role === 'swordsman') drawGuard(c, color, phase, move as GuardMove);
  else if (role === 'cavalry') drawSoldier(c, true, color, phase, 'swordsman', false, move);
  else drawSoldier(c, false, color, phase, role, false, move);
}
