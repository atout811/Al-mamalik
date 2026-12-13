import { describe, expect, it } from 'vitest';
import type { SimTerrain } from '../../config/battleSim.ts';
import { buildArenaV5 } from './arena.ts';
import { simulateBattleV5 } from './sim.ts';
import { layoutSide, mirror, mixedSpecs } from './testkit.ts';

/**
 * Side-swap fairness (SIMULATED): equal mixed armies, each placed as the point reflection of the other, on
 * four different regions per terrain and 50 seeds each. The geometry is nearly point-symmetric, so any
 * attacker win rate far from one half would mean the ground favours a side by accident. The defender wins
 * timeouts by design (as in V4), but battles here end by cohesion break long before the limit.
 */
const TERRAINS: SimTerrain[] = ['plain', 'river', 'forest', 'mountain'];
const KEYS = 4;
const SEEDS = 50;

describe('Combat V5 side-swap fairness (SIMULATED)', () => {
  for (const terrain of TERRAINS) {
    it(`${terrain}: mirrored equal armies split about evenly over ${KEYS * SEEDS} seeds`, () => {
      let attackerWins = 0;
      let timeouts = 0;
      for (let k = 0; k < KEYS; k++) {
        const arena = buildArenaV5({ terrain, key: `fair-${k}` });
        const a = layoutSide(arena, 'attacker', mixedSpecs(180, 12));
        const d = mirror(arena, a);
        for (let i = 0; i < SEEDS; i++) {
          const { result } = simulateBattleV5({ squads: a }, { squads: d }, arena, `s${k}-${i}`);
          if (result.winner === 'attacker') attackerWins++;
          if (result.reason === 'timeout') timeouts++;
        }
      }
      const rate = attackerWins / (KEYS * SEEDS);
      expect(rate).toBeGreaterThan(0.3);
      expect(rate).toBeLessThan(0.7);
      expect(timeouts / (KEYS * SEEDS)).toBeLessThan(0.1);
    }, 120_000);
  }
});
