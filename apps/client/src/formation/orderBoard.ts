/** The orders as the trial board shows them: short words with an icon, and an arrow on the ground. */
import type { RanksCue, RanksFormationSquad, RanksTarget } from '@mamalik/shared';
import type { OrderIcon } from '../ui/orderIcons.ts';

export type OrderAct = 'auto' | 'hold' | 'attack' | 'left' | 'right' | 'pincer' | 'protect';

export const WHEN: readonly { readonly cue?: RanksCue; readonly label: string; readonly icon: OrderIcon }[] =
  [
    { label: 'من الأول', icon: 'start' },
    { cue: 'contact', label: 'لما نشتبك', icon: 'contact' },
    { cue: 'late', label: 'بعده بشوية', icon: 'late' },
    { cue: 'near', label: 'لما يقرّبوا', icon: 'near' },
    { cue: 'shaken', label: 'لما نتزنق', icon: 'shaken' },
    { cue: 'broken', label: 'لما ينهاروا', icon: 'broken' },
    { cue: 'horse', label: 'لما فرسانهم تهجم', icon: 'horse' },
  ];

export const ACTS: readonly { readonly id: OrderAct; readonly label: string; readonly icon: OrderIcon }[] = [
  { id: 'auto', label: 'حسب دوره', icon: 'auto' },
  { id: 'hold', label: 'يثبت', icon: 'hold' },
  { id: 'attack', label: 'يهاجم', icon: 'attack' },
  { id: 'left', label: 'يلف شمال', icon: 'left' },
  { id: 'right', label: 'يلف يمين', icon: 'right' },
  { id: 'pincer', label: 'كماشة', icon: 'pincer' },
  { id: 'protect', label: 'يحمي', icon: 'protect' },
];

export const WHOM: readonly {
  readonly target?: RanksTarget;
  readonly label: string;
  readonly icon: OrderIcon;
}[] = [
  { label: 'أي حد', icon: 'auto' },
  { target: 'back', label: 'صفهم الخلفي', icon: 'back' },
  { target: 'horse', label: 'فرسانهم', icon: 'horse' },
  { target: 'front', label: 'صفهم الأمامي', icon: 'front' },
];

/** Names and icons of the ready plans here. "الكمين" is taken by the side ambush. */
export const PLAN_LOOK: Readonly<Record<string, { readonly label?: string; readonly icon: OrderIcon }>> = {
  free: { icon: 'auto' },
  anvil: { icon: 'anvil' },
  pincer: { icon: 'pincer' },
  waves: { icon: 'waves' },
  ambush: { label: 'الاستدراج', icon: 'lure' },
};

export function actOf(s: Pick<RanksFormationSquad, 'order' | 'pincer'>): OrderAct {
  if (s.pincer) return 'pincer';
  if (typeof s.order === 'object') return 'protect';
  return s.order ?? 'auto';
}

type Point = readonly [number, number];
/** A cubic curve on the 400×540 field: from, two pulls, to. */
export type OrderPath = readonly [Point, Point, Point, Point];

/** How deep into the enemy's half the arrow points. It shows what was asked, never a promised way. */
const TIP: Readonly<Record<RanksTarget | 'any', number>> = { front: 180, any: 156, horse: 156, back: 136 };

/**
 * The arrows of one squad. A squad that holds, protects or follows its role with no target has none.
 * `lane` is the field's edges on this ground, `inset` how far from them a flanking squad goes round.
 */
export function orderPaths(
  s: Pick<RanksFormationSquad, 'x' | 'y' | 'order' | 'pincer' | 'target'>,
  lane: { readonly xMin: number; readonly xMax: number },
  inset: number,
): readonly OrderPath[] {
  const act = actOf(s);
  const tip = TIP[s.target ?? 'any'];
  const from: Point = [s.x, s.y];
  const round = (side: 'left' | 'right'): OrderPath => {
    const edge = side === 'left' ? lane.xMin + inset : lane.xMax - inset;
    const end = (lane.xMin + lane.xMax) / 2 + (side === 'left' ? -52 : 52);
    return [from, [edge, s.y - 30], [edge, tip + 40], [end, tip]];
  };
  if (act === 'left' || act === 'right') return [round(act)];
  if (act === 'pincer') return [round('left'), round('right')];
  if (act === 'attack' || (act === 'auto' && s.target)) {
    const x = s.x + ((lane.xMin + lane.xMax) / 2 - s.x) * 0.25;
    return [[from, [s.x, s.y - 60], [x, tip + 60], [x, tip]]];
  }
  return [];
}

export function pathPoint(p: OrderPath, t: number): Point {
  const u = 1 - t;
  const at = (i: 0 | 1) =>
    u ** 3 * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t ** 3 * p[3][i];
  return [at(0), at(1)];
}
