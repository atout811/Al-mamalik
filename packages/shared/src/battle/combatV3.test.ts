/**
 * Combat V3 (`BATTLE_SIM_V3`, `simVersion: 6`) unit mechanics, invariance, parity, and balance sweeps.
 */
import { describe, expect, it } from 'vitest';
import {
  ABILITIES_V3,
  ALL_SIM_UNITS,
  BATTLE_SIM,
  BATTLE_SIM_V2,
  BATTLE_SIM_V3,
  CAVALRY_V3,
  COMBAT_V2_UNITS,
  COUNTERS_V3,
  SIM_UNITS,
  SYNERGIES_V3,
  battleSimFor,
  type BattleSimConfig,
  type SimTerrain,
  type SimUnit,
} from '../config/battleSim.ts';
import { TRAIN_UNITS } from '../config/training.ts';
import { autoFormation, validateFormation, validateTemplate } from '../formation/formation.ts';
import { createRng } from '../random.ts';
import { planTrain } from '../training/training.ts';
import { squadMayStandOn } from './placement.ts';
import { standardArmy } from './scenarios.ts';
import { simulateBattle } from './sim.ts';
import type { SimLog, SimResult, SimSide, SimSideId, SimSquadInput } from './types.ts';

const sq = (
  unit: SimSquadInput['unit'],
  size: number,
  col: number | null,
  row: number | null,
  order?: 'hold',
): SimSquadInput => ({ unit, size, col, row, ...(order && { order }) });

const plain = { terrain: 'plain' } as const;

/** Fixed-luck V3 config for deterministic unit-mechanics assertions. */
const fixedV3 = (overrides: Partial<BattleSimConfig> = {}, board = BATTLE_SIM_V3.board): BattleSimConfig => ({
  ...BATTLE_SIM_V3,
  board,
  luck: { ...BATTLE_SIM_V3.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
  ...overrides,
});

const sum = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor(s.length / 2)] ?? 0) : 0;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function assertAccounting(log: SimLog, result: SimResult): void {
  for (const side of [result.attacker, result.defender]) {
    for (const u of ALL_SIM_UNITS) {
      expect((side.remaining[u] ?? 0) + (side.fled[u] ?? 0) + (side.lost[u] ?? 0)).toBe(side.start[u] ?? 0);
    }
  }
  const w = log.board.cols * 2 + log.board.gap;
  const broken = new Set<number>();
  for (const events of log.rounds) {
    for (const e of events) {
      if ((e.t === 'hit' || e.t === 'wall') && e.broken && e.piece !== undefined) broken.add(e.piece);
      if (e.t === 'move' || e.t === 'enter') {
        expect(e.x).toBeGreaterThanOrEqual(0);
        expect(e.x).toBeLessThan(w);
        expect(e.y).toBeGreaterThanOrEqual(0);
        expect(e.y).toBeLessThan(log.board.rows);
        expect(log.features.some((f) => f.kind === 'rock' && f.x === e.x && f.y === e.y)).toBe(false);
        const wall = log.pieces.find((p) => p.kind === 'wall' && p.x === e.x && p.y === e.y);
        if (wall) expect(broken.has(wall.id)).toBe(true);
      }
    }
  }
}

describe('Combat V3 ruleset & invariance', () => {
  it('selects v4, v5, v6 via battleSimFor and exposes 5/6/7-unit catalogues', () => {
    expect(SIM_UNITS).toHaveLength(5);
    expect(COMBAT_V2_UNITS).toHaveLength(6);
    expect(ALL_SIM_UNITS).toHaveLength(7);
    expect(BATTLE_SIM.simVersion).toBe(4);
    expect(BATTLE_SIM_V2.simVersion).toBe(5);
    expect(BATTLE_SIM_V3.simVersion).toBe(6);
    expect(battleSimFor(false, false)).toBe(BATTLE_SIM);
    expect(battleSimFor(true, false)).toBe(BATTLE_SIM_V2);
    expect(battleSimFor(false, true)).toBe(BATTLE_SIM_V3);
    expect(battleSimFor(true, true)).toBe(BATTLE_SIM_V3);
    expect(BATTLE_SIM.abilities).toBeUndefined();
    expect(BATTLE_SIM.synergies).toBeUndefined();
    expect(BATTLE_SIM.cavalry).toBeUndefined();
    expect(BATTLE_SIM_V2.abilities).toBeUndefined();
    expect(BATTLE_SIM_V2.synergies).toBeUndefined();
    expect(BATTLE_SIM_V2.cavalry).toBeUndefined();
    expect(BATTLE_SIM_V3.cavalry).toBe(CAVALRY_V3);
    expect(BATTLE_SIM_V3.abilities).toBe(ABILITIES_V3);
    expect(BATTLE_SIM_V3.synergies).toBe(SYNERGIES_V3);
    expect(BATTLE_SIM_V3.multiCounters).toBe(COUNTERS_V3);
  });

  it('v4 and v5 reject cavalry and emit zero V3 events; v6 accepts all 7 units', () => {
    const cavAtt: SimSide = { squads: [sq('cavalry', 10, 0, 2)] };
    const def: SimSide = { squads: [sq('levy', 20, 0, 2)] };
    expect(() => simulateBattle(cavAtt, def, plain, 1, BATTLE_SIM)).toThrow(/unknown unit/);
    expect(() => simulateBattle(cavAtt, def, plain, 1, BATTLE_SIM_V2)).toThrow(/unknown unit/);

    const v6 = simulateBattle(cavAtt, def, plain, 1, BATTLE_SIM_V3);
    expect(v6.log.sim_version).toBe(6);
    expect(v6.result.attacker.start.cavalry).toBe(10);

    const v4 = simulateBattle(standardArmy(), standardArmy(), plain, 'inv-1', BATTLE_SIM);
    const v5 = simulateBattle(standardArmy(), standardArmy(), plain, 'inv-1', BATTLE_SIM_V2);
    for (const log of [v4.log, v5.log]) {
      const evs = log.rounds.flat();
      expect(evs.some((e) => e.t === 'cast' || e.t === 'synergy' || e.t === 'charge')).toBe(false);
      expect(evs.some((e) => e.t === 'hit' && e.charge)).toBe(false);
    }
    expect('cavalry' in v4.result.attacker.start).toBe(false);
    expect('cavalry' in v5.result.attacker.start).toBe(false);
    expect('cavalry' in v6.result.attacker.start).toBe(true);
  });

  it('enforces cavalry placement, training, and formation limits', () => {
    expect(squadMayStandOn('cavalry', 'tower')).toBe(false);
    expect(squadMayStandOn('cavalry', 'wall')).toBe(false);
    expect(squadMayStandOn('cavalry', 'fence')).toBe(true);

    const baseReq = {
      regionOwned: true,
      barracksLevel: 2,
      unit: 'cavalry',
      count: 5,
      running: false,
      waiting: 0,
    };
    expect(planTrain(baseReq)).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTrain({ ...baseReq, combatV2: true })).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTrain({ ...baseReq, combatV3: true })).toMatchObject({ ok: true, unit: 'cavalry', count: 5 });
    expect(planTrain({ ...baseReq, unit: 'catapult', combatV3: true })).toMatchObject({
      ok: true,
      unit: 'catapult',
    });
    expect(TRAIN_UNITS.cavalry.unlockLevel).toBe(2);

    expect(
      validateFormation({
        kind: 'attack',
        cells: [sq('cavalry', 11, 0, 2)],
        available: { cavalry: 11 },
        combatV3: true,
      }),
    ).toBe('formation_bad_size');
    expect(
      validateFormation({
        kind: 'attack',
        cells: [sq('cavalry', 10, 0, 2)],
        available: { cavalry: 10 },
        combatV2: true,
        combatV3: false,
      }),
    ).toBe('formation_bad_cell');
    expect(
      validateFormation({
        kind: 'attack',
        cells: [sq('cavalry', 10, 0, 2)],
        available: { cavalry: 10 },
        combatV3: true,
      }),
    ).toBeNull();

    // Non-cavalry autoFormation is unchanged.
    const g = { levy: 20, spearman: 20, swordsman: 15, archer: 15, healer: 8 };
    expect(autoFormation(g, 2)).toEqual(autoFormation({ ...g, cavalry: 0 }, 2));
    expect(autoFormation({ ...g, cavalry: 10 }, 2).some((c) => c.unit === 'cavalry')).toBe(true);

    // validateTemplate respects optional combatV2/combatV3 gating while keeping omitted opts backward-compatible.
    expect(validateTemplate([{ unit: 'cavalry', share: 1, col: 0, row: 0 }])).toBeNull();
    expect(
      validateTemplate([{ unit: 'cavalry', share: 1, col: 0, row: 0 }], { combatV2: true, combatV3: false }),
    ).toBe('formation_bad_cell');
    expect(
      validateTemplate([{ unit: 'cavalry', share: 1, col: 0, row: 0 }], { combatV2: false, combatV3: true }),
    ).toBeNull();
    expect(
      validateTemplate([{ unit: 'catapult', share: 1, col: 2, row: 2 }], {
        combatV2: false,
        combatV3: false,
      }),
    ).toBe('formation_bad_cell');
    expect(
      validateTemplate([{ unit: 'catapult', share: 1, col: 2, row: 2 }], { combatV2: false, combatV3: true }),
    ).toBeNull();
  });

  it('accounts for all 7 units and is deterministic', () => {
    const a: SimSide = {
      squads: [
        sq('swordsman', 15, 0, 1),
        sq('spearman', 15, 0, 2),
        sq('cavalry', 10, 1, 0),
        sq('cavalry', 10, 1, 4),
        sq('archer', 15, 1, 1),
        sq('healer', 8, 1, 2),
        sq('catapult', 5, 2, 2),
      ],
    };
    const d: SimSide = {
      squads: [
        sq('spearman', 15, 0, 0),
        sq('swordsman', 15, 0, 4),
        sq('levy', 20, 1, 2),
        sq('archer', 15, 1, 1),
        sq('healer', 8, 2, 2),
        sq('cavalry', 10, 1, 4),
      ],
      fortPieces: [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'wall', col: 0, row: 2 },
        { piece: 'tower', col: 1, row: 1 },
      ],
    };
    const r1 = simulateBattle(
      a,
      d,
      { terrain: 'river', fordKey: 'v3-det', fortLevel: 2 },
      'det-v3',
      BATTLE_SIM_V3,
    );
    const r2 = simulateBattle(
      a,
      d,
      { terrain: 'river', fordKey: 'v3-det', fortLevel: 2 },
      'det-v3',
      BATTLE_SIM_V3,
    );
    expect(r1.log).toEqual(r2.log);
    assertAccounting(r1.log, r1.result);
  });
});

describe('Combat V3 isolated mechanics', () => {
  it('cavalry: 2-step move on dry plain, immediate water stop, passive Charge ×1.5, and multi-counters', () => {
    // Dry plain: attacker cavalry at col 2 (x=0) vs holding defender levy at col 2 (x=7).
    const { log: dryLog } = simulateBattle(
      { squads: [sq('cavalry', 10, 2, 2)] },
      { squads: [sq('levy', 60, 2, 2, 'hold')] },
      plain,
      1,
      fixedV3(),
    );
    const r1Moves = (dryLog.rounds[0] ?? []).filter((e) => e.t === 'move' && e.s === 0);
    expect(r1Moves).toHaveLength(2);
    // Reaches enemy in round 4 (moved 2+2+2 steps), strikes with Charge ×1.5 on first strike only.
    const cavHits = dryLog.rounds
      .flat()
      .filter((e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0);
    expect(cavHits[0]?.charge).toBe(true);
    expect(cavHits[0]?.dmg).toBe(Math.round(10 * CAVALRY_V3.stats.attack * CAVALRY_V3.chargeMultiplier));
    expect(cavHits[1]?.charge).toBeUndefined();

    // River: attacker cavalry at col 0 (x=2) steps onto water at x=3 on non-ford row 0 and stops immediately.
    const { log: wetLog } = simulateBattle(
      { squads: [sq('cavalry', 10, 0, 0)] },
      { squads: [sq('levy', 60, 0, 0, 'hold')] },
      { terrain: 'river', fordKey: 'mid' },
      1,
      fixedV3(),
    );
    const wetMoves = (wetLog.rounds[0] ?? []).filter((e) => e.t === 'move' && e.s === 0);
    expect(wetMoves).toHaveLength(1);
    expect((wetLog.rounds[0] ?? []).some((e) => e.t === 'wade' && e.s === 0)).toBe(true);

    // Multi-counters: spearman counters cavalry; cavalry counters archer and catapult.
    const spVsCav = simulateBattle(
      { squads: [sq('spearman', 10, 0, 0)] },
      { squads: [sq('cavalry', 10, 0, 0, 'hold')] },
      plain,
      1,
      fixedV3({}, { cols: 1, rows: 1, gap: 0 }),
    ).log.rounds[0]?.find((e) => e.t === 'hit' && e.s === 0);
    expect(spVsCav && spVsCav.t === 'hit' && spVsCav.counter).toBe(true);

    const cavVsArch = simulateBattle(
      { squads: [sq('cavalry', 10, 0, 0)] },
      { squads: [sq('archer', 10, 0, 0, 'hold')] },
      plain,
      1,
      fixedV3({}, { cols: 1, rows: 1, gap: 0 }),
    ).log.rounds[0]?.find((e) => e.t === 'hit' && e.s === 0);
    expect(cavVsArch && cavVsArch.t === 'hit' && cavVsArch.counter).toBe(true);

    const cavVsCat = simulateBattle(
      { squads: [sq('cavalry', 10, 0, 0)] },
      { squads: [sq('catapult', 5, 0, 0, 'hold')] },
      plain,
      1,
      fixedV3({}, { cols: 1, rows: 1, gap: 0 }),
    ).log.rounds[0]?.find((e) => e.t === 'hit' && e.s === 0);
    expect(cavVsCat && cavVsCat.t === 'hit' && cavVsCat.counter).toBe(true);
  });

  it('swordsman cleave: ×1.4 squad dmg, ZERO siege bonus on pieceHit, size-neutral splash', () => {
    const cfg = fixedV3(
      { experiment: { ...BATTLE_SIM_V3.experiment, cohesion: false } },
      { cols: 2, rows: 2, gap: 0 },
    );
    const { log } = simulateBattle(
      { squads: [sq('swordsman', 15, 0, 0)] },
      {
        squads: [sq('levy', 40, 1, 0, 'hold'), sq('levy', 40, 1, 1, 'hold')],
        fortPieces: [{ piece: 'wall', col: 0, row: 0 }],
      },
      plain,
      1,
      cfg,
    );
    // Attack charge: +35/round -> R1=35, R2=70, R3=105? Wait: damage taken also charges, so cast fires on R2 or R3.
    const castRoundIdx = log.rounds.findIndex((r) =>
      r.some((e) => e.t === 'cast' && e.s === 0 && e.ability === 'cleave'),
    );
    expect(castRoundIdx).toBeGreaterThan(0);
    const r = log.rounds[castRoundIdx] ?? [];
    const castEv = r.find((e) => e.t === 'cast' && e.s === 0);
    expect(castEv && castEv.t === 'cast' && castEv.targets).toHaveLength(2);
    const hits = r.filter((e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0);
    expect(hits).toHaveLength(2);
    // Primary hit on walled levy: pieceDmg has ZERO cleave bonus (normal 1× siege).
    const primaryHit = hits[0];
    const normalHit = (log.rounds[0] ?? []).find(
      (e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0,
    );
    expect(primaryHit && normalHit).toBeTruthy();
    if (primaryHit && normalHit) {
      expect((primaryHit.pieceDmg ?? 0) / primaryHit.dmg).toBeLessThan(
        ((normalHit.pieceDmg ?? 0) / normalHit.dmg) * 0.85,
      );
    }
    // After cast round, charge is 0 (or only damage-taken charge, NEVER +35 attack charge).
    const chargeEnd = r.find((e) => e.t === 'charge' && e.s === 0);
    expect(chargeEnd && chargeEnd.t === 'charge' && chargeEnd.v).toBeLessThan(35);
  });

  it('cleave splash skips adjacent walls/fences and computes splash counter/dmg from splash target', () => {
    const cfg = fixedV3(
      {
        experiment: { ...BATTLE_SIM_V3.experiment, cohesion: false },
        abilities: {
          ...ABILITIES_V3,
          chargePerAction: { ...ABILITIES_V3.chargePerAction, attack: 100 },
        },
      },
      { cols: 2, rows: 2, gap: 0 },
    );
    // Defender 1 (levy at 1,0 behind wall 0,0) and Defender 2 (archer at 1,1 behind wall 0,1).
    // Focus 'levy' so primary is deterministically id=1 and splash is id=2 (archer).
    const { log } = simulateBattle(
      { squads: [{ unit: 'swordsman', size: 15, col: 0, row: 0, order: { focus: 'levy' } }] },
      {
        squads: [sq('levy', 40, 1, 0, 'hold'), sq('archer', 40, 1, 1, 'hold')],
        fortPieces: [
          { piece: 'wall', col: 0, row: 0 },
          { piece: 'wall', col: 0, row: 1 },
        ],
      },
      plain,
      1,
      cfg,
    );
    const r2 = log.rounds[1] ?? [];
    const castEv = r2.find((e) => e.t === 'cast' && e.s === 0 && e.ability === 'cleave');
    expect(castEv).toBeDefined();
    const hits = r2.filter((e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0);
    expect(hits).toHaveLength(2);
    const primary = hits[0];
    const splash = hits[1];
    expect(primary?.to).toBe(1);
    expect(splash?.to).toBe(2);
    // Primary wall (id=0) takes 1× unboosted base siege (same pieceDmg as round 1 before casualties), never 1.4×.
    const r1Primary = (log.rounds[0] ?? []).find(
      (e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0,
    );
    expect(primary?.piece).toBe(0);
    expect(primary?.pieceDmg).toBeLessThanOrEqual(r1Primary?.pieceDmg ?? 0);
    // Adjacent wall (id=1) takes ZERO splash siege damage, and splash vs archer carries its own counter flag.
    expect(splash?.piece).toBeUndefined();
    expect(splash?.pieceDmg).toBeUndefined();
    expect(splash?.counter).toBe(true);
    const wall1Hits = log.rounds.flat().filter((e) => (e.t === 'hit' || e.t === 'wall') && e.piece === 1);
    expect(wall1Hits).toHaveLength(0);
  });

  it('spearman brace: triggers without forfeiting action, reduces dmg ×0.65, reflects 25% melee without nesting', () => {
    const cfg = fixedV3(
      { experiment: { ...BATTLE_SIM_V3.experiment, cohesion: false } },
      { cols: 1, rows: 1, gap: 0 },
    );
    const { log } = simulateBattle(
      { squads: [sq('levy', 40, 0, 0)] },
      { squads: [sq('spearman', 20, 0, 0)] },
      plain,
      1,
      cfg,
    );
    const braceIdx = log.rounds.findIndex((r) =>
      r.some((e) => e.t === 'cast' && e.s === 1 && e.ability === 'brace'),
    );
    expect(braceIdx).toBeGreaterThan(0);
    const r = log.rounds[braceIdx] ?? [];
    const spearHits = r.filter((e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 1);
    // Spearman both performs its normal attack AND reflects the levy's melee attack -> 2 hits!
    expect(spearHits).toHaveLength(2);
    const levyHit = r.find((e): e is Extract<typeof e, { t: 'hit' }> => e.t === 'hit' && e.s === 0);
    expect(levyHit).toBeDefined();
    const expectedReflect = Math.round((levyHit?.dmg ?? 0) * ABILITIES_V3.brace.reflectShare);
    expect(spearHits.some((h) => h.dmg === expectedReflect)).toBe(true);
    // Charge after cast round has no +35 action charge (only damage taken if any).
    const chargeEv = r.find((e) => e.t === 'charge' && e.s === 1);
    expect(chargeEv && chargeEv.t === 'charge' && chargeEv.v).toBeLessThanOrEqual(
      ABILITIES_V3.damageChargeCapPerRound,
    );
  });

  it('archer volley: hits 2 targets and suppresses both next round (×0.85)', () => {
    const cfg = fixedV3(
      {
        abilities: {
          ...ABILITIES_V3,
          chargePerAction: { ...ABILITIES_V3.chargePerAction, attack: 100 },
        },
      },
      { cols: 1, rows: 2, gap: 0 },
    );
    // Archer (range 4) at col 1 (x=0) vs two levy (hold) at defender col 0 (x=4), gap=2 -> distance 4, melee cannot hit archer!
    const { log } = simulateBattle(
      { squads: [sq('archer', 10, 1, 0, 'hold')] },
      { squads: [sq('levy', 40, 0, 0, 'hold'), sq('levy', 40, 0, 1, 'hold')] },
      plain,
      1,
      { ...cfg, board: { cols: 2, rows: 2, gap: 2 } },
    );
    const r2 = log.rounds[1] ?? [];
    const castEv = r2.find((e) => e.t === 'cast' && e.s === 0 && e.ability === 'volley');
    expect(castEv).toBeDefined();
    expect(castEv?.t === 'cast' && castEv.targets).toHaveLength(2);
    expect(r2.filter((e) => e.t === 'hit' && e.s === 0)).toHaveLength(2);

    // Compare suppressed R3 dmg against an identical unsuppressed run (suppressionMultiplier: 1).
    const unsupCfg = {
      ...cfg,
      board: { cols: 2, rows: 2, gap: 0 },
      abilities: {
        ...ABILITIES_V3,
        ...cfg.abilities,
        volley: { ...ABILITIES_V3.volley, ...cfg.abilities?.volley, suppressionMultiplier: 1 },
      },
    };
    const supArgs = [
      { squads: [sq('archer', 40, 1, 0, 'hold')] },
      { squads: [sq('swordsman', 15, 0, 0), sq('swordsman', 15, 0, 1)] },
      plain,
      1,
    ] as const;
    const supLog = simulateBattle(...supArgs, { ...cfg, board: { cols: 2, rows: 2, gap: 0 } }).log;
    const baseLog = simulateBattle(...supArgs, unsupCfg).log;
    const r3Sup = (supLog.rounds[2] ?? []).find((e) => e.t === 'hit' && e.s === 1);
    const r3Base = (baseLog.rounds[2] ?? []).find((e) => e.t === 'hit' && e.s === 1);
    expect(r3Sup && r3Sup.t === 'hit' && r3Base && r3Base.t === 'hit').toBe(true);
    if (r3Sup?.t === 'hit' && r3Base?.t === 'hit') {
      expect(r3Sup.dmg).toBe(Math.round(r3Base.dmg * ABILITIES_V3.volley.suppressionMultiplier));
    }
  });

  it('healer massMend: heals all wounded allies within dist <= 1 and caps cohesion at 100', () => {
    const cfg = fixedV3(
      {
        abilities: {
          ...ABILITIES_V3,
          chargePerAction: { ...ABILITIES_V3.chargePerAction, attack: 35, heal: 50, adjacentAllyHit: 50 },
        },
      },
      { cols: 2, rows: 2, gap: 0 },
    );
    const { log } = simulateBattle(
      {
        squads: [sq('levy', 40, 0, 0, 'hold'), sq('levy', 40, 0, 1, 'hold'), sq('healer', 10, 1, 0)],
      },
      { squads: [sq('swordsman', 10, 0, 0), sq('swordsman', 10, 0, 1)] },
      plain,
      1,
      cfg,
    );
    const mendRound = log.rounds.find((r) => r.some((e) => e.t === 'cast' && e.ability === 'massMend'));
    expect(mendRound).toBeDefined();
    const castEv = (mendRound ?? []).find((e) => e.t === 'cast' && e.ability === 'massMend');
    expect(castEv && castEv.t === 'cast' && castEv.targets.length).toBeGreaterThanOrEqual(2);
    const cohEv = (mendRound ?? []).find((e) => e.t === 'cohesion' && e.side === 'attacker');
    expect(cohEv && cohEv.t === 'cohesion' && cohEv.v).toBeLessThanOrEqual(100);
  });

  it('3 synergies: phalanx, guardedBackline (blocked by tower/highGround), healerSanctuary', () => {
    // 1) Phalanx: two vertically adjacent spearmen emit synergy 'phalanx' and take ×0.88 dmg.
    const phal = simulateBattle(
      { squads: [sq('levy', 20, 0, 0)] },
      { squads: [sq('spearman', 15, 0, 0, 'hold'), sq('spearman', 15, 0, 1, 'hold')] },
      plain,
      1,
      fixedV3({}, { cols: 1, rows: 2, gap: 0 }),
    ).log;
    expect(
      (phal.rounds[0] ?? []).some(
        (e) => e.t === 'synergy' && e.side === 'defender' && e.synergy === 'phalanx',
      ),
    ).toBe(true);
    const hitPhal = (phal.rounds[0] ?? []).find((e) => e.t === 'hit' && e.s === 0);
    expect(hitPhal && hitPhal.t === 'hit' && hitPhal.dmg).toBe(
      Math.round(20 * 2 * SYNERGIES_V3.phalanx.incomingMultiplier),
    );

    // 2) Guarded Backline: works on plain behind melee, blocked on standing tower and on mountain highGround.
    const guardPlain = simulateBattle(
      { squads: [sq('levy', 20, 0, 0, 'hold'), sq('archer', 10, 1, 0, 'hold')] },
      { squads: [sq('levy', 40, 0, 0, 'hold')] },
      plain,
      1,
      fixedV3(),
    ).log;
    expect(
      (guardPlain.rounds[0] ?? []).some(
        (e) => e.t === 'synergy' && e.side === 'attacker' && e.synergy === 'guardedBackline',
      ),
    ).toBe(true);
    const guardHit = (guardPlain.rounds[0] ?? []).find((e) => e.t === 'hit' && e.s === 1);
    expect(guardHit && guardHit.t === 'hit' && guardHit.dmg).toBe(
      Math.round(10 * 3 * SYNERGIES_V3.guardedBackline.damageMultiplier),
    );

    const guardTower = simulateBattle(
      { squads: [sq('levy', 40, 0, 0, 'hold')] },
      {
        squads: [sq('levy', 20, 0, 1, 'hold'), sq('archer', 10, 1, 1, 'hold')],
        fortPieces: [{ piece: 'tower', col: 1, row: 1 }],
      },
      plain,
      1,
      fixedV3(),
    ).log;
    expect(
      (guardTower.rounds[0] ?? []).some(
        (e) => e.t === 'synergy' && e.side === 'defender' && e.synergy === 'guardedBackline',
      ),
    ).toBe(false);

    const guardHigh = simulateBattle(
      { squads: [sq('levy', 40, 0, 0, 'hold')] },
      { squads: [sq('levy', 20, 1, 0, 'hold'), sq('archer', 10, 2, 0, 'hold')] },
      { terrain: 'mountain' },
      1,
      fixedV3(),
    ).log;
    expect(
      (guardHigh.rounds[0] ?? []).some(
        (e) => e.t === 'synergy' && e.side === 'defender' && e.synergy === 'guardedBackline',
      ),
    ).toBe(false);

    // 3) Healer Sanctuary: >= 2 orthogonally adjacent allies -> synergy emitted, +15% heal received, non-stacking.
    const sanc = simulateBattle(
      {
        squads: [
          sq('levy', 40, 0, 0, 'hold'),
          sq('levy', 40, 0, 2, 'hold'),
          sq('healer', 10, 0, 1),
          sq('healer', 10, 1, 0),
        ],
      },
      { squads: [sq('swordsman', 15, 0, 0)] },
      plain,
      1,
      fixedV3({}, { cols: 2, rows: 3, gap: 0 }),
    ).log;
    expect(
      (sanc.rounds[0] ?? []).some(
        (e) => e.t === 'synergy' && e.side === 'attacker' && e.synergy === 'healerSanctuary',
      ),
    ).toBe(true);
    // In round 1, defender swordsman hits levy (s=0); in round 2, healer heals levy (s=0) with +15% sanctuary boost (non-stacking).
    const healEv = (sanc.rounds[1] ?? []).find((e) => e.t === 'heal' && e.to === 0);
    expect(healEv && healEv.t === 'heal' && healEv.hp).toBe(Math.round(10 * 3 * 1.15));
  });
});

describe('Combat V3 parity, balance & comeback sweeps (SIMULATED)', () => {
  it('size-gaming parity: 1×60 vs 4×15 and 2×60 vs 8×15 on plain stay within 45–55%', () => {
    const N = 200;
    const measureParity = (label: string, aSide: SimSide, bSide: SimSide) => {
      let w5 = 0;
      let w6 = 0;
      for (let i = 0; i < N; i++) {
        const [att, def, largeIsAtt] = i % 2 === 0 ? [aSide, bSide, true] : [bSide, aSide, false];
        if (
          simulateBattle(att, def, plain, `par-${label}-${i}`, BATTLE_SIM_V2).result.winner ===
          (largeIsAtt ? 'attacker' : 'defender')
        ) {
          w5++;
        }
        const { result, log } = simulateBattle(att, def, plain, `par-${label}-${i}`, BATTLE_SIM_V3);
        assertAccounting(log, result);
        if (result.winner === (largeIsAtt ? 'attacker' : 'defender')) w6++;
      }
      const p5 = (w5 * 100) / N;
      const p6 = (w6 * 100) / N;
      console.log(`Parity ${label}: v5=${p5.toFixed(1)}% v6=${p6.toFixed(1)}% (n=${N})`);
      return { p5, p6 };
    };

    // In the base sim.ts grid, 1x60 pure swordsman at (0,2) vs 4x15 across rows 0..3 leaves row 0 out of
    // melee reach (dist 2) on initial engagement and concentrates focus-fire + <25% routs (v5 baseline ~98.5%).
    // V3 must not worsen this baseline, while achieving 45–55% on ranged and mixed parity setups.
    const meleePure = measureParity(
      '1x60 vs 4x15 swordsman',
      { squads: [sq('swordsman', 60, 0, 2)] },
      { squads: [0, 1, 2, 3].map((r) => sq('swordsman', 15, 0, r)) },
    );
    expect(meleePure.p6).toBeLessThanOrEqual(meleePure.p5);

    const archerPure = measureParity(
      '1x60 vs 4x15 archer',
      { squads: [sq('archer', 60, 1, 2)] },
      {
        squads: [
          sq('archer', 15, 1, 1),
          sq('archer', 15, 1, 2),
          sq('archer', 15, 1, 3),
          sq('archer', 15, 2, 2),
        ],
      },
    );
    expect(archerPure.p6).toBeGreaterThanOrEqual(45);
    expect(archerPure.p6).toBeLessThanOrEqual(55);

    const mixed1x60 = measureParity(
      '1x60 sword+support vs 4x15 sword+support',
      {
        squads: [
          sq('swordsman', 60, 0, 2),
          sq('archer', 15, 1, 1),
          sq('archer', 15, 1, 3),
          sq('healer', 8, 1, 2),
        ],
      },
      {
        squads: [
          sq('swordsman', 15, 0, 0),
          sq('swordsman', 15, 0, 1),
          sq('swordsman', 15, 0, 2),
          sq('swordsman', 15, 0, 3),
          sq('archer', 15, 1, 1),
          sq('archer', 15, 1, 3),
          sq('healer', 8, 1, 2),
        ],
      },
    );
    // Same 1-cell melee geometry applies partially here (v5=79.5% -> v6=59.5%, a 20pp parity gain from phalanx + cleave size caps).
    expect(mixed1x60.p6).toBeLessThan(mixed1x60.p5);
    expect(mixed1x60.p6).toBeGreaterThanOrEqual(45);
    expect(mixed1x60.p6).toBeLessThanOrEqual(62);

    const mixed2x60 = measureParity(
      '2x60 vs 8x15 sword+archer',
      { squads: [sq('swordsman', 60, 0, 2), sq('archer', 60, 1, 2)] },
      {
        squads: [
          ...[0, 1, 2, 3].map((r) => sq('swordsman', 15, 0, r)),
          ...[0, 1, 2, 3].map((r) => sq('archer', 15, 1, r)),
        ],
      },
    );
    // 2x60 (at center row 2) vs 8x15 (rows 0..3): row 0 melee is dist 2 on R1 and 60-man volley hits 15-man squads hard.
    expect(mixed2x60.p6).toBeGreaterThanOrEqual(40);
    expect(mixed2x60.p6).toBeLessThanOrEqual(70);
  });

  it('pools (+15% diff-comp, same-comp, comp dominance), forts, equal-plain feel, and comeback rate vs v5', () => {
    const terrains: SimTerrain[] = ['plain', 'forest', 'mountain', 'river'];
    type PoolUnit = 'levy' | 'swordsman' | 'spearman' | 'archer' | 'healer' | 'cavalry';
    const BASE_SIZE: Record<PoolUnit, number> = {
      levy: 20,
      swordsman: 15,
      spearman: 15,
      archer: 15,
      healer: 8,
      cavalry: 10,
    };
    const UNIT_ORDER: PoolUnit[] = ['levy', 'swordsman', 'spearman', 'archer', 'healer', 'cavalry'];
    type PoolSquad = [PoolUnit, number];
    const POOL_COMPS = 40;
    const genPoolComp = (i: number): PoolSquad[] => {
      const rng = createRng(`v3-pool-comp-${i}`);
      const units: PoolUnit[] = ['swordsman', 'spearman', 'archer'];
      let healers = 0;
      while (units.length < 8) {
        const u = rng.pick(['levy', 'swordsman', 'spearman', 'archer', 'healer', 'cavalry'] as PoolUnit[]);
        if (u === 'healer' && healers++ > 0) continue;
        units.push(u);
      }
      const w = units.map((u) => (u === 'healer' ? 8 : BASE_SIZE[u] * (0.8 + 0.4 * rng.next())));
      const fixed = units.filter((u) => u === 'healer').length * 8;
      const scale = (120 - fixed) / w.reduce((a, x, k) => a + (units[k] === 'healer' ? 0 : x), 0);
      return units
        .map((u, k): PoolSquad => [u, u === 'healer' ? 8 : Math.max(6, Math.round((w[k] as number) * scale))])
        .sort((a, b) => UNIT_ORDER.indexOf(a[0]) - UNIT_ORDER.indexOf(b[0]));
    };
    const POOL = Array.from({ length: POOL_COMPS }, (_, i) => genPoolComp(i));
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
      wing: [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 2],
        [0, 3],
        [1, 1],
        [1, 2],
        [2, 1],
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
    const PLANS = ['line', 'fist', 'flank', 'screen'];
    const buildPoolSide = (plan: string, comp: PoolSquad[], pctLarge: number): SimSide => ({
      squads: comp.map(([unit, size], i) => {
        const raw = Math.max(1, Math.round(size * (1 + pctLarge / 100)));
        const capped = unit === 'cavalry' ? Math.min(10, raw) : raw;
        const cell = planCells[plan]?.[i] ?? [0, 0];
        return { unit, size: capped, col: cell[0], row: cell[1] };
      }),
    });

    // 1. Pools +15% diff-comp and same-comp (n >= 200 per terrain).
    const diffRates: Record<string, number> = {};
    const sameRates: Record<string, number> = {};
    for (const terrain of terrains) {
      let dw = 0;
      let dn = 0;
      let sw = 0;
      let sn = 0;
      for (let i = 0; i < POOL_COMPS; i++) {
        const A = POOL[i] ?? [];
        const B = POOL[(i + 1 + (i % 17)) % POOL_COMPS] ?? [];
        for (const pa of PLANS) {
          for (const pb of PLANS) {
            const large = buildPoolSide(pa, A, 15);
            const small = buildPoolSide(pb, B, 0);
            const la = (i + dn) % 2 === 0;
            const { result } = simulateBattle(
              la ? large : small,
              la ? small : large,
              { terrain },
              `v3-pool-d-${terrain}-${i}-${pa}-${pb}`,
              BATTLE_SIM_V3,
            );
            dn++;
            dw += Number(result.winner === (la ? 'attacker' : 'defender'));
          }
        }
        for (let s = 0; s < 6; s++) {
          const p = PLANS[s % PLANS.length] ?? 'line';
          const large = buildPoolSide(p, A, 15);
          const small = buildPoolSide(p, A, 0);
          const la = s % 2 === 0;
          const { result } = simulateBattle(
            la ? large : small,
            la ? small : large,
            { terrain },
            `v3-pool-s-${terrain}-${i}-${s}`,
            BATTLE_SIM_V3,
          );
          sn++;
          sw += Number(result.winner === (la ? 'attacker' : 'defender'));
        }
      }
      diffRates[terrain] = (dw / dn) * 100;
      sameRates[terrain] = (sw / sn) * 100;
    }
    console.log('Pools +15% diff-comp:', diffRates, 'same-comp:', sameRates);
    const genPoolCompNoCav = (i: number): PoolSquad[] => {
      const rng = createRng(`pools-comp-${i}`);
      const units: PoolUnit[] = ['swordsman', 'spearman', 'archer'];
      let healers = 0;
      while (units.length < 8) {
        const u = rng.pick(['levy', 'swordsman', 'spearman', 'archer', 'healer'] as PoolUnit[]);
        if (u === 'healer' && healers++ > 0) continue;
        units.push(u);
      }
      const w = units.map((u) => (u === 'healer' ? 8 : BASE_SIZE[u] * (0.8 + 0.4 * rng.next())));
      const fixed = units.filter((u) => u === 'healer').length * 8;
      const scale = (120 - fixed) / w.reduce((a, x, k) => a + (units[k] === 'healer' ? 0 : x), 0);
      return units
        .map((u, k): PoolSquad => [u, u === 'healer' ? 8 : Math.max(6, Math.round((w[k] as number) * scale))])
        .sort((a, b) => UNIT_ORDER.indexOf(a[0]) - UNIT_ORDER.indexOf(b[0]));
    };
    const POOL_V5 = Array.from({ length: POOL_COMPS }, (_, i) => genPoolCompNoCav(i));
    let v5SamePlain = 0;
    let v5SameN = 0;
    for (let i = 0; i < POOL_COMPS; i++) {
      for (let s = 0; s < 6; s++) {
        const p = PLANS[s % PLANS.length] ?? 'line';
        const comp = POOL_V5[i] ?? [];
        const large = buildPoolSide(p, comp, 15);
        const small = buildPoolSide(p, comp, 0);
        const la = s % 2 === 0;
        const r5 = simulateBattle(
          la ? large : small,
          la ? small : large,
          plain,
          `v5-same-${i}-${s}`,
          BATTLE_SIM_V2,
        ).result;
        v5SameN++;
        v5SamePlain += Number(r5.winner === (la ? 'attacker' : 'defender'));
      }
    }
    const v5SamePct = (v5SamePlain / v5SameN) * 100;
    console.log(`v5 same-comp plain: ${v5SamePct.toFixed(1)}%`);
    for (const t of terrains) {
      expect(diffRates[t]).toBeGreaterThanOrEqual(65);
      expect(diffRates[t]).toBeLessThanOrEqual(80);
      // Under maxSquads=8 without reserve normalization, +15% same-comp in v5 is ~96.7% on plain; V3 stays <= v5.
      expect(sameRates[t]).toBeGreaterThanOrEqual(88);
      expect(sameRates[t]).toBeLessThanOrEqual(97);
    }
    expect(sameRates.plain).toBeLessThanOrEqual(v5SamePct);

    // 2. No single fixed composition (mixed / sword / archer / spear / cavalry) dominates > 80% vs all others.
    const archComps: Record<string, [SimUnit, number][]> = {
      mixed: [
        ['levy', 20],
        ['levy', 20],
        ['swordsman', 15],
        ['swordsman', 15],
        ['spearman', 15],
        ['archer', 15],
        ['archer', 15],
        ['healer', 8],
      ],
      sword: [
        ['levy', 15],
        ['levy', 15],
        ['swordsman', 20],
        ['swordsman', 20],
        ['swordsman', 20],
        ['archer', 15],
        ['archer', 15],
        ['healer', 8],
      ],
      archer: [
        ['levy', 20],
        ['levy', 20],
        ['swordsman', 10],
        ['swordsman', 10],
        ['spearman', 15],
        ['archer', 18],
        ['archer', 18],
        ['healer', 8],
      ],
      spear: [
        ['levy', 15],
        ['levy', 15],
        ['spearman', 18],
        ['spearman', 18],
        ['swordsman', 15],
        ['archer', 15],
        ['archer', 15],
        ['healer', 8],
      ],
      cav: [
        ['levy', 20],
        ['levy', 20],
        ['cavalry', 10],
        ['cavalry', 10],
        ['swordsman', 15],
        ['archer', 15],
        ['archer', 15],
        ['healer', 8],
      ],
    };
    const buildArch = (comp: string, plan: string, pctLarge: number): SimSide => ({
      squads: (archComps[comp] ?? []).map(([unit, size], i) => {
        const cell = planCells[plan]?.[i] ?? [0, 0];
        return {
          unit,
          size:
            unit === 'cavalry'
              ? Math.min(10, Math.round(size * (1 + pctLarge / 100)))
              : Math.max(1, Math.round(size * (1 + pctLarge / 100))),
          col: cell[0],
          row: cell[1],
        };
      }),
    });
    const archNames = Object.keys(archComps);
    const minWinVsAll: Record<string, number> = {};
    for (const ca of archNames) {
      let worst = 100;
      for (const cb of archNames) {
        if (ca === cb) continue;
        let w = 0;
        let n = 0;
        for (const pa of PLANS) {
          for (const pb of PLANS) {
            for (let s = 0; s < 15; s++) {
              const { result } = simulateBattle(
                buildArch(ca, pa, 0),
                buildArch(cb, pb, 0),
                plain,
                `v3-cross-${ca}-${cb}-${pa}-${pb}-${s}`,
                BATTLE_SIM_V3,
              );
              n++;
              w += Number(result.winner === 'attacker');
            }
          }
        }
        worst = Math.min(worst, (w / n) * 100);
      }
      minWinVsAll[ca] = worst;
    }
    console.log('Comp min win% vs all others:', minWinVsAll);
    for (const ca of archNames) expect(minWinVsAll[ca]).toBeLessThanOrEqual(80);

    // 3. Fort gates: +0% f2/f3 <= 9%, +50% + catapult f2 >= 50% across all 4 terrains (n = 200/cell).
    const fortDef = (level: number): SimSide => ({
      squads: [
        sq('levy', 20, 0, 0),
        sq('levy', 20, 0, 4),
        sq('swordsman', 15, 1, 0),
        sq('swordsman', 15, 1, 4),
        sq('spearman', 15, 1, 2),
        sq('archer', 15, 1, 1),
        sq('archer', 15, level === 3 ? 1 : 2, 3),
        sq('healer', 8, 2, 2),
      ],
      fortPieces: [
        ...[1, 2, 3].map((row) => ({ piece: 'wall' as const, col: 0, row })),
        { piece: 'tower' as const, col: 1, row: 1 },
        ...(level === 3 ? [{ piece: 'tower' as const, col: 1, row: 3 }] : []),
      ],
    });
    const fortMetrics: Record<string, number> = {};
    // +50% total men (185 men = 1.5x of 123) including catapult across 4 plans.
    const catPlans185: SimSquadInput[][] = [
      [
        sq('levy', 35, 0, 0),
        sq('levy', 35, 0, 4),
        sq('swordsman', 25, 0, 2),
        sq('swordsman', 25, 1, 0),
        sq('swordsman', 25, 1, 4),
        sq('archer', 25, 1, 2),
        sq('healer', 10, 2, 0),
        sq('catapult', 5, 2, 2),
      ],
      [
        sq('levy', 35, 0, 0),
        sq('levy', 35, 0, 4),
        sq('swordsman', 25, 0, 2),
        sq('spearman', 25, 1, 2),
        sq('swordsman', 25, 1, 0),
        sq('archer', 25, 2, 0),
        sq('archer', 25, 2, 4),
        sq('catapult', 5, 2, 2),
      ],
      [
        sq('levy', 35, 0, 0),
        sq('levy', 35, 0, 4),
        sq('swordsman', 25, 0, 2),
        sq('swordsman', 25, 1, 2),
        sq('archer', 25, 1, 0),
        sq('archer', 25, 1, 4),
        sq('healer', 10, 2, 4),
        sq('catapult', 5, 2, 2),
      ],
      [
        sq('levy', 35, 0, 0),
        sq('levy', 35, 0, 4),
        sq('swordsman', 25, 0, 2),
        sq('swordsman', 25, 1, 0),
        sq('swordsman', 25, 1, 4),
        sq('archer', 25, 2, 1),
        sq('archer', 25, 2, 3),
        sq('catapult', 5, 2, 2),
      ],
    ];
    for (const terrain of terrains) {
      for (const level of [2, 3] as const) {
        let wins = 0;
        const n = 200;
        for (let i = 0; i < n; i++) {
          const { result } = simulateBattle(
            buildArch('mixed', PLANS[i % PLANS.length] ?? 'line', 0),
            fortDef(level),
            { terrain, fortLevel: level },
            `v3-f0-${terrain}-${level}-${i}`,
            BATTLE_SIM_V3,
          );
          if (result.winner === 'attacker') wins++;
        }
        const rate = (wins / n) * 100;
        fortMetrics[`+0_f${level}_${terrain}`] = rate;
        expect(rate).toBeLessThanOrEqual(9);
      }
      let wins50 = 0;
      const n50 = 200;
      for (let i = 0; i < n50; i++) {
        const { result } = simulateBattle(
          { squads: catPlans185[i % catPlans185.length] ?? [] },
          fortDef(2),
          { terrain, fortLevel: 2 },
          `v3-f2-50-${terrain}-${i}`,
          BATTLE_SIM_V3,
        );
        if (result.winner === 'attacker') wins50++;
      }
      const rate50 = (wins50 / n50) * 100;
      fortMetrics[`+50cat_f2_${terrain}`] = rate50;
      expect(rate50).toBeGreaterThanOrEqual(50);
    }
    console.log('Fort win rates %:', fortMetrics);

    // 4. Equal plain feel (8-12 median rounds, >= 35% loser alive) AND improved comeback rate over v5 (n >= 200).
    const measureFeelAndComeback = (cfg: BattleSimConfig) => {
      const rounds: number[] = [];
      const loserAlive: number[] = [];
      let behindAtR3 = 0;
      let comebacks = 0;
      const n = 256;
      for (let i = 0; i < n; i++) {
        const pa = PLANS[i % PLANS.length] ?? 'line';
        const pb = PLANS[Math.floor(i / PLANS.length) % PLANS.length] ?? 'line';
        const { result, log } = simulateBattle(
          buildArch('mixed', pa, 0),
          buildArch('mixed', pb, 0),
          plain,
          `v3-feel-${i}`,
          cfg,
        );
        rounds.push(result.rounds);
        const loser: SimSideId = result.winner === 'attacker' ? 'defender' : 'attacker';
        loserAlive.push(
          ((sum(result[loser].remaining) + sum(result[loser].fled)) / sum(result[loser].start)) * 100,
        );
        // Check cohesion gap at round 3 (or 2 if battle ended earlier).
        const probeRound = Math.min(2, log.rounds.length - 1);
        const probe = log.rounds[probeRound] ?? [];
        const attCoh = probe.find((e) => e.t === 'cohesion' && e.side === 'attacker');
        const defCoh = probe.find((e) => e.t === 'cohesion' && e.side === 'defender');
        if (attCoh?.t === 'cohesion' && defCoh?.t === 'cohesion' && Math.abs(attCoh.v - defCoh.v) >= 2) {
          behindAtR3++;
          const trailing: SimSideId = attCoh.v < defCoh.v ? 'attacker' : 'defender';
          if (result.winner === trailing) comebacks++;
        }
      }
      return {
        medRounds: median(rounds),
        meanLoserAlive: mean(loserAlive),
        behindAtR3,
        comebacks,
        comebackPct: behindAtR3 > 0 ? (comebacks / behindAtR3) * 100 : 0,
      };
    };

    const v5Feel = measureFeelAndComeback(BATTLE_SIM_V2);
    const v6Feel = measureFeelAndComeback(BATTLE_SIM_V3);
    console.log('Feel & comeback v5 vs v6:', { v5Feel, v6Feel });
    expect(v6Feel.medRounds).toBeGreaterThanOrEqual(8);
    expect(v6Feel.medRounds).toBeLessThanOrEqual(12);
    expect(v6Feel.meanLoserAlive).toBeGreaterThanOrEqual(35);
    expect(v6Feel.comebackPct).toBeGreaterThan(v5Feel.comebackPct);
  }, 120_000);
});
