/**
 * Combat V6 result card as plain data (drawn by `ReplaySceneV6.ts`): winner line, losses by type, survivors, the
 * terrain chip, the effect lines and the objective points this battle paid. All text is Egyptian Arabic.
 */
import {
  effectLinesV6,
  objectiveLinesV6,
  V6_UNIT_NAMES,
  V6X_TYPES,
  type AnyCombatV6Log,
  type BattleReplayView,
  type CombatV6SideResult,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { TERRAIN_ARROWS, TERRAIN_NAME, type TerrainV6 } from './terrainInfo.ts';

export function replayNames(b: Pick<BattleReplayView, 'attacker' | 'defender' | 'kind'>): {
  attacker: string;
  defender: string;
} {
  return {
    attacker: b.attacker.name ?? 'جيش',
    defender: b.defender.name ?? (b.kind === 'training' ? 'جيش التدريب' : 'قطاع الطرق'),
  };
}

export type Viewer = 'attacker' | 'defender' | null;

export interface LossRow {
  readonly unit: V6Unit;
  readonly nameAr: string;
  readonly lost: number;
}

export interface ResultCardV6 {
  readonly tone: 'good' | 'bad' | 'neutral';
  readonly headline: string;
  readonly detail: string;
  readonly terrain: TerrainV6;
  readonly terrainName: string;
  readonly arrows: readonly { unit: V6Unit; up: boolean }[];
  /** "خسايرك" rows (the viewer's side; the attacker's when nobody is viewing). */
  readonly mine: { readonly title: string; readonly rows: readonly LossRow[]; readonly survivors: number };
  readonly theirs: { readonly title: string; readonly rows: readonly LossRow[]; readonly survivors: number };
  readonly effectLines: readonly string[];
  readonly objectiveLines: readonly string[];
}

/** Losses by type, most lost first; only types that lost someone. */
export function lossRows(side: Pick<CombatV6SideResult, 'byType'>): LossRow[] {
  return V6X_TYPES.map((unit) => ({ unit, nameAr: V6_UNIT_NAMES[unit].nameAr, lost: side.byType[unit].lost }))
    .filter((r) => r.lost > 0)
    .sort((a, b) => b.lost - a.lost);
}

export function resultCardV6(b: BattleReplayView, log: AnyCombatV6Log, viewer: Viewer): ResultCardV6 {
  const names = replayNames(b);
  const s = log.summary;
  const me = viewer ?? 'attacker';
  const them = me === 'attacker' ? 'defender' : 'attacker';
  const won = s.winner === me;
  const tone = viewer ? (won ? 'good' : 'bad') : 'neutral';
  const winnerName = s.winner === 'attacker' ? names.attacker : names.defender;
  const headline = viewer ? (won ? 'كسبت المعركة' : 'خسرت المعركة') : `${winnerName} كسب`;
  const detail =
    s.reason === 'timeout'
      ? 'الوقت خلص، والأكتر دم فاضل كسب'
      : `${arDigits(Math.max(1, Math.round(s.durationMs / 1000)))} ثانية`;
  const terrain = log.terrain as TerrainV6;
  const title = (side: 'attacker' | 'defender', who: string) => (viewer ? (side === me ? 'خسايرك' : 'خسايرهم') : `خسايِر ${who}`);
  return {
    tone,
    headline,
    detail,
    terrain,
    terrainName: TERRAIN_NAME[terrain],
    arrows: TERRAIN_ARROWS[terrain],
    mine: { title: title(me, names[me]), rows: lossRows(s[me]), survivors: s[me].remaining },
    theirs: { title: title(them, names[them]), rows: lossRows(s[them]), survivors: s[them].remaining },
    effectLines: effectLinesV6({
      role: viewer,
      winner: s.winner,
      goal: b.goal,
      effect: b.effect,
      kind: b.kind,
    }),
    objectiveLines: objectiveLinesV6(b.objectives),
  };
}

/** "3 x name, 2 x name" style summary of a loss list (used in the share line). */
export const lossText = (rows: readonly LossRow[]): string =>
  rows.length ? rows.map((r) => `${arDigits(r.lost)} ${r.nameAr}`).join('، ') : 'ولا خسارة';

/** The WhatsApp line for a V6 battle (the generic one reads a V2-V5 log). */
export function shareMessageV6(b: BattleReplayView, log: AnyCombatV6Log, link: string): string {
  const n = replayNames(b);
  const place = b.regionName ? `معركة ${b.regionName}` : 'ساحة التدريب';
  const w = log.summary.winner === 'attacker' ? n.attacker : n.defender;
  const how = b.effect.occupied ? `${w} كسب واحتل الإقليم` : `${w} كسب`;
  return `⚔️ ${place}: ${n.attacker} ضد ${n.defender}\n${how} في ${arDigits(Math.max(1, Math.round(log.summary.durationMs / 1000)))} ثانية\nاتفرج عليها: ${link}`;
}
