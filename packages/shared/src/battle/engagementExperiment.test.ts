/**
 * Opt-in engagement experiment: M1 (effective strength + suppression) and M2 (side cohesion, back-column advance,
 * flanking). Every number is SIMULATED. Nothing here changes the default config; production fixtures stay as is.
 * Run `pnpm exec vitest run packages/shared/src/battle/engagementExperiment.test.ts` for the metric tables
 * (set ENGAGEMENT_SEEDS=N to change the seeds per cell).
 *
 * Fort setups are legal (GDD §8): nobody stands on a wall, only archers on a tower. The defender rotates among
 * four plans (placed around the pieces) and, in the +15% test, the larger side alternates between attacker and
 * defender.
 */
import { describe, expect, it } from 'vitest';
import {
  BATTLE_SIM,
  SIM_UNITS,
  type BattleSimConfig,
  type SimTerrain,
  type SimUnit,
  type SimV2Unit,
} from '../config/battleSim.ts';
import { createRng } from '../random.ts';
import { normalizeSquads } from './normalize.ts';
import { placementProblem, relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimArena, SimLog, SimResult, SimSide, SimSideId, SimSquadInput } from './types.ts';

const SEEDS = Number(process.env.ENGAGEMENT_SEEDS ?? 100);
/** Seeds per cell in the (many-celled) +15% composition grid. */
const GRID_SEEDS = Math.max(4, Math.round(SEEDS / 5));
const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];

type CohesionParams = NonNullable<NonNullable<BattleSimConfig['experiment']>['cohesionParams']>;
/** The chosen M2 base (owner-visible experiment, not a decided rule): fixed so every describe runs alone. */
const CHOSEN_COHESION: CohesionParams = { casualtyK: 1.6, pursuit: 0.05, wallStart: 0 };
/** The earlier wall start (the config default), for the ablation arm only. */
const OLD_WALL_START: CohesionParams = { casualtyK: 1.6, pursuit: 0.05 };

const variantFlags = {
  baseline: () => ({}),
  M1: () => ({ effectiveStrength: true }),
  M2: () => ({ cohesion: true, cohesionParams: CHOSEN_COHESION }),
  'M1+M2': () => ({ effectiveStrength: true, cohesion: true, cohesionParams: CHOSEN_COHESION }),
} satisfies Record<string, () => NonNullable<BattleSimConfig['experiment']>>;
type VariantName = keyof typeof variantFlags;
const cfgFor = (v: VariantName, i: number): BattleSimConfig => ({
  ...BATTLE_SIM,
  maxSquads: 42,
  simVersion: 100 + i,
  experiment: variantFlags[v](),
});

// --- compositions (8 squads each, ~120 men; slots: 0-1 flank, 2-3 front, 4 centre, 5-6 back, 7 support) --------
// Counters (config): spearman beats swordsman, swordsman beats archer, archer beats spearman (x1.5).
// prettier-ignore
const compositions: Record<string, [SimUnit, number][]> = {
  mixed: [['levy', 20], ['levy', 20], ['swordsman', 15], ['swordsman', 15], ['spearman', 15], ['archer', 15], ['archer', 15], ['healer', 8]],
  sword: [['levy', 15], ['levy', 15], ['swordsman', 20], ['swordsman', 20], ['swordsman', 20], ['archer', 15], ['archer', 15], ['healer', 8]],
  archer: [['levy', 20], ['levy', 20], ['swordsman', 10], ['swordsman', 10], ['spearman', 15], ['archer', 18], ['archer', 18], ['healer', 8]],
  spear: [['levy', 15], ['levy', 15], ['spearman', 18], ['spearman', 18], ['swordsman', 15], ['archer', 15], ['archer', 15], ['healer', 8]],
};
const compNames = Object.keys(compositions);

// --- plans: the same 8 squads placed four ways (attackers, and defenders without a fort) ------------------------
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

/** Fort defenders (level 2/3): walls at (0,1..3), towers at (1,1) [+ (1,3) at level 3]; squads stand around them. */
const fortPlanCells = (level: number): Record<string, [number, number][]> => {
  const a2: [number, number] = level === 3 ? [1, 3] : [2, 3];
  return {
    flanks: [[0, 0], [0, 4], [1, 0], [1, 4], [1, 2], [1, 1], a2, [2, 2]],
    screen: [[1, 0], [1, 4], [0, 0], [0, 4], [1, 2], [1, 1], a2, [2, 2]],
    deep: [[0, 0], [0, 4], [2, 0], [2, 4], [1, 2], [1, 1], a2, [2, 2]],
    wings: [[0, 0], [1, 0], [0, 4], [1, 4], [2, 2], [1, 1], a2, [1, 2]],
  };
};
const fortPieces = (level: number): NonNullable<SimSide['fortPieces']> => {
  if (level === 0) return [];
  if (level === 1) return [1, 2, 3].map((row) => ({ piece: 'fence' as const, col: 0, row }));
  return [
    ...[1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
    { piece: 'tower' as const, col: 1, row: 1 },
    ...(level === 3 ? [{ piece: 'tower' as const, col: 1, row: 3 }] : []),
  ];
};

const place = (comp: string, cells: [number, number][], pct: number): SimSide => {
  const squads: SimSquadInput[] = (compositions[comp] ?? []).map(([unit, size], i) => ({
    unit,
    size: Math.max(1, Math.round(size * (1 + pct / 100))),
    col: cells[i]?.[0] ?? null,
    row: cells[i]?.[1] ?? null,
  }));
  return normalizeSquads({ squads }, BATTLE_SIM.maxSquads);
};
const buildSide = (plan: string, pct: number, comp = 'mixed'): SimSide =>
  place(comp, planCells[plan] ?? [], pct);

/** A defender behind a fort of `level`. Squads are repaired around the pieces (extra split squads may have landed on one). */
function fortDefender(level: number, plan: string, pct: number, comp = 'mixed'): SimSide {
  const pieces = fortPieces(level);
  const cells = level >= 2 ? fortPlanCells(level)[plan] : planCells[plan];
  const side = place(comp, cells ?? [], pct);
  const squads = relocateIllegalSquads(side.squads, pieces);
  const out: SimSide = { ...side, squads, ...(pieces.length && { fortPieces: pieces }) };
  if (placementProblem(out.squads, pieces)) throw new Error('Illegal fort setup');
  return out;
}
const fortPlanNames = (level: number): string[] =>
  level >= 2 ? Object.keys(fortPlanCells(level)) : planNames;

// --- helpers ---------------------------------------------------------------------------------------------------
const sum = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor(s.length / 2)] ?? 0) : 0;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (x: number) => Math.round(x * 1000) / 10;

function checkLog(log: SimLog, result: SimResult): void {
  for (const side of [result.attacker, result.defender])
    for (const u of SIM_UNITS)
      if (side.start[u] !== side.lost[u] + side.fled[u] + side.remaining[u])
        throw new Error('Troop accounting failed');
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
  // Legal start: nobody on a wall, only archers on a tower.
  for (const s of log.squads) {
    const p = log.pieces.find((q) => q.x === s.x && q.y === s.y);
    if (p?.kind === 'wall' || (p?.kind === 'tower' && s.unit !== 'archer'))
      throw new Error('Illegal start placement');
  }
}

/** Alive share of a side at the end: remaining + fled (they ran, they live); dead is reported separately. */
const aliveShare = (result: SimResult, side: SimSideId) =>
  (sum(result[side].remaining) + sum(result[side].fled)) / sum(result[side].start);
const deadShare = (result: SimResult, side: SimSideId) => sum(result[side].lost) / sum(result[side].start);

interface Tally {
  n: number;
  largerWins: number;
  rounds: number[];
  reasons: Record<string, number>;
  winDead: number[];
  loseDead: number[];
  loseAlive: number[];
}
const newTally = (): Tally => ({
  n: 0,
  largerWins: 0,
  rounds: [],
  reasons: { broken: 0, wiped: 0, timeout: 0, undefended: 0 },
  winDead: [],
  loseDead: [],
  loseAlive: [],
});
function record(t: Tally, result: SimResult, log: SimLog, largerSide: SimSideId): void {
  checkLog(log, result);
  t.n++;
  t.largerWins += Number(result.winner === largerSide);
  t.rounds.push(result.rounds);
  t.reasons[result.reason] = (t.reasons[result.reason] ?? 0) + 1;
  const loser: SimSideId = result.winner === 'attacker' ? 'defender' : 'attacker';
  t.winDead.push(deadShare(result, result.winner));
  t.loseDead.push(deadShare(result, loser));
  t.loseAlive.push(aliveShare(result, loser));
}
const merge = (ts: Tally[]): Tally => {
  const m = newTally();
  for (const t of ts) {
    m.n += t.n;
    m.largerWins += t.largerWins;
    m.rounds.push(...t.rounds);
    for (const k of Object.keys(t.reasons)) m.reasons[k] = (m.reasons[k] ?? 0) + (t.reasons[k] ?? 0);
    m.winDead.push(...t.winDead);
    m.loseDead.push(...t.loseDead);
    m.loseAlive.push(...t.loseAlive);
  }
  return m;
};
const rate = (t: Tally) => t.largerWins / t.n;

function runVariant(v: VariantName, index: number) {
  const cfg = cfgFor(v, index);
  const cmp = (terrain: SimTerrain, pctLarge: number, ca: string, cb: string, pa: string, pb: string) => {
    // ca/pa = larger side's composition/plan; cb/pb = smaller side's. Roles alternate with the seed.
    const t = newTally();
    const large = buildSide(pa, pctLarge, ca);
    const small = buildSide(pb, 0, cb);
    const cell = `${terrain}-${pctLarge}-${ca}-${cb}-${pa}-${pb}`;
    const seeds = pctLarge === 15 ? GRID_SEEDS : SEEDS;
    for (let i = 0; i < seeds; i++) {
      const largerAttacks = pctLarge === 0 || i % 2 === 0;
      const [a, d] = largerAttacks ? [large, small] : [small, large];
      const { result, log } = simulateBattle(a, d, { terrain }, `hold-${cell}-${i}`, cfg);
      record(t, result, log, largerAttacks ? 'attacker' : 'defender');
      if (i === 0) {
        const again = simulateBattle(a, d, { terrain }, `hold-${cell}-${i}`, cfg);
        expect(JSON.stringify(again.log)).toBe(JSON.stringify(log));
      }
    }
    return t;
  };
  // +15%: (a) same composition + same plan, (b) same composition, all plan pairs, (c) different compositions, all plan pairs.
  const plus15 = new Map<string, { a: Tally[]; b: Tally[]; c: Tally[] }>();
  for (const terrain of terrains) {
    const g = { a: [] as Tally[], b: [] as Tally[], c: [] as Tally[] };
    for (const ca of compNames)
      for (const cb of compNames)
        for (const pa of planNames)
          for (const pb of planNames) {
            const t = cmp(terrain, 15, ca, cb, pa, pb);
            if (ca === cb) {
              g.b.push(t);
              if (pa === pb) g.a.push(t);
            } else g.c.push(t);
          }
    plus15.set(terrain, g);
  }
  // Mixed composition, all plan pairs: equal size, +50%, per terrain.
  const mixedGrid = new Map<string, Tally>();
  for (const terrain of terrains)
    for (const size of [0, 50])
      mixedGrid.set(
        `${terrain}-${size}`,
        merge(planNames.flatMap((pa) => planNames.map((pb) => cmp(terrain, size, 'mixed', 'mixed', pa, pb)))),
      );
  // Equal-composition cross matrix on plain (balance check of the compositions), larger = first named.
  const cross = new Map<string, number>();
  for (const ca of compNames)
    for (const cb of compNames) {
      const ts = planNames.flatMap((pa) => planNames.map((pb) => cmp('plain', 0, ca, cb, pa, pb)));
      cross.set(`${ca}>${cb}`, rate(merge(ts)));
    }
  // Forts: attacker plan vs a legal fort; the defender rotates among 4 plans.
  const forts = new Map<string, Tally>();
  for (const terrain of terrains)
    for (const level of [0, 1, 2, 3])
      for (const size of [0, 50])
        for (const pa of planNames) {
          const key = `${terrain}-${level}-${size}-${pa}`;
          const t = newTally();
          const a = buildSide(pa, size);
          const fplans = fortPlanNames(level);
          const defenders = fplans.map((p) => fortDefender(level, p, 0));
          for (let i = 0; i < SEEDS; i++) {
            const d = defenders[i % defenders.length] as SideOf;
            const { result, log } = simulateBattle(
              a,
              d,
              { terrain, fortLevel: level },
              `hold-fort-${key}-${i}`,
              cfg,
            );
            record(t, result, log, 'attacker');
          }
          forts.set(key, t);
        }
  return { plus15, mixedGrid, cross, forts };
}
type SideOf = SimSide;

function report(v: VariantName, data: ReturnType<typeof runVariant>) {
  const { plus15, mixedGrid, cross, forts } = data;
  const rows = terrains.map((terrain) => {
    const g = plus15.get(terrain) as { a: Tally[]; b: Tally[]; c: Tally[] };
    const eq = mixedGrid.get(`${terrain}-0`) as Tally;
    const p50 = mixedGrid.get(`${terrain}-50`) as Tally;
    return {
      variant: v,
      terrain,
      '(a) same+plan%': pct(rate(merge(g.a))),
      '(b) same,plans%': pct(rate(merge(g.b))),
      '(c) diff comp%': pct(rate(merge(g.c))),
      '+50 mixed%': pct(rate(p50)),
      'eq att%': pct(rate(eq)),
      eqMedRounds: median(eq.rounds),
      'eq brk/wipe/to': `${eq.reasons.broken}/${eq.reasons.wiped}/${eq.reasons.timeout}`,
      eqLoserAlive: pct(mean(eq.loseAlive)),
      eqLoserDead: pct(mean(eq.loseDead)),
    };
  });
  const fortRate = (terrain: string, level: number, size: number, plan?: string) =>
    mean(
      planNames
        .filter((p) => !plan || p === plan)
        .map((p) => rate(forts.get(`${terrain}-${level}-${size}-${p}`) as Tally)),
    ) * 100;
  const bestPlan = (terrain: string, level: number, size: number) =>
    Math.max(...planNames.map((p) => fortRate(terrain, level, size, p)));
  const fortRows = terrains.map((terrain) => ({
    variant: v,
    terrain,
    '+0 f0': Math.round(fortRate(terrain, 0, 0)),
    '+0 f1': Math.round(fortRate(terrain, 1, 0)),
    '+0 f1 best': Math.round(bestPlan(terrain, 1, 0)),
    '+0 f2': Math.round(fortRate(terrain, 2, 0)),
    '+0 f3': Math.round(fortRate(terrain, 3, 0)),
    '+50 f2': Math.round(fortRate(terrain, 2, 50)),
    '+50 f3': Math.round(fortRate(terrain, 3, 50)),
  }));
  const crossRows = compNames.map((ca) => ({
    variant: v,
    'equal size (plain), row beats col %': ca,
    ...Object.fromEntries(compNames.map((cb) => [cb, Math.round((cross.get(`${ca}>${cb}`) ?? 0) * 100)])),
  }));
  const r = (terrain: string, k: keyof (typeof rows)[number]) =>
    rows.find((x) => x.terrain === terrain)?.[k] as number;
  const checks: Record<string, boolean> = {
    '(c) plain 65-80': r('plain', '(c) diff comp%') >= 65 && r('plain', '(c) diff comp%') <= 80,
    '(c) forest 65-80': r('forest', '(c) diff comp%') >= 65 && r('forest', '(c) diff comp%') <= 80,
    '(a) all terrains 85-90 (+-3)': terrains.every(
      (t) => r(t, '(a) same+plan%') >= 82 && r(t, '(a) same+plan%') <= 93,
    ),
    '+0 vs fort2/3 <=10 (all terrains)': terrains.every(
      (t) => fortRate(t, 2, 0) <= 10 && fortRate(t, 3, 0) <= 10,
    ),
    'fort1 beatable by best plan (>=25)': terrains.every((t) => bestPlan(t, 1, 0) >= 25),
    '+50 vs fort2 >50 (all terrains)': terrains.every((t) => fortRate(t, 2, 50) > 50),
  };
  return { rows, fortRows, crossRows, checks, n: [...plus15.values()].length };
}

// --- M2 calibration against the owner's feel target only --------------------------------------------------------
const calGrid: CohesionParams[] = [1.4, 1.6, 1.8].flatMap((casualtyK) =>
  [0.15, 0.05].map((pursuit) => ({ casualtyK, pursuit })),
);
function feel(
  params: CohesionParams,
  prefix: string,
  seeds: number,
  extra: BattleSimConfig['experiment'] = {},
) {
  const cfg: BattleSimConfig = {
    ...BATTLE_SIM,
    maxSquads: 42,
    simVersion: 150,
    experiment: { cohesion: true, cohesionParams: params, ...extra },
  };
  const t = newTally();
  for (const pa of planNames)
    for (const pb of planNames) {
      const a = buildSide(pa, 0);
      const d = buildSide(pb, 0);
      for (let i = 0; i < seeds; i++) {
        const { result, log } = simulateBattle(a, d, { terrain: 'plain' }, `${prefix}-${pa}-${pb}-${i}`, cfg);
        record(t, result, log, 'attacker');
      }
    }
  return {
    medRounds: median(t.rounds),
    'break%': pct((t.reasons.broken ?? 0) / t.n),
    'loserAlive%': pct(mean(t.loseAlive)),
    'loserAlive p10%': pct([...t.loseAlive].sort((x, y) => x - y)[Math.floor(t.n * 0.1)] ?? 0),
    'loserDead%': pct(mean(t.loseDead)),
    'winnerDead%': pct(mean(t.winDead)),
    n: t.n,
  };
}
/** Lower is better: distance of the median from 8-12, shortfall of loser survival below 40%, non-break endings. */
const feelScore = (f: ReturnType<typeof feel>): number =>
  Math.max(0, 8 - f.medRounds, f.medRounds - 12) +
  Math.max(0, 40 - f['loserAlive%']) / 5 +
  (100 - f['break%']) / 20;

describe('composition balance (SIMULATED, baseline rules, equal size, plain, all plan pairs)', () => {
  it('prints who beats whom, so the +15% cross test uses comparable armies', () => {
    const cfg: BattleSimConfig = { ...BATTLE_SIM, maxSquads: 42, simVersion: 120 };
    const rows = compNames.map((ca) => {
      const row: Record<string, string | number> = { 'row beats col %': ca };
      for (const cb of compNames) {
        let wins = 0;
        let n = 0;
        for (const pa of planNames)
          for (const pb of planNames)
            for (let i = 0; i < 10; i++) {
              const { result } = simulateBattle(
                buildSide(pa, 0, ca),
                buildSide(pb, 0, cb),
                { terrain: 'plain' },
                `bal-${ca}-${cb}-${pa}-${pb}-${i}`,
                cfg,
              );
              wins += Number(result.winner === 'attacker');
              n++;
            }
        row[cb] = Math.round((wins / n) * 100);
      }
      return row;
    });
    console.table(rows);
    expect(rows.length).toBe(compNames.length);
  });
});

describe('M2 calibration to the feel target (SIMULATED)', () => {
  it('picks cohesion k and pursuit on tuning seeds, reports held-out seeds', () => {
    const tuned = calGrid.map((p) => ({ p, f: feel(p, 'tune', 30) }));
    console.log('\n== M2 grid, tuning seeds, equal plain fights, mixed vs mixed (16 plan pairs x 30) ==');
    console.table(
      tuned.map(({ p, f }) => ({
        k: p.casualtyK,
        pursuit: p.pursuit,
        score: Math.round(feelScore(f) * 10) / 10,
        ...f,
      })),
    );
    const best = [...tuned].sort((x, y) => feelScore(x.f) - feelScore(y.f))[0] as (typeof tuned)[number];
    const held = feel(best.p, 'hold-feel', 60);
    const heldDefault = feel({}, 'hold-feel', 60);
    console.log(`chosen: ${JSON.stringify(best.p)}`);
    console.table([
      { which: 'chosen (held-out)', ...held },
      { which: 'default COHESION (held-out)', ...heldDefault },
    ]);
    expect(held.n).toBeGreaterThan(0);
  }, 600_000);
});

describe('engagement experiment M1/M2 (SIMULATED)', () => {
  Object.keys(variantFlags).forEach((name, index) => {
    it(`variant ${name}: held-out metric table`, () => {
      const out = report(name as VariantName, runVariant(name as VariantName, index));
      console.log(`\n== ${name} (seeds/cell ${SEEDS}, +15 grid seeds/cell ${GRID_SEEDS}) ==`);
      console.table(out.rows);
      console.table(out.fortRows);
      console.table(out.crossRows);
      console.log(JSON.stringify(out.checks));
      expect(out.rows.length).toBeGreaterThan(0);
    }, 1_800_000);
  });
  it('keeps the default config free of experiments', () => {
    expect(BATTLE_SIM.experiment).toBeUndefined();
  });
});

// --- small unit tests per flag ---------------------------------------------------------------------------------

describe('M2 wall-cohesion ablation, forts only (SIMULATED)', () => {
  it('isolates the defender cohesion that walls add', () => {
    const arms: Record<string, () => NonNullable<BattleSimConfig['experiment']>> = {
      baseline: () => ({}),
      M2: () => ({ cohesion: true, cohesionParams: CHOSEN_COHESION }),
      'M2 default wallStart': () => ({ cohesion: true, cohesionParams: OLD_WALL_START }),
      'M2 no wall terms': () => ({
        cohesion: true,
        cohesionParams: { ...CHOSEN_COHESION, wallBrokenLoss: 0 },
      }),
      'M1+M2': () => ({
        effectiveStrength: true,
        cohesion: true,
        cohesionParams: CHOSEN_COHESION,
      }),
    };
    const rows: Record<string, string | number>[] = [];
    Object.entries(arms).forEach(([name, flags], index) => {
      const cfg: BattleSimConfig = {
        ...BATTLE_SIM,
        maxSquads: 42,
        simVersion: 200 + index,
        experiment: flags(),
      };
      for (const terrain of terrains) {
        const row: Record<string, string | number> = { arm: name, terrain };
        for (const level of [1, 2, 3])
          for (const size of [0, 50]) {
            const t = newTally();
            const defenders = fortPlanNames(level).map((p) => fortDefender(level, p, 0));
            for (const pa of planNames) {
              const a = buildSide(pa, size);
              for (let i = 0; i < SEEDS; i++) {
                const d = defenders[i % defenders.length] as SimSide;
                const key = `abl-${terrain}-${level}-${size}-${pa}-${i}`;
                const { result, log } = simulateBattle(a, d, { terrain, fortLevel: level }, key, cfg);
                record(t, result, log, 'attacker');
              }
            }
            row[`+${size} f${level}`] = Math.round(rate(t) * 100);
          }
        rows.push(row);
      }
    });
    console.log(
      '\n== M2 wall-cohesion ablation: attacker win % (4 attacker plans x rotating defender plans) ==',
    );
    console.table(rows);
    expect(rows.length).toBe(Object.keys(arms).length * terrains.length);
  }, 1_800_000);
});
describe('M1/M2 rules in isolation', () => {
  const fixed = (
    extra: BattleSimConfig['experiment'],
    board = { cols: 1, rows: 1, gap: 0 },
  ): BattleSimConfig => ({
    ...BATTLE_SIM,
    board,
    luck: { ...BATTLE_SIM.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
    experiment: extra ?? {},
    simVersion: 200,
  });
  const hits = (log: SimLog, s: number) =>
    log.rounds.map((r) =>
      r.filter((e) => e.t === 'hit' && e.s === s).map((e) => (e.t === 'hit' ? e.dmg : 0)),
    );
  const sword = (size: number): SimSide => ({ squads: [{ unit: 'swordsman', size, col: 0, row: 0 }] });
  const dummy: SimSide = { squads: [{ unit: 'levy', size: 200, col: 0, row: 0, order: 'hold' }] };

  it('M1: effective strength is capped at the front and shrinks with the square root of the men left', () => {
    const off = simulateBattle(sword(30), dummy, { terrain: 'plain' }, 1, fixed({})).log;
    const on = simulateBattle(
      sword(30),
      dummy,
      { terrain: 'plain' },
      1,
      fixed({ effectiveStrength: true }),
    ).log;
    expect(hits(off, 0)[0]).toEqual([30 * 4]);
    expect(hits(on, 0)[0]).toEqual([15 * 4]);
    const archer: SimSide = { squads: [{ unit: 'archer', size: 15, col: 0, row: 0 }] };
    expect(
      hits(
        simulateBattle(archer, dummy, { terrain: 'plain' }, 1, fixed({ effectiveStrength: true })).log,
        0,
      )[0],
    ).toEqual([12 * 3]);
    // gamma: size 10 (under the cap) mirror fight; round 2 strength follows men left, not size.
    const mirror = simulateBattle(
      sword(10),
      sword(10),
      { terrain: 'plain' },
      2,
      fixed({ effectiveStrength: true }),
    ).log;
    const taken = hits(mirror, 1)[0]?.[0] ?? 0; // hp the attacker lost in round 1
    const menLeft = Math.ceil((10 * 24 - taken) / 24);
    expect(hits(mirror, 0)[1]?.[0]).toBe(Math.round(10 * Math.sqrt(menLeft / 10) * 4));
  });

  it('M1: suppression is x0.85 next round and does not stack', () => {
    const board = { cols: 1, rows: 3, gap: 0 };
    const archers: SimSide = {
      squads: [
        { unit: 'archer', size: 15, col: 0, row: 0 },
        { unit: 'archer', size: 15, col: 0, row: 1 },
      ],
    };
    const levy: SimSide = { squads: [{ unit: 'levy', size: 200, col: 0, row: 0, order: 'hold' }] };
    const log = simulateBattle(
      archers,
      levy,
      { terrain: 'plain' },
      3,
      fixed({ effectiveStrength: true }, board),
    ).log;
    const dmg = hits(log, 2)
      .slice(0, 3)
      .map((r) => r[0]);
    expect(dmg).toEqual([30, Math.round(30 * 0.85), Math.round(30 * 0.85)]);
  });

  it('M2: a broken side ends the battle, survivors lose the pursuit share, troops are accounted for', () => {
    const cfg: BattleSimConfig = {
      ...BATTLE_SIM,
      maxSquads: 42,
      simVersion: 201,
      experiment: { cohesion: true },
    };
    const a = buildSide('line', 0);
    const d = buildSide('line', 0);
    let found = 0;
    for (let seed = 0; seed < 100 && found < 3; seed++) {
      const { result, log } = simulateBattle(a, d, { terrain: 'plain' }, `break-${seed}`, cfg);
      checkLog(log, result);
      expect(log.rounds.some((r) => r.some((e) => e.t === 'cohesion'))).toBe(true);
      if (result.reason !== 'broken') continue;
      found++;
      const last = log.rounds[log.rounds.length - 1] ?? [];
      const brk = last.find((e) => e.t === 'break');
      expect(brk).toBeDefined();
      const loser = brk?.t === 'break' ? brk.side : 'attacker';
      expect(result.winner).toBe(loser === 'attacker' ? 'defender' : 'attacker');
      expect(sum(result[loser].remaining)).toBe(0);
      const left = (result[loser].fled && sum(result[loser].fled)) || 0;
      expect(left + sum(result[loser].lost)).toBe(sum(result[loser].start));
      const cohLoser = last
        .filter((e) => e.t === 'cohesion' && e.side === loser)
        .map((e) => (e.t === 'cohesion' ? e.v : 1));
      expect(cohLoser[0]).toBeLessThanOrEqual(0);
    }
    expect(found).toBeGreaterThan(0);
    // Flag off: production shape, no cohesion events.
    const off = simulateBattle(a, d, { terrain: 'plain' }, 'break-0', { ...BATTLE_SIM, maxSquads: 42 }).log;
    expect(off.rounds.some((r) => r.some((e) => e.t === 'cohesion' || e.t === 'break'))).toBe(false);
  });
});

// --- arms A..F: shared denominator (B), convex drain (C), mountain rocks only at x=3 (E) ------------------------
type Experiment = NonNullable<BattleSimConfig['experiment']>;
const ARM_SEEDS = Number(process.env.ARMS_SEEDS ?? 40);
const ARM_GRID_SEEDS = Math.max(3, Math.round(ARM_SEEDS / 7));
const BASE_PARAMS: CohesionParams = CHOSEN_COHESION;
const CONVEX_PARAMS: CohesionParams = { ...CHOSEN_COHESION, casualtyK: 1.2, casualtyConvex: 1.5 };
const armFlags = (m1: boolean): Record<string, Experiment> => {
  const x = m1 ? { effectiveStrength: true } : {};
  return {
    A: { ...x, cohesion: true, cohesionParams: BASE_PARAMS },
    B: { ...x, cohesion: true, cohesionParams: BASE_PARAMS, sharedDenominator: true },
    C: { ...x, cohesion: true, cohesionParams: CONVEX_PARAMS },
    D: { ...x, cohesion: true, cohesionParams: CONVEX_PARAMS, sharedDenominator: true },
    E: { ...x, cohesion: true, cohesionParams: BASE_PARAMS, mountainRocksX: [3] },
    F: {
      ...x,
      cohesion: true,
      cohesionParams: CONVEX_PARAMS,
      sharedDenominator: true,
      mountainRocksX: [3],
    },
  };
};
const quantile = (xs: number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))] ?? 0;

function runArm(experiment: Experiment, prefix: string, seeds: number, gridSeeds: number) {
  const cfg: BattleSimConfig = { ...BATTLE_SIM, maxSquads: 42, simVersion: 300, experiment };
  const duel = (
    terrain: SimTerrain,
    pctLarge: number,
    ca: string,
    cb: string,
    pa: string,
    pb: string,
    n: number,
  ): Tally => {
    const t = newTally();
    const large = buildSide(pa, pctLarge, ca);
    const small = buildSide(pb, 0, cb);
    for (let i = 0; i < n; i++) {
      const largerAttacks = pctLarge === 0 || i % 2 === 0;
      const [a, d] = largerAttacks ? [large, small] : [small, large];
      const key = `${prefix}-${terrain}-${pctLarge}-${ca}-${cb}-${pa}-${pb}-${i}`;
      const { result, log } = simulateBattle(a, d, { terrain }, key, cfg);
      record(t, result, log, largerAttacks ? 'attacker' : 'defender');
      if (i === 0 && pctLarge === 0) {
        const again = simulateBattle(a, d, { terrain }, key, cfg);
        expect(JSON.stringify(again.log)).toBe(JSON.stringify(log));
      }
    }
    return t;
  };
  const diff: Record<string, number> = {};
  const same: Record<string, number> = {};
  for (const terrain of terrains) {
    const ds: Tally[] = [];
    const ss: Tally[] = [];
    for (const ca of compNames)
      for (const cb of compNames)
        for (const pa of planNames)
          for (const pb of planNames) {
            if (ca !== cb) ds.push(duel(terrain, 15, ca, cb, pa, pb, gridSeeds));
            else if (pa === pb) ss.push(duel(terrain, 15, ca, cb, pa, pb, gridSeeds * 2));
          }
    diff[terrain] = pct(rate(merge(ds)));
    same[terrain] = pct(rate(merge(ss)));
  }
  // Equal plain fights: mixed vs mixed, all plan pairs.
  const eq = merge(
    planNames.flatMap((pa) => planNames.map((pb) => duel('plain', 0, 'mixed', 'mixed', pa, pb, seeds))),
  );
  // Composition cross matrix at equal size (plain): does one composition beat all the others?
  const crossRate = (ca: string, cb: string) =>
    rate(
      merge(planNames.flatMap((pa) => planNames.map((pb) => duel('plain', 0, ca, cb, pa, pb, gridSeeds)))),
    );
  const compDominance = Math.max(
    ...compNames.map((ca) => Math.min(...compNames.filter((cb) => cb !== ca).map((cb) => crossRate(ca, cb)))),
  );
  // Forts (legal setups), defender rotating among 4 plans, attacker plan fixed.
  const fortRate = (terrain: SimTerrain, level: number, size: number, plan: string): number => {
    const t = newTally();
    const a = buildSide(plan, size);
    const defenders = fortPlanNames(level).map((p) => fortDefender(level, p, 0));
    for (let i = 0; i < seeds; i++) {
      const d = defenders[i % defenders.length] as SimSide;
      const key = `${prefix}-fort-${terrain}-${level}-${size}-${plan}-${i}`;
      const { result, log } = simulateBattle(a, d, { terrain, fortLevel: level }, key, cfg);
      record(t, result, log, 'attacker');
    }
    return rate(t) * 100;
  };
  const fortAvg = (terrain: SimTerrain, level: number, size: number) =>
    mean(planNames.map((p) => fortRate(terrain, level, size, p)));
  const plus0 = terrains.flatMap((t) => [fortAvg(t, 2, 0), fortAvg(t, 3, 0)]);
  const f1Best: Record<string, number> = {};
  for (const t of terrains) f1Best[t] = Math.max(...planNames.map((p) => fortRate(t, 1, 0, p)));
  const f2p50: Record<string, number> = {};
  for (const t of terrains) f2p50[t] = fortAvg(t, 2, 50);
  const row = {
    'diff plain': diff.plain as number,
    'diff forest': diff.forest as number,
    'diff mtn': diff.mountain as number,
    'diff river': diff.river as number,
    'same plain': same.plain as number,
    'same forest': same.forest as number,
    'same mtn': same.mountain as number,
    'same river': same.river as number,
    eqMedRounds: median(eq.rounds),
    'break%': pct((eq.reasons.broken ?? 0) / eq.n),
    'loserAlive med%': pct(median(eq.loseAlive)),
    'loserAlive p25%': pct(quantile(eq.loseAlive, 0.25)),
    'winnerDead%': pct(mean(eq.winDead)),
    'compMaxMinVsAll%': Math.round(compDominance * 100),
    '+0 f2/f3 max': Math.round(Math.max(...plus0)),
    'f1 best plain': Math.round(f1Best.plain as number),
    'f1 best min': Math.round(Math.min(...Object.values(f1Best))),
    '+50f2 plain': Math.round(f2p50.plain as number),
    '+50f2 forest': Math.round(f2p50.forest as number),
    '+50f2 mtn': Math.round(f2p50.mountain as number),
    '+50f2 river': Math.round(f2p50.river as number),
  };
  return row;
}
type ArmRow = ReturnType<typeof runArm>;
const armChecks = (r: ArmRow): Record<string, boolean> => ({
  'diff plain/forest 65-80': [r['diff plain'], r['diff forest']].every((v) => v >= 65 && v <= 80),
  'diff mtn/river 65-80': [r['diff mtn'], r['diff river']].every((v) => v >= 65 && v <= 80),
  'same 85-90 (+-3, all)': [r['same plain'], r['same forest'], r['same mtn'], r['same river']].every(
    (v) => v >= 82 && v <= 93,
  ),
  'eq rounds 8-12': r.eqMedRounds >= 8 && r.eqMedRounds <= 12,
  'break>=80': r['break%'] >= 80,
  'loser alive>=40 (med)': r['loserAlive med%'] >= 40,
  'no comp >80 vs all': r['compMaxMinVsAll%'] <= 80,
  '+0 f2/f3 <10': r['+0 f2/f3 max'] < 10,
  'f1 best >=25 (all terr)': r['f1 best min'] >= 25,
  '+50 f2 >=50 (all terr)': [r['+50f2 plain'], r['+50f2 forest'], r['+50f2 mtn'], r['+50f2 river']].every(
    (v) => v >= 50,
  ),
});

describe('arms A..F: shared denominator, convex drain, rocks at x=3 (SIMULATED, held-out seeds)', () => {
  it('prints arm metrics and pass/fail per target', () => {
    const run = (m1: boolean) => {
      const out = Object.entries(armFlags(m1)).map(([arm, flags]) => ({
        arm: m1 ? `${arm}+M1` : arm,
        ...runArm(flags, 'ab-hold', ARM_SEEDS, ARM_GRID_SEEDS),
      }));
      console.log(
        `\n== arms ${m1 ? 'with M1' : 'M2 only'} (seeds/cell ${ARM_SEEDS}, +15 grid ${ARM_GRID_SEEDS}) ==`,
      );
      console.table(out);
      console.table(out.map((r) => ({ arm: r.arm, ...armChecks(r) })));
      return out;
    };
    const out = run(false);
    if (process.env.ARMS_M1 === '1') run(true);
    expect(out.length).toBe(6);
  }, 3_600_000);

  it('arm D grid on tuning seeds (only when ARMS_GRID=1), chosen by the feel target', () => {
    if (process.env.ARMS_GRID !== '1') return;
    const rows = [1.0, 1.2, 1.4].flatMap((casualtyK) =>
      [1.0, 1.5, 2.0].map((casualtyConvex) => {
        const params: CohesionParams = { ...CHOSEN_COHESION, casualtyK, casualtyConvex };
        const f = feel(params, 'ab-tune', 20, { sharedDenominator: true });
        return { casualtyK, casualtyConvex, score: Math.round(feelScore(f) * 10) / 10, ...f };
      }),
    );
    console.table(rows);
    const best = [...rows].sort((x, y) => x.score - y.score)[0] as (typeof rows)[number];
    console.log(
      `D grid chosen on tuning seeds: ${JSON.stringify({ k: best.casualtyK, convex: best.casualtyConvex })}`,
    );
    const flags: Experiment = {
      cohesion: true,
      sharedDenominator: true,
      cohesionParams: { ...CHOSEN_COHESION, casualtyK: best.casualtyK, casualtyConvex: best.casualtyConvex },
    };
    console.table([{ arm: 'D*', ...runArm(flags, 'ab-hold', ARM_SEEDS, ARM_GRID_SEEDS) }]);
    expect(rows.length).toBe(9);
  }, 3_600_000);
});

// --- pools: +15 composition and planning (SIMULATED) -------------------------------------------------------------
// 40 seeded random 8-squad compositions (~120 men, at least one swordsman, spearman and archer). Plans come from
// rules, never hand-fitted to a result. Comps are generated from fixed "pools-comp" strings; every battle seed
// uses the separate "pools-hold" prefix and nothing was tuned on it.
const POOL_COMPS = 40;
const POOL_TUNE = Number(process.env.POOLS_TUNE ?? 8);
const POOL_HOLD = Number(process.env.POOLS_HOLD ?? 10);
type PoolSquad = [SimV2Unit, number];
const UNIT_ORDER: SimV2Unit[] = ['levy', 'swordsman', 'spearman', 'archer', 'healer'];
const BASE_SIZE: Record<SimV2Unit, number> = {
  levy: 20,
  swordsman: 15,
  spearman: 15,
  archer: 15,
  healer: 8,
  catapult: 5,
};
/** Counter of an enemy unit = the own unit that beats it (spearman > swordsman > archer > spearman). */
const COUNTERED_BY: Partial<Record<string, SimUnit>> = {
  swordsman: 'spearman',
  archer: 'swordsman',
  spearman: 'archer',
};

function genPoolComp(i: number): PoolSquad[] {
  const rng = createRng(`pools-comp-${i}`);
  const units: SimV2Unit[] = ['swordsman', 'spearman', 'archer'];
  let healers = 0;
  while (units.length < 8) {
    const u = rng.pick(['levy', 'swordsman', 'spearman', 'archer', 'healer'] as SimV2Unit[]);
    if (u === 'healer' && healers++ > 0) continue;
    units.push(u);
  }
  const w = units.map((u) => (u === 'healer' ? 8 : BASE_SIZE[u] * (0.8 + 0.4 * rng.next())));
  const fixed = units.filter((u) => u === 'healer').length * 8;
  const scale = (120 - fixed) / w.reduce((a, x, k) => a + (units[k] === 'healer' ? 0 : x), 0);
  return units
    .map((u, k): PoolSquad => [u, u === 'healer' ? 8 : Math.max(6, Math.round((w[k] as number) * scale))])
    .sort((a, b) => UNIT_ORDER.indexOf(a[0]) - UNIT_ORDER.indexOf(b[0]));
}
const POOL = Array.from({ length: POOL_COMPS }, (_, i) => genPoolComp(i));

const centreOut = (col: number): [number, number][] => [2, 1, 3, 0, 4].map((r) => [col, r]);
const ALL_CELLS: [number, number][] = [0, 1, 2].flatMap(centreOut);
const WING_CELLS: [number, number][] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 1],
  [1, 2],
  [2, 1],
];

const poolSide = (assign: ([number, number] | null)[], comp: PoolSquad[], pct: number): SimSide =>
  normalizeSquads(
    {
      squads: comp.map(([unit, size], i) => ({
        unit,
        size: Math.max(1, Math.round(size * (1 + pct / 100))),
        col: assign[i]?.[0] ?? null,
        row: assign[i]?.[1] ?? null,
      })),
    },
    BATTLE_SIM.maxSquads,
  );

/** Cells for `comp` by rule. Only counterLane reads the enemy (scouted); the rest ignore it. */
function planAssign(plan: string, comp: PoolSquad[], enemy?: SimSide): ([number, number] | null)[] {
  if (plan === 'line' || plan === 'fist') return comp.map((_, i) => planCells[plan]?.[i] ?? null);
  if (plan === 'wing') return comp.map((_, i) => WING_CELLS[i] ?? null);
  const out: ([number, number] | null)[] = comp.map(() => null);
  const free = (): [number, number][] =>
    ALL_CELLS.filter(([c, r]) => !out.some((o) => o && o[0] === c && o[1] === r));
  if (plan === 'kite') {
    // Archers take the front cells (centre out), everything else stands behind them in sorted order.
    const order = [...comp.keys()].sort(
      (a, b) => Number(comp[b]?.[0] === 'archer') - Number(comp[a]?.[0] === 'archer') || a - b,
    );
    order.forEach((idx, k) => (out[idx] = ALL_CELLS[k] ?? null));
    return out;
  }
  if (plan === 'counterLane' && enemy) {
    const used = new Set<number>();
    const front = (unit: SimUnit): number => comp.findIndex(([u], k) => u === unit && !used.has(k));
    for (let row = 0; row < BATTLE_SIM.board.rows; row++) {
      const foe = enemy.squads.find((s) => s.col === 0 && s.row === row);
      if (!foe) continue;
      const want = COUNTERED_BY[foe.unit];
      let k = want ? front(want) : -1;
      for (const u of ['swordsman', 'spearman', 'levy'] as SimUnit[]) if (k < 0) k = front(u);
      if (k < 0) continue;
      used.add(k);
      out[k] = [0, row];
    }
    const rest = comp.map((_, k) => k).filter((k) => !used.has(k));
    for (const k of rest) out[k] = free()[0] ?? null;
    return out;
  }
  throw new Error(`unknown plan ${plan}`);
}
const POOL_BLIND = ['line', 'fist', 'wing', 'kite'];
const POOL_PLANS = [...POOL_BLIND, 'counterLane'];
const poolBuild = (plan: string, comp: PoolSquad[], pct: number, enemy?: SimSide): SimSide =>
  poolSide(planAssign(plan, comp, enemy), comp, pct);

function runPools(experiment: Experiment, counterMultiplier: number | undefined, tag: string) {
  const cfg: BattleSimConfig = {
    ...BATTLE_SIM,
    maxSquads: 42,
    simVersion: 400,
    experiment,
    ...(counterMultiplier !== undefined && { counterMultiplier }),
  };
  const fight = (a: SimSide, d: SimSide, terrain: SimTerrain, key: string, arena: SimArena = { terrain }) => {
    const { result, log } = simulateBattle(a, d, arena, key, cfg);
    checkLog(log, result);
    return result;
  };
  const diff: Record<string, number> = {};
  const same: Record<string, number> = {};
  const best: Record<string, number> = {};
  const counts = { diff: 0, same: 0, best: 0 };
  for (const terrain of terrains) {
    let n = 0;
    let w = 0;
    let n3 = 0;
    let w3 = 0;
    let n2 = 0;
    let w2 = 0;
    for (let i = 0; i < POOL_COMPS; i++) {
      const A = POOL[i] as PoolSquad[];
      const B = POOL[(i + 1 + (i % 17)) % POOL_COMPS] as PoolSquad[];
      let k = 0;
      for (let sd = 0; sd < 3; sd++)
        for (const pa of POOL_BLIND)
          for (const pb of POOL_BLIND) {
            const large = poolBuild(pa, A, 15);
            const small = poolBuild(pb, B, 0);
            const la = (k + sd) % 2 === 0;
            const r = fight(
              la ? large : small,
              la ? small : large,
              terrain,
              `pools-hold-d-${terrain}-${i}-${pa}-${pb}-${sd}`,
            );
            n++;
            w += Number(r.winner === (la ? 'attacker' : 'defender'));
            k++;
          }
      for (const [j, p] of POOL_BLIND.entries()) {
        for (let s = 0; s < 4; s++) {
          const large = poolBuild(p, A, 15);
          const small = poolBuild(p, A, 0);
          const la = s % 2 === 0;
          const r = fight(
            la ? large : small,
            la ? small : large,
            terrain,
            `pools-hold-s-${terrain}-${i}-${j}-${s}`,
          );
          n3++;
          w3 += Number(r.winner === (la ? 'attacker' : 'defender'));
        }
      }
      // Best response: the smaller side (+0) sees the larger side's fixed line plan, picks its plan on tuning
      // seeds, and is judged on separate held-out seeds.
      const large = poolBuild('line', A, 15);
      const smallBy = (p: string) => poolBuild(p, B, 0, large);
      const score = (p: string): number => {
        let won = 0;
        for (let s = 0; s < POOL_TUNE; s++) {
          const la = s % 2 === 0;
          const sm = smallBy(p);
          const r = fight(la ? large : sm, la ? sm : large, terrain, `pools-tune-${terrain}-${i}-${p}-${s}`);
          won += Number(r.winner !== (la ? 'attacker' : 'defender'));
        }
        return won;
      };
      const pick = [...POOL_PLANS].map((p) => ({ p, v: score(p) })).sort((x, y) => y.v - x.v)[0]?.p ?? 'line';
      for (let s = 0; s < POOL_HOLD; s++) {
        const la = s % 2 === 0;
        const sm = smallBy(pick);
        const r = fight(la ? large : sm, la ? sm : large, terrain, `pools-hold-b-${terrain}-${i}-${s}`);
        n2++;
        w2 += Number(r.winner !== (la ? 'attacker' : 'defender'));
      }
    }
    diff[terrain] = pct(w / n);
    same[terrain] = pct(w3 / n3);
    best[terrain] = pct(w2 / n2);
    counts.diff = n;
    counts.same = n3;
    counts.best = n2;
  }
  // Fort sanity and equal fights (base 'mixed' comp from the earlier describes, held-out seeds).
  const fortRate = (terrain: SimTerrain, level: number, size: number, plan: string): number => {
    const t = newTally();
    const a = buildSide(plan, size);
    const defenders = fortPlanNames(level).map((p) => fortDefender(level, p, 0));
    for (let i = 0; i < ARM_SEEDS; i++) {
      const d = defenders[i % defenders.length] as SimSide;
      const { result, log } = simulateBattle(
        a,
        d,
        { terrain, fortLevel: level },
        `pools-hold-fort-${terrain}-${level}-${size}-${plan}-${i}`,
        cfg,
      );
      record(t, result, log, 'attacker');
    }
    return rate(t) * 100;
  };
  const fortAvg = (terrain: SimTerrain, level: number, size: number) =>
    mean(planNames.map((p) => fortRate(terrain, level, size, p)));
  const plus0 = terrains.flatMap((t) => [fortAvg(t, 2, 0), fortAvg(t, 3, 0)]);
  const eq = newTally();
  for (const pa of planNames)
    for (const pb of planNames)
      for (let i = 0; i < ARM_SEEDS; i++) {
        const { result, log } = simulateBattle(
          buildSide(pa, 0),
          buildSide(pb, 0),
          { terrain: 'plain' },
          `pools-hold-eq-${pa}-${pb}-${i}`,
          cfg,
        );
        record(eq, result, log, 'attacker');
      }
  const row = {
    arm: tag,
    'i plain': diff.plain as number,
    'i forest': diff.forest as number,
    'i mtn': diff.mountain as number,
    'i river': diff.river as number,
    'ii plain': best.plain as number,
    'ii forest': best.forest as number,
    'ii mtn': best.mountain as number,
    'ii river': best.river as number,
    'iii plain': same.plain as number,
    'iii forest': same.forest as number,
    'iii mtn': same.mountain as number,
    'iii river': same.river as number,
    '+0 f2/f3 max': Math.round(Math.max(...plus0)),
    '+50f2 plain': Math.round(mean(planNames.map((p) => fortRate('plain', 2, 50, p)))),
    '+50f2 forest': Math.round(fortAvg('forest', 2, 50)),
    '+50f2 mtn': Math.round(fortAvg('mountain', 2, 50)),
    '+50f2 river': Math.round(fortAvg('river', 2, 50)),
    eqMedRounds: median(eq.rounds),
    'loserAlive med%': pct(median(eq.loseAlive)),
  };
  return { row, counts };
}

describe('pools: +15 composition and planning (SIMULATED, held-out seeds)', () => {
  it('generates legal, seeded compositions', () => {
    expect(POOL).toEqual(Array.from({ length: POOL_COMPS }, (_, i) => genPoolComp(i)));
    for (const c of POOL) {
      expect(c.length).toBe(8);
      for (const u of ['swordsman', 'spearman', 'archer'] as SimUnit[])
        expect(c.some(([x]) => x === u)).toBe(true);
      const total = c.reduce((a, [, s]) => a + s, 0);
      expect(total).toBeGreaterThan(105);
      expect(total).toBeLessThan(135);
    }
  });

  it('plans are legal and non-scouted plans ignore the enemy', () => {
    const enemy = poolBuild('line', POOL[1] as PoolSquad[], 0);
    for (const plan of POOL_PLANS) {
      const side = poolBuild(plan, POOL[0] as PoolSquad[], 15, enemy);
      const cells = side.squads.filter((s) => s.col !== null).map((s) => `${s.col},${s.row}`);
      expect(new Set(cells).size).toBe(cells.length);
    }
    for (const plan of POOL_BLIND)
      expect(poolBuild(plan, POOL[0] as PoolSquad[], 0)).toEqual(
        poolBuild(plan, POOL[0] as PoolSquad[], 0, poolBuild('fist', POOL[5] as PoolSquad[], 0)),
      );
  });

  it('prints arms A0, T, K, T+K', () => {
    const base = { cohesion: true, cohesionParams: CHOSEN_COHESION };
    const arms: [string, Experiment, number | undefined][] = [
      ['A0', base, undefined],
      ['T', { ...base, counterSeeking: true }, undefined],
      ['K', base, 1.75],
      ['T+K', { ...base, counterSeeking: true }, 1.75],
    ];
    const only = process.env.POOLS_ARMS?.split(',');
    const out = arms
      .filter(([n]) => !only || only.includes(n))
      .map(([n, e, k]) => {
        const r = runPools(e, k, n);
        console.log(`arm ${n}: counts ${JSON.stringify(r.counts)}`);
        return r.row;
      });
    console.table(out);
    expect(out.length).toBeGreaterThan(0);
  }, 3_600_000);
});
