import { fieldBattleDefence } from '../siege/regionField.ts';
import { simulateBattleV2 } from '../siege/sim.ts';
import { previewAttack, type ScoutSnapshot } from '../siege/plan.ts';
import type { AttackPlanV2 } from '../siege/types.ts';
import { SCOUTING } from '../config/map.ts';
import type { TerrainId } from '../config/terrain.ts';
import { unitTotal, type UnitCounts } from './march.ts';

export interface TroopRange {
  min: number;
  max: number;
}

export type VisibleDefence =
  | { kind: 'friendly' }
  | { kind: 'unknown' }
  | {
      kind: 'bandits' | 'adjacent';
      troops: TroopRange;
      terrain: TerrainId;
      fortLevel: number;
      isCapital?: boolean;
    }
  | { kind: 'last_seen'; scout: ScoutSnapshot; isCapital: boolean; fortLevel: number };

export interface BattleEstimate {
  source: VisibleDefence['kind'];
  outlook: 'friendly' | 'unknown' | 'unfavorable' | 'uncertain' | 'favorable';
  defenders?: TroopRange;
  attackerLosses?: TroopRange;
  seenAt?: number;
}

export function troopRange(count: number, step: number): TroopRange {
  if (count === 0) return { min: 0, max: 0 };
  const min = Math.max(1, Math.floor(count / step) * step);
  return { min, max: Math.floor(count / step) * step + step - 1 };
}

export const rangeText = ({ min, max }: TroopRange): string => (min === max ? String(min) : `${min}–${max}`);

/** Scenario bounds use only published ranges or the supplied last-seen snapshot. */
export function estimateBattle(
  units: UnitCounts,
  plan: AttackPlanV2,
  visible: VisibleDefence,
  strength: { readonly attacker?: number; readonly defender?: number } = {},
): BattleEstimate {
  const source = visible.kind;
  if (source === 'unknown' || source === 'friendly') return { source, outlook: source };
  const lastSeen = source === 'last_seen' ? visible.scout : undefined;
  if (lastSeen?.unitsConcealed) return { source, outlook: 'unknown', seenAt: lastSeen.seenAt };
  const defenders =
    source === 'last_seen'
      ? { min: unitTotal(visible.scout.units), max: unitTotal(visible.scout.units) }
      : visible.troops;
  if (source === 'adjacent' && visible.isCapital) return { source, outlook: 'unknown', defenders };
  const cases: UnitCounts[] = lastSeen
    ? [lastSeen.units]
    : [defenders.min, defenders.max].flatMap((total) =>
        (source === 'bandits' ? SCOUTING.banditArcherShares : SCOUTING.adjacentArcherShares).map((share) => {
          const archer = Math.round(total * share);
          return { spearman: total - archer, archer };
        }),
      );
  const samples = cases.flatMap((troops) =>
    SCOUTING.sampleSeeds.map((seed) => {
      if (source === 'last_seen' && visible.isCapital) return previewAttack(visible.scout, units, plan, seed);
      const terrain = source === 'last_seen' ? visible.scout.terrain : visible.terrain;
      const def = fieldBattleDefence(terrain, visible.fortLevel, troops);
      return simulateBattleV2(
        units,
        plan,
        def.layout,
        def.garrison,
        {
          terrain,
          field: def.field,
          ...(strength.attacker ? { attackerStrengthPermille: strength.attacker } : {}),
          ...(strength.defender ? { defenderStrengthPermille: strength.defender } : {}),
        },
        seed,
      );
    }),
  );
  const wins = samples.filter(({ result }) => result === 'attacker_won').length;
  const losses = samples.map(({ log }) => unitTotal(units) - unitTotal(log.attackerAfter));
  return {
    source,
    outlook: wins === 0 ? 'unfavorable' : wins === samples.length ? 'favorable' : 'uncertain',
    defenders,
    attackerLosses: { min: Math.min(...losses), max: Math.max(...losses) },
    ...(lastSeen ? { seenAt: lastSeen.seenAt } : {}),
  };
}
