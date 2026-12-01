/**
 * The one narration line under the arena header, in Egyptian Arabic (GDD §8 "مشهد المعركة"), plus the
 * result card's words. Pure functions of the log; digits are Arabic-Indic.
 */
import type { SimLog, SimSideId, SimUnit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { SideLosses } from './timeline.ts';

/** Squad names (plural, as a group of soldiers). */
export const UNIT_AR: Record<SimUnit, string> = {
  levy: 'حشد',
  swordsman: 'سيافة',
  spearman: 'رماحة',
  archer: 'رماة',
  healer: 'حكما',
};

export const PIECE_AR = { fence: 'السياج', wall: 'السور', tower: 'البرج' } as const;

export type MomentKind = 'crit' | 'broken' | 'rout' | 'wiped';

export interface Narration {
  readonly text: string;
  /** A special moment the scene stages (ribbon, pause). */
  readonly moment: MomentKind | null;
}

export type SideNames = Readonly<Record<SimSideId, string>>;

/** The line for round `round` (1-based). */
export function narrateRound(log: SimLog, round: number, names: SideNames): Narration {
  const events = log.rounds[round - 1] ?? [];
  const squad = (id: number) => log.squads[id];
  const who = (id: number) => {
    const s = squad(id);
    return s ? `${UNIT_AR[s.unit]} ${names[s.side]}` : 'فرقة';
  };

  for (const e of events)
    if ((e.t === 'hit' || e.t === 'wall') && e.broken) {
      const piece = log.pieces[e.piece ?? -1];
      return {
        text: `${piece ? PIECE_AR[piece.kind] : 'السور'} وقع! ${who(e.s)} فتحوا الطريق`,
        moment: 'broken',
      };
    }
  const crit = events
    .filter((e) => e.t === 'hit' && e.crit)
    .sort((a, b) => (b.t === 'hit' ? b.kill : 0) - (a.t === 'hit' ? a.kill : 0))[0];
  if (crit && crit.t === 'hit')
    return {
      text: `ضربة قاضية! ${who(crit.s)} وقّعوا ${arDigits(crit.kill)} من ${who(crit.to)}`,
      moment: 'crit',
    };
  const rout = events.find((e) => e.t === 'rout');
  if (rout && rout.t === 'rout') return { text: `${who(rout.s)} انهاروا وهربوا من الساحة`, moment: 'rout' };
  const die = events.find((e) => e.t === 'die');
  if (die) return { text: `${who(die.s)} اتبادوا عن آخرهم`, moment: 'wiped' };

  const hits = events.filter((e) => e.t === 'hit');
  const firstClash =
    hits.length > 0 && log.rounds.slice(0, round - 1).every((r) => !r.some((e) => e.t === 'hit'));
  if (firstClash) return { text: 'الجيشين اشتبكوا!', moment: null };
  if (events.some((e) => e.t === 'enter')) return { text: 'الاحتياط نزل مكان اللي وقعوا', moment: null };
  if (hits.length > 0) {
    const kills: Record<SimSideId, number> = { attacker: 0, defender: 0 };
    for (const h of hits) if (h.t === 'hit') kills[squad(h.s)?.side ?? 'attacker'] += h.kill;
    const ahead: SimSideId = kills.attacker >= kills.defender ? 'attacker' : 'defender';
    if (events.some((e) => e.t === 'heal') && kills[ahead] < 3)
      return { text: 'الحكما بيداووا الجرحى', moment: null };
    return { text: `${names[ahead]} بيضغط جامد`, moment: null };
  }
  if (events.some((e) => e.t === 'heal')) return { text: 'الحكما بيداووا الجرحى', moment: null };
  if (events.some((e) => e.t === 'wall')) return { text: 'بيخبطوا في الحصن', moment: null };
  if (events.some((e) => e.t === 'move')) return { text: 'الجيشين بيقربوا من بعض', moment: null };
  return { text: 'الجيشين واقفين يستنوا', moment: null };
}

export const openingLine = (place: string): string => `المعركة بدأت في ${place}`;

/** Big line of the result card. */
export function resultTitle(log: SimLog, names: SideNames): string {
  const s = log.summary;
  if (s.winner === 'defender' && s.reason === 'timeout')
    return `${names.defender} صمد ${arDigits(s.rounds)} جولة`;
  return `${names[s.winner]} كسب`;
}

export function lossLine(l: SideLosses): string {
  const parts = [`خسر ${arDigits(l.lost)}`];
  if (l.fled > 0) parts.push(`هرب ${arDigits(l.fled)}`);
  return parts.join(' · ');
}

const RESOURCE_AR: Record<string, string> = {
  food: 'أكل',
  wood: 'خشب',
  stone: 'حجر',
  iron: 'حديد',
  gold: 'دهب',
};

const BUILDING_AR: Record<string, string> = {
  farmland: 'المزرعة',
  forest: 'الحطّابة',
  quarry: 'المحجر',
  iron_mine: 'منجم الحديد',
  pasture: 'المرعى',
  gold_vein: 'منجم الدهب',
  barracks: 'الثكنة',
  fort: 'الحصن',
  watchtower: 'برج المراقبة',
  houses: 'البيوت',
  storehouse: 'المخزن',
};

/** What the result did (GDD §8 "النتيجة"), one line, or null when nothing changed hands. */
export function effectLine(
  effect: {
    readonly occupied?: boolean;
    readonly loot?: Readonly<Record<string, number>>;
    readonly burned?: string;
    readonly dummy?: string;
  },
  winner: SimSideId,
  kind: 'march' | 'training',
): string {
  if (kind === 'training') return 'تدريب: مفيش خساير بجد، جرّب تشكيلة تانية';
  if (winner === 'defender') return 'الهجوم اتصد والجيش رجع باللي فاضل منه';
  if (effect.occupied) return 'الإقليم اتاخد وبقى ملك المهاجم';
  if (effect.burned) return `اتحرق: ${BUILDING_AR[effect.burned] ?? effect.burned} نزل مستوى`;
  const loot = Object.entries(effect.loot ?? {}).filter(([, n]) => n > 0);
  if (loot.length)
    return `اتنهب: ${loot.map(([r, n]) => `${arDigits(n)} ${RESOURCE_AR[r] ?? r}`).join('، ')}`;
  return 'المهاجم كسب المعركة';
}
