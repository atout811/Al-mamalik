import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, SIM_UNITS, type SimTerrain } from '../config/battleSim.ts';
import { normalizeSquads } from './normalize.ts';
import { block, careless, standardArmy } from './scenarios.ts';
import { relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimSide } from './types.ts';

const norm = (s: SimSide) => normalizeSquads(s, 8);
const mixed = norm(standardArmy());
const fortPieces: SimSide['fortPieces'] = [
  ...[1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
  { piece: 'tower', col: 1, row: 1 },
];
const fort: SimSide = {
  ...mixed,
  squads: relocateIllegalSquads(mixed.squads, fortPieces ?? []),
  fortPieces,
};
const scenarios = {
  equal: [mixed, mixed],
  plus15A: [norm(standardArmy(1.15)), mixed],
  plus15D: [mixed, norm(standardArmy(1.15))],
  plus50A: [norm(standardArmy(1.5)), mixed],
  fort50: [norm(standardArmy(1.5)), fort],
  smartA: [mixed, norm(careless())],
  smartD: [norm(careless()), mixed],
  swords: [norm(block('swordsman', 30)), norm(block('swordsman', 30))],
  counter: [norm(block('spearman', 30)), norm(block('swordsman', 30))],
  counterReverse: [norm(block('swordsman', 30)), norm(block('spearman', 30))],
} satisfies Record<string, [SimSide, SimSide]>;

describe('isolated target reservation experiment', () => {
  it('compares predicted overkill avoidance on held-out seeds and preserves accounting', () => {
    const report = [];
    const seeds = 200;
    const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];
    for (const reserveTargets of [false, true])
      for (const terrain of terrains)
        for (const [scenario, [a, d]] of Object.entries(scenarios)) {
          const cfg = {
            ...BATTLE_SIM,
            maxSquads: 42,
            simVersion: 30 + Number(reserveTargets),
            experiment: { reserveTargets },
          };
          let wins = 0,
            timeout = 0,
            skippedA = 0,
            skippedD = 0,
            lossA = 0,
            lossD = 0;
          for (let seed = 0; seed < seeds; seed++) {
            const { result, diagnostics } = simulateBattle(a, d, { terrain }, `targets-heldout-${seed}`, cfg);
            if (!diagnostics) throw new Error('Missing diagnostics');
            wins += Number(result.winner === 'attacker');
            timeout += Number(result.reason === 'timeout');
            skippedA += diagnostics.skippedAttacks.attacker;
            skippedD += diagnostics.skippedAttacks.defender;
            const sum = (v: Record<string, number>) => Object.values(v).reduce((n, x) => n + x, 0);
            lossA += sum(result.attacker.lost) / sum(result.attacker.start);
            lossD += sum(result.defender.lost) / sum(result.defender.start);
            for (const side of [result.attacker, result.defender])
              for (const u of SIM_UNITS)
                if (side.start[u] !== side.lost[u] + side.fled[u] + side.remaining[u])
                  throw new Error('Troop accounting failed');
          }
          report.push({
            reserveTargets,
            terrain,
            scenario,
            win: (100 * wins) / seeds,
            timeout: (100 * timeout) / seeds,
            skippedA: +(skippedA / seeds).toFixed(2),
            skippedD: +(skippedD / seeds).toFixed(2),
            lossA: Math.round((100 * lossA) / seeds),
            lossD: Math.round((100 * lossD) / seeds),
          });
        }
    console.table(
      report.filter((r) => r.terrain === 'plain' || r.scenario === 'fort50' || r.scenario === 'swords'),
    );
    expect(report).toHaveLength(80);
    expect(BATTLE_SIM.experiment).toBeUndefined();
  }, 120_000);
});
