/**
 * Combat result card as plain data (drawn by `ReplaySceneRanks` and legacy `ReplaySceneHex`):
 * winner line, losses by type, survivors (including routed survivors for Ranks), terrain chip,
 * factual "ليه كسبت / ليه خسرت" breakdown lines, effect lines, and objective points.
 */
import {
  effectLinesV6,
  isCombatRanksLog,
  objectiveLinesV6,
  V6_UNIT_NAMES,
  V6X_TYPES,
  whyBattleRanks,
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
    defender: b.defender.name ?? (b.kind === 'training' ? 'حراس الأطلال' : 'قطاع الطرق'),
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
  readonly mine: {
    readonly title: string;
    readonly rows: readonly LossRow[];
    readonly survivors: number;
    readonly routedSurvivors?: number;
  };
  readonly theirs: {
    readonly title: string;
    readonly rows: readonly LossRow[];
    readonly survivors: number;
    readonly routedSurvivors?: number;
  };
  /** Factual Egyptian Arabic tactical breakdown lines (`whyBattleRanks`) for Ranks battles. */
  readonly whyLines: readonly string[];
  /** A single big enemy: health it lost of what it had, in place of the other side's men. */
  readonly foe?: { readonly lost: number; readonly start: number };
  /** Heading of the reasons, when the usual one does not fit. */
  readonly whyTitle?: string;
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
  const title = (side: 'attacker' | 'defender', who: string) =>
    viewer ? (side === me ? 'خسايرك' : 'خسايرهم') : `خساير ${who}`;
  const isRanks = isCombatRanksLog(log);
  const whyLines = isRanks ? whyBattleRanks(log, me).map((line) => arDigits(line)) : [];
  const mineRouted = isRanks ? log.summary.breakdown[me].routedSurvivors : undefined;
  const theirsRouted = isRanks ? log.summary.breakdown[them].routedSurvivors : undefined;
  return {
    tone,
    headline,
    detail,
    terrain,
    terrainName: TERRAIN_NAME[terrain],
    arrows: TERRAIN_ARROWS[terrain],
    mine: {
      title: title(me, names[me]),
      rows: lossRows(s[me]),
      survivors: s[me].remaining,
      ...(mineRouted !== undefined ? { routedSurvivors: mineRouted } : {}),
    },
    theirs: {
      title: title(them, names[them]),
      rows: lossRows(s[them]),
      survivors: s[them].remaining,
      ...(theirsRouted !== undefined ? { routedSurvivors: theirsRouted } : {}),
    },
    whyLines,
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

/** The WhatsApp line for a battle replay. */
export function shareMessageV6(b: BattleReplayView, log: AnyCombatV6Log, link: string): string {
  const n = replayNames(b);
  const place = b.regionName ? `معركة ${b.regionName}` : 'ساحة التدريب';
  const w = log.summary.winner === 'attacker' ? n.attacker : n.defender;
  const how = b.effect.occupied ? `${w} كسب واحتل الإقليم` : `${w} كسب`;
  return `⚔️ ${place}: ${n.attacker} ضد ${n.defender}\n${how} في ${arDigits(Math.max(1, Math.round(log.summary.durationMs / 1000)))} ثانية\nاتفرج عليها: ${link}`;
}
