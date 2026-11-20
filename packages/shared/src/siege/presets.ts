/** Preset defences for regions (GDD: regions have no editor). One sim, one replay player for every battle. */
import type { UnitCounts } from '../army/march.ts';
import { DEFENCE_RULES, DEFAULT_DEFENCE_RULE, type DefenceRuleId } from '../config/garrison.ts';
import { SIEGE } from '../config/siege.ts';
import type { TerrainId } from '../config/terrain.ts';
import { UNIT_IDS, type UnitId } from '../config/units.ts';
import type { DefenceGarrison } from '../garrison/garrison.ts';
import { STARTER_LAYOUTS } from '../fortify/layouts.ts';
import type { SimPiece } from './types.ts';

const starter = (id: 'ring' | 'keep' | 'moat'): readonly SimPiece[] =>
  (STARTER_LAYOUTS.find((l) => l.id === id) as { pieces: readonly SimPiece[] }).pieces;

/**
 * The walls a region gets from its fort level and terrain: level 0 none (open ground), 1 wooden ring,
 * 2 wooden wall behind a moat, 3+ stone keep. Mountains turn wood into stone; forests add spikes before the gate.
 */
export function presetLayout(fortLevel: number, terrain: TerrainId): SimPiece[] {
  if (fortLevel <= 0) return [];
  let pieces: SimPiece[] = [...starter(fortLevel === 1 ? 'ring' : fortLevel === 2 ? 'moat' : 'keep')];
  if (terrain === 'mountain')
    pieces = pieces.map((p) => (p.kind === 'wall_wood' ? { ...p, kind: 'wall_stone' } : p));
  if (terrain === 'forest') {
    const taken = new Set(pieces.map((p) => `${p.col},${p.row}`));
    for (const col of [8, 9, 10, 11])
      if (!taken.has(`${col},17`)) pieces.push({ kind: 'spikes', col, row: 17 });
  }
  return pieces;
}

/** Splits troops stationed in a region: archers on the wall, a share of infantry on the wall and at the gate, the rest in reserve. */
export function presetGarrison(
  stationed: UnitCounts,
  hasWalls: boolean,
  rule: DefenceRuleId = DEFAULT_DEFENCE_RULE,
): DefenceGarrison {
  const wall: Partial<Record<UnitId, number>> = {};
  const gate: Partial<Record<UnitId, number>> = {};
  const reserve: Partial<Record<UnitId, number>> = {};
  const cfg = SIEGE.presetGarrison;
  for (const u of UNIT_IDS) {
    const n = Math.floor(stationed[u] ?? 0);
    if (n <= 0) continue;
    if (!hasWalls) reserve[u] = n;
    else if (u === 'archer') {
      const w = Math.floor((n * cfg.archersToWallPct) / 100);
      if (w > 0) wall[u] = w;
      if (n - w > 0) reserve[u] = n - w;
    } else if (u === 'knight' || u === 'catapult' || u === 'ram' || u === 'ladders' || u === 'digger')
      reserve[u] = n;
    else {
      const w = Math.floor((n * cfg.infantryWallPct) / 100);
      const g = Math.floor((n * cfg.infantryGatePct) / 100);
      if (w > 0) wall[u] = w;
      if (g > 0) gate[u] = g;
      if (n - w - g > 0) reserve[u] = n - w - g;
    }
  }
  return { wall, gate, reserve, rule, params: DEFENCE_RULES[rule].params };
}

/** Layout + garrison for a region in one call. */
export function regionDefence(input: {
  fortLevel: number;
  terrain: TerrainId;
  stationed: UnitCounts;
  rule?: DefenceRuleId;
}): { layout: SimPiece[]; garrison: DefenceGarrison } {
  const layout = presetLayout(input.fortLevel, input.terrain);
  const garrison = presetGarrison(input.stationed, layout.length > 0, input.rule);
  return { layout, garrison };
}
