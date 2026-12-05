/**
 * Opt-in siege experiment (owner decision 2026-12-05): the catapult is an ordinary unit behind
 * `experiment.siege`. SIMULATION ONLY: nothing here changes the default config, the goldens or any live rule.
 * Run `pnpm exec vitest run packages/shared/src/battle/siegeExperiment.test.ts` for the tables.
 * SIEGE_SEEDS=N sets seeds per plan in the fort cells (default 100); SIEGE_TUNE=1 uses tuning seeds instead of the
 * held-out ones.
 */
import { describe, expect, it } from 'vitest';
import {
  BATTLE_SIM,
  CATAPULT,
  SIM_UNITS,
  type BattleSimConfig,
  type SimTerrain,
} from '../config/battleSim.ts';
import { createRng } from '../random.ts';
import { normalizeSquads } from './normalize.ts';
import { placementProblem, relocateIllegalSquads, squadMayStandOn } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimLog, SimResult, SimSide, SimSquadInput } from './types.ts';

const SEEDS = Number(process.env.SIEGE_SEEDS ?? 100);
const PREFIX = process.env.SIEGE_TUNE === '1' ? 'siege-tune' : 'siege-hold';
const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];
const BASE = { cohesion: true, cohesionParams: { casualtyK: 1.6, pursuit: 0.05, wallStart: 0 } } as const;
const cfgFor = (siege = CATAPULT): BattleSimConfig => ({
  ...BATTLE_SIM,
  maxSquads: 42,
  simVersion: 500,
  experiment: { ...(process.env.SIEGE_LIVE === '1' ? {} : BASE), siege },
});
/** SIEGE_OVERRIDE='{"siege":2,"hp":20}' tries other stats (tuning only). */
const ov = JSON.parse(process.env.SIEGE_OVERRIDE ?? '{}') as Record<string, number>;
const TRIED = {
  ...CATAPULT,
  squadFactor: ov.squadFactor ?? CATAPULT.squadFactor,
  minRange: ov.minRange ?? CATAPULT.minRange,
  stats: {
    ...CATAPULT.stats,
    hp: ov.hp ?? CATAPULT.stats.hp,
    attack: ov.attack ?? CATAPULT.stats.attack,
    range: ov.range ?? CATAPULT.stats.range,
    siege: ov.siege ?? CATAPULT.stats.siege,
  },
};
const CAT_SIZE = ov.size ?? 5;
const CFG = cfgFor(TRIED);

type Unit = SimSquadInput['unit'];
const CAT: Unit = 'catapult';
type Comp = [Unit, number][];
// prettier-ignore
const MIXED: Comp = [['levy', 20], ['levy', 20], ['swordsman', 15], ['swordsman', 15], ['spearman', 15], ['archer', 15], ['archer', 15], ['healer', 8]];
const planCells: Record<string, [number, number][]> = {
  line: [
    [0, 0],
    [0, 4],
    [0, 1],
    [0, 3],
    [0, 2],
    [1, 1],
    [1, 3],
    [1, 2],
  ],
  fist: [
    [1, 1],
    [1, 3],
    [0, 1],
    [0, 3],
    [0, 2],
    [2, 1],
    [2, 3],
    [1, 2],
  ],
  flank: [
    [0, 0],
    [0, 4],
    [0, 1],
    [0, 3],
    [1, 0],
    [1, 1],
    [1, 3],
    [2, 2],
  ],
  screen: [
    [0, 1],
    [0, 3],
    [0, 0],
    [0, 4],
    [0, 2],
    [2, 1],
    [2, 3],
    [1, 2],
  ],
};
const planNames = Object.keys(planCells);
const CAT_CELLS: [number, number][] = [
  [2, 2],
  [2, 1],
  [2, 3],
  [1, 2],
  [2, 0],
  [2, 4],
  [1, 1],
  [1, 3],
];

/** A side from a composition: `drop` indexes a squad replaced by one catapult squad (5 men, placed at the back). */
function build(comp: Comp, cells: ([number, number] | undefined)[], pct: number, drop?: number): SimSide {
  const kept = comp.map((c, i) => ({ c, cell: cells[i] })).filter((_, i) => i !== drop);
  const side = normalizeSquads(
    {
      squads: kept.map(({ c: [unit, size], cell }) => ({
        unit,
        size: Math.max(1, Math.round(size * (1 + pct / 100))),
        col: cell?.[0] ?? null,
        row: cell?.[1] ?? null,
      })),
    },
    BATTLE_SIM.maxSquads,
  );
  if (drop === undefined) return side;
  const taken = new Set(side.squads.map((s) => `${s.col},${s.row}`));
  const spot = CAT_CELLS.find(([c, r]) => !taken.has(`${c},${r}`));
  return {
    ...side,
    squads: [
      ...side.squads,
      {
        unit: CAT,
        size: Math.max(1, Math.round(CAT_SIZE * (1 + pct / 100))),
        col: spot?.[0] ?? null,
        row: spot?.[1] ?? null,
      },
    ],
  };
}

const fortPlanCells = (level: number): Record<string, [number, number][]> => {
  const a2: [number, number] = level === 3 ? [1, 3] : [2, 3];
  return {
    flanks: [[0, 0], [0, 4], [1, 0], [1, 4], [1, 2], [1, 1], a2, [2, 2]],
    screen: [[1, 0], [1, 4], [0, 0], [0, 4], [1, 2], [1, 1], a2, [2, 2]],
    deep: [[0, 0], [0, 4], [2, 0], [2, 4], [1, 2], [1, 1], a2, [2, 2]],
    wings: [[0, 0], [1, 0], [0, 4], [1, 4], [2, 2], [1, 1], a2, [1, 2]],
  };
};
const fortPieces = (level: number): NonNullable<SimSide['fortPieces']> => [
  ...[1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
  { piece: 'tower' as const, col: 1, row: 1 },
  ...(level === 3 ? [{ piece: 'tower' as const, col: 1, row: 3 }] : []),
];
function fortDefender(level: number, plan: string): SimSide {
  const pieces = fortPieces(level);
  const side = build(MIXED, fortPlanCells(level)[plan] ?? [], 0);
  const out: SimSide = { ...side, squads: relocateIllegalSquads(side.squads, pieces), fortPieces: pieces };
  if (placementProblem(out.squads, pieces)) throw new Error('Illegal fort setup');
  return out;
}

const counts = (c: unknown): Record<string, number> => c as Record<string, number>;
function checkLog(log: SimLog, result: SimResult): void {
  for (const side of [result.attacker, result.defender])
    for (const u of [...SIM_UNITS, 'catapult'] as const) {
      const [s, l, f, r] = [side.start, side.lost, side.fled, side.remaining].map((c) => counts(c)[u] ?? 0);
      if (s !== (l ?? 0) + (f ?? 0) + (r ?? 0)) throw new Error('Troop accounting failed');
    }
  const w = log.board.cols * 2 + log.board.gap;
  const broken = new Set<number>();
  for (const events of log.rounds)
    for (const e of events) {
      if ((e.t === 'hit' || e.t === 'wall') && e.broken && e.piece !== undefined) broken.add(e.piece);
      if (e.t === 'move' || e.t === 'enter') {
        if (e.x < 0 || e.x >= w || e.y < 0 || e.y >= log.board.rows)
          throw new Error('Illegal move: off board');
        if (log.features.some((f) => f.kind === 'rock' && f.x === e.x && f.y === e.y))
          throw new Error('Illegal move: rock');
        const wall = log.pieces.find((p) => p.kind === 'wall' && p.x === e.x && p.y === e.y);
        if (wall && !broken.has(wall.id)) throw new Error('Illegal move: onto a standing wall');
      }
    }
  for (const s of log.squads) {
    const p = log.pieces.find((q) => q.x === s.x && q.y === s.y);
    if (p?.kind === 'wall' || (p?.kind === 'tower' && s.unit !== 'archer'))
      throw new Error('Illegal start placement');
  }
}

const pct = (x: number): number => Math.round(x * 1000) / 10;

/** Attacker win rate and catapult-destroyed rate in one fort cell, over 4 attacker plans x SEEDS. */
function fortCell(cfg: BattleSimConfig, terrain: SimTerrain, level: number, size: number, withCat: boolean) {
  let n = 0;
  let wins = 0;
  let destroyed = 0;
  const defenders = Object.keys(fortPlanCells(level)).map((p) => fortDefender(level, p));
  for (const plan of planNames) {
    const a = build(MIXED, planCells[plan] ?? [], size, withCat ? 1 : undefined);
    for (let i = 0; i < SEEDS; i++) {
      const d = defenders[i % defenders.length] as SimSide;
      const { result, log } = simulateBattle(
        a,
        d,
        { terrain, fortLevel: level },
        `${PREFIX}-fort-${terrain}-${level}-${size}-${plan}-${i}`,
        cfg,
      );
      checkLog(log, result);
      n++;
      wins += Number(result.winner === 'attacker');
      if (withCat) destroyed += Number((counts(result.attacker.remaining).catapult ?? 0) === 0);
    }
  }
  return { win: pct(wins / n), destroyed: withCat ? pct(destroyed / n) : NaN, n };
}

// --- open field: 40 seeded random comps; A (optionally with a catapult in place of a levy) vs B ---------------
const POOL_COMPS = 40;
const BASE_SIZE: Record<string, number> = { levy: 20, swordsman: 15, spearman: 15, archer: 15, healer: 8 };
const UNIT_ORDER = ['levy', 'swordsman', 'spearman', 'archer', 'healer'];
function genPoolComp(i: number): Comp {
  const rng = createRng(`pools-comp-${i}`);
  const units: Unit[] = ['swordsman', 'spearman', 'archer'];
  let healers = 0;
  while (units.length < 8) {
    const u = rng.pick(['levy', 'swordsman', 'spearman', 'archer', 'healer'] as Unit[]);
    if (u === 'healer' && healers++ > 0) continue;
    units.push(u);
  }
  const w = units.map((u) => (u === 'healer' ? 8 : (BASE_SIZE[u] as number) * (0.8 + 0.4 * rng.next())));
  const fixed = units.filter((u) => u === 'healer').length * 8;
  const scale = (120 - fixed) / w.reduce((a, x, k) => a + (units[k] === 'healer' ? 0 : x), 0);
  return units
    .map((u, k): [Unit, number] => [
      u,
      u === 'healer' ? 8 : Math.max(6, Math.round((w[k] as number) * scale)),
    ])
    .sort((a, b) => UNIT_ORDER.indexOf(a[0]) - UNIT_ORDER.indexOf(b[0]));
}
const POOL = Array.from({ length: POOL_COMPS }, (_, i) => genPoolComp(i));
/** The squad a catapult replaces: the first levy, else the smallest squad that is not a healer. */
const replaced = (comp: Comp): number => {
  const levy = comp.findIndex(([u]) => u === 'levy');
  if (levy >= 0) return levy;
  const idx = comp.map((c, i) => ({ c, i })).filter(({ c }) => c[0] !== 'healer');
  return idx.sort((a, b) => a.c[1] - b.c[1])[0]?.i ?? 0;
};
const POOL_PLANS = ['line', 'fist', 'flank', 'screen'];

function openField(cfg: BattleSimConfig, withCat: boolean) {
  let n = 0;
  let wins = 0;
  for (let i = 0; i < POOL_COMPS; i++) {
    const A = POOL[i] as Comp;
    const B = POOL[(i + 1 + (i % 17)) % POOL_COMPS] as Comp;
    for (const [j, pa] of POOL_PLANS.entries())
      for (let s = 0; s < 2; s++) {
        const a = build(A, planCells[pa] ?? [], 0, withCat ? replaced(A) : undefined);
        const b = build(B, planCells[POOL_PLANS[(j + s) % 4] as string] ?? [], 0);
        const aAttacks = (j + s) % 2 === 0;
        const { result, log } = simulateBattle(
          aAttacks ? a : b,
          aAttacks ? b : a,
          { terrain: 'plain' },
          `${PREFIX}-open-${i}-${j}-${s}`,
          cfg,
        );
        checkLog(log, result);
        n++;
        wins += Number(result.winner === (aAttacks ? 'attacker' : 'defender'));
      }
  }
  return { win: pct(wins / n), n };
}

describe('siege experiment: catapult (SIMULATED, held-out seeds)', () => {
  const sq = (
    unit: Unit | 'catapult',
    size: number,
    col: number | null,
    row: number | null,
    order?: 'hold',
  ) => ({ unit: unit as Unit, size, col, row, ...(order && { order }) }) satisfies SimSquadInput;
  const catId = 0;

  it('only exists behind the experiment flag', () => {
    expect(() =>
      simulateBattle(
        { squads: [sq('catapult', 5, 0, 2)] },
        { squads: [sq('levy', 10, 0, 2)] },
        { terrain: 'plain' },
        1,
      ),
    ).toThrow(/unknown unit/);
    // Flag on, no catapult on the field: identical log to the default config except the version tag.
    const a: SimSide = { squads: [sq('levy', 10, 0, 2), sq('archer', 8, 1, 2)] };
    const d: SimSide = { squads: [sq('swordsman', 10, 0, 2), sq('healer', 4, 1, 2)] };
    const base = simulateBattle(a, d, { terrain: 'plain' }, 7).log;
    const flagged = simulateBattle(a, d, { terrain: 'plain' }, 7, {
      ...BATTLE_SIM,
      experiment: { siege: CATAPULT },
    }).log;
    expect(flagged.rounds).toEqual(base.rounds);
    // The siege ruleset lists a (zero) catapult count; everything else is identical.
    const noCatapult = JSON.parse(JSON.stringify(flagged.summary), (k, v: unknown) =>
      k === 'catapult' ? undefined : v,
    ) as unknown;
    expect(noCatapult).toEqual(base.summary);
  });

  it('placement: not on a tower or a wall, fine on a fence', () => {
    expect(squadMayStandOn('catapult', 'tower')).toBe(false);
    expect(squadMayStandOn('catapult', 'wall')).toBe(false);
    expect(squadMayStandOn('catapult', 'fence')).toBe(true);
    expect(placementProblem([sq('catapult', 5, 1, 1)], [{ piece: 'tower', col: 1, row: 1 }])).toBe('tower');
    expect(() =>
      simulateBattle(
        { squads: [sq('levy', 10, 0, 2)] },
        { squads: [sq('catapult', 5, 1, 1)], fortPieces: [{ piece: 'tower', col: 1, row: 1 }] },
        { terrain: 'plain' },
        1,
        CFG,
      ),
    ).toThrow(/only archers can stand on a tower/);
  });

  it('minimum range: cannot strike a target closer than minRange', () => {
    const a: SimSide = { squads: [sq('catapult', 5, 0, 2)] };
    const d: SimSide = { squads: [sq('levy', 40, 0, 2, 'hold')] }; // distance 3
    const first = (cfg: BattleSimConfig) =>
      simulateBattle(a, d, { terrain: 'plain' }, 3, cfg).log.rounds[0]?.some(
        (e) => e.t === 'hit' && e.s === catId,
      );
    expect(first(cfgFor(CATAPULT))).toBe(true);
    expect(first(cfgFor({ ...CATAPULT, minRange: 4 }))).toBe(false);
  });

  it('slow: moves only on every second round', () => {
    const near = { ...CATAPULT, stats: { ...CATAPULT.stats, range: 1 } };
    const { log } = simulateBattle(
      { squads: [sq('catapult', 5, 0, 2)] },
      { squads: [sq('levy', 60, 0, 2, 'hold')] },
      { terrain: 'plain' },
      5,
      cfgFor(near),
    );
    const moved = log.rounds.slice(0, 4).map((r) => r.some((e) => e.t === 'move' && e.s === catId));
    expect(moved).toEqual([false, true, false, true]);
  });

  it('siege targeting: the archer on a tower first, else the squad behind a wall (hitting the wall hard)', () => {
    const pieces = fortPieces(2);
    const cat = sq('catapult', 5, 0, 2);
    const firstHit = (defender: SimSquadInput[]) =>
      simulateBattle(
        { squads: [cat] },
        { squads: defender, fortPieces: pieces },
        { terrain: 'plain' },
        9,
        CFG,
      ).log.rounds[0]?.find((e) => e.t === 'hit' && e.s === catId);
    // ids: 0 catapult, then defenders in order.
    const withTower = firstHit([sq('swordsman', 15, 1, 2), sq('archer', 15, 1, 1)]);
    expect(withTower && withTower.t === 'hit' && withTower.to).toBe(2); // the archer on the tower
    const noTower = firstHit([sq('swordsman', 15, 1, 2), sq('levy', 15, 2, 4)]);
    expect(noTower && noTower.t === 'hit' && noTower.to).toBe(1); // behind the wall
    expect(noTower && noTower.t === 'hit' && (noTower.pieceDmg ?? 0) > noTower.dmg).toBe(true);
  });

  it('archers shoot a catapult right after healers', () => {
    const shot = (defender: SimSquadInput[]) => {
      const e = simulateBattle(
        { squads: [sq('archer', 15, 0, 2, 'hold')] },
        { squads: defender },
        { terrain: 'plain' },
        4,
        CFG,
      ).log.rounds[0]?.find((x) => x.t === 'hit' && x.s === 0);
      return e && e.t === 'hit' ? e.to : -1;
    };
    // ids: 0 archer, then defenders in order.
    expect(shot([sq('levy', 20, 0, 2), sq('catapult', 5, 1, 3)])).toBe(2);
    expect(shot([sq('levy', 20, 0, 2), sq('catapult', 5, 1, 3), sq('healer', 6, 1, 1)])).toBe(3);
  });

  it('is deterministic and keeps accounting and legality', () => {
    const a = build(MIXED, planCells.line ?? [], 50, 1);
    const d = fortDefender(2, 'flanks');
    const run = () => simulateBattle(a, d, { terrain: 'mountain', fortLevel: 2 }, 'siege-det', CFG);
    const one = run();
    expect(run().log).toEqual(one.log);
    checkLog(one.log, one.result);
  });

  it('prints fort and open-field cells with and without a catapult', () => {
    const rows: Record<string, number | string>[] = [];
    for (const terrain of terrains)
      for (const level of [2, 3])
        for (const size of [0, 50]) {
          const without = fortCell(CFG, terrain, level, size, false);
          const withCat = fortCell(CFG, terrain, level, size, true);
          rows.push({
            cell: `${terrain} f${level} +${size}`,
            'without %': without.win,
            'with %': withCat.win,
            delta: Math.round((withCat.win - without.win) * 10) / 10,
            'catapult destroyed %': withCat.destroyed,
            n: withCat.n,
          });
        }
    console.table(rows);
    const open = { without: openField(CFG, false), withCat: openField(CFG, true) };
    console.log(`open field equal fight, A with vs without catapult vs B: ${JSON.stringify(open)}`);
    expect(rows.length).toBe(16);
  }, 3_600_000);
});
