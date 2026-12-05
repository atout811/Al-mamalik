/**
 * Seed sweeps: the balance promises of GDD §8, checked over hundreds of seeds. When a tuning change breaks one
 * of these, fix the numbers in `config/battleSim.ts`, not the thresholds here.
 */
import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, type BattleSimConfig, type SimTerrain } from '../config/battleSim.ts';
import { block, careless, standardArmy } from './scenarios.ts';
import { relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimResult, SimSide } from './types.ts';

const SEEDS = 500;

function sweep(
  attacker: SimSide,
  defender: SimSide,
  terrain: SimTerrain = 'plain',
  cfg: BattleSimConfig = BATTLE_SIM,
  seeds = SEEDS,
): SimResult[] {
  return Array.from(
    { length: seeds },
    (_, i) => simulateBattle(attacker, defender, { terrain }, `sweep-${i}`, cfg).result,
  );
}
const winRate = (results: SimResult[]): number =>
  results.filter((r) => r.winner === 'attacker').length / results.length;
const mean = (results: SimResult[], f: (r: SimResult) => number): number =>
  results.reduce((s, r) => s + f(r), 0) / results.length;
const sum = (counts: Record<string, number>): number => Object.values(counts).reduce((a, b) => a + b, 0);
/** Soldiers a side lost or saw run away. */
const casualties = (side: 'attacker' | 'defender') => (r: SimResult) => sum(r[side].lost) + sum(r[side].fled);
const hold = (side: SimSide): SimSide => ({
  ...side,
  squads: side.squads.map((s) => ({ ...s, order: 'hold' })),
});
const noCounters: BattleSimConfig = { ...BATTLE_SIM, counterMultiplier: 1 };

describe('the 90% rule (GDD §8)', () => {
  it('lands near-equal armies near 50/50', () => {
    expect(winRate(sweep(standardArmy(), standardArmy()))).toBeGreaterThan(0.4);
    expect(winRate(sweep(standardArmy(), standardArmy()))).toBeLessThan(0.6);
    expect(winRate(sweep(block('levy', 15), block('levy', 15)))).toBeGreaterThan(0.4);
    expect(winRate(sweep(block('levy', 15), block('levy', 15)))).toBeLessThan(0.6);
  });

  it('lets a 15% stronger army win at least 90% of seeds, on either side', () => {
    expect(winRate(sweep(standardArmy(1.15), standardArmy()))).toBeGreaterThanOrEqual(0.9);
    expect(winRate(sweep(standardArmy(), standardArmy(1.15)))).toBeLessThanOrEqual(0.1);
  });

  it('lets a smarter formation of the same troops win at least 90% of seeds', () => {
    expect(winRate(sweep(standardArmy(), careless()))).toBeGreaterThanOrEqual(0.9);
    expect(winRate(sweep(careless(), standardArmy()))).toBeLessThanOrEqual(0.1);
  });
});

describe('counters (×1.5)', () => {
  const pairs = [
    ['spearman', 'swordsman'],
    ['swordsman', 'archer'],
    ['archer', 'spearman'],
  ] as const;
  for (const [strong, weak] of pairs) {
    it(`${strong} beat ${weak}, and the counter is why`, () => {
      const withCounter = winRate(sweep(block(strong, 15), block(weak, 15), 'plain', BATTLE_SIM, 200));
      const without = winRate(sweep(block(strong, 15), block(weak, 15), 'plain', noCounters, 200));
      expect(withCounter).toBeGreaterThanOrEqual(0.9);
      expect(withCounter - without).toBeGreaterThan(0.15);
      // From the other side of the board too.
      expect(
        winRate(sweep(block(weak, 15), block(strong, 15), 'plain', BATTLE_SIM, 200)),
      ).toBeLessThanOrEqual(0.1);
    });
  }
});

describe('fort pieces', () => {
  const legal = (s: SimSide): SimSide => ({
    ...s,
    squads: relocateIllegalSquads(s.squads, s.fortPieces ?? []),
  });

  const fenced: SimSide = {
    ...standardArmy(),
    fortPieces: [1, 2, 3].map((row) => ({ piece: 'fence' as const, col: 0, row })),
  };
  // The standard army as a player would set it behind a wall: melee man the wall from the row behind it,
  // an archer mans the tower, the rest stand further back. Nobody stands on a wall (GDD §8).
  const walled: SimSide = legal({
    squads: [
      { unit: 'levy', size: 20, col: 0, row: 0 },
      { unit: 'levy', size: 20, col: 0, row: 4 },
      { unit: 'archer', size: 15, col: 1, row: 1 },
      { unit: 'spearman', size: 15, col: 1, row: 2 },
      { unit: 'swordsman', size: 15, col: 1, row: 3 },
      { unit: 'swordsman', size: 15, col: 2, row: 1 },
      { unit: 'healer', size: 8, col: 2, row: 2 },
      { unit: 'archer', size: 15, col: 2, row: 3 },
    ],
    fortPieces: [
      { piece: 'wall', col: 0, row: 1 },
      { piece: 'wall', col: 0, row: 2 },
      { piece: 'wall', col: 0, row: 3 },
      { piece: 'tower', col: 1, row: 1 },
    ],
  });

  it('a fence turns an even fight towards the defender', () => {
    expect(winRate(sweep(standardArmy(), fenced))).toBeLessThan(
      winRate(sweep(standardArmy(), standardArmy())) - 0.15,
    );
  });

  it('a wall needs a much bigger army, and gives way to one', () => {
    expect(winRate(sweep(standardArmy(1.15), walled))).toBeLessThan(0.1);
    expect(winRate(sweep(standardArmy(1.5), walled))).toBeGreaterThanOrEqual(0.9);
  });

  it('swordsmen and levy break walls; archers barely scratch them', () => {
    const wall: SimSide = { squads: [], fortPieces: [{ piece: 'wall', col: 0, row: 2 }] };
    const guard = (unit: 'levy' | 'spearman'): SimSide => ({
      ...wall,
      squads: [{ unit, size: 30, col: 1, row: 2, order: 'hold' }],
    });
    const broken = (attacker: SimSide) =>
      mean(sweep(attacker, guard('spearman'), 'plain', BATTLE_SIM, 100), (r) => r.brokenPieces.length);
    expect(broken(block('swordsman', 15))).toBeGreaterThan(0.9);
    expect(broken(block('levy', 20))).toBeGreaterThan(0.9);
    const archerWall = sweep(hold(block('archer', 15, 1)), guard('levy'), 'plain', BATTLE_SIM, 100);
    expect(mean(archerWall, (r) => r.brokenPieces.length)).toBeLessThan(0.1);
  });

  it('nobody may stand on a wall: the squad behind it mans it, never steps onto it, and never routs', () => {
    const onWall: SimSide = {
      squads: [{ unit: 'spearman', size: 10, col: 0, row: 1 }],
      fortPieces: [{ piece: 'wall', col: 0, row: 1 }],
    };
    expect(() => simulateBattle(standardArmy(), onWall, { terrain: 'plain' }, 'x')).toThrow(RangeError);
    let routsBehindStanding = 0;
    for (let i = 0; i < 200; i++) {
      const { log } = simulateBattle(standardArmy(1.5), walled, { terrain: 'plain' }, `man-${i}`);
      const pos = new Map(log.squads.map((s) => [s.id, { x: s.x, y: s.y, side: s.side }]));
      const wallHp = new Map(log.pieces.filter((p) => p.kind === 'wall').map((p) => [p.id, p]));
      const broken = new Set<number>();
      const standingWallAt = (x: number | null, y: number | null): boolean =>
        [...wallHp.values()].some((p) => p.x === x && p.y === y && !broken.has(p.id));
      for (const round of log.rounds) {
        for (const e of round) {
          if ('broken' in e && e.broken && 'piece' in e) broken.add(e.piece as number);
          if (e.t === 'move') {
            expect(standingWallAt(e.x, e.y)).toBe(false);
            const was = pos.get(e.s);
            if (was) pos.set(e.s, { ...was, x: e.x, y: e.y });
          }
          if (e.t === 'rout') {
            const p = pos.get(e.s);
            if (p && p.side === 'defender' && p.x !== null && standingWallAt(p.x - 1, p.y))
              routsBehindStanding++;
          }
        }
      }
    }
    expect(routsBehindStanding).toBe(0);
  });

  it('archers behind a wall take fewer arrows', () => {
    const behind = (pieces: SimSide['fortPieces']): number => {
      const defender: SimSide = {
        squads: [{ unit: 'archer', size: 15, col: 1, row: 2, order: 'hold' }],
        ...(pieces && { fortPieces: pieces }),
      };
      const results = sweep(hold(block('archer', 15, 0)), defender, 'plain', BATTLE_SIM, 100);
      return mean(results, (r) => r.rounds);
    };
    // Rounds the lone archer squad survives under fire: longer behind a wall.
    expect(behind([{ piece: 'wall', col: 0, row: 2 }])).toBeGreaterThan(behind(undefined) * 1.4);
  });

  it('a tower adds reach and damage to the archer on it', () => {
    const tower = (on: boolean) => {
      const defender: SimSide = {
        squads: [{ unit: 'archer', size: 15, col: 2, row: 2, order: 'hold' }],
        ...(on && { fortPieces: [{ piece: 'tower' as const, col: 2, row: 2 }] }),
      };
      return mean(sweep(block('swordsman', 10), defender, 'plain', BATTLE_SIM, 100), casualties('attacker'));
    };
    expect(tower(true)).toBeGreaterThan(tower(false) * 1.2);
  });
});

describe('terrain', () => {
  const corners: SimSide = {
    squads: [
      { unit: 'levy', size: 20, col: 0, row: 0, order: 'hold' },
      { unit: 'levy', size: 20, col: 0, row: 4, order: 'hold' },
    ],
  };
  const archers = hold(block('archer', 15, 1));

  it('forest trees shield from arrows', () => {
    const rounds = (t: SimTerrain) => mean(sweep(archers, corners, t, BATTLE_SIM, 200), (r) => r.rounds);
    expect(rounds('forest')).toBeGreaterThan(rounds('plain') * 1.4);
  });

  it('mountain rocks and the river slow an assault on archers', () => {
    const lost = (t: SimTerrain) => {
      const results = sweep(block('swordsman', 15), archers, t, BATTLE_SIM, 300);
      return { win: winRate(results), lost: mean(results, casualties('attacker')) };
    };
    const plain = lost('plain');
    for (const t of ['mountain', 'river'] as const) {
      const rough = lost(t);
      expect(rough.win).toBeLessThan(plain.win - 0.15);
      expect(rough.lost).toBeGreaterThan(plain.lost);
    }
  });

  it('keeps mirror battles fair on every terrain', () => {
    for (const t of ['forest', 'mountain', 'river'] as const) {
      const rate = winRate(sweep(standardArmy(), standardArmy(), t, BATTLE_SIM, 300));
      expect(rate).toBeGreaterThan(0.35);
      expect(rate).toBeLessThan(0.65);
    }
  });
});

describe('joint attack (GDD §10)', () => {
  it('gives the attacker a real edge', () => {
    const joint = winRate(sweep({ ...standardArmy(), jointAttack: true }, standardArmy()));
    expect(joint).toBeGreaterThan(winRate(sweep(standardArmy(), standardArmy())) + 0.2);
  });
});
