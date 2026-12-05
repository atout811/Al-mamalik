import { afterEach, describe, expect, it, vi } from 'vitest';
import { BATTLE_SIM } from '../config/battleSim.ts';
import { block, careless, standardArmy } from './scenarios.ts';
import { checkFortPieces, simulateBattle } from './sim.ts';
import type { SimEvent, SimLog, SimSide } from './types.ts';

const plain = { terrain: 'plain' } as const;
const events = (log: SimLog): SimEvent[] => log.rounds.flat();

describe('simulateBattle: determinism', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives the same log for the same input and seed', () => {
    const a = simulateBattle(standardArmy(), careless(), { terrain: 'forest' }, 'same');
    const b = simulateBattle(standardArmy(), careless(), { terrain: 'forest' }, 'same');
    expect(b).toEqual(a);
    expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
  });

  it('gives a different battle for a different seed', () => {
    const a = simulateBattle(standardArmy(), standardArmy(), plain, 'one').log;
    const b = simulateBattle(standardArmy(), standardArmy(), plain, 'two').log;
    expect(JSON.stringify(b.rounds)).not.toBe(JSON.stringify(a.rounds));
  });

  it('accepts a numeric seed', () => {
    expect(simulateBattle(standardArmy(), standardArmy(), plain, 42)).toEqual(
      simulateBattle(standardArmy(), standardArmy(), plain, 42),
    );
  });

  it('never calls Math.random', () => {
    vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random used');
    });
    expect(() => simulateBattle(standardArmy(), standardArmy(), { terrain: 'river' }, 'x')).not.toThrow();
  });
});

describe('simulateBattle: log and result', () => {
  const { result, log } = simulateBattle(standardArmy(1.2), standardArmy(), plain, 'log');

  it('tags the format and lays out the board', () => {
    expect(log.sim_version).toBe(BATTLE_SIM.simVersion);
    expect(log.board).toEqual(BATTLE_SIM.board);
    expect(log.squads).toHaveLength(16);
    // Attacker front (col 0) sits at x = cols-1; defender front at x = cols+gap.
    expect(log.squads[1]).toMatchObject({ side: 'attacker', unit: 'swordsman', x: 2, y: 1 });
    expect(log.squads[9]).toMatchObject({ side: 'defender', unit: 'swordsman', x: 5, y: 1 });
    expect(log.summary).toEqual(result);
  });

  it('accounts for every soldier', () => {
    for (const side of [result.attacker, result.defender]) {
      for (const unit of Object.keys(side.start) as (keyof typeof side.start)[]) {
        expect((side.remaining[unit] ?? 0) + (side.fled[unit] ?? 0) + (side.lost[unit] ?? 0)).toBe(
          side.start[unit] ?? 0,
        );
        expect(side.lost[unit] ?? 0).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('ends when a side is wiped, within the round limit', () => {
    expect(result.reason).toBe('wiped');
    expect(log.rounds.length).toBe(result.rounds);
    expect(result.rounds).toBeLessThanOrEqual(BATTLE_SIM.maxRounds);
    const loser = result.winner === 'attacker' ? result.defender : result.attacker;
    expect(Object.values(loser.remaining).every((n) => n === 0)).toBe(true);
  });

  it('logs moves, hits, crits and deaths', () => {
    const kinds = new Set(events(log).map((e) => e.t));
    expect(kinds).toContain('move');
    expect(kinds).toContain('hit');
    expect(kinds).toContain('die');
    let crits = 0;
    for (let i = 0; i < 20; i++) {
      crits += events(simulateBattle(standardArmy(), standardArmy(), plain, `crit-${i}`).log).filter(
        (e) => e.t === 'hit' && e.crit,
      ).length;
    }
    expect(crits).toBeGreaterThan(0);
  });

  it('routs broken squads now and then', () => {
    let routs = 0;
    for (let i = 0; i < 30; i++) {
      routs += events(simulateBattle(standardArmy(), standardArmy(), plain, `rout-${i}`).log).filter(
        (e) => e.t === 'rout',
      ).length;
    }
    expect(routs).toBeGreaterThan(0);
  });
});

describe('simulateBattle: rules', () => {
  it('lets the defender hold when the round limit passes', () => {
    const cfg = { ...BATTLE_SIM, maxRounds: 2 };
    const { result } = simulateBattle(standardArmy(), standardArmy(), plain, 't', cfg);
    expect(result).toMatchObject({ winner: 'defender', reason: 'timeout', rounds: 2 });
  });

  it('gives an empty region to the attacker at once', () => {
    const { result, log } = simulateBattle(standardArmy(), { squads: [] }, plain, 'e');
    expect(result).toMatchObject({ winner: 'attacker', reason: 'undefended', rounds: 0 });
    expect(log.rounds).toEqual([]);
  });

  it('sends reserves into the cells of the fallen', () => {
    const attacker: SimSide = {
      squads: [
        { unit: 'swordsman', size: 4, col: 0, row: 2 },
        { unit: 'swordsman', size: 20, col: null, row: null },
      ],
    };
    const { log } = simulateBattle(attacker, block('spearman', 15), plain, 'r');
    expect(log.squads[1]).toMatchObject({ x: null, y: null });
    const enter = events(log).find((e) => e.t === 'enter');
    expect(enter).toMatchObject({ t: 'enter', s: 1, x: 2, y: 2 });
  });

  it('puts an all-reserve side on its front line', () => {
    const reserves: SimSide = { squads: [{ unit: 'levy', size: 10, col: null, row: null }] };
    const { log } = simulateBattle(standardArmy(), reserves, plain, 'z');
    expect(log.rounds[0]?.[0]).toEqual({ t: 'enter', s: 8, x: 5, y: 2 });
  });

  it('makes archers shoot healers first', () => {
    const attacker = block('archer', 10, 0);
    const defender: SimSide = {
      squads: [
        { unit: 'levy', size: 20, col: 0, row: 1, order: 'hold' },
        { unit: 'healer', size: 5, col: 1, row: 1, order: 'hold' },
      ],
    };
    const { log } = simulateBattle(attacker, defender, plain, 'h');
    const firstHits = (log.rounds[0] ?? []).filter((e) => e.t === 'hit');
    expect(firstHits.length).toBeGreaterThan(0);
    for (const h of firstHits) expect(h).toMatchObject({ to: 5 });
  });

  it('lets healers restore wounded neighbours', () => {
    const defender: SimSide = {
      squads: [
        { unit: 'spearman', size: 15, col: 0, row: 2, order: 'hold' },
        { unit: 'healer', size: 8, col: 1, row: 2, order: 'hold' },
      ],
    };
    const { log } = simulateBattle(block('swordsman', 10), defender, plain, 'heal');
    const heal = events(log).find((e) => e.t === 'heal');
    expect(heal).toMatchObject({ t: 'heal', s: 5, to: 4 });
  });

  it('lets a focus order pick its target', () => {
    const attacker: SimSide = {
      squads: [{ unit: 'archer', size: 10, col: 2, row: 2, order: { focus: 'spearman' } }],
    };
    const defender: SimSide = {
      squads: [
        { unit: 'levy', size: 10, col: 0, row: 2, order: 'hold' },
        { unit: 'spearman', size: 10, col: 0, row: 3, order: 'hold' },
      ],
    };
    const { log } = simulateBattle(attacker, defender, { terrain: 'plain' }, 'f');
    const hit = events(log).find((e) => e.t === 'hit' && e.s === 0);
    // Both are in reach at the same distance once the archer walks up: the order decides, not the seed.
    expect(hit).toMatchObject({ to: 2 });
  });

  it('keeps a squad on hold in place', () => {
    const attacker: SimSide = { squads: [{ unit: 'swordsman', size: 10, col: 2, row: 0, order: 'hold' }] };
    const { log } = simulateBattle(attacker, block('levy', 5), plain, 'hold');
    expect(events(log).filter((e) => e.t === 'move' && e.s === 0)).toEqual([]);
    expect(events(log).some((e) => e.t === 'hit' && e.s === 0)).toBe(true);
  });

  it('marks counter hits', () => {
    const { log } = simulateBattle(block('spearman', 15), block('swordsman', 15), plain, 'c');
    expect(events(log).some((e) => e.t === 'hit' && e.s < 4 && e.counter)).toBe(true);
  });

  it('rejects bad input', () => {
    const bad =
      (side: SimSide, who: 'a' | 'd' = 'a') =>
      () =>
        who === 'a'
          ? simulateBattle(side, standardArmy(), plain, 's')
          : simulateBattle(standardArmy(), side, plain, 's');
    const squad = { unit: 'levy' as const, size: 5, col: 0, row: 0 };
    expect(bad({ squads: [] })).toThrow(/no squads/);
    expect(
      bad({ squads: Array.from({ length: 9 }, (_, i) => ({ ...squad, col: null, row: null, size: i + 1 })) }),
    ).toThrow(/more than 8/);
    expect(bad({ squads: [{ ...squad, size: 0 }] })).toThrow(/size/);
    expect(bad({ squads: [{ ...squad, size: 1.5 }] })).toThrow(/size/);
    expect(bad({ squads: [{ ...squad, col: null }] })).toThrow(/both be null/);
    expect(bad({ squads: [{ ...squad, col: 3 }] })).toThrow(/off the board/);
    expect(bad({ squads: [{ ...squad, row: 5 }] })).toThrow(/off the board/);
    expect(bad({ squads: [squad, squad] })).toThrow(/two squads/);
    expect(bad({ squads: [{ ...squad, unit: 'cavalry' as 'levy' }] })).toThrow(/unknown unit/);
    expect(bad({ squads: [squad], fortPieces: [{ piece: 'fence', col: 0, row: 0 }] })).toThrow(
      /belong to the defender/,
    );
    expect(bad({ squads: [squad], fortPieces: [{ piece: 'moat' as 'fence', col: 0, row: 0 }] }, 'd')).toThrow(
      /unknown fort piece/,
    );
    expect(bad({ squads: [squad], fortPieces: [{ piece: 'wall', col: 0, row: 7 }] }, 'd')).toThrow(
      /off the board/,
    );
    const twice = { piece: 'wall' as const, col: 0, row: 1 };
    expect(bad({ squads: [squad], fortPieces: [twice, twice] }, 'd')).toThrow(/two fort pieces/);
    expect(() =>
      simulateBattle(
        standardArmy(),
        { squads: [squad], fortPieces: [twice] },
        { terrain: 'plain', fortLevel: 1 },
        's',
      ),
    ).toThrow(/too many wall/);
  });
});

describe('checkFortPieces', () => {
  it('checks pieces against the fort level', () => {
    expect(checkFortPieces(0, [])).toBeNull();
    expect(checkFortPieces(1, [{ piece: 'fence', col: 0, row: 0 }])).toBeNull();
    expect(checkFortPieces(1, [{ piece: 'fence', col: 1, row: 0 }])).toMatch(/front line/);
    expect(checkFortPieces(1, [{ piece: 'tower', col: 1, row: 0 }])).toMatch(/too many tower/);
    expect(
      checkFortPieces(2, [
        { piece: 'wall', col: 0, row: 0 },
        { piece: 'tower', col: 1, row: 1 },
      ]),
    ).toBeNull();
    expect(checkFortPieces(9, [])).toMatch(/unknown fort level/);
    expect(checkFortPieces(0)).toBeNull();
  });
});
