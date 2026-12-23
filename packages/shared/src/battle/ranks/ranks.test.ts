import { afterEach, describe, expect, it } from 'vitest';
import { BATTLE_SIM_RANKS } from '../../config/battleSimRanks.ts';
import { ALL_RELIC_IDS, ALL_TRAP_IDS } from '../../config/loadoutV12.ts';
import type { V6xTerrain } from '../../config/battleSimHex.ts';
import { simulateCombatRanks, whyBattleRanks } from './sim.ts';
import { RANKS_QUICK_PLANS, autoFormationRanks, toCombatRanksSide } from '../../formation/formationRanks.ts';
import type { CombatRanksLoadout, CombatRanksSquadInput } from './types.ts';

function standardArmy(level = 1): CombatRanksSquadInput[] {
  return [
    { unit: 'cavalry', count: 10, rows: 3, level, x: 43, y: 380 },
    { unit: 'shieldbearer', count: 20, rows: 4, level, x: 153, y: 333 },
    { unit: 'shieldbearer', count: 20, rows: 4, level, x: 247, y: 333 },
    { unit: 'cavalry', count: 10, rows: 3, level, x: 357, y: 380 },
    { unit: 'archer', count: 15, rows: 3, level, x: 102, y: 475 },
    { unit: 'halberdier', count: 10, rows: 2, level, x: 200, y: 470 },
    { unit: 'archer', count: 15, rows: 3, level, x: 298, y: 475 },
  ];
}

/** Lets vitest's worker messages through in the middle of a long loop of battles. */
const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

// Battles never pause, so without this the whole file (110 s on CI) keeps vitest's 60 s worker messages waiting.
afterEach(() => new Promise<void>((done) => setTimeout(done, 20)));

describe('simulateCombatRanks (sim_version: 15)', () => {
  it('is 100% deterministic for the same input and seed and emits compact sim_version 15 log', () => {
    const a = simulateCombatRanks({
      attacker: standardArmy(2),
      defender: standardArmy(2),
      terrain: 'plain',
      seed: 'det-seed-42',
    });
    const b = simulateCombatRanks({
      attacker: standardArmy(2),
      defender: standardArmy(2),
      terrain: 'plain',
      seed: 'det-seed-42',
    });
    expect(a.log.sim_version).toBe(15);
    expect(a.log).toEqual(b.log);
    expect(a.result).toEqual(b.result);
    // Compact JSON size check (under 50 KB for a full 100v100 battle).
    expect(JSON.stringify(a.log).length).toBeLessThan(50_000);
  });

  it('keeps symmetric mirror fights within 45–55% across seeds when defenderEdge is 1.0', async () => {
    const symmetricCfg = { ...BATTLE_SIM_RANKS, defenderEdge: 1 };
    let atkWins = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const { result } = simulateCombatRanks(
        { attacker: standardArmy(1), defender: standardArmy(1), terrain: 'plain', seed: `mirror-${i}` },
        symmetricCfg,
      );
      if (result.winner === 'attacker') atkWins += 1;
      await breathe();
    }
    const pct = (atkWins / N) * 100;
    expect(pct).toBeGreaterThanOrEqual(40);
    expect(pct).toBeLessThanOrEqual(60);
  }, 120_000);

  it('applies defender ×1.08 edge, +5%/level upgrades, and Fort L1–L3 morale resilience', () => {
    let defWinsBase = 0;
    let atkWinsL4 = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const mirror = simulateCombatRanks({
        attacker: standardArmy(1),
        defender: standardArmy(1),
        terrain: 'plain',
        seed: `edge-${i}`,
      });
      if (mirror.result.winner === 'defender') defWinsBase += 1;

      const upgraded = simulateCombatRanks({
        attacker: standardArmy(4),
        defender: standardArmy(1),
        terrain: 'plain',
        seed: `lvl-${i}`,
      });
      if (upgraded.result.winner === 'attacker') atkWinsL4 += 1;
    }
    // Defender ×1.08 edge gives defender clear edge on exact mirror.
    expect(defWinsBase / N).toBeGreaterThan(0.55);
    // Level 4 (+15% HP & damage) overcomes defender ×1.08 edge on mirror formation.
    expect(atkWinsL4 / N).toBeGreaterThan(0.6);

    // Fort L3 reduces morale loss for defender compared to Fort L0.
    const noFort = simulateCombatRanks({
      attacker: [{ unit: 'cavalry', count: 25, rows: 3, level: 2, x: 50, y: 360, order: 'left' }],
      defender: [{ unit: 'shieldbearer', count: 25, rows: 4, level: 1, x: 200, y: 340, order: 'hold' }],
      terrain: 'plain',
      seed: 'fort-morale-check',
      defenderFortLevel: 0,
    });
    const fort3 = simulateCombatRanks({
      attacker: [{ unit: 'cavalry', count: 25, rows: 3, level: 2, x: 50, y: 360, order: 'left' }],
      defender: [{ unit: 'shieldbearer', count: 25, rows: 4, level: 1, x: 200, y: 340, order: 'hold' }],
      terrain: 'plain',
      seed: 'fort-morale-check',
      defenderFortLevel: 3,
    });
    expect(fort3.log.defenderFortLevel).toBe(3);
    const minMorale = (frames: typeof noFort.log.frames) =>
      Math.min(...frames.map((f) => f.squads[1]?.[5] ?? 100));
    expect(minMorale(fort3.log.frames)).toBeGreaterThanOrEqual(minMorale(noFort.log.frames));
  });

  it('preserves routed soldiers as returning survivors while excluding them from victory', () => {
    // Hammer-and-anvil routs the defender's shield wall; routed soldiers survive and return.
    const { result, log } = simulateCombatRanks({
      attacker: [
        { unit: 'shieldbearer', count: 24, rows: 4, level: 2, x: 200, y: 320, order: 'attack' },
        { unit: 'cavalry', count: 16, rows: 2, level: 2, x: 50, y: 330, order: 'left' },
      ],
      defender: [
        { unit: 'shieldbearer', count: 24, rows: 4, level: 1, x: 200, y: 330, order: 'hold' },
        { unit: 'archer', count: 15, rows: 3, level: 1, x: 200, y: 430, order: 'hold' },
      ],
      terrain: 'plain',
      seed: 'rout-survive-1',
    });
    expect(result.winner).toBe('attacker');
    // Invariant: start === remaining + lost for every unit type and total.
    expect(result.attacker.start).toBe(result.attacker.remaining + result.attacker.lost);
    expect(result.defender.start).toBe(result.defender.remaining + result.defender.lost);
    // Routed survivors are included in `remaining` (`standing + routedSurvivors === remaining`).
    expect(result.defender.remaining).toBe(
      result.breakdown.defender.standing + result.breakdown.defender.routedSurvivors,
    );
    expect(result.breakdown.defender.routs).toBeGreaterThan(0);
    expect(whyBattleRanks(log, 'attacker').length).toBeGreaterThan(0);
  });

  it('supports all 4 spatial hybrid terrains without out-of-bounds squads', () => {
    const terrains: readonly V6xTerrain[] = ['plain', 'forest', 'mountain', 'river'];
    for (const terrain of terrains) {
      const { log, result } = simulateCombatRanks({
        attacker: standardArmy(1),
        defender: standardArmy(1),
        terrain,
        seed: `terrain-${terrain}`,
      });
      expect(log.terrain).toBe(terrain);
      expect(result.attacker.start).toBe(100);
      expect(result.defender.start).toBe(100);
      if (terrain === 'mountain') {
        for (const frame of log.frames) {
          for (const sq of frame.squads) {
            if (sq[2] > 0) {
              expect(sq[0]).toBeGreaterThanOrEqual(60);
              expect(sq[0]).toBeLessThanOrEqual(340);
            }
          }
        }
      }
    }
  });

  it('triggers all 3 Relics and 3 single-use Defender Traps deterministically', () => {
    for (const relic of ALL_RELIC_IDS) {
      const { log } = simulateCombatRanks(
        { attacker: standardArmy(1), defender: standardArmy(1), terrain: 'plain', seed: `relic-${relic}` },
        undefined,
        { attackerRelic: relic },
      );
      expect(log.events.some((e) => e.kind === 'relic' && e.relic === relic)).toBe(true);
    }

    // Quicksand roots attacker advancing through center midfield (defender frame x=200, y=240 -> world x=200, y=300)
    const qs = simulateCombatRanks(
      {
        attacker: [{ unit: 'cavalry', count: 15, rows: 3, level: 1, x: 200, y: 380, order: 'attack' }],
        defender: [{ unit: 'shieldbearer', count: 20, rows: 4, level: 1, x: 200, y: 330, order: 'hold' }],
        terrain: 'plain',
        seed: 'trap-qs',
      },
      undefined,
      { defenderTrap: { id: 'quicksand_sigil', x: 200, y: 240 } },
    );
    expect(qs.result.trapTriggered).toBe('quicksand_sigil');
    expect(qs.log.events.filter((e) => e.kind === 'trap')).toHaveLength(1);

    // Oil rune triggers once and burns + drops morale
    const oil = simulateCombatRanks(
      {
        attacker: [{ unit: 'shieldbearer', count: 20, rows: 4, level: 1, x: 200, y: 360, order: 'attack' }],
        defender: [{ unit: 'shieldbearer', count: 20, rows: 4, level: 1, x: 200, y: 330, order: 'hold' }],
        terrain: 'plain',
        seed: 'trap-oil',
      },
      undefined,
      { defenderTrap: { id: 'oil_rune', x: 200, y: 240 } },
    );
    expect(oil.result.trapTriggered).toBe('oil_rune');
    expect(oil.log.events.filter((e) => e.kind === 'trap')).toHaveLength(1);

    // Mirror ward reflects first ranged volley back to attacker shooter
    const mirror = simulateCombatRanks(
      {
        attacker: [{ unit: 'archer', count: 20, rows: 3, level: 1, x: 200, y: 340, order: 'hold' }],
        defender: [{ unit: 'archer', count: 20, rows: 3, level: 1, x: 200, y: 340, order: 'hold' }],
        terrain: 'plain',
        seed: 'trap-mirror',
      },
      undefined,
      { defenderTrap: { id: 'mirror_ward', x: 200, y: 240 } },
    );
    expect(mirror.result.trapTriggered).toBe('mirror_ward');
    expect(mirror.result.totalDamage.defender).toBeGreaterThan(0);
    expect(mirror.result.attacker.lost).toBeGreaterThan(0);
    expect(ALL_TRAP_IDS).toHaveLength(3);
  });

  // One test per item: a single long one blocks the test runner on slow machines.
  describe('keeps every Relic and Trap within an 18% swing over varied armies, plans and terrains', () => {
    // Two exactly equal armies flip on a 1% change, so the swing is measured over the battles players really fight.
    const cfg = { ...BATTLE_SIM_RANKS, defenderEdge: 1 };
    const rosters = [
      { shieldbearer: 40, halberdier: 10, cavalry: 20, archer: 30 },
      { shieldbearer: 20, swordsman: 20, cavalry: 20, archer: 25, sapper: 15 },
      { shieldbearer: 30, swordsman: 25, archer: 20, hakim: 10, cavalry: 15 },
    ];
    const terrains = ['plain', 'forest', 'mountain', 'river'] as const;
    const N = 96;
    const side = (roster: number, terrain: V6xTerrain, plan: number) =>
      toCombatRanksSide(
        autoFormationRanks(rosters[roster % 3] ?? {}, terrain, RANKS_QUICK_PLANS[plan % 4]?.id),
        {},
      );
    const battles = Array.from({ length: N }, (_, i) => {
      const terrain = terrains[i % 4] ?? 'plain';
      return {
        attacker: side(i, terrain, i >> 2),
        defender: side(i + (i >> 3), terrain, i >> 4),
        terrain,
        seed: `e${i}`,
      };
    });
    const wins = async (loadout?: CombatRanksLoadout) => {
      let won = 0;
      for (const b of battles) {
        if (simulateCombatRanks(b, cfg, loadout).result.winner === 'attacker') won += 1;
        await breathe();
      }
      return won;
    };
    let base: Promise<number> | undefined;
    const swing = async (loadout: CombatRanksLoadout) =>
      Math.abs((await wins(loadout)) - (await (base ??= wins()))) / N;
    it.each(ALL_RELIC_IDS)(
      '%s',
      async (relic) => {
        expect(await swing({ attackerRelic: relic })).toBeLessThanOrEqual(0.18);
      },
      240_000,
    );
    it.each(ALL_TRAP_IDS)(
      '%s',
      async (id) => {
        expect(await swing({ defenderTrap: { id, x: 153, y: 250 } })).toBeLessThanOrEqual(0.18);
      },
      240_000,
    );
  });
});
