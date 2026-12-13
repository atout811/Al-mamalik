import type { Squad } from './model.ts';
const roster = [
  ['levy', 20, 90, 530],
  ['spearman', 15, 300, 530],
  ['swordsman', 15, 510, 530],
  ['archer', 15, 210, 630],
  ['healer', 10, 390, 630],
  ['cavalry', 10, 85, 704],
  ['catapult', 5, 300, 735],
] as const;
export const enemyFlanks = ['left', 'rear', 'center', 'right'] as const;
export type Flank = (typeof enemyFlanks)[number];

export function positionOpponent(plan: Squad[], flank: Flank) {
  const horse = plan.find((s) => s.side === 1 && s.unit === 'cavalry');
  if (!horse) return;
  const archer = plan.find((s) => s.side === 1 && s.unit === 'archer');
  if (archer) archer.y = flank === 'rear' ? 80 : 170;
  const position = { left: [85, 96], rear: [85, 96], center: [300, 160], right: [510, 160] } as const;
  [horse.x, horse.y] = position[flank];
}

export function formation(): Squad[] {
  return ([0, 1] as const).flatMap((side) =>
    roster.map(([unit, size, x, y], i) => ({ id: i + 7 * side, unit, size, x, y: side ? 800 - y : y, side })),
  );
}
export function legalDrop(plan: Squad[], s: Squad, x: number, y: number) {
  return (
    x >= 30 &&
    x <= 570 &&
    y >= 490 &&
    y <= 770 &&
    s.side === 0 &&
    plan.every((q) => q.id === s.id || Math.hypot(q.x - x, q.y - y) >= 68)
  );
}
