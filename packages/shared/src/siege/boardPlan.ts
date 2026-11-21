/**
 * Helpers for the plan board (M5 step 6): the "خطة تلقائية" buttons. Pure and deterministic, so the same
 * scout snapshot and army always give the same plan. A sensible plan always exists (rule 3).
 */
import type { UnitCounts } from '../army/march.ts';
import { UNIT_IDS, UNITS, type UnitId } from '../config/units.ts';
import { GRID } from '../kingdom/capitalGrid.ts';
import { DEFAULT_DEFENCE_RULE, type DefenceRuleId } from '../config/garrison.ts';
import type { GarrisonOrders } from '../garrison/garrison.ts';
import type { AttackDraft, ScoutSnapshot } from './plan.ts';
import { presetGarrison } from './presets.ts';
import type { ApproachSide, Lane, PlanCell, SimPiece } from './types.ts';

const SIDES: readonly ApproachSide[] = ['S', 'N', 'W', 'E'];
const isStructure = (p: SimPiece) => p.kind === 'gate' || p.kind === 'tower' || p.kind.startsWith('wall');

/** Distance of a cell from the border of a side (0 = on it). */
function edgeDistance(side: ApproachSide, c: PlanCell): number {
  if (side === 'N') return c.row;
  if (side === 'S') return GRID - 1 - c.row;
  if (side === 'W') return c.col;
  return GRID - 1 - c.col;
}

/** How defended each side looks: standing pieces within three cells of that border (towers count double). */
export function sideStrength(pieces: readonly SimPiece[]): Record<ApproachSide, number> {
  const out: Record<ApproachSide, number> = { N: 0, E: 0, S: 0, W: 0 };
  for (const p of pieces) {
    if (!isStructure(p)) continue;
    for (const s of SIDES) if (edgeDistance(s, p) <= 3) out[s] += p.kind === 'tower' ? 2 : 1;
  }
  return out;
}

/** The piece on a side the army would meet first: the gate if there is one, else the wall piece nearest the middle. */
export function frontPiece(pieces: readonly SimPiece[], side: ApproachSide): PlanCell | undefined {
  const onSide = pieces.filter((p) => isStructure(p) && edgeDistance(side, p) === 0);
  const middle = (GRID - 1) / 2;
  const lateral = (p: SimPiece) => Math.abs((side === 'N' || side === 'S' ? p.col : p.row) - middle);
  const best = [...onSide].sort(
    (a, b) =>
      (a.kind === 'gate' ? 0 : 1) - (b.kind === 'gate' ? 0 : 1) ||
      lateral(a) - lateral(b) ||
      a.row - b.row ||
      a.col - b.col,
  )[0];
  return best ? { col: best.col, row: best.row } : undefined;
}

/** One tap: attack the thinnest side, siege gear first, then the rest; cavalry flanks left, withdraw at half. */
export function autoAttackDraft(snapshot: ScoutSnapshot | null, army: UnitCounts): AttackDraft {
  const have = UNIT_IDS.filter((u) => (army[u] ?? 0) > 0);
  const siege = have.filter((u) => UNITS[u].class === 'siege');
  const rest = have.filter((u) => UNITS[u].class !== 'siege');
  const waves = siege.length > 0 && rest.length > 0 ? [siege, rest] : [];
  const lanes: Partial<Record<UnitId, Lane>> = {};
  for (const u of have) if (u === 'knight') lanes[u] = 'left';
  if (!snapshot || snapshot.pieces.length === 0) return { side: 'S', waves, lanes, retreatLossShare: 0.5 };
  const strength = sideStrength(snapshot.pieces);
  const side = [...SIDES].sort((a, b) => strength[a] - strength[b])[0] as ApproachSide;
  const target = frontPiece(snapshot.pieces, side);
  const gate =
    target && snapshot.pieces.some((p) => p.kind === 'gate' && p.col === target.col && p.row === target.row);
  return {
    side,
    waves,
    lanes,
    targetPriority: gate ? 'gate' : 'weakest_wall',
    retreatLossShare: 0.5,
    ...(target ? { siegeTarget: target } : {}),
  };
}

/** One tap for the defender: archers on the wall, a share of infantry on the wall and at the gate, the rest waits. */
export function autoGarrisonOrders(
  stationed: UnitCounts,
  hasWalls: boolean,
  rule: DefenceRuleId = DEFAULT_DEFENCE_RULE,
): GarrisonOrders {
  const g = presetGarrison(stationed, hasWalls, rule);
  return { wall: g.wall, gate: g.gate, rule };
}
