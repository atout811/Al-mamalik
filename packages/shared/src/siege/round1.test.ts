import { describe, expect, it } from 'vitest';
import { unitTotal, type UnitCounts } from '../army/march.ts';
import type { TerrainId } from '../config/terrain.ts';
import { fieldBattleDefence } from './regionField.ts';
import { simulateBattleV2 } from './sim.ts';
import type { ApproachSide } from './types.ts';

const fight = (
  terrain: TerrainId,
  attacker: UnitCounts,
  defender: UnitCounts,
  side: ApproachSide,
  seed: string,
) => {
  const def = fieldBattleDefence(terrain, 0, defender);
  return simulateBattleV2(attacker, { side }, def.layout, def.garrison, { terrain, field: def.field }, seed)
    .log;
};

describe('round-one field combat', () => {
  it.each(['plains', 'forest', 'mountain'] as const)(
    'records the 1.0×, 1.2× and 1.7× golden cases on %s',
    (terrain) => {
      const defender = { spearman: 30, archer: 10, swordsman: 10 };
      const results = [1, 1.2, 1.7].map((ratio) => {
        const attacker = { spearman: 30 * ratio, archer: 10 * ratio, swordsman: 10 * ratio };
        return (['N', 'E', 'S', 'W'] as const).map((side) => {
          const log = fight(terrain, attacker, defender, side, 'r1');
          const a = unitTotal(log.attackerAfter);
          const d = unitTotal(log.defenderAfter);
          expect(log.outcome).toBe(ratio === 1 ? 'defender_won' : 'attacker_won');
          expect(d).toBeLessThanOrEqual(35);
          if (ratio === 1 || ratio === 1.2) expect(a).toBeLessThan(unitTotal(attacker) * 0.6);
          if (ratio === 1.7) expect(a).toBeGreaterThan(unitTotal(attacker) * 0.65);
          return { side, ending: log.ending, tick: log.endTick, attackerSurvivors: a, defenderSurvivors: d };
        });
      });
      expect(results).toMatchSnapshot();
    },
  );

  it('replays the 38 vs 37 forest wipe from the real playtest as a fighting withdrawal', () => {
    // Round-one report: all 38 attackers lost, only 4 of 37 defenders lost.
    const log = fight(
      'forest',
      { spearman: 30, swordsman: 8 },
      { spearman: 25, archer: 12 },
      'S',
      'battle:52617594-b47e-4bcf-ba32-0e355294ec00',
    );
    expect(log.ending).toBe('retreat');
    expect(unitTotal(log.attackerAfter)).toBeGreaterThan(0);
    expect(unitTotal(log.defenderAfter)).toBeLessThan(33);
  });
});
