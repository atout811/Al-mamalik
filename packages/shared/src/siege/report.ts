/** Text battle report derived from a sim v2 log (Egyptian Arabic, like the M1 report). */
import type { UnitCounts } from '../army/march.ts';
import { UNIT_IDS, UNITS } from '../config/units.ts';
import { FORTS } from '../config/fortify.ts';
import type { SiegeEnding, SiegeLog } from './types.ts';

const SIDE_AR = { N: 'الشمال', E: 'الشرق', S: 'الجنوب', W: 'الغرب' } as const;
const ENDING_AR: Record<SiegeEnding, string> = {
  no_defenders: 'مفيش مدافعين',
  defenders_wiped: 'المدافعين اتبادوا',
  castle_taken: 'القلعة وقعت',
  defender_retreat: 'الحامية انسحبت للعاصمة',
  attackers_wiped: 'المهاجمين اتبادوا',
  retreat: 'المهاجمين انسحبوا',
  time_up: 'الوقت خلص والدفاع صمد',
  surrender: 'استسلموا بعد الحصار والمجاعة',
};

const listUnits = (u: UnitCounts): string => {
  const parts = UNIT_IDS.filter((id) => (u[id] ?? 0) > 0).map((id) => `${u[id]} ${UNITS[id].nameAr}`);
  return parts.length > 0 ? parts.join('، ') : 'لا أحد';
};

const secs = (t: number): string => `${Math.round(t / 2)} ث`;

/** One line per notable moment, then the toll. Ticks are half-seconds of replay time. */
export function siegeReportLines(log: SiegeLog): string[] {
  const lines: string[] = [`الجيش جاي من ${SIDE_AR[log.side]}: ${listUnits(log.attackerBefore)}.`];
  lines.push(`المدافعين: ${listUnits(log.defenderBefore)}.`);
  const unitOf = new Map(log.squads.map((s) => [s.id, s.unit]));
  const lost = { attacker: 0, defender: 0 };
  for (const e of log.events) {
    if (e.type === 'phase' && e.t > 0) {
      const names = {
        approach: 'الاقتراب',
        siege: 'الحصار',
        assault: 'الاقتحام',
        inside: 'القتال جوه',
        result: 'النتيجة',
      };
      if (e.phase !== 'result') lines.push(`${secs(e.t)} — مرحلة ${names[e.phase]}.`);
    } else if (e.type === 'breach') {
      lines.push(`${secs(e.t)} — ${FORTS[e.kind].nameAr} (${e.col},${e.row}) وقع.`);
    } else if (e.type === 'gate_open') {
      lines.push(`${secs(e.t)} — البوابة اتفتحت وفرسان خرجوا.`);
    } else if (e.type === 'ladder') {
      lines.push(`${secs(e.t)} — السلالم اتنصبت على السور (${e.col},${e.row}).`);
    } else if (e.type === 'moat_filled') {
      lines.push(`${secs(e.t)} — الحفارين ردموا جزء من الخندق.`);
    } else if (e.type === 'trap' && e.left === 0) {
      lines.push(`${secs(e.t)} — ${e.kind === 'spikes' ? 'الخوازيق' : 'الزيت المغلي'} أبادت فرقة.`);
    } else if (e.type === 'squad_lost') {
      lines.push(
        `${secs(e.t)} — فرقة ${e.side === 'attacker' ? 'مهاجمة' : 'مدافعة'} (${UNITS[unitOf.get(e.squad) ?? 'spearman'].nameAr}) اتبادت.`,
      );
      lost[e.side]++;
    } else if (e.type === 'retreat') lines.push(`${secs(e.t)} — أمر الانسحاب.`);
  }
  lines.push(
    `النتيجة: ${log.outcome === 'attacker_won' ? 'المهاجم كسب' : 'المدافع صمد'} — ${ENDING_AR[log.ending]}.`,
  );
  lines.push(
    `باقي من المهاجمين: ${listUnits(log.attackerAfter)}. باقي من المدافعين: ${listUnits(log.defenderAfter)}.`,
  );
  return lines;
}
