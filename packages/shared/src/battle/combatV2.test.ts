/**
 * Combat V2 live ruleset (`BATTLE_SIM_V2`, owner decision 2026-12-05): cohesion + the catapult, chosen per season.
 * The default `BATTLE_SIM` is untouched (goldens in `golden.test.ts`); these tests pin the V2 contract.
 */
import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, BATTLE_SIM_V2, CATAPULT, battleSimFor } from '../config/battleSim.ts';
import { squadMayStandOn } from './placement.ts';
import { simulateBattle } from './sim.ts';
import { standardArmy } from './scenarios.ts';
import type { SimSide, SimSquadInput } from './types.ts';

const sq = (
  unit: SimSquadInput['unit'],
  size: number,
  col: number | null,
  row: number | null,
  order?: 'hold',
): SimSquadInput => ({ unit, size, col, row, ...(order && { order }) });
const plain = { terrain: 'plain' } as const;
const tower = [{ piece: 'tower' as const, col: 1, row: 1 }];
const wallPieces = [
  ...[1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
  { piece: 'tower' as const, col: 1, row: 1 },
];

describe('Combat V2 ruleset', () => {
  it('is its own version, picked by the season flag; the default stays version 4', () => {
    expect(BATTLE_SIM.simVersion).toBe(4);
    expect(BATTLE_SIM_V2.simVersion).toBe(5);
    expect(battleSimFor(false)).toBe(BATTLE_SIM);
    expect(battleSimFor(undefined)).toBe(BATTLE_SIM);
    expect(battleSimFor(true)).toBe(BATTLE_SIM_V2);
    expect(BATTLE_SIM_V2.experiment?.siege).toBe(CATAPULT);
    expect(BATTLE_SIM_V2.experiment?.cohesionParams).toEqual({ casualtyK: 1.6, pursuit: 0.05, wallStart: 0 });
  });

  it('the default ruleset rejects a catapult squad; V2 accepts it', () => {
    const a: SimSide = { squads: [sq('catapult', 5, 0, 2)] };
    const d: SimSide = { squads: [sq('levy', 10, 0, 2)] };
    expect(() => simulateBattle(a, d, plain, 1)).toThrow(/unknown unit/);
    expect(() => simulateBattle(d, a, plain, 1)).toThrow(/unknown unit/);
    expect(simulateBattle(a, d, plain, 1, BATTLE_SIM_V2).log.sim_version).toBe(5);
  });

  it('a default battle has no cohesion or break events; a V2 battle has them and can end broken', () => {
    const a = standardArmy();
    const d = { squads: standardArmy().squads.slice(0, 3) };
    const base = simulateBattle(a, d, plain, 'v2-a');
    expect(base.log.sim_version).toBe(4);
    expect(base.log.rounds.flat().some((e) => e.t === 'cohesion' || e.t === 'break')).toBe(false);
    expect(base.result.reason).not.toBe('broken');

    let broke = 0;
    for (let i = 0; i < 12; i++) {
      const { log, result } = simulateBattle(a, d, plain, `v2-${i}`, BATTLE_SIM_V2);
      const events = log.rounds.flat();
      expect(events.some((e) => e.t === 'cohesion')).toBe(true);
      if (result.reason === 'broken') {
        broke++;
        expect(events.filter((e) => e.t === 'break')).toHaveLength(1);
      }
    }
    expect(broke).toBeGreaterThan(0);
  });

  it('accounts for every soldier, catapults included, and is deterministic', () => {
    const a: SimSide = {
      squads: [
        sq('swordsman', 20, 0, 2),
        sq('archer', 15, 1, 1),
        sq('healer', 8, 1, 3),
        sq('catapult', 5, 2, 2),
        sq('catapult', 5, 2, 1),
      ],
    };
    const d: SimSide = {
      squads: [sq('spearman', 20, 0, 2), sq('levy', 20, 0, 1), sq('archer', 15, 1, 2)],
      fortPieces: [
        { piece: 'wall', col: 0, row: 3 },
        { piece: 'wall', col: 0, row: 4 },
        { piece: 'tower', col: 1, row: 3 },
      ],
    };
    const run = () => simulateBattle(a, d, { terrain: 'mountain', fortLevel: 2 }, 'v2-acc', BATTLE_SIM_V2);
    const one = run();
    expect(run().log).toEqual(one.log);
    for (const side of [one.result.attacker, one.result.defender])
      for (const u of ['levy', 'swordsman', 'spearman', 'archer', 'healer', 'catapult'] as const)
        expect((side.remaining[u] ?? 0) + (side.fled[u] ?? 0) + (side.lost[u] ?? 0)).toBe(side.start[u] ?? 0);
    expect(one.result.attacker.start.catapult).toBe(10);
  });

  it('placement: the catapult never stands on a tower or a wall, fine on a fence', () => {
    expect(squadMayStandOn('catapult', 'tower')).toBe(false);
    expect(squadMayStandOn('catapult', 'wall')).toBe(false);
    expect(squadMayStandOn('catapult', 'fence')).toBe(true);
    expect(() =>
      simulateBattle(
        { squads: [sq('levy', 10, 0, 2)] },
        { squads: [sq('catapult', 5, 1, 1)], fortPieces: tower },
        plain,
        1,
        BATTLE_SIM_V2,
      ),
    ).toThrow(/only archers can stand on a tower/);
  });

  it('minimum range: it cannot strike a target closer than minRange', () => {
    const a: SimSide = { squads: [sq('catapult', 5, 0, 2)] };
    const d: SimSide = { squads: [sq('levy', 40, 0, 2, 'hold')] }; // distance 3
    const struck = (siege: typeof CATAPULT) =>
      simulateBattle(a, d, plain, 3, {
        ...BATTLE_SIM_V2,
        experiment: { ...BATTLE_SIM_V2.experiment, siege },
      }).log.rounds[0]?.some((e) => e.t === 'hit' && e.s === 0);
    expect(struck(CATAPULT)).toBe(true);
    expect(struck({ ...CATAPULT, minRange: 4 })).toBe(false);
  });

  it('slow: it moves only on every second round', () => {
    const near = { ...CATAPULT, stats: { ...CATAPULT.stats, range: 1 } };
    const { log } = simulateBattle(
      { squads: [sq('catapult', 5, 0, 2)] },
      { squads: [sq('levy', 60, 0, 2, 'hold')] },
      plain,
      5,
      { ...BATTLE_SIM_V2, experiment: { ...BATTLE_SIM_V2.experiment, siege: near } },
    );
    const moved = log.rounds.slice(0, 4).map((r) => r.some((e) => e.t === 'move' && e.s === 0));
    expect(moved).toEqual([false, true, false, true]);
  });

  it('targets the archer on a tower first, else the squad behind a wall (hitting the wall hard)', () => {
    const firstHit = (defender: SimSquadInput[]) =>
      simulateBattle(
        { squads: [sq('catapult', 5, 0, 2)] },
        { squads: defender, fortPieces: wallPieces },
        plain,
        9,
        BATTLE_SIM_V2,
      ).log.rounds[0]?.find((e) => e.t === 'hit' && e.s === 0);
    const withTower = firstHit([sq('swordsman', 15, 1, 2), sq('archer', 15, 1, 1)]);
    expect(withTower && withTower.t === 'hit' && withTower.to).toBe(2);
    const noTower = firstHit([sq('swordsman', 15, 1, 2), sq('levy', 15, 2, 4)]);
    expect(noTower && noTower.t === 'hit' && noTower.to).toBe(1);
    expect(noTower && noTower.t === 'hit' && (noTower.pieceDmg ?? 0) > noTower.dmg).toBe(true);
  });

  it('archers shoot a catapult right after healers', () => {
    const shot = (defender: SimSquadInput[]) => {
      const e = simulateBattle(
        { squads: [sq('archer', 15, 0, 2, 'hold')] },
        { squads: defender },
        plain,
        4,
        BATTLE_SIM_V2,
      ).log.rounds[0]?.find((x) => x.t === 'hit' && x.s === 0);
      return e && e.t === 'hit' ? e.to : -1;
    };
    expect(shot([sq('levy', 20, 0, 2), sq('catapult', 5, 1, 3)])).toBe(2);
    expect(shot([sq('levy', 20, 0, 2), sq('catapult', 5, 1, 3), sq('healer', 6, 1, 1)])).toBe(3);
  });

  it('turns toward the nearest enemy instead of marching to an empty back corner', () => {
    const a: SimSide = {
      squads: [sq('catapult', 5, 2, 2, 'hold'), sq('archer', 8, 1, 2, 'hold')],
    };
    const d: SimSide = { squads: [sq('levy', 32, 0, 0)] };
    const { log } = simulateBattle(a, d, plain, 'no-corner-wander', BATTLE_SIM_V2);
    const defMoves = log.rounds
      .flat()
      .filter(
        (e): e is Extract<(typeof log.rounds)[number][number], { t: 'move' }> => e.t === 'move' && e.s === 2,
      );
    expect(defMoves.length).toBeGreaterThan(0);
    // Defender starts at (5, 0) and must step down in row (y > 0) toward the attackers on row 2, never park at (0, 0).
    expect(defMoves.some((m) => m.y > 0)).toBe(true);
    expect(defMoves.some((m) => m.x === 0 && m.y === 0)).toBe(false);
  });

  it('V2 towers can break under fire, dropping surviving archers to the ground without tower bonuses', () => {
    const a: SimSide = {
      squads: [
        sq('archer', 30, 0, 1, 'hold'),
        sq('catapult', 5, 1, 2, 'hold'),
        sq('catapult', 5, 1, 3, 'hold'),
      ],
    };
    const d: SimSide = {
      squads: [sq('archer', 40, 1, 1)],
      fortPieces: [{ piece: 'tower', col: 1, row: 1 }],
    };
    const { log, result } = simulateBattle(a, d, plain, 'tower-break', BATTLE_SIM_V2);
    const breakRound = log.rounds.findIndex((r) => r.some((e) => e.t === 'hit' && e.piece === 0 && e.broken));
    expect(breakRound).toBeGreaterThanOrEqual(0);
    expect(result.brokenPieces).toContain(0);
    // Once the tower breaks, the archer is no longer sheltered by it (no pieceDmg on later hits).
    const archerId = log.squads.find((s) => s.side === 'defender' && s.unit === 'archer')?.id ?? -1;
    const laterHits = log.rounds
      .slice(breakRound + 1)
      .flat()
      .filter((e) => e.t === 'hit' && e.to === archerId);
    expect(laterHits.length).toBeGreaterThan(0);
    for (const h of laterHits) if (h.t === 'hit') expect(h.piece).toBeUndefined();
  });

  it('archers lose tower range (+1) and auto-hold once their tower breaks', () => {
    // Defender archer on col 2 (x=7) with tower: distance to x=2 is 5 (reachable only with tower +1 range).
    const a: SimSide = {
      squads: [
        sq('levy', 80, 0, 1, 'hold'),
        sq('catapult', 5, 0, 2, 'hold'),
        sq('catapult', 5, 0, 3, 'hold'),
      ],
    };
    const d: SimSide = {
      squads: [sq('archer', 25, 2, 1)],
      fortPieces: [{ piece: 'tower', col: 2, row: 1 }],
    };
    const { log } = simulateBattle(a, d, plain, 'tower-drop-range', BATTLE_SIM_V2);
    const archerId = log.squads.find((s) => s.side === 'defender')?.id ?? -1;
    const breakRound = log.rounds.findIndex((r) => r.some((e) => e.t === 'hit' && e.piece === 0 && e.broken));
    expect(breakRound).toBeGreaterThanOrEqual(0);
    // While the tower stood, the archer hit from x=7 without moving; after it broke, the archer had to step forward.
    expect(log.rounds[0]?.some((e) => e.t === 'hit' && e.s === archerId)).toBe(true);
    expect(log.rounds[0]?.some((e) => e.t === 'move' && e.s === archerId)).toBe(false);
    const movedAfter = log.rounds
      .slice(breakRound + 1)
      .some((r) => r.some((e) => e.t === 'move' && e.s === archerId));
    expect(movedAfter).toBe(true);
  });

  it('an empty tower is ignored by attackers and deals no damage', () => {
    const a: SimSide = { squads: [sq('swordsman', 15, 0, 1)] };
    const d: SimSide = {
      squads: [sq('levy', 15, 0, 3)],
      fortPieces: [{ piece: 'tower', col: 1, row: 1 }],
    };
    const { log, result } = simulateBattle(a, d, plain, 'empty-tower', BATTLE_SIM_V2);
    const towerHits = log.rounds.flat().filter((e) => (e.t === 'wall' || e.t === 'hit') && e.piece === 0);
    expect(towerHits).toHaveLength(0);
    expect(result.brokenPieces).toEqual([]);
  });
});
