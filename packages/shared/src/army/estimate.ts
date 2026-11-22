import { fieldBattleDefence } from '../siege/regionField.ts';
import { regionDefence } from '../siege/presets.ts';
import type { SiegeResult } from '../siege/types.ts';
import { simulateBattleV2 } from '../siege/sim.ts';
import type { ScoutSnapshot } from '../siege/plan.ts';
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
  | { kind: 'unknown'; troops?: TroopRange; seenAt?: number }
  | {
      kind: 'bandits' | 'adjacent';
      troops: TroopRange;
      terrain: TerrainId;
      fortLevel: number;
      isCapital?: boolean;
      seenAt?: number;
    }
  | { kind: 'last_seen'; scout: ScoutSnapshot; isCapital: boolean; fortLevel: number };

export interface BattleEstimate {
  source: VisibleDefence['kind'];
  outlook: 'friendly' | 'unknown' | 'unfavorable' | 'uncertain' | 'favorable';
  defenders?: TroopRange;
  attackerLosses?: TroopRange;
  winShare?: number;
  seenAt?: number;
}

export function troopRange(count: number, step: number): TroopRange {
  if (count === 0) return { min: 0, max: 0 };
  const min = Math.max(1, Math.floor(count / step) * step);
  return { min, max: Math.floor(count / step) * step + step - 1 };
}

export const rangeText = ({ min, max }: TroopRange): string => (min === max ? String(min) : `${min}–${max}`);

/** Simulate published bandit ranges and fresh recon. Historical sightings supply only a timestamp. */
export function estimateBattle(
  units: UnitCounts,
  plan: AttackPlanV2,
  visible: VisibleDefence,
  strength: { readonly attacker?: number; readonly defender?: number } = {},
): BattleEstimate {
  const source = visible.kind;
  if (source === 'friendly') return { source, outlook: source };
  if (source === 'unknown') {
    return {
      source,
      outlook: source,
      ...(visible.troops ? { defenders: visible.troops } : {}),
      ...(visible.seenAt !== undefined ? { seenAt: visible.seenAt } : {}),
    };
  }
  if (source === 'last_seen') return { source, outlook: 'unknown', seenAt: visible.scout.seenAt };
  const defenders = visible.troops;
  const age = visible.seenAt === undefined ? {} : { seenAt: visible.seenAt };
  if (source === 'adjacent' && visible.isCapital) return { source, outlook: 'unknown', defenders, ...age };

  const cases = [defenders.min, defenders.max].flatMap((total) =>
    (source === 'bandits' ? SCOUTING.banditArcherShares : SCOUTING.adjacentArcherShares).map((share) => {
      const archer = Math.round(total * share);
      return { spearman: total - archer, archer };
    }),
  );
  const samples = cases.flatMap((troops) => {
    const def = fieldBattleDefence(visible.terrain, visible.fortLevel, troops);
    return SCOUTING.sampleSeeds.map((seed) =>
      simulateBattleV2(
        units,
        plan,
        def.layout,
        def.garrison,
        {
          terrain: visible.terrain,
          field: def.field,
          ...(strength.attacker ? { attackerStrengthPermille: strength.attacker } : {}),
          ...(strength.defender ? { defenderStrengthPermille: strength.defender } : {}),
        },
        seed,
      ),
    );
  });
  return { source, defenders, ...age, ...summarizeFights(units, samples) };
}

function summarizeFights(
  units: UnitCounts,
  samples: readonly SiegeResult[],
): Pick<BattleEstimate, 'outlook' | 'attackerLosses' | 'winShare'> {
  const wins = samples.filter(({ result }) => result === 'attacker_won').length;
  const losses = samples.map(({ log }) => unitTotal(units) - unitTotal(log.attackerAfter));
  return {
    outlook: wins === 0 ? 'unfavorable' : wins === samples.length ? 'favorable' : 'uncertain',
    winShare: wins / samples.length,
    attackerLosses: { min: Math.min(...losses), max: Math.max(...losses) },
  };
}

/** The occupying army only fights the committed rebels, out in the open. */
export function fightRebellion(
  rebels: UnitCounts,
  occupiers: UnitCounts,
  terrain: TerrainId,
  seed: string,
): SiegeResult {
  const def = regionDefence({ fortLevel: 0, terrain, stationed: occupiers });
  return simulateBattleV2(rebels, {}, def.layout, def.garrison, { terrain }, seed);
}

export function estimateRebellion(
  rebels: UnitCounts,
  occupiers: UnitCounts,
  terrain: TerrainId,
  now: number,
): BattleEstimate {
  const total = unitTotal(occupiers);
  return {
    source: 'adjacent',
    defenders: { min: total, max: total },
    seenAt: now,
    ...summarizeFights(
      rebels,
      SCOUTING.sampleSeeds.map((seed) => fightRebellion(rebels, occupiers, terrain, seed)),
    ),
  };
}
