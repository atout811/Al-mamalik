import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, SIM_UNITS, type BattleSimConfig, type SimTerrain } from '../config/battleSim.ts';
import { normalizeSquads } from './normalize.ts';
import { block, careless, standardArmy } from './scenarios.ts';
import { relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimSide, SimSideId } from './types.ts';

const variants = {
  baseline: undefined,
  detour: { detour: true },
  floor25: { attackFloor: 0.25 },
  floor50: { attackFloor: 0.5 },
  reachable: { reachableTarget: true },
} satisfies Record<string, BattleSimConfig['experiment']>;
const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];
const sides: SimSideId[] = ['attacker', 'defender'];
const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);
const normalized = (s: SimSide) => normalizeSquads(s, BATTLE_SIM.maxSquads);
const mixed = normalized(standardArmy());
const swords = normalized(block('swordsman', 30));
const stronger = (s: SimSide): SimSide => ({
  ...s,
  squads: s.squads.map((q) => ({ ...q, size: Math.round(q.size * 1.1) })),
});
const fortified: SimSide = {
  ...mixed,
  squads: relocateIllegalSquads(
    mixed.squads,
    [1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
  ),
  fortPieces: [1, 2, 3].map((row) => ({ piece: 'wall', col: 0, row })),
};
const scenarios = {
  mixed: [mixed, mixed],
  swords: [swords, swords],
  largerAttack: [stronger(mixed), mixed],
  largerDefence: [mixed, stronger(mixed)],
  fort: [mixed, fortified],
  swordsVsMixed: [swords, mixed],
  mixedVsSwords: [mixed, swords],
  normalizedLargerAttack: [normalized(standardArmy(1.1)), mixed],
  normalizedLargerDefence: [mixed, normalized(standardArmy(1.1))],
  fortLargeAttack: [normalized(standardArmy(1.5)), fortified],
  plannedVsCareless: [mixed, normalized(careless())],
  carelessVsPlanned: [normalized(careless()), mixed],
} satisfies Record<string, [SimSide, SimSide]>;

describe('opt-in combat foundation diagnostics', () => {
  it('compares isolated alternatives on common seeds without changing production', () => {
    const seeds = 100;
    const rows = [];
    for (const [variant, experiment] of Object.entries(variants)) {
      const cfg = {
        ...BATTLE_SIM,
        maxSquads: 42,
        simVersion: 10 + Object.keys(variants).indexOf(variant),
        ...(experiment ? { experiment } : {}),
      };
      for (const terrain of terrains) {
        for (const [scenario, [a, d]] of Object.entries(scenarios)) {
          let wins = 0,
            timeouts = 0,
            aLoss = 0,
            dLoss = 0,
            rounds = 0,
            early = 0,
            stable = 0;
          for (let seed = 0; seed < seeds; seed++) {
            const { result, log } = simulateBattle(a, d, { terrain }, seed, cfg);
            wins += Number(result.winner === 'attacker');
            timeouts += Number(result.reason === 'timeout');
            aLoss += sum(result.attacker.lost) / sum(result.attacker.start);
            dLoss += sum(result.defender.lost) / sum(result.defender.start);
            rounds += result.rounds;
            const lost = { attacker: 0, defender: 0 };
            for (const events of log.rounds.slice(0, 5)) {
              for (const e of events) {
                if (e.t === 'hit' || e.t === 'heal') {
                  const target = log.squads[e.to];
                  if (!target) throw new Error('Missing log target');
                  lost[target.side] += e.t === 'hit' ? e.kill : -e.back;
                }
              }
            }
            const delta =
              lost.defender / sum(result.defender.start) - lost.attacker / sum(result.attacker.start);
            if (delta !== 0) {
              early++;
              stable += Number(result.winner === (delta > 0 ? 'attacker' : 'defender'));
            }
            for (const side of sides)
              for (const unit of SIM_UNITS) {
                const s = result[side];
                if (s.start[unit] !== s.lost[unit] + s.fled[unit] + s.remaining[unit])
                  throw new Error('Troop accounting failed');
              }
            // Every logged move must stay on the board and never cross impassable rock.
            for (const events of log.rounds)
              for (const e of events)
                if (e.t === 'move') {
                  if (
                    e.x < 0 ||
                    e.x >= 8 ||
                    e.y < 0 ||
                    e.y >= 5 ||
                    log.features.some((f) => f.kind === 'rock' && f.x === e.x && f.y === e.y)
                  )
                    throw new Error('Illegal move');
                }
          }
          rows.push({
            variant,
            terrain,
            scenario,
            wins,
            timeouts,
            aLoss: Math.round(aLoss),
            dLoss: Math.round(dLoss),
            rounds: Math.round((rounds / seeds) * 10) / 10,
            leader: early ? Math.round((stable / early) * 100) : null,
            early,
            aActive: a.squads.filter((q) => q.col !== null).reduce((total, q) => total + q.size, 0),
            dActive: d.squads.filter((q) => q.col !== null).reduce((total, q) => total + q.size, 0),
            aReserve: a.squads.filter((q) => q.col === null).reduce((total, q) => total + q.size, 0),
            dReserve: d.squads.filter((q) => q.col === null).reduce((total, q) => total + q.size, 0),
          });
        }
      }
    }
    console.table(rows);
    expect(rows).toHaveLength(Object.keys(variants).length * terrains.length * Object.keys(scenarios).length);
    expect(BATTLE_SIM.experiment).toBeUndefined();
  }, 120_000);
});
