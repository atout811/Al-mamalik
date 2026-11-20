import { describe, expect, it } from 'vitest';
import { simulateBattle } from './battle.ts';

const plains = { terrain: 'plains' } as const;

describe('simulateBattle', () => {
  it('is deterministic for the same seed', () => {
    const run = () => simulateBattle({ spearman: 40, archer: 20 }, {}, { swordsman: 30 }, plains, 'seed-1');
    expect(run()).toEqual(run());
  });

  it('matches the golden log', () => {
    const r = simulateBattle(
      { spearman: 30, swordsman: 10 },
      {},
      { spearman: 20, archer: 10 },
      plains,
      'golden',
    );
    expect(r).toMatchSnapshot();
  });

  it('keeps luck small: the stronger army wins whatever the seed', () => {
    for (let i = 0; i < 30; i++) {
      const r = simulateBattle({ swordsman: 60 }, {}, { swordsman: 40 }, plains, 's' + i);
      expect(r.result).toBe('attacker_won');
    }
  });

  it('lets counters win: archers beat infantry of equal count', () => {
    const r = simulateBattle({ archer: 30 }, {}, { spearman: 30 }, plains, 'x');
    expect(r.result).toBe('attacker_won');
  });

  it('gives the defender the terrain bonus', () => {
    const open = simulateBattle({ spearman: 50 }, {}, { spearman: 50 }, plains, 'm');
    const hill = simulateBattle({ spearman: 50 }, {}, { spearman: 50 }, { terrain: 'mountain' }, 'm');
    expect(hill.log.attackerAfter.spearman ?? 0).toBeLessThan(open.log.attackerAfter.spearman ?? 0);
    expect(hill.result).toBe('defender_won');
  });

  it('wins without a fight against an empty garrison', () => {
    const r = simulateBattle({ spearman: 5 }, {}, {}, plains, 'e');
    expect(r.result).toBe('attacker_won');
    expect(r.log.ending).toBe('no_defenders');
    expect(r.log.attackerAfter).toEqual({ spearman: 5 });
  });

  it('retreats at the loss line and the defender holds', () => {
    const r = simulateBattle({ spearman: 30 }, { retreatLossShare: 0.1 }, { swordsman: 30 }, plains, 'r');
    expect(r.log.ending).toBe('retreat');
    expect(r.result).toBe('defender_won');
  });
});
