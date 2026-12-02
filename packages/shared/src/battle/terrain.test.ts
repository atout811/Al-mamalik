/**
 * Terrain rules (GDD §8 "الأرض"): each rule has a measurable effect, the ford matters, and a clearly better
 * army still wins 90% of seeds on every terrain.
 */
import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, type BattleSimConfig, type SimTerrain } from '../config/battleSim.ts';
import { block, careless, standardArmy } from './scenarios.ts';
import { simulateBattle } from './sim.ts';
import { fordRow, terrainCellEffects } from './terrain.ts';
import type { SimArena, SimEvent, SimResult, SimSide } from './types.ts';

const run = (
  a: SimSide,
  d: SimSide,
  arena: SimArena,
  n: number,
  cfg: BattleSimConfig = BATTLE_SIM,
): SimResult[] => Array.from({ length: n }, (_, i) => simulateBattle(a, d, arena, `terr-${i}`, cfg).result);
const winRate = (rs: SimResult[]): number => rs.filter((r) => r.winner === 'attacker').length / rs.length;
const mean = (rs: SimResult[], f: (r: SimResult) => number): number =>
  rs.reduce((s, r) => s + f(r), 0) / rs.length;
const sum = (c: Record<string, number>): number => Object.values(c).reduce((a, b) => a + b, 0);
const lost = (side: 'attacker' | 'defender') => (r: SimResult) => sum(r[side].lost) + sum(r[side].fled);
const hold = (s: SimSide): SimSide => ({ ...s, squads: s.squads.map((q) => ({ ...q, order: 'hold' })) });
const withRules = (o: Partial<BattleSimConfig['terrainRules']>): BattleSimConfig => ({
  ...BATTLE_SIM,
  terrainRules: { ...BATTLE_SIM.terrainRules, ...o },
});
const events = (a: SimSide, d: SimSide, arena: SimArena, seed = 'e'): SimEvent[] =>
  simulateBattle(a, d, arena, seed).log.rounds.flat();

/** Region keys whose ford is a given lane. */
const keyWithFord = (row: number): string => {
  for (let i = 0; i < 1000; i++) if (fordRow(`region-${i}`) === row) return `region-${i}`;
  throw new Error('no key');
};

describe('river', () => {
  const lane2: SimSide = { squads: [{ unit: 'swordsman', size: 30, col: 0, row: 2 }] };
  const guards: SimSide = hold({
    squads: [
      { unit: 'archer', size: 8, col: 1, row: 1, order: 'hold' },
      { unit: 'archer', size: 8, col: 1, row: 2, order: 'hold' },
      { unit: 'archer', size: 8, col: 1, row: 3, order: 'hold' },
    ],
  });

  it('the ford is per region, stable, and always on the board', () => {
    expect(fordRow('region-a')).toBe(fordRow('region-a'));
    const rows = new Set(Array.from({ length: 60 }, (_, i) => fordRow(`r${i}`)));
    expect(rows.size).toBe(BATTLE_SIM.board.rows);
    const { log } = simulateBattle(lane2, guards, { terrain: 'river', fordKey: 'region-a' }, 's');
    expect(log.ford).toBe(fordRow('region-a'));
    expect(log.features.filter((f) => f.kind === 'water')).toHaveLength(BATTLE_SIM.board.rows - 1);
    expect(log.features.some((f) => f.kind === 'water' && f.y === log.ford)).toBe(false);
    expect(simulateBattle(lane2, guards, { terrain: 'plain' }, 's').log.ford).toBeUndefined();
  });

  it('wading costs rounds and leaves wade, dry and hit(wet) events; the ford has none', () => {
    const water = events(lane2, guards, { terrain: 'river', fordKey: keyWithFord(0) });
    const wade = water.find((e) => e.t === 'wade');
    expect(wade).toMatchObject({ t: 'wade', delay: BATTLE_SIM.waterDelay });
    expect(water.some((e) => e.t === 'dry')).toBe(true);
    expect(water.some((e) => e.t === 'ford')).toBe(false);

    const ford = events(lane2, guards, { terrain: 'river', fordKey: keyWithFord(2) });
    expect(ford.some((e) => e.t === 'ford')).toBe(true);
    expect(ford.some((e) => e.t === 'wade')).toBe(false);
    expect(ford.some((e) => e.t === 'hit' && e.wet)).toBe(false);
  });

  it('a squad in water deals 25% less', () => {
    // A spearman (reach 2) wading at x=3 hits a levy at x=5: same seed, same rolls, only the water number differs.
    const spear: SimSide = { squads: [{ unit: 'spearman', size: 20, col: 0, row: 2 }] };
    const levy: SimSide = { squads: [{ unit: 'levy', size: 40, col: 0, row: 2, order: 'hold' }] };
    const arena: SimArena = { terrain: 'river', fordKey: keyWithFord(0) };
    const firstWetHit = (cfg: BattleSimConfig): number => {
      const e = simulateBattle(spear, levy, arena, 'w', cfg).log.rounds.flat();
      const hit = e.find((x) => x.t === 'hit' && x.s === 0 && x.wet);
      return hit && hit.t === 'hit' ? hit.dmg : 0;
    };
    const wet = firstWetHit(BATTLE_SIM);
    const dry = firstWetHit(withRules({ waterDamage: 1 }));
    expect(wet).toBeGreaterThan(0);
    expect(wet / dry).toBeGreaterThan(0.7);
    expect(wet / dry).toBeLessThan(0.8);
  });

  it('the ford matters: the same attack wins far more often through it', () => {
    const through = (row: number) => run(lane2, guards, { terrain: 'river', fordKey: keyWithFord(row) }, 300);
    const ford = through(2);
    const water = through(0);
    expect(winRate(ford)).toBeGreaterThan(winRate(water) + 0.15);
    expect(mean(ford, lost('attacker'))).toBeLessThan(mean(water, lost('attacker')));
    // And a real army: the full attack is better off with the ford in its strongest lane.
    const army = (row: number) =>
      winRate(run(standardArmy(), standardArmy(), { terrain: 'river', fordKey: keyWithFord(row) }, 300));
    expect(Math.max(...[0, 1, 2, 3, 4].map(army))).toBeGreaterThan(Math.min(...[0, 1, 2, 3, 4].map(army)));
  });
});

describe('forest', () => {
  // Attacker archer at the back-left edge next to trees (x1,y1 touches the tree at x2,y0).
  const archer = (row: number, col = 1): SimSide => ({
    squads: [{ unit: 'archer', size: 15, col, row, order: 'hold' }],
  });

  it('an archer next to a tree sees one cell further', () => {
    // Defender levy at x=6 (col 1): 5 cells from the archer at x=1: out of reach on plain, in reach in forest.
    const target = hold({ squads: [{ unit: 'levy', size: 30, col: 1, row: 1 }] });
    const firstHit = (t: SimTerrain) => {
      const { log } = simulateBattle(archer(1), target, { terrain: t }, 'r');
      return log.rounds.findIndex((r) => r.some((e) => e.t === 'hit' && e.s === 0));
    };
    expect(firstHit('plain')).toBe(-1);
    expect(firstHit('forest')).toBe(0);
  });

  it('trees block arrows: cover flag, and an archer next to a tree takes far less', () => {
    const attackers = hold({ squads: [{ unit: 'archer', size: 15, col: 1, row: 1 }] });
    const defender = hold({ squads: [{ unit: 'archer', size: 40, col: 0, row: 1 }] });
    const forest = run(attackers, defender, { terrain: 'forest' }, 150);
    const plain = run(attackers, defender, { terrain: 'plain' }, 150);
    expect(mean(forest, lost('defender'))).toBeLessThan(mean(plain, lost('defender')) * 0.85);
    const flagged = events(attackers, defender, { terrain: 'forest' }).filter(
      (e) => e.t === 'hit' && e.cover,
    );
    expect(flagged.length).toBeGreaterThan(0);
    // Off the trees, no cover.
    const open = hold({ squads: [{ unit: 'archer', size: 15, col: 0, row: 2 }] });
    expect(
      events(hold({ squads: [{ unit: 'archer', size: 15, col: 1, row: 1 }] }), open, {
        terrain: 'forest',
      }).some((e) => e.t === 'hit' && e.to === 1 && e.cover),
    ).toBe(false);
  });

  it('the tree-cover number is what does it', () => {
    const attackers = hold({ squads: [{ unit: 'archer', size: 15, col: 1, row: 1 }] });
    const defender = hold({ squads: [{ unit: 'archer', size: 40, col: 0, row: 1 }] });
    const taken = (cfg: BattleSimConfig) =>
      mean(run(attackers, defender, { terrain: 'forest' }, 150, cfg), lost('defender'));
    expect(taken(withRules({ treeArcherCover: 1 }))).toBeGreaterThan(taken(BATTLE_SIM) * 1.1);
  });
});

describe('mountain', () => {
  const defenders = (col: number): SimSide => ({
    squads: [1, 2, 3].map((row) => ({ unit: 'archer' as const, size: 15, col, row, order: 'hold' as const })),
  });
  const attack = block('swordsman', 15);

  it('defender archers on the back column deal +20% and the hit is flagged', () => {
    const dmg = (cfg: BattleSimConfig) =>
      mean(run(attack, defenders(2), { terrain: 'mountain' }, 200, cfg), lost('attacker'));
    expect(dmg(BATTLE_SIM)).toBeGreaterThan(dmg(withRules({ highGroundDamage: 1 })) * 1.05);
    const hits = events(attack, defenders(2), { terrain: 'mountain' }).filter((e) => e.t === 'hit' && e.high);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('only defenders, only archers, only on mountain, only in the back', () => {
    const highHits = (a: SimSide, d: SimSide, t: SimTerrain) =>
      events(a, d, { terrain: t }).filter((e) => e.t === 'hit' && e.high).length;
    expect(highHits(attack, defenders(2), 'plain')).toBe(0);
    expect(highHits(attack, defenders(1), 'mountain')).toBe(0);
    expect(highHits(hold(block('archer', 15, 2)), hold(block('swordsman', 15)), 'mountain')).toBe(0);
  });

  it('rocks still funnel the gap into 3 lanes', () => {
    const rocks = BATTLE_SIM.terrain.mountain.filter((f) => f.kind === 'rock');
    expect(new Set(rocks.map((f) => f.y))).toEqual(new Set([1, 3]));
    const open = [0, 1, 2, 3, 4].filter((y) => !rocks.some((f) => f.y === y));
    expect(open).toEqual([0, 2, 4]);
  });
});

describe('plain', () => {
  it('has no modifiers', () => {
    expect(terrainCellEffects('plain')).toEqual([]);
    const e = events(standardArmy(), standardArmy(), { terrain: 'plain' });
    expect(e.some((x) => x.t === 'wade' || x.t === 'ford' || x.t === 'dry')).toBe(false);
    expect(e.some((x) => x.t === 'hit' && (x.cover || x.high || x.wet))).toBe(false);
  });
});

describe('terrainCellEffects', () => {
  it('river: water on every lane but the ford, with Arabic text', () => {
    const fx = terrainCellEffects('river', 'region-a');
    const ford = fordRow('region-a');
    expect(fx.filter((c) => c.effect === 'water')).toHaveLength(4);
    expect(fx.filter((c) => c.effect === 'ford').map((c) => c.y)).toEqual([ford]);
    for (const c of fx) expect(c.text).toMatch(/[\u0600-\u06FF]/);
    expect(fx.every((c) => c.side === null)).toBe(true);
  });

  it('forest: tree cells and the cells beside them; mountain: rocks and defender high ground', () => {
    const forest = terrainCellEffects('forest');
    expect(forest.some((c) => c.effect === 'tree' && c.side === 'defender')).toBe(true);
    expect(forest.some((c) => c.effect === 'tree_near' && c.side === 'attacker' && c.col === 1)).toBe(true);
    const mt = terrainCellEffects('mountain');
    expect(mt.filter((c) => c.effect === 'rock')).toHaveLength(4);
    const high = mt.filter((c) => c.effect === 'high_ground');
    expect(high).toHaveLength(BATTLE_SIM.board.rows);
    expect(high.every((c) => c.side === 'defender' && c.col === 2)).toBe(true);
  });
});

describe('the 90% rule on every terrain', () => {
  const terrains: SimArena[] = [
    { terrain: 'forest' },
    { terrain: 'mountain' },
    ...[0, 1, 2, 3, 4].map((row) => ({ terrain: 'river' as const, fordKey: keyWithFord(row) })),
  ];
  for (const arena of terrains) {
    const name = arena.terrain === 'river' ? `river (ford ${fordRow(arena.fordKey)})` : arena.terrain;
    it(`${name}: a 15% stronger army wins 90%, a smarter formation wins 90%, either side`, () => {
      const n = 300;
      expect(winRate(run(standardArmy(1.15), standardArmy(), arena, n))).toBeGreaterThanOrEqual(0.9);
      expect(winRate(run(standardArmy(), standardArmy(1.15), arena, n))).toBeLessThanOrEqual(0.1);
      expect(winRate(run(standardArmy(), careless(), arena, n))).toBeGreaterThanOrEqual(0.9);
      expect(winRate(run(careless(), standardArmy(), arena, n))).toBeLessThanOrEqual(0.1);
    });
  }
});
