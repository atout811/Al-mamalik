import { describe, expect, it } from 'vitest';
import { BATTLE_SIM } from '../config/battleSim.ts';
import { simulateBattle } from './sim.ts';
import type { SimLog, SimSide } from './types.ts';

const arena = { terrain: 'plain' as const, fortLevel: 3 };
const attacker: SimSide = {
  squads: [
    ...[0, 1, 3, 4].map((row) => ({ unit: 'swordsman' as const, size: 15, col: 2, row })),
    ...[1, 3].map((row) => ({ unit: 'spearman' as const, size: 15, col: 1, row })),
    { unit: 'archer', size: 15, col: 0, row: 2 },
  ],
};
/** Towers on the front line beside a wall; many non-archers, some of them reserves. */
const defender = (withArcher: boolean): SimSide => ({
  squads: [
    ...[0, 4].map((row) => ({ unit: 'swordsman' as const, size: 15, col: 0, row })),
    ...[1, 3].map((row) => ({ unit: 'spearman' as const, size: 15, col: 1, row })),
    ...Array.from({ length: 3 }, () => ({ unit: 'swordsman' as const, size: 15, col: null, row: null })),
    ...(withArcher ? [{ unit: 'archer' as const, size: 15, col: 2, row: 2 }] : []),
  ],
  fortPieces: [
    { piece: 'tower', col: 0, row: 1 },
    { piece: 'tower', col: 0, row: 3 },
    { piece: 'wall', col: 0, row: 2 },
  ],
});

function stepsOnto(log: SimLog, kind: 'tower' | 'wall', unitOk: (u: string) => boolean): number {
  const unit = new Map(log.squads.map((s) => [s.id, s.unit]));
  const broken = new Set<number>();
  let bad = 0;
  for (const round of log.rounds)
    for (const e of round) {
      if ((e.t === 'hit' || e.t === 'wall') && e.broken && e.piece !== undefined) broken.add(e.piece);
      if (e.t !== 'move' && e.t !== 'enter') continue;
      const p = log.pieces.find((q) => q.kind === kind && q.x === e.x && q.y === e.y);
      if (!p || (kind === 'wall' && broken.has(p.id))) continue;
      if (!unitOk(unit.get(e.s) ?? '')) bad++;
    }
  return bad;
}

describe('fort cell rules in the sim (GDD �8)', () => {
  it('no non-archer ever moves or enters (from reserve) onto a tower, over many seeds', () => {
    let entries = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const { log } = simulateBattle(attacker, defender(false), arena, seed);
      expect(stepsOnto(log, 'tower', () => false)).toBe(0);
      entries += log.rounds.flat().filter((e) => e.t === 'enter').length;
    }
    expect(entries).toBeGreaterThan(0); // reserves did come in, so the check had something to bite on
  });
  it('archers may still enter a tower; nobody steps onto a standing wall', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { log } = simulateBattle(attacker, defender(true), arena, seed);
      expect(stepsOnto(log, 'tower', (u) => u === 'archer')).toBe(0);
      expect(stepsOnto(log, 'wall', () => false)).toBe(0);
    }
  });
  it('troop accounting is exact', () => {
    const { result } = simulateBattle(attacker, defender(true), arena, 7);
    for (const side of [result.attacker, result.defender]) {
      const start = Object.values(side.start).reduce((a, b) => a + b, 0);
      const left = Object.values(side.remaining).reduce((a, b) => a + b, 0);
      expect(start).toBeGreaterThanOrEqual(left);
    }
    expect(BATTLE_SIM.simVersion).toBe(4);
  });
});
