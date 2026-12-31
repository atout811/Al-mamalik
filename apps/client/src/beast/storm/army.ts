/** The army of the path: a hundred men, one squad of each kind the player likes. The last one is remembered here. */
import { DEN, type Muster } from '../den/den.ts';
import { SQUADS } from '../turns/duel.ts';
import { STORM } from './storm.ts';

const KEY = 'storm-army';
export const FIRST: Muster = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
];

/** A hundred men in squads that are large enough, no kind twice. */
export function fair(army: unknown): army is Muster {
  if (!Array.isArray(army) || !army.length) return false;
  const kinds = new Set<unknown>();
  let sum = 0;
  for (const t of army as { squad?: unknown; men?: unknown }[]) {
    if (!SQUADS.some((s) => s === t?.squad) || kinds.has(t.squad)) return false;
    if (typeof t.men !== 'number' || !Number.isInteger(t.men) || t.men < DEN.squads.least) return false;
    kinds.add(t.squad);
    sum += t.men;
  }
  return sum === STORM.army;
}
export function lastArmy(): Muster {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return fair(kept) ? kept : FIRST;
  } catch {
    return FIRST;
  }
}
export function keepArmy(army: Muster): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(army));
  } catch {
    // Nothing is lost but the memory of it.
  }
}
