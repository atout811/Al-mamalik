import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_HEX } from '../../config/battleSimHex.ts';
import { hexCellToOwnFrame, simulateCombatHex } from './sim.ts';
import type { CombatV6Fighter } from './types.ts';
import { isCombatHexLog } from '../effectV6.ts';
import type { RelicId, TrapId } from '../../config/loadoutV12.ts';

function sampleArmy(level = 2): CombatV6Fighter[] {
  const layout: Array<{ type: CombatV6Fighter['type']; c: number; r: number }> = [
    { type: 'shieldbearer', c: 1, r: 6 },
    { type: 'shieldbearer', c: 3, r: 6 },
    { type: 'shieldbearer', c: 5, r: 6 },
    { type: 'halberdier', c: 2, r: 6 },
    { type: 'halberdier', c: 4, r: 6 },
    { type: 'cavalry', c: 0, r: 7 },
    { type: 'cavalry', c: 6, r: 7 },
    { type: 'archer', c: 1, r: 8 },
    { type: 'archer', c: 3, r: 8 },
    { type: 'archer', c: 5, r: 8 },
    { type: 'sapper', c: 2, r: 9 },
    { type: 'hakim', c: 4, r: 9 },
  ];
  return layout.map((l) => {
    const pos = hexCellToOwnFrame(l.c, l.r);
    return { type: l.type, level, x: pos.x, y: pos.y };
  });
}

describe('sim_version 12 — 1 Trap + 1 Relic on Hex', () => {
  it('keeps sim_version 11 completely untouched when no loadout is passed', () => {
    const army = sampleArmy(2);
    const { log } = simulateCombatHex({
      attacker: army,
      defender: army,
      terrain: 'plain',
      seed: 'v11-freeze',
    });
    expect(log.sim_version).toBe(11);
    expect(isCombatHexLog(log)).toBe(true);
    expect(log.events.some((e) => e.k === 'trap' || e.k === 'relic')).toBe(false);
  });

  it('emits sim_version 12 deterministically with relic and trap events', () => {
    const army = sampleArmy(2);
    const loadout = {
      attackerRelic: 'mirage_veil' as RelicId,
      defenderRelic: 'iron_tether' as RelicId,
      defenderTrap: { id: 'quicksand_sigil' as TrapId, c: 3, r: 5 },
    };
    const a = simulateCombatHex(
      { attacker: army, defender: army, terrain: 'plain', seed: 'v12-det' },
      undefined,
      loadout,
    );
    const b = simulateCombatHex(
      { attacker: army, defender: army, terrain: 'plain', seed: 'v12-det' },
      undefined,
      loadout,
    );
    expect(a.log.sim_version).toBe(12);
    expect(isCombatHexLog(a.log)).toBe(true);
    expect(a.log).toEqual(b.log);
    expect(a.log.events.filter((e) => e.k === 'relic').length).toBe(2);
    expect(a.log.events.filter((e) => e.k === 'trap').length).toBeLessThanOrEqual(1);
  });

  it('keeps paired-seed relic & trap balance within <=15% swing from a ~50% mirror base (both sides)', () => {
    const army = sampleArmy(2);
    // Symmetric mirror baseline (defenderEdge = 1.0) so base win rate sits in 45-55%
    const evenCfg = { ...BATTLE_SIM_HEX, defenderEdge: 1.0 };
    const N = 200;
    let baseWins = 0;
    for (let i = 0; i < N; i++) {
      const r = simulateCombatHex(
        { attacker: army, defender: army, terrain: 'plain', seed: `pair-${i}` },
        evenCfg,
      );
      if (r.result.winner === 'attacker') baseWins++;
    }
    const baseRate = baseWins / N;
    expect(baseRate).toBeGreaterThanOrEqual(0.42);
    expect(baseRate).toBeLessThanOrEqual(0.58);

    // Check every Relic on BOTH attacker and defender
    for (const relic of ['mirage_veil', 'iron_tether', 'ember_banner'] as const) {
      for (const side of ['attacker', 'defender'] as const) {
        let wins = 0;
        for (let i = 0; i < N; i++) {
          const r = simulateCombatHex(
            { attacker: army, defender: army, terrain: 'plain', seed: `pair-${i}` },
            evenCfg,
            side === 'attacker' ? { attackerRelic: relic } : { defenderRelic: relic },
          );
          if (r.result.winner === 'attacker') wins++;
        }
        const delta = Math.abs(wins / N - baseRate);
        expect(delta, `${side} ${relic} delta=${delta.toFixed(3)}`).toBeLessThanOrEqual(0.15);
      }
    }

    // Check every single-use Defender Trap
    for (const trapId of ['quicksand_sigil', 'oil_rune', 'mirror_ward'] as const) {
      let wins = 0;
      for (let i = 0; i < N; i++) {
        const r = simulateCombatHex(
          { attacker: army, defender: army, terrain: 'plain', seed: `pair-${i}` },
          evenCfg,
          { defenderTrap: { id: trapId, c: 3, r: 5 } },
        );
        if (r.result.winner === 'attacker') wins++;
      }
      const delta = Math.abs(wins / N - baseRate);
      expect(delta, `trap ${trapId} delta=${delta.toFixed(3)}`).toBeLessThanOrEqual(0.15);
    }
  });
});
