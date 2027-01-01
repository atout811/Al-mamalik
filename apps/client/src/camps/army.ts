/** The army of the camps: a hundred men of any kinds. The last one is remembered on this phone. */
import { CampArmySchema } from '@mamalik/shared';
import type { Muster } from '../beast/den/den.ts';

const KEY = 'camp-army';
export const FIRST: Muster = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
];
export function lastArmy(): Muster {
  try {
    const kept = CampArmySchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return kept.success ? kept.data : FIRST;
  } catch {
    return FIRST;
  }
}
export function keepArmy(army: Muster): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(army.map(({ squad, men }) => ({ squad, men }))));
  } catch {
    // Nothing is lost but the memory of it.
  }
}
