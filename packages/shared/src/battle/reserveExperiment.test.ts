import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, SIM_UNITS, type BattleSimConfig, type SimTerrain } from '../config/battleSim.ts';
import { normalizeSquads } from './normalize.ts';
import { standardArmy } from './scenarios.ts';
import { relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimSide } from './types.ts';

const variants = {
  baseline: {},
  retry: { retryReserve: true },
  delay2: { reserveDelay: 2 },
  delay4: { reserveDelay: 4 },
} satisfies Record<string, BattleSimConfig['experiment']>;
const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];
const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);
const normalize = (scale: number) => normalizeSquads(standardArmy(scale), 8);
const fortify = (side: SimSide, level: number): SimSide => {
  const fortPieces: NonNullable<SimSide['fortPieces']> =
    level === 0
      ? []
      : [
          ...[1, 2, 3].map((row) => ({
            piece: level === 1 ? ('fence' as const) : ('wall' as const),
            col: 0,
            row,
          })),
          ...(level === 3
            ? [
                { piece: 'tower' as const, col: 1, row: 1 },
                { piece: 'tower' as const, col: 1, row: 3 },
              ]
            : []),
        ];
  return { ...side, squads: relocateIllegalSquads(side.squads, fortPieces), fortPieces };
};

describe('isolated reserve experiments', () => {
  it('retries a blocked entry when its cell becomes free, without changing the baseline', () => {
    const a: SimSide = {
      squads: [
        { unit: 'swordsman', size: 10, col: null, row: null },
        { unit: 'swordsman', size: 10, col: null, row: null },
      ],
    };
    const d: SimSide = { squads: [{ unit: 'swordsman', size: 10, col: 0, row: 0, order: 'hold' }] };
    const cfg = { ...BATTLE_SIM, board: { cols: 1, rows: 1, gap: 1 } };
    const baseline = simulateBattle(a, d, { terrain: 'plain' }, 'retry', cfg).log;
    const trial = simulateBattle(a, d, { terrain: 'plain' }, 'retry', {
      ...cfg,
      experiment: { retryReserve: true },
      simVersion: 21,
    }).log;
    expect(baseline.rounds[1]?.some((e) => e.t === 'enter' && e.s === 1)).toBe(false);
    expect(trial.rounds[1]?.some((e) => e.t === 'enter' && e.s === 1)).toBe(true);
  });
  it('measures mirrored numerical advantage, fort value, attrition and stalled rounds on held-out seeds', () => {
    const seeds = 200;
    const report = [];
    for (const [variant, experiment] of Object.entries(variants)) {
      const cfg = {
        ...BATTLE_SIM,
        maxSquads: 42,
        simVersion: 20 + Object.keys(variants).indexOf(variant),
        experiment,
      };
      for (const terrain of terrains)
        for (const fortLevel of [0, 1, 3])
          for (const scale of [1, 1.1, 1.15, 1.3, 1.5]) {
            for (const stronger of ['attacker', 'defender'] as const) {
              if (scale === 1 && stronger === 'defender') continue;
              const a = normalize(stronger === 'attacker' ? scale : 1);
              const d = fortify(normalize(stronger === 'defender' ? scale : 1), fortLevel);
              let wins = 0,
                timeout = 0,
                lossA = 0,
                lossD = 0,
                idle = 0,
                enters = 0,
                backtracks = 0;
              for (let s = 0; s < seeds; s++) {
                const { result, log } = simulateBattle(
                  a,
                  d,
                  { terrain, fortLevel },
                  `reserve-heldout-${s}`,
                  cfg,
                );
                wins += Number(result.winner === stronger);
                timeout += Number(result.reason === 'timeout');
                lossA += sum(result.attacker.lost) / sum(result.attacker.start);
                lossD += sum(result.defender.lost) / sum(result.defender.start);
                const trail = new Map<number, string[]>();
                for (const squad of log.squads)
                  if (squad.x !== null) trail.set(squad.id, [`${squad.x},${squad.y}`]);
                for (const events of log.rounds) {
                  idle += Number(
                    !events.some(
                      (e) =>
                        e.t === 'hit' || e.t === 'wall' || e.t === 'enter' || e.t === 'die' || e.t === 'rout',
                    ),
                  );
                  for (const e of events) {
                    if (e.t === 'enter') enters++;
                    if (e.t === 'move' || e.t === 'enter') {
                      const p = `${e.x},${e.y}`;
                      const history = trail.get(e.s) ?? [];
                      if (history.at(-2) === p) backtracks++;
                      trail.set(e.s, [...history.slice(-1), p]);
                    }
                  }
                }
                for (const side of [result.attacker, result.defender])
                  for (const u of SIM_UNITS) {
                    if (side.start[u] !== side.lost[u] + side.fled[u] + side.remaining[u])
                      throw new Error('Troop accounting failed');
                  }
              }
              const p = wins / seeds;
              // Wilson interval; the paired seeds make comparisons reproducible, not a formal paired significance test.
              const z = 1.96,
                denominator = 1 + (z * z) / seeds;
              const center = (p + (z * z) / (2 * seeds)) / denominator;
              const half =
                (z * Math.sqrt((p * (1 - p)) / seeds + (z * z) / (4 * seeds * seeds))) / denominator;
              report.push({
                variant,
                terrain,
                fortLevel,
                scale,
                stronger,
                win: 100 * p,
                ci: `${Math.round(100 * (center - half))}–${Math.round(100 * (center + half))}`,
                timeout: (100 * timeout) / seeds,
                lossA: Math.round((100 * lossA) / seeds),
                lossD: Math.round((100 * lossD) / seeds),
                idle: +(idle / seeds).toFixed(1),
                enters: +(enters / seeds).toFixed(1),
                backtracks: +(backtracks / seeds).toFixed(1),
                aActive: a.squads.filter((q) => q.col !== null).reduce((n, q) => n + q.size, 0),
                dActive: d.squads.filter((q) => q.col !== null).reduce((n, q) => n + q.size, 0),
                aReserve: a.squads.filter((q) => q.col === null).reduce((n, q) => n + q.size, 0),
                dReserve: d.squads.filter((q) => q.col === null).reduce((n, q) => n + q.size, 0),
              });
            }
          }
    }
    console.table(
      report.filter(
        (r) =>
          (r.terrain === 'plain' && r.fortLevel === 0) ||
          (r.fortLevel === 3 && r.scale === 1.5 && r.stronger === 'attacker'),
      ),
    );
    expect(report).toHaveLength(432);
    expect(BATTLE_SIM.experiment).toBeUndefined();
  }, 120_000);
});
