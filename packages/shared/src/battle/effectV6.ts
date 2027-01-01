/**
 * Combat V6: the effect lines of a battle result (shared by the replay's result card). Pure text from the stored
 * `effect` (see `publicEffect`) and the viewer's role. The 1 h protection always starts after a fought battle.
 */
import { inboxLootText, lootNotes } from '../inbox/inbox.ts';
import type { AssaultLog } from './assault/orders.ts';
import type { DenLog } from './den/orders.ts';
import type { CombatHexLog } from './hex/types.ts';
import type { CombatRanksLog } from './ranks/types.ts';
import type { ReplayEffectView, ReplayObjectiveView } from './replay.ts';

const digits = (n: number | string) =>
  String(n).replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));

export interface EffectLineInput {
  readonly role: 'attacker' | 'defender' | null;
  readonly winner: 'attacker' | 'defender';
  readonly goal: 'occupy' | 'raid' | null;
  readonly effect: ReplayEffectView;
  readonly kind?: 'march' | 'training';
}

/** What happened to the land, then the loot and the protection. In order of importance. */
export function effectLinesV6(i: EffectLineInput): string[] {
  const e = i.effect;
  if (i.kind === 'training') return ['تدريب: مفيش خسارة ولا غنيمة'];
  const out: string[] = [];
  const attackerWon = i.winner === 'attacker';
  if (e.occupied) out.push(i.role === 'defender' ? 'الإقليم راح منك' : 'الإقليم اتاخد');
  else if (e.core && attackerWon) out.push('قلب المملكة: غنيمة بس، الأرض مكانها');
  else if (!attackerWon) out.push('الإقليم اتدافع عنه، الاحتياط بيكمّل التشكيلة');
  if (e.wounded) out.push(`رجع ${digits(e.wounded)} من جرحى المدافع`);
  if (e.lootShielded) out.push('الغنيمة محمية: مفيش غنيمة');
  const loot = inboxLootText(e.loot);
  if (loot) out.push(i.role === 'defender' ? `اتسرق: ${loot}` : `غنيمة: ${loot}`);
  out.push(...lootNotes(i.role, e));
  if (e.retreated) out.push(`${digits(e.retreated)} مقاتل انسحبوا لأقرب إقليم`);
  if (e.lostInRetreat) out.push(`ضاع ${digits(e.lostInRetreat)} في الانسحاب`);
  for (const a of e.allies ?? [])
    out.push(
      `${a.name} ساعد ${a.side === 'attacker' ? 'المهاجم' : 'المدافع'} بـ ${digits(a.count)} جندي، فضل منهم ${digits(a.left)}`,
    );
  out.push('الإقليم محمي ساعة');
  return out;
}

const OBJECTIVE_AR: Readonly<Record<string, string>> = {
  ranked_win: 'كسبت على حد أعلى منك',
  repel: 'صديت هجوم',
  betrayal_win: 'ضربة غدر ناجحة',
  key_hold: 'مسكت موقع مهم',
  treaty_keep: 'حافظت على عهد',
};

/** "15 points · reason" per objective this battle paid. */
export const objectiveLinesV6 = (objs: readonly ReplayObjectiveView[] | undefined): string[] =>
  (objs ?? []).map((o) => `${digits(o.points)} نقطة · ${OBJECTIVE_AR[o.kind] ?? o.kind}`);

export type AnyCombatV6Log = CombatHexLog | CombatRanksLog;
/** Any battle that is stored: the assault keeps its orders in place of frames. */
export type AnyBattleLog = AnyCombatV6Log | AssaultLog | DenLog;

/** True for a Combat Hex replay log (`sim_version` 11 or 12, read-only historical replays). */
export const isCombatHexLog = (l: unknown): l is CombatHexLog =>
  !!l &&
  typeof l === 'object' &&
  ((l as { sim_version?: unknown }).sim_version === 11 ||
    (l as { sim_version?: unknown }).sim_version === 12) &&
  Array.isArray((l as { events?: unknown }).events) &&
  Array.isArray((l as { units?: unknown }).units);

/** True for a Tactical Ranks replay log (`sim_version` 13 to 15). */
export const isCombatRanksLog = (l: unknown): l is CombatRanksLog =>
  !!l &&
  typeof l === 'object' &&
  ((l as { sim_version?: unknown }).sim_version === 13 ||
    (l as { sim_version?: unknown }).sim_version === 14 ||
    (l as { sim_version?: unknown }).sim_version === 15) &&
  Array.isArray((l as { frames?: unknown }).frames) &&
  Array.isArray((l as { squads?: unknown }).squads);
