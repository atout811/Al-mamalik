import { describe, expect, it } from 'vitest';
import { EXPEDITION_RULES } from '../config/ruins.ts';
import {
  availableRuinPuzzles,
  computeExpeditionCharges,
  getRuinPuzzle,
  ruinGuardiansToSquads,
  spendExpeditionCharge,
  type ExpeditionChargeState,
} from './ruins.ts';
import { simulateCombatRanks } from '../battle/ranks/sim.ts';
import { BATTLE_PLANS, planFormation } from '../formation/battlePlans.ts';
import { autoFormationRanks, toCombatRanksSide } from '../formation/formationRanks.ts';
import { RUIN_LEVELS } from '../config/ruins.ts';

const HOUR = 60 * 60 * 1000;

describe('Banked Expedition Charges & PvE Tactical Ranks Ruins (Rule 3 fairness)', () => {
  it('caps at 2 charges and regenerates 1 every 12 real hours', () => {
    const t0 = 1_000_000;
    expect(computeExpeditionCharges(0, t0, t0 + 11 * HOUR).charges).toBe(0);
    expect(computeExpeditionCharges(0, t0, t0 + 12 * HOUR).charges).toBe(1);
    expect(computeExpeditionCharges(0, t0, t0 + 24 * HOUR).charges).toBe(2);
    expect(computeExpeditionCharges(0, t0, t0 + 100 * HOUR).charges).toBe(EXPEDITION_RULES.baseCap);
  });

  it('gives 2-visit/day players 100% parity with hourly grinders', () => {
    const t0 = 0;
    const spent1 = spendExpeditionCharge(2, t0, t0);
    expect(spent1?.charges).toBe(1);
    const spent2 = spendExpeditionCharge(
      (spent1 as ExpeditionChargeState).charges,
      (spent1 as ExpeditionChargeState).updatedAtMs,
      t0,
    );
    expect(spent2?.charges).toBe(0);
    expect(spendExpeditionCharge(0, (spent2 as ExpeditionChargeState).updatedAtMs, t0 + 1 * HOUR)).toBeNull();
    expect(
      computeExpeditionCharges(0, (spent2 as ExpeditionChargeState).updatedAtMs, t0 + 24 * HOUR).charges,
    ).toBe(2);
  });

  it('converts every Ruin Puzzle into a deterministic 80-vs-100 Tactical Ranks battle with its trap', () => {
    const era1 = availableRuinPuzzles(1);
    const era2 = availableRuinPuzzles(2);
    expect(era1.length).toBe(2);
    expect(era2.length).toBe(3);
    for (const puzzle of era2) {
      const guardianTotal = puzzle.guardianSquads.reduce((s, g) => s + g.count, 0);
      const playerTotal = Object.values(puzzle.playerRoster).reduce((s, n) => s + (n ?? 0), 0);
      expect(guardianTotal).toBe(100);
      expect(playerTotal).toBe(80);
    }

    const puzzle = getRuinPuzzle('phalanx_tomb');
    const defender = ruinGuardiansToSquads(puzzle);
    const attacker = toCombatRanksSide(
      autoFormationRanks(puzzle.playerRoster, puzzle.terrain, 'flank'),
      RUIN_LEVELS,
    );
    const runA = simulateCombatRanks(
      { attacker, defender, terrain: puzzle.terrain, seed: 'ruin-test-1' },
      undefined,
      puzzle.trap ? { defenderTrap: puzzle.trap } : undefined,
    );
    const runB = simulateCombatRanks(
      { attacker, defender, terrain: puzzle.terrain, seed: 'ruin-test-1' },
      undefined,
      puzzle.trap ? { defenderTrap: puzzle.trap } : undefined,
    );
    expect(runA.log.sim_version).toBe(15);
    expect(runA.log).toEqual(runB.log);
  });

  it.each(availableRuinPuzzles(2).map((p) => [p.id, p] as const))(
    '%s is winnable with a ready-made plan, but not with any plan',
    async (_id, puzzle) => {
      const defender = ruinGuardiansToSquads(puzzle);
      const wins: number[] = [];
      for (const plan of BATTLE_PLANS) {
        // Lets vitest's worker messages through.
        await new Promise<void>((done) => setTimeout(done, 0));
        const attacker = toCombatRanksSide(
          planFormation(puzzle.playerRoster, puzzle.terrain, plan.id),
          RUIN_LEVELS,
        );
        const won = Array.from({ length: 12 }, (_, i) =>
          simulateCombatRanks(
            { attacker, defender, terrain: puzzle.terrain, seed: `ru${i}` },
            undefined,
            puzzle.trap ? { defenderTrap: puzzle.trap } : undefined,
          ),
        ).filter((r) => r.result.winner === 'attacker').length;
        wins.push(won);
      }
      expect(Math.max(...wins), puzzle.id).toBeGreaterThanOrEqual(6);
      expect(Math.min(...wins), puzzle.id).toBeLessThanOrEqual(5);
    },
    240_000,
  );
});
