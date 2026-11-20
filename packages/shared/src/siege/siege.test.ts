import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIEGE } from '../config/siege.ts';
import { UNIT_IDS } from '../config/units.ts';
import { unitsTotal } from '../garrison/garrison.ts';
import { presetGarrison, presetLayout, regionDefence } from './presets.ts';
import { siegeReportLines } from './report.ts';
import { fortressLayout, garrisonOf, layoutOf } from './scenarios.ts';
import { simulateBattleV2 } from './sim.ts';
import type { AttackPlanV2, SiegeLog, SiegeResult } from './types.ts';

const plains = { terrain: 'plains' } as const;
const good = garrisonOf({ archer: 16 }, { spearman: 8 }, { swordsman: 16 });
const lazyReserve = garrisonOf({}, {}, { spearman: 30, archer: 10 });
const smartArmy = { catapult: 3, ram: 2, ladders: 2, spearman: 15, swordsman: 15, archer: 10 };
const smartPlan: AttackPlanV2 = {
  side: 'N',
  targetPriority: 'weakest_wall',
  waves: [
    ['catapult', 'ram', 'ladders'],
    ['spearman', 'swordsman', 'archer'],
  ],
};
const seeds = Array.from({ length: 12 }, (_, i) => `seed-${i}`);
const wins = (f: (seed: string) => SiegeResult): number =>
  seeds.filter((s) => f(s).result === 'attacker_won').length;

const tally = (log: SiegeLog): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const e of log.events) out[e.type] = (out[e.type] ?? 0) + 1;
  return out;
};
const total = (u: Readonly<Record<string, number | undefined>>): number =>
  Object.values(u).reduce<number>((a, b) => a + (b ?? 0), 0);

/** Compact, stable view of a battle for golden files. */
const digest = (r: SiegeResult) => ({
  result: r.result,
  ending: r.log.ending,
  endTick: r.log.endTick,
  attackerAfter: r.log.attackerAfter,
  defenderAfter: r.log.defenderAfter,
  events: tally(r.log),
  breaches: r.log.events.flatMap((e) => (e.type === 'breach' ? [`${e.t}:${e.kind}@${e.col},${e.row}`] : [])),
  lost: r.log.events.flatMap((e) => (e.type === 'squad_lost' ? [`${e.t}:${e.squad}`] : [])),
});

describe('simulateBattleV2: determinism', () => {
  const run = (seed: string) => simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, seed);

  it('gives the same log for the same input and seed', () => {
    expect(run('a')).toEqual(run('a'));
  });

  it('draws luck from the seed: another seed changes the fight', () => {
    expect(JSON.stringify(run('b').log.events)).not.toBe(JSON.stringify(run('a').log.events));
  });

  it('keeps luck at ±5% and never uses Math.random', () => {
    expect(SIEGE.luckPermille).toBeLessThanOrEqual(50);
    const dir = new URL('.', import.meta.url);
    const files = readdirSync(dir).filter(
      (n) => n.endsWith('.ts') && !n.endsWith('.test.ts') && !n.startsWith('_'),
    );
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) expect(readFileSync(new URL(f, dir), 'utf8')).not.toMatch(/Math\.random/);
  });

  it('does not change its inputs', () => {
    const layout = layoutOf('keep');
    const copy = JSON.stringify(layout);
    const army = { ...smartArmy };
    simulateBattleV2(army, smartPlan, layout, good, plains, 'x');
    expect(JSON.stringify(layout)).toBe(copy);
    expect(army).toEqual(smartArmy);
  });
});

describe('simulateBattleV2: log shape', () => {
  const r = simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, 'shape');

  it('has ordered ticks within the battle length and whole-cell positions', () => {
    let last = 0;
    for (const e of r.log.events) {
      expect(e.t).toBeGreaterThanOrEqual(last);
      expect(e.t).toBeLessThanOrEqual(SIEGE.ticks);
      last = e.t;
      if (e.type === 'move' || e.type === 'spawn') {
        expect(Number.isInteger(e.col) && Number.isInteger(e.row)).toBe(true);
      }
    }
    expect(r.log.events.at(-1)).toMatchObject({ type: 'end', outcome: r.result });
  });

  it('walks through the GDD phases in order', () => {
    const order = ['approach', 'siege', 'assault', 'inside', 'result'];
    const ranks = r.log.events.flatMap((e) => (e.type === 'phase' ? [order.indexOf(e.phase)] : []));
    expect(ranks[0]).toBe(0);
    expect(ranks.at(-1)).toBe(4);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('lists every squad that appears in an event', () => {
    const ids = new Set(r.log.squads.map((s) => s.id));
    for (const e of r.log.events) if ('squad' in e && e.squad) expect(ids.has(e.squad)).toBe(true);
  });

  it('never has more survivors than it started with', () => {
    for (const u of UNIT_IDS) {
      expect(r.log.attackerAfter[u] ?? 0).toBeLessThanOrEqual(r.log.attackerBefore[u] ?? 0);
      expect(r.log.defenderAfter[u] ?? 0).toBeLessThanOrEqual(r.log.defenderBefore[u] ?? 0);
    }
  });
});

describe('simulateBattleV2: balance', () => {
  it('a well-built defence holds 1.5× its army against a lazy attack (keep and fortress)', () => {
    const lazy60 = { spearman: 30, swordsman: 30 };
    expect(wins((s) => simulateBattleV2(lazy60, {}, layoutOf('keep'), good, plains, s))).toBe(0);
    expect(wins((s) => simulateBattleV2(lazy60, {}, fortressLayout(), good, plains, s))).toBe(0);
  });

  it('a smart attacker beats a lazy wall: wooden ring, nobody on the wall', () => {
    const plan: AttackPlanV2 = { ...smartPlan, side: 'E' };
    expect(wins((s) => simulateBattleV2(smartArmy, plan, layoutOf('ring'), lazyReserve, plains, s))).toBe(
      seeds.length,
    );
  });

  it('the same lazy wall beats a lazy attacker of the same size', () => {
    const lazy = { spearman: 20, swordsman: 20 };
    expect(wins((s) => simulateBattleV2(lazy, {}, layoutOf('ring'), lazyReserve, plains, s))).toBe(0);
  });

  it('the approach side matters: the keep is strong at its gate and weak on the far side', () => {
    const gatePlan: AttackPlanV2 = { ...smartPlan, side: 'S', targetPriority: 'gate' };
    expect(wins((s) => simulateBattleV2(smartArmy, gatePlan, layoutOf('keep'), good, plains, s))).toBe(0);
    expect(wins((s) => simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, s))).toBe(
      seeds.length,
    );
  });

  it('towers on every side make a smaller attack fail', () => {
    const small = { catapult: 2, ram: 1, ladders: 2, spearman: 11, swordsman: 11, archer: 7 };
    expect(wins((s) => simulateBattleV2(small, smartPlan, fortressLayout(), good, plains, s))).toBe(0);
  });

  it('mountain terrain helps the defender', () => {
    const army = { spearman: 25, swordsman: 12 };
    const g = garrisonOf({}, {}, { spearman: 25, swordsman: 10 });
    const open = simulateBattleV2(army, {}, [], g, plains, 'm');
    const hill = simulateBattleV2(army, {}, [], g, { terrain: 'mountain' }, 'm');
    expect(total(hill.log.defenderAfter)).toBeGreaterThan(total(open.log.defenderAfter));
  });
});

describe('simulateBattleV2: mechanics', () => {
  it('rams open the defence sooner than infantry chipping at it', () => {
    const firstBreach = (army: Record<string, number>) =>
      simulateBattleV2(army, { side: 'S' }, layoutOf('ring'), lazyReserve, plains, 'g').log.events.find(
        (e) => e.type === 'breach',
      )?.t ?? Infinity;
    const withRams = firstBreach({ ram: 3, spearman: 20 });
    expect(withRams).toBeLessThan(SIEGE.ticks);
    expect(firstBreach({ spearman: 20 })).toBeGreaterThan(withRams);
  });

  it('catapults outrange towers and knock them down first when told to', () => {
    const r = simulateBattleV2(
      { catapult: 3, spearman: 20 },
      { side: 'N', targetPriority: 'towers' },
      layoutOf('keep'),
      good,
      plains,
      't',
    );
    const first = r.log.events.find((e) => e.type === 'wall_hit');
    expect(first?.type === 'wall_hit' && first.kind).toBe('tower');
  });

  it('ladders prop a wooden wall and let infantry climb', () => {
    const r = simulateBattleV2(
      { ladders: 2, spearman: 30, swordsman: 10 },
      { side: 'N' },
      layoutOf('ring'),
      good,
      plains,
      'l',
    );
    expect(tally(r.log).ladder).toBeGreaterThan(0);
    expect(r.log.events.some((e) => e.type === 'phase' && e.phase === 'inside')).toBe(true);
  });

  it('diggers fill the moat on the attack path', () => {
    const r = simulateBattleV2(
      { digger: 6, spearman: 20 },
      { side: 'E' },
      layoutOf('moat'),
      good,
      plains,
      'd',
    );
    expect(tally(r.log).moat_filled).toBeGreaterThan(0);
  });

  it('a moat slows the approach', () => {
    const reach = (layout: ReturnType<typeof layoutOf>) => {
      const r = simulateBattleV2(
        { spearman: 12 },
        { side: 'E' },
        layout,
        garrisonOf({}, {}, { spearman: 2 }),
        plains,
        'mo',
      );
      return r.log.events.find((e) => e.type === 'phase' && e.phase === 'inside')?.t ?? 999;
    };
    const wet = reach(layoutOf('moat').filter((p) => p.kind === 'moat'));
    expect(wet).toBeGreaterThan(reach([]));
  });

  it('boiling oil hurts the attackers at the gate', () => {
    const r = simulateBattleV2(
      { ram: 3, spearman: 30, knight: 5 },
      { side: 'S' },
      layoutOf('keep'),
      good,
      plains,
      'k',
    );
    const kinds = new Set(r.log.events.flatMap((e) => (e.type === 'trap' ? [e.kind] : [])));
    expect(kinds.has('oil')).toBe(true);
  });

  it('spikes hurt a squad that walks over them', () => {
    const layout = [
      { kind: 'spikes' as const, col: 9, row: 15 },
      { kind: 'spikes' as const, col: 10, row: 15 },
    ];
    const r = simulateBattleV2(
      { spearman: 10 },
      { side: 'S' },
      layout,
      garrisonOf({}, {}, { spearman: 3 }),
      plains,
      's',
    );
    expect(tally(r.log).trap).toBeGreaterThan(0);
  });

  it('knights sortie through the gate against thinly escorted siege, only under that rule', () => {
    const army = { catapult: 3, ram: 1, spearman: 6 };
    const plan: AttackPlanV2 = { side: 'S', targetPriority: 'towers' };
    const sortie = garrisonOf({ archer: 8 }, { spearman: 8 }, { knight: 10, swordsman: 6 }, 'knights_sortie');
    const stay = garrisonOf(
      { archer: 8 },
      { spearman: 8 },
      { knight: 10, swordsman: 6 },
      'reserve_to_breach',
    );
    const knightOpens = (g: typeof sortie) => {
      const r = simulateBattleV2(army, plan, layoutOf('ring'), g, plains, 'q');
      const unit = (id: string) => r.log.squads.find((s) => s.id === id)?.unit;
      return (
        r.log.events.flatMap((e) => (e.type === 'gate_open' && unit(e.squad) === 'knight' ? [e.t] : []))[0] ??
        Infinity
      );
    };
    expect(knightOpens(sortie)).toBeLessThan(knightOpens(stay));
  });

  it('retreats at the plan threshold', () => {
    const r = simulateBattleV2(
      { spearman: 40 },
      { retreatLossShare: 0.3 },
      layoutOf('keep'),
      good,
      plains,
      'r',
    );
    expect(r.log.ending).toBe('retreat');
    expect(r.result).toBe('defender_won');
    expect(tally(r.log).retreat).toBe(1);
    expect(unitsTotal(r.log.attackerAfter)).toBeGreaterThan(0);
  });

  it('sends waves in order', () => {
    const r = simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, 'w');
    const spawn = (u: string) =>
      Math.min(...r.log.squads.filter((s) => s.side === 'attacker' && s.unit === u).map((s) => s.spawnTick));
    expect(spawn('ram')).toBeLessThan(spawn('spearman'));
    expect(spawn('catapult')).toBe(spawn('ram'));
  });

  it('keeps a garrison inside what the built pieces can hold: the overflow goes to the reserve', () => {
    const tiny = [{ kind: 'wall_wood' as const, col: 0, row: 0 }];
    const r = simulateBattleV2(
      { spearman: 5 },
      {},
      tiny,
      garrisonOf({ archer: 40 }, { spearman: 30 }, {}),
      plains,
      'c',
    );
    expect(r.log.squads.filter((s) => s.role === 'wall').reduce((a, s) => a + s.count, 0)).toBe(4);
    expect(r.log.squads.filter((s) => s.role === 'gate')).toHaveLength(0);
    expect(r.log.defenderBefore).toEqual({ archer: 40, spearman: 30 });
  });

  it('handles an empty garrison and an empty army', () => {
    const none = simulateBattleV2({ spearman: 5 }, {}, layoutOf('ring'), garrisonOf({}, {}, {}), plains, 'n');
    expect(none.result).toBe('attacker_won');
    expect(none.log.ending).toBe('no_defenders');
    expect(simulateBattleV2({}, {}, layoutOf('ring'), good, plains, 'n').result).toBe('defender_won');
  });

  it('a damaged wall starts with the hp it was given', () => {
    const layout = layoutOf('ring').map((p) => (p.col === 10 && p.row === 0 ? { ...p, hp: 5 } : p));
    const r = simulateBattleV2({ spearman: 20 }, { side: 'N' }, layout, good, plains, 'h');
    expect(r.log.structures.find((s) => s.col === 10 && s.row === 0)?.destroyedAt).toBeLessThan(40);
  });
});

describe('golden battles', () => {
  const cases: [string, Parameters<typeof simulateBattleV2>][] = [
    ['lazy 60 vs keep', [{ spearman: 30, swordsman: 30 }, {}, layoutOf('keep'), good, plains, 'golden-1']],
    ['smart vs keep (back side)', [smartArmy, smartPlan, layoutOf('keep'), good, plains, 'golden-2']],
    [
      'smart vs keep (gate)',
      [smartArmy, { side: 'S', targetPriority: 'gate' }, layoutOf('keep'), good, plains, 'golden-3'],
    ],
    [
      'smart vs lazy ring',
      [smartArmy, { ...smartPlan, side: 'E' }, layoutOf('ring'), lazyReserve, plains, 'golden-4'],
    ],
    [
      'diggers vs moat',
      [{ digger: 6, ram: 2, spearman: 20 }, { side: 'E' }, layoutOf('moat'), good, plains, 'golden-5'],
    ],
    [
      'sortie vs ring',
      [
        { catapult: 3, ram: 1, spearman: 6 },
        { side: 'S', targetPriority: 'towers' },
        layoutOf('ring'),
        garrisonOf({ archer: 8 }, { spearman: 8 }, { knight: 10, swordsman: 6 }, 'knights_sortie'),
        plains,
        'golden-6',
      ],
    ],
    [
      'open field, mountain',
      [
        { spearman: 25, swordsman: 15 },
        {},
        [],
        garrisonOf({}, {}, { spearman: 20, swordsman: 10 }),
        { terrain: 'mountain' },
        'golden-7',
      ],
    ],
  ];
  for (const [name, args] of cases) {
    it(`matches the golden digest: ${name}`, () => {
      expect(digest(simulateBattleV2(...args))).toMatchSnapshot();
    });
  }

  it('matches a full golden log for a small fight', () => {
    const r = simulateBattleV2(
      { spearman: 8, archer: 4 },
      { side: 'W' },
      layoutOf('ring').slice(0, 30),
      garrisonOf({ archer: 4 }, {}, { spearman: 6 }),
      plains,
      'tiny',
    );
    expect(r).toMatchSnapshot();
  });

  it('matches the golden text report', () => {
    const r = simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, 'golden-2');
    expect(siegeReportLines(r.log)).toMatchSnapshot();
  });
});

describe('report', () => {
  it('ends with the result and the survivors', () => {
    const r = simulateBattleV2(smartArmy, smartPlan, layoutOf('keep'), good, plains, 'rep');
    const lines = siegeReportLines(r.log);
    expect(lines[0]).toContain('الشمال');
    expect(lines.at(-2)).toContain('النتيجة');
    expect(lines.at(-1)).toContain('باقي');
  });
});

describe('region presets', () => {
  it('has no walls at fort level 0 and grows with the level', () => {
    expect(presetLayout(0, 'plains')).toEqual([]);
    expect([1, 2, 3].every((l) => presetLayout(l, 'plains').length > 0)).toBe(true);
    expect(presetLayout(3, 'plains').some((p) => p.kind === 'wall_stone')).toBe(true);
  });

  it('turns wood to stone on mountains and adds spikes in forests', () => {
    expect(presetLayout(1, 'plains').some((p) => p.kind === 'wall_wood')).toBe(true);
    expect(presetLayout(1, 'mountain').some((p) => p.kind === 'wall_wood')).toBe(false);
    expect(presetLayout(1, 'forest').filter((p) => p.kind === 'spikes').length).toBeGreaterThan(0);
  });

  it('splits stationed troops without losing or inventing any', () => {
    const stationed = { spearman: 21, archer: 9, knight: 3 };
    const g = presetGarrison(stationed, true);
    for (const u of UNIT_IDS) {
      const sum = (g.wall[u] ?? 0) + (g.gate[u] ?? 0) + (g.reserve[u] ?? 0);
      expect(sum).toBe(stationed[u as keyof typeof stationed] ?? 0);
    }
    expect(g.wall.archer).toBe(9);
    expect(unitsTotal(presetGarrison(stationed, false).reserve)).toBe(33);
  });

  it('fights through the sim like any layout', () => {
    const { layout, garrison } = regionDefence({
      fortLevel: 3,
      terrain: 'plains',
      stationed: { spearman: 20, archer: 10 },
    });
    expect(simulateBattleV2({ spearman: 30 }, {}, layout, garrison, plains, 'p').result).toBe('defender_won');
  });
});
