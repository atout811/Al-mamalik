/** The counter lines players read (train card, formation board), from the shared table. */
import { RANKS_COUNTERS, V6_UNIT_NAMES, type V6Unit } from '@mamalik/shared';

export function counterNames(unit: V6Unit): { beats: string; losesTo: string } {
  const names = (list: readonly V6Unit[]) => list.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');
  const c = RANKS_COUNTERS[unit];
  return { beats: names(c.beats), losesTo: names(c.losesTo) };
}

export function countersLine(unit: V6Unit): string {
  const { beats, losesTo } = counterNames(unit);
  const win = beats ? `بيغلب ${beats}` : 'دعم: بيعالج';
  return `${V6_UNIT_NAMES[unit].nameAr}: ${win} · بيخسر قدام ${losesTo}`;
}
