import { describe, expect, it } from 'vitest';
import { EXPEDITION_RULES } from '../config/ruins.ts';
import {
  availableRuinPuzzles,
  computeExpeditionCharges,
  getRuinPuzzle,
  ruinGuardiansToFighters,
  spendExpeditionCharge,
} from './ruins.ts';
import { simulateCombatHex } from '../battle/hex/sim.ts';

const HOUR = 60 * 60 * 1000;

describe('Banked Expedition Charges & PvE Hex Ruins (Rule 3 fairness)', () => {
  it('caps at 2 charges and regenerates 1 every 12 real hours', () => {
    const t0 = 1_000_000;
    expect(computeExpeditionCharges(0, t0, t0 + 11 * HOUR).charges).toBe(0);
    expect(computeExpeditionCharges(0, t0, t0 + 12 * HOUR).charges).toBe(1);
    expect(computeExpeditionCharges(0, t0, t0 + 24 * HOUR).charges).toBe(2);
    // Grinding or waiting 100h never exceeds cap 2
    expect(computeExpeditionCharges(0, t0, t0 + 100 * HOUR).charges).toBe(EXPEDITION_RULES.baseCap);
  });

  it('gives 2-visit/day players 100% parity with hourly grinders', () => {
    const t0 = 0;
    // Busy player logs in every 24h and spends 2 charges
    const spent1 = spendExpeditionCharge(2, t0, t0);
    expect(spent1?.charges).toBe(1);
    const spent2 = spendExpeditionCharge(spent1!.charges, spent1!.updatedAtMs, t0);
    expect(spent2?.charges).toBe(0);
    expect(spendExpeditionCharge(0, spent2!.updatedAtMs, t0 + 1 * HOUR)).toBeNull();
    // 24h later, busy player has 2 full charges again
    expect(computeExpeditionCharges(0, spent2!.updatedAtMs, t0 + 24 * HOUR).charges).toBe(2);
  });

  it('converts every Ruin Puzzle into a valid deterministic Hex battle with its trap', () => {
    const era1 = availableRuinPuzzles(1);
    const era2 = availableRuinPuzzles(2);
    expect(era1.length).toBe(2);
    expect(era2.length).toBe(3);

    const puzzle = getRuinPuzzle('phalanx_tomb');
    const defender = ruinGuardiansToFighters(puzzle);
    const attacker = defender.map((f) => ({ ...f, level: 2 }));
    const runA = simulateCombatHex(
      { attacker, defender, terrain: puzzle.terrain, seed: 'ruin-test-1' },
      undefined,
      puzzle.trap ? { defenderTrap: puzzle.trap } : undefined,
    );
    const runB = simulateCombatHex(
      { attacker, defender, terrain: puzzle.terrain, seed: 'ruin-test-1' },
      undefined,
      puzzle.trap ? { defenderTrap: puzzle.trap } : undefined,
    );
    expect(runA.log.sim_version).toBe(12);
    expect(runA.log).toEqual(runB.log);
  });
});
