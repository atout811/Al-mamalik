import { describe, expect, it, vi } from 'vitest';
import { BATTLE_SIM_HEX } from '../../config/battleSimHex.ts';
import { V6X_TERRAINS, type V6xTerrain, type V6xType } from '../../config/battleSimHex.ts';
import { autoFormationV6, toCombatV6Side } from '../../formation/formationV6.ts';
import { isAnyCombatV6Log, isCombatHexLog } from '../effectV6.ts';
import type { CombatV6Input } from './types.ts';
import { hexCellDist, hexCellToOwnFrame, ownFrameToHexCell, simulateCombatHex } from './sim.ts';

const FULL_COUNTS: Partial<Record<V6xType, number>> = {
  shieldbearer: 2,
  swordsman: 2,
  halberdier: 2,
  cavalry: 2,
  archer: 2,
  sapper: 1,
  hakim: 1,
};

function makeInput(seed: string, terrain: V6xTerrain = 'plain', atkLv = 2, defLv = 2): CombatV6Input {
  const f = autoFormationV6(FULL_COUNTS);
  const lv = (n: number) =>
    Object.fromEntries(Object.keys(FULL_COUNTS).map((k) => [k, n])) as Partial<Record<V6xType, number>>;
  return {
    attacker: toCombatV6Side(f, lv(atkLv), 'attacker'),
    defender: toCombatV6Side(f, lv(defLv), 'defender'),
    terrain,
    seed,
  };
}

describe('Combat Hex primary simulator (sim_version 11)', () => {
  it('tags logs with sim_version 11, type-guards cleanly, and is deterministic for the same seed', () => {
    const a = simulateCombatHex(makeInput('hex-seed-1', 'plain'));
    const b = simulateCombatHex(makeInput('hex-seed-1', 'plain'));
    expect(a.log.sim_version).toBe(11);
    expect(isCombatHexLog(a.log)).toBe(true);
    expect(isAnyCombatV6Log(a.log)).toBe(true);
    expect(a.log).toEqual(b.log);
    expect(a.result).toEqual(b.result);
    const c = simulateCombatHex(makeInput('hex-seed-2', 'plain'));
    expect(c.log.events).not.toEqual(a.log.events);
  });

  it('never calls Math.random during simulation', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random forbidden');
    });
    try {
      const { result } = simulateCombatHex(makeInput('no-math-random', 'forest'));
      expect(['attacker', 'defender']).toContain(result.winner);
    } finally {
      random.mockRestore();
    }
  });

  it('maps every hex deploy cell round-trip through ownFrame coordinates', () => {
    for (let r = 6; r < 10; r++) {
      for (let c = 0; c < 7; c++) {
        const pt = hexCellToOwnFrame(c, r);
        const back = ownFrameToHexCell(pt.x, pt.y, new Set());
        expect(back).toEqual({ c, r });
      }
    }
  });

  it('respects unit levels 1..4 and defender edge', () => {
    let highWins = 0;
    for (let i = 0; i < 30; i++) {
      if (simulateCombatHex(makeInput(`lv-${i}`, 'plain', 4, 1)).result.winner === 'attacker') highWins++;
    }
    expect(highWins).toBeGreaterThan(22);

    let defEdgeWins = 0;
    let flatDefWins = 0;
    const flatCfg = { ...BATTLE_SIM_HEX, defenderEdge: 1 };
    for (let i = 0; i < 80; i++) {
      if (simulateCombatHex(makeInput(`edge-${i}`)).result.winner === 'defender') defEdgeWins++;
      if (simulateCombatHex(makeInput(`edge-${i}`), flatCfg).result.winner === 'defender') flatDefWins++;
    }
    expect(defEdgeWins).toBeGreaterThan(flatDefWins);
  });

  it('runs all 4 terrains and keeps every move 1 cell with no shared cells', () => {
    for (const terrain of V6X_TERRAINS) {
      const { log, result } = simulateCombatHex(makeInput(`ter-${terrain}`, terrain));
      expect(log.terrain).toBe(terrain);
      expect(result.attacker.start).toBe(12);
      expect(result.defender.start).toBe(12);
      expect(result.attacker.remaining + result.attacker.lost).toBe(12);
      expect(result.defender.remaining + result.defender.lost).toBe(12);
      const at = new Map<string, number>();
      const pos = new Map<number, string>();
      const set = (id: number, c: number, r: number) => {
        const k = `${c},${r}`;
        expect(at.has(k)).toBe(false);
        const old = pos.get(id);
        if (old) at.delete(old);
        at.set(k, id);
        pos.set(id, k);
      };
      for (const u of log.units) set(u.id, u.c, u.r);
      for (const e of log.events) {
        if (e.k === 'move' || e.k === 'push') expect(hexCellDist(e.from, e.to)).toBe(1);
        if (e.k === 'move' || e.k === 'charge' || e.k === 'push') set(e.s, e.to.c, e.to.r);
        if (e.k === 'death') at.delete(pos.get(e.s) as string);
      }
    }
  });
});
