/** The counter lines players read (train card, formation board, guide book), from the shared tables. */
import { ASSAULT_COUNTERS, RANKS_COUNTERS, V6_UNIT_NAMES, type V6Unit } from '@mamalik/shared';
import { seasonByHand } from '../season/seasonClock.ts';

/** What a kind that beats nobody by himself is for. */
const HELPS: Readonly<Partial<Record<V6Unit, string>>> = {
  archer: 'بيضرب من بعيد، محتاج حد قدامه',
  sapper: 'ناره على المتجمعين، محتاج حد قدامه',
  hakim: 'دعم: بيعالج',
};

export function counterNames(unit: V6Unit): { wins: string; losesTo: string } {
  const names = (list: readonly V6Unit[]) => list.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');
  const c = (seasonByHand() ? ASSAULT_COUNTERS : RANKS_COUNTERS)[unit];
  return {
    wins: c.beats.length ? `بيغلب ${names(c.beats)}` : (HELPS[unit] ?? ''),
    losesTo: names(c.losesTo),
  };
}

export function countersLine(unit: V6Unit): string {
  const { wins, losesTo } = counterNames(unit);
  return `${V6_UNIT_NAMES[unit].nameAr}: ${wins} · بيخسر قدام ${losesTo}`;
}
