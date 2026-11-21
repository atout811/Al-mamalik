import { type AttackDraft, type ScoutSnapshot, type UnitCounts, UNIT_IDS, UNITS } from '@mamalik/shared';
import { attackDraft, emptyAttackBoard, type AttackBoard } from '../replay/planBoard.ts';
import type { Block } from '../ui/panel/blocks.ts';

/** The march sheet keeps the attack board the player drew on the ground (`PlanBoard`). */
export type PlannerState = AttackBoard;
export const initialPlanner = (): PlannerState => emptyAttackBoard();

/** Planner state → the draft `buildAttackPlan` turns into the plan the march command carries. */
export const draftFromPlanner = (
  s: PlannerState,
  known: boolean,
  snapshot: ScoutSnapshot | null = null,
): AttackDraft => attackDraft(s, known, snapshot?.pieces ?? []);

const SIDE_NAMES = { N: 'الشمال', E: 'الشرق', S: 'الجنوب', W: 'الغرب' } as const;

/** One line about the plan plus the button that opens the board drawn on the target's own ground. */
export function plannerBlocks(
  snapshot: ScoutSnapshot | null,
  army: UnitCounts,
  value: PlannerState,
  open: () => void,
): Block[] {
  const waves = new Set(UNIT_IDS.filter((u) => (army[u] ?? 0) > 0).map((u) => value.waveOf[u] ?? 0)).size;
  const flanks = UNIT_IDS.filter((u) => value.lanes[u]).map((u) => UNITS[u].nameAr);
  const parts = [
    `من ${SIDE_NAMES[value.side]}`,
    waves > 1 ? `${waves} موجات` : 'موجة واحدة',
    flanks.length > 0 ? `جناح: ${flanks.join('، ')}` : '',
    value.retreat > 0 ? `انسحاب عند ${Math.round(value.retreat * 100)}%` : 'قتال للنهاية',
    snapshot && value.target ? 'هدف محدد' : '',
  ].filter(Boolean);
  return [
    { k: 'text', text: `الخطة: ${parts.join(' · ')}`, size: 14, tone: 'muted' },
    { k: 'button', label: 'ارسم الخطة على أرض المعركة', color: 'blue', onTap: open },
  ];
}
