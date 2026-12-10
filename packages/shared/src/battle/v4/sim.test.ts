import { describe, expect, it } from 'vitest';
import { ABILITIES_V3, ALL_SIM_UNITS, SYNERGIES_V3 } from '../../config/battleSim.ts';
import { BATTLE_SIM_V4, type BattleSimV4Config } from '../../config/battleSimV4.ts';
import {
  autoFormation,
  formationToSimSide,
  validateFormation,
  validateTemplate,
} from '../../formation/formation.ts';
import { planTrain } from '../../training/training.ts';
import { isSimV4Log, type AnySimLog, type SimV4Log } from './types.ts';
import type { SimLog, SimSide, SimSquadInput } from '../types.ts';
import { simulateBattleV4 } from './sim.ts';

const plain = { terrain: 'plain' as const };

const sq = (
  unit: SimSquadInput['unit'],
  size: number,
  col: number | null,
  row: number | null,
  order?: SimSquadInput['order'],
): SimSquadInput => ({ unit, size, col, row, ...(order !== undefined && { order }) });

const MIXED: SimSquadInput[] = [
  sq('swordsman', 15, 0, 1),
  sq('spearman', 15, 0, 3),
  sq('archer', 15, 1, 2),
  sq('healer', 10, 2, 2),
];
const side = (squads: SimSquadInput[], fortPieces?: SimSide['fortPieces']): SimSide => ({
  squads,
  ...(fortPieces && { fortPieces }),
});

const fixedV4 = (overrides: Partial<BattleSimV4Config> = {}): BattleSimV4Config => ({
  ...BATTLE_SIM_V4,
  base: {
    ...BATTLE_SIM_V4.base,
    luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
  },
  ...overrides,
});

const ATTACKERS: SimSquadInput[][] = [
  MIXED,
  [sq('cavalry', 10, 1, 0), sq('cavalry', 10, 1, 4), sq('swordsman', 20, 0, 2), sq('archer', 15, 2, 2)],
  [sq('levy', 30, 0, 0), sq('levy', 30, 0, 4), sq('catapult', 5, 2, 2), sq('spearman', 20, 0, 2)],
];

/** Replays a V4 log and throws on any illegal move, cell sharing, obstacle entry, time order or accounting error. */
function checkLog(log: SimV4Log): void {
  const { cols, rows, gap } = log.board;
  const width = cols * 2 + gap;
  const squadMeta = new Map(log.squads.map((s) => [s.id, s]));
  const broken = new Set<number>();
  const rocks = new Set(
    BATTLE_SIM_V4.base.terrain[log.terrain].filter((f) => f.kind === 'rock').map((f) => `${f.x},${f.y}`),
  );
  const pos = new Map<
    number,
    { x: number; y: number; hold: { x: number; y: number; releaseT: number } | null; busyUntil: number }
  >();
  for (const s of log.squads) {
    if (s.x !== null && s.y !== null) pos.set(s.id, { x: s.x, y: s.y, hold: null, busyUntil: 0 });
  }
  const heldBy = (x: number, y: number, except: number): number | undefined => {
    for (const [id, p] of pos) {
      if (id === except) continue;
      if ((p.x === x && p.y === y) || (p.hold && p.hold.x === x && p.hold.y === y)) return id;
    }
    return undefined;
  };
  const assertLegalCell = (squadId: number, x: number, y: number): void => {
    expect(x >= 0 && x < width && y >= 0 && y < rows).toBe(true);
    expect(rocks.has(`${x},${y}`)).toBe(false);
    const meta = squadMeta.get(squadId);
    const piece = log.pieces.find((p) => p.x === x && p.y === y);
    if (piece && !broken.has(piece.id)) {
      if (piece.kind === 'wall') expect(broken.has(piece.id)).toBe(true);
      if (piece.kind === 'tower') expect(meta?.unit).toBe('archer');
      if (piece.kind === 'fence' && meta?.side === 'attacker') expect(broken.has(piece.id)).toBe(true);
    }
    expect(heldBy(x, y, squadId), `cell ${x},${y} taken`).toBeUndefined();
  };

  for (const [id, p] of pos) expect(heldBy(p.x, p.y, id)).toBeUndefined();

  let prev = 0;
  for (const e of log.events) {
    expect(e.t).toBeGreaterThanOrEqual(prev);
    expect(Number.isInteger(e.t)).toBe(true);
    prev = e.t;
    for (const p of pos.values()) if (p.hold && p.hold.releaseT <= e.t) p.hold = null;
    if (e.kind === 'enter') {
      expect(pos.has(e.s)).toBe(false);
      assertLegalCell(e.s, e.x, e.y);
      pos.set(e.s, { x: e.x, y: e.y, hold: null, busyUntil: e.t });
    } else if (e.kind === 'move') {
      const p = pos.get(e.s);
      expect(p, `move by dead/absent squad ${e.s}`).toBeDefined();
      if (!p) continue;
      expect(e.t).toBeGreaterThanOrEqual(p.busyUntil);
      expect({ x: p.x, y: p.y }).toEqual(e.from);
      expect(Math.max(Math.abs(e.to.x - e.from.x), Math.abs(e.to.y - e.from.y))).toBe(1);
      expect(Number.isInteger(e.arriveT) && e.arriveT > e.t).toBe(true);
      assertLegalCell(e.s, e.to.x, e.to.y);
      p.hold = { x: p.x, y: p.y, releaseT: e.arriveT };
      p.x = e.to.x;
      p.y = e.to.y;
      p.busyUntil = e.arriveT;
    } else if (e.kind === 'attack') {
      expect(pos.has(e.s)).toBe(true);
      expect(e.hitT).toBeGreaterThanOrEqual(e.t);
    } else if (e.kind === 'hit' || e.kind === 'wall') {
      if (e.broken && e.piece !== undefined) broken.add(e.piece);
    } else if (e.kind === 'death' || e.kind === 'rout') {
      expect(pos.delete(e.s)).toBe(true);
    }
  }
  const last = log.events[log.events.length - 1];
  expect(last?.kind).toBe('end');
  expect(log.durationMs).toBeLessThanOrEqual(BATTLE_SIM_V4.maxDurationMs);
  for (const who of ['attacker', 'defender'] as const) {
    const sum = log.summary[who];
    for (const u of ALL_SIM_UNITS) {
      const input = log.squads.filter((s) => s.side === who && s.unit === u).reduce((n, s) => n + s.size, 0);
      expect(sum.start[u] ?? 0).toBe(input);
      expect((sum.remaining[u] ?? 0) + (sum.fled[u] ?? 0) + (sum.lost[u] ?? 0)).toBe(input);
      expect(sum.remaining[u] ?? 0).toBeGreaterThanOrEqual(0);
      expect(sum.fled[u] ?? 0).toBeGreaterThanOrEqual(0);
      expect(sum.lost[u] ?? 0).toBeGreaterThanOrEqual(0);
    }
  }
}

describe('Combat V4 core invariants & gating', () => {
  it('tags logs with simVersion 7, includes pieces, and type-guards AnySimLog', () => {
    const { log } = simulateBattleV4(side(MIXED), side(MIXED), plain, 1);
    expect(log.sim_version).toBe(7);
    expect(log.pieces).toEqual([]);
    expect(isSimV4Log(log as AnySimLog)).toBe(true);
    expect(isSimV4Log({ sim_version: 6 } as SimLog)).toBe(false);
    expect(log.events.some((e) => e.kind === 'move')).toBe(true);
    expect(log.events.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('allows catapult and cavalry in combatV4 training and formation validation', () => {
    const baseReq = {
      regionOwned: true,
      barracksLevel: 2,
      unit: 'cavalry',
      count: 5,
      running: false,
      waiting: 0,
    };
    expect(planTrain({ ...baseReq, combatV4: true })).toMatchObject({ ok: true, unit: 'cavalry' });
    expect(planTrain({ ...baseReq, unit: 'catapult', combatV4: true })).toMatchObject({
      ok: true,
      unit: 'catapult',
    });
    expect(
      validateFormation({
        kind: 'attack',
        cells: [sq('cavalry', 10, 0, 2), sq('catapult', 5, 2, 2)],
        available: { cavalry: 10, catapult: 5 },
        combatV4: true,
      }),
    ).toBeNull();
    expect(
      validateTemplate(
        [
          { unit: 'cavalry', share: 1, col: 0, row: 0 },
          { unit: 'catapult', share: 1, col: 2, row: 2 },
        ],
        { combatV4: true },
      ),
    ).toBeNull();
  });

  it('is deterministic across terrains and forts; different seeds vary', () => {
    const fortDefender = side(
      [sq('spearman', 15, 1, 1), sq('archer', 15, 1, 2), sq('healer', 8, 2, 2)],
      [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'tower', col: 1, row: 2 },
      ],
    );
    for (const a of ATTACKERS) {
      const one = simulateBattleV4(side(a), fortDefender, { terrain: 'river', fordKey: 'r1' }, 'seed-x');
      const two = simulateBattleV4(side(a), fortDefender, { terrain: 'river', fordKey: 'r1' }, 'seed-x');
      expect(two).toEqual(one);
    }
    const logs = new Set<string>();
    for (let s = 0; s < 10; s++)
      logs.add(JSON.stringify(simulateBattleV4(side(MIXED), side(MIXED), plain, s).log));
    expect(logs.size).toBeGreaterThan(1);
  });

  it('every squad keeps its own clock (actions are not in lockstep)', () => {
    const { log } = simulateBattleV4(side(ATTACKERS[1] as SimSquadInput[]), side(MIXED), plain, 3);
    const times = new Set(
      log.events.filter((e) => e.kind === 'move' || e.kind === 'attack').map((e) => e.t % 1000),
    );
    expect(times.size).toBeGreaterThan(2);
  });

  it('terminates within maxDurationMs; nobody wiped = defender holds', () => {
    const hold: SimSquadInput[] = MIXED.map((q) => ({ ...q, order: 'hold' as const }));
    const { result } = simulateBattleV4(side(hold), side(hold.slice(3)), plain, 9);
    expect(result.durationMs).toBeLessThanOrEqual(BATTLE_SIM_V4.maxDurationMs);
    if (result.reason === 'timeout') expect(result.winner).toBe('defender');
  });

  it('an empty defender loses undefended immediately', () => {
    const { result } = simulateBattleV4(side(MIXED), side([]), plain, 1);
    expect(result.reason).toBe('undefended');
    expect(result.winner).toBe('attacker');
    expect(result.durationMs).toBe(0);
  });

  it('validates invalid fort placement and fort levels', () => {
    expect(() =>
      simulateBattleV4(side(MIXED, [{ piece: 'fence', col: 0, row: 0 }]), side(MIXED), plain, 1),
    ).toThrow(RangeError);
    expect(() =>
      simulateBattleV4(
        side(MIXED),
        side([sq('levy', 10, 0, 0)], [{ piece: 'wall', col: 0, row: 0 }]),
        plain,
        1,
      ),
    ).toThrow(RangeError);
    expect(() =>
      simulateBattleV4(
        side(MIXED),
        side([sq('swordsman', 10, 1, 1)], [{ piece: 'tower', col: 1, row: 1 }]),
        plain,
        1,
      ),
    ).toThrow(RangeError);
    expect(() =>
      simulateBattleV4(
        side(MIXED),
        side(MIXED, [{ piece: 'wall', col: 0, row: 0 }]),
        { terrain: 'plain', fortLevel: 1 },
        1,
      ),
    ).toThrow(RangeError);
  });

  it('keeps legal pathing, non-decreasing t, no overlap, and exact accounting across terrains & forts', () => {
    const terrains = ['plain', 'forest', 'mountain', 'river'] as const;
    const defFort = side(
      [
        sq('spearman', 15, 1, 1),
        sq('swordsman', 15, 1, 3),
        sq('archer', 15, 2, 1),
        sq('healer', 8, 2, 2),
        sq('levy', 20, null, null),
      ],
      [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'wall', col: 0, row: 3 },
        { piece: 'tower', col: 2, row: 1 },
      ],
    );
    for (const terrain of terrains) {
      for (let i = 0; i < ATTACKERS.length; i++) {
        for (let s = 0; s < 10; s++) {
          const att = side([...(ATTACKERS[i] as SimSquadInput[]), sq('levy', 20, null, null)]);
          const { log } = simulateBattleV4(
            att,
            defFort,
            { terrain, fordKey: `k-${s}` },
            `t-${terrain}-${i}-${s}`,
          );
          checkLog(log);
        }
      }
    }
  });
});

describe('Combat V4 terrains, forts, units, reserves, abilities, synergies & cohesion', () => {
  it('forest: tree cover halves arrow dmg (cover: true) and archers near trees get +1 range', () => {
    // Tree cells in forest are at x=2..5, y=0 and y=4.
    // Defender archer at col 0, row 0 (x=5, y=0, on tree) shoots attacker at col 2, row 0 (x=0, y=0): dist=5 (needs +1 range!).
    const { log } = simulateBattleV4(
      side([sq('levy', 30, 2, 0, 'hold')]),
      side([sq('archer', 10, 0, 0, 'hold')]),
      { terrain: 'forest' },
      1,
      fixedV4(),
    );
    const archerShot = log.events.find((e) => e.kind === 'hit' && e.s === 1);
    expect(archerShot).toBeDefined();

    // Attacker archer shoots defender levy standing on tree (x=5, y=0): half damage + cover: true.
    const forestCov = simulateBattleV4(
      side([sq('archer', 10, 0, 0, 'hold')]),
      side([sq('levy', 40, 0, 0, 'hold')]),
      { terrain: 'forest' },
      1,
      fixedV4(),
    ).log;
    const hitCov = forestCov.events.find((e) => e.kind === 'hit' && e.s === 0);
    expect(hitCov && hitCov.kind === 'hit' && hitCov.cover).toBe(true);
    expect(hitCov && hitCov.kind === 'hit' && hitCov.dmg).toBe(18);
  });

  it('mountain: rocks block movement and defender archers on back col get high ground (+20%, high: true)', () => {
    const { log } = simulateBattleV4(
      side([sq('swordsman', 20, 0, 1), sq('levy', 30, 2, 2, 'hold')]),
      side([sq('archer', 10, 2, 2, 'hold')]),
      { terrain: 'mountain' },
      1,
      fixedV4(),
    );
    checkLog(log);
    const movesOnRock = log.events.filter(
      (e) => e.kind === 'move' && (e.to.x === 3 || e.to.x === 4) && (e.to.y === 1 || e.to.y === 3),
    );
    expect(movesOnRock).toHaveLength(0);
    // Defender archer at col 2 (x=7) hits attacker swordsman once in range 4 (x=3 or x=4) with high: true (+20%).
    const highHit = log.events.find((e) => e.kind === 'hit' && e.s === 2);
    expect(highHit && highHit.kind === 'hit' && highHit.high).toBe(true);
    expect(highHit && highHit.kind === 'hit' && highHit.dmg).toBe(43.2);
  });

  it('river: records ford, routes via ford on short detour, emits wade/wet/dry when wading water', () => {
    // Ford at middle (row 2) when fordKey omitted. Attacker at (col 0, row 1) steps diagonally to ford (3, 2) instead of wading (3, 1)!
    const fordRun = simulateBattleV4(
      side([sq('swordsman', 20, 0, 1)]),
      side([sq('levy', 40, 0, 1, 'hold')]),
      { terrain: 'river' },
      1,
      fixedV4(),
    );
    expect(fordRun.log.ford).toBe(2);
    expect(fordRun.log.events.some((e) => e.kind === 'ford' && e.s === 0)).toBe(true);

    // Forced water wade: rocks/allies or direct row 0 with target far from ford, or row 0 vs row 0 with narrow board:
    // Actually on row 0, detouring to row 2 ford takes 2 diagonal steps vs 1 wade; let's block row 1 & 2 with allies so row 0 wades!
    const wadeRun = simulateBattleV4(
      side([
        sq('swordsman', 20, 0, 0),
        sq('levy', 40, 0, 1, 'hold'),
        sq('levy', 40, 0, 2, 'hold'),
        sq('levy', 40, 1, 1, 'hold'),
      ]),
      side([sq('levy', 60, 0, 0, 'hold')]),
      { terrain: 'river' },
      1,
      fixedV4(),
    );
    const wadeEv = wadeRun.log.events.find((e) => e.kind === 'wade' && e.s === 0);
    expect(wadeEv && wadeEv.kind === 'wade' && wadeEv.delayMs).toBe(BATTLE_SIM_V4.wadeDelayMs);
    expect(wadeRun.log.events.some((e) => e.kind === 'dry' && e.s === 0)).toBe(true);
    // If an archer stands in water, its shot deals ×0.75 with wet: true.
    const wetArcher = simulateBattleV4(
      side([sq('archer', 10, 0, 0), sq('levy', 40, 0, 1, 'hold'), sq('levy', 40, 0, 2, 'hold')]),
      side([sq('levy', 40, 0, 0, 'hold')]),
      {
        terrain: 'river',
      },
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          units: {
            ...BATTLE_SIM_V4.base.units,
            archer: { ...BATTLE_SIM_V4.base.units.archer, range: 2 },
          },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const wetHit = wetArcher.log.events.find((e) => e.kind === 'hit' && e.s === 0 && e.wet);
    expect(wetHit).toBeDefined();
    expect(wetHit && wetHit.kind === 'hit' && wetHit.dmg).toBe(27);
  });

  it('forts: wall manning shelters defender, catapult targets tower archer then wall then ground, towers break', () => {
    // 1. Wall manning: defender behind wall at col 1 fights across wall (pieceDmg + bleed), wall breaks -> brokenPieces.
    const wallFight = simulateBattleV4(
      side([sq('swordsman', 20, 0, 2), sq('catapult', 5, 2, 2)]),
      side([sq('swordsman', 20, 1, 2)], [{ piece: 'wall', col: 0, row: 2 }]),
      plain,
      1,
      fixedV4(),
    );
    checkLog(wallFight.log);
    expect(wallFight.log.pieces).toHaveLength(1);
    const shieldedHit = wallFight.log.events.find((e) => e.kind === 'hit' && e.piece === 0);
    expect(shieldedHit).toBeDefined();
    expect(wallFight.result.brokenPieces).toContain(0);

    // 2. Breakable tower: catapult targets archer on tower first, breaks tower, archer drops to ground.
    const towerFight = simulateBattleV4(
      side([
        sq('archer', 25, 0, 2, 'hold'),
        sq('catapult', 5, 1, 1, 'hold'),
        sq('catapult', 5, 1, 3, 'hold'),
      ]),
      side([sq('archer', 40, 1, 2), sq('levy', 60, 2, 4, 'hold')], [{ piece: 'tower', col: 1, row: 2 }]),
      plain,
      1,
      fixedV4(),
    );
    checkLog(towerFight.log);
    const firstCatHit = towerFight.log.events.find((e) => e.kind === 'hit' && e.s === 1);
    expect(firstCatHit && firstCatHit.kind === 'hit' && firstCatHit.target).toBe(3);
    const towerBreak = towerFight.log.events.find((e) => e.kind === 'hit' && e.piece === 0 && e.broken);
    expect(towerBreak).toBeDefined();
    expect(towerFight.result.brokenPieces).toContain(0);
    // After tower breaks, subsequent hits on archer have no piece!
    const laterHits = towerFight.log.events.filter(
      (e) => e.kind === 'hit' && e.target === 3 && e.t > (towerBreak?.t ?? 0),
    );
    expect(laterHits.length).toBeGreaterThan(0);
    for (const h of laterHits) if (h.kind === 'hit') expect(h.piece).toBeUndefined();

    // 3. Catapult attacks empty standing wall when no tower/sheltered squad in reach, then hits ground squad.
    const emptyWall = simulateBattleV4(
      side([sq('catapult', 5, 0, 2, 'hold')]),
      side([sq('levy', 40, 2, 2, 'hold')], [{ piece: 'wall', col: 0, row: 2 }]),
      plain,
      1,
      fixedV4(),
    );
    expect(emptyWall.log.events.some((e) => e.kind === 'wall' && e.s === 0 && e.piece === 0)).toBe(true);
  });

  it('cavalry passive Charge (×1.5 after >= 2 dry steps, resets on water) and catapult minRange', () => {
    // Cavalry at col 2 (x=0) runs across gap to holding levy at col 2 (x=7): >= 2 dry steps -> first strike charge: true.
    const cavRun = simulateBattleV4(
      side([sq('cavalry', 10, 2, 2)]),
      side([sq('levy', 20, 2, 2, 'hold')]),
      plain,
      1,
      fixedV4(),
    );
    const cavHits = cavRun.log.events.filter((e) => e.kind === 'hit' && e.s === 0);
    expect(cavHits[0] && cavHits[0].kind === 'hit' && cavHits[0].charge).toBe(true);
    const cavCfg = BATTLE_SIM_V4.base.cavalry;
    expect(cavCfg).toBeDefined();
    expect(cavHits[0] && cavHits[0].kind === 'hit' && cavHits[0].dmg).toBe(
      10 * (cavCfg?.stats.attack ?? 0) * (cavCfg?.chargeMultiplier ?? 0),
    );
    expect(cavHits[1] && cavHits[1].kind === 'hit' && cavHits[1].charge).toBeUndefined();

    // Cavalry stepping into water resets drySteps so first hit right after water (only 1 dry step out of water) has no charge.
    const cavWet = simulateBattleV4(
      side([sq('cavalry', 10, 0, 0), sq('levy', 40, 0, 1, 'hold'), sq('levy', 40, 0, 2, 'hold')]),
      side([sq('levy', 60, 0, 0, 'hold')]),
      { terrain: 'river' },
      1,
      fixedV4(),
    );
    const cavWetHit = cavWet.log.events.find((e) => e.kind === 'hit' && e.s === 0);
    expect(cavWetHit && cavWetHit.kind === 'hit' && cavWetHit.charge).toBeUndefined();

    // Catapult minRange 2: cannot strike adjacent enemy.
    const catClose = simulateBattleV4(
      side([sq('catapult', 5, 0, 0, 'hold')]),
      side([sq('levy', 40, 0, 0, 'hold')]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 1, rows: 1, gap: 0 },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    expect(catClose.log.events.some((e) => e.kind === 'hit' && e.s === 0)).toBe(false);
  });

  it('reserves enter vacated cells after reserveEnterMs with enter event', () => {
    const { log } = simulateBattleV4(
      side([sq('swordsman', 2, 0, 2), sq('swordsman', 20, null, null)]),
      side([sq('spearman', 20, 0, 2, 'hold')]),
      plain,
      1,
      fixedV4(),
    );
    checkLog(log);
    const death = log.events.find((e) => e.kind === 'death' && e.s === 0);
    const enter = log.events.find((e) => e.kind === 'enter' && e.s === 1);
    expect(death).toBeDefined();
    expect(enter).toBeDefined();
    if (death && enter && enter.kind === 'enter') {
      expect(enter.t).toBe(death.t + BATTLE_SIM_V4.reserveEnterMs);
      expect(enter.x).toBe(2);
      expect(enter.y).toBe(2);
    }
  });

  it('abilities: cleave, brace, volley (suppression), massMend (+cohesion)', () => {
    // 1. Swordsman cleave
    const cleaveRun = simulateBattleV4(
      side([sq('swordsman', 30, 0, 0)]),
      side([sq('levy', 40, 0, 0, 'hold'), sq('levy', 40, 0, 1, 'hold')]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 1, rows: 2, gap: 0 },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const cleaveEv = cleaveRun.log.events.find((e) => e.kind === 'cast' && e.ability === 'cleave');
    expect(cleaveEv && cleaveEv.kind === 'cast' && cleaveEv.targets).toHaveLength(2);

    // 2. Spearman brace
    const braceRun = simulateBattleV4(
      side([sq('levy', 40, 0, 0)]),
      side([sq('spearman', 20, 0, 0)]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 1, rows: 1, gap: 0 },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const braceCast = braceRun.log.events.find(
      (e) => e.kind === 'cast' && e.s === 1 && e.ability === 'brace',
    );
    expect(braceCast).toBeDefined();
    // During braceDurationMs, spearman reflects melee hits from levy back onto levy (s=1 -> target=0).
    const reflectHits = braceRun.log.events.filter(
      (e) =>
        e.kind === 'hit' &&
        e.s === 1 &&
        e.target === 0 &&
        e.t >= (braceCast?.t ?? 0) &&
        e.t < (braceCast?.t ?? 0) + BATTLE_SIM_V4.braceDurationMs &&
        !braceRun.log.events.some((a) => a.kind === 'attack' && a.s === 1 && a.hitT === e.t),
    );
    expect(reflectHits.length).toBeGreaterThan(0);

    // 3. Archer volley + timed suppression
    const fastCharge = {
      ...ABILITIES_V3,
      chargePerAction: { ...ABILITIES_V3.chargePerAction, attack: 100 },
    };
    const volleyArgs = [
      side([sq('archer', 20, 1, 0, 'hold')]),
      side([sq('spearman', 15, 0, 0, 'hold'), sq('spearman', 15, 1, 1, 'hold')]),
      plain,
      1,
    ] as const;
    const volleyRun = simulateBattleV4(
      ...volleyArgs,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 2, rows: 2, gap: 0 },
          abilities: fastCharge,
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const volleyEv = volleyRun.log.events.find(
      (e) => e.kind === 'cast' && e.s === 0 && e.ability === 'volley',
    );
    expect(volleyEv && volleyEv.kind === 'cast' && volleyEv.targets).toHaveLength(2);
    // Verify suppressed spearman deals ×0.85 damage after volley hits (at t=1840, affecting t=2200 -> hitT=2550).
    const baseNoSup = simulateBattleV4(
      ...volleyArgs,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 2, rows: 2, gap: 0 },
          abilities: {
            ...fastCharge,
            volley: { ...fastCharge.volley, suppressionMultiplier: 1 },
          },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const supHit = volleyRun.log.events.find((e) => e.kind === 'hit' && e.s === 1 && e.t > 2000);
    const unsupHit = baseNoSup.log.events.find((e) => e.kind === 'hit' && e.s === 1 && e.t > 2000);
    expect(supHit && supHit.kind === 'hit').toBe(true);
    expect(unsupHit && unsupHit.kind === 'hit').toBe(true);
    if (supHit?.kind === 'hit' && unsupHit?.kind === 'hit') {
      expect(supHit.dmg).toBeCloseTo(unsupHit.dmg * ABILITIES_V3.volley.suppressionMultiplier, 1);
    }

    // 4. Healer massMend (+cohesion)
    const mendRun = simulateBattleV4(
      side([sq('levy', 40, 0, 0, 'hold'), sq('levy', 40, 0, 1, 'hold'), sq('healer', 10, 1, 0)]),
      side([sq('swordsman', 25, 0, 0), sq('swordsman', 25, 0, 1)]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 2, rows: 2, gap: 0 },
          abilities: {
            ...ABILITIES_V3,
            chargePerAction: { ...ABILITIES_V3.chargePerAction, attack: 35, heal: 50, adjacentAllyHit: 50 },
          },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const mendEv = mendRun.log.events.find((e) => e.kind === 'cast' && e.ability === 'massMend');
    expect(mendEv && mendEv.kind === 'cast' && mendEv.targets.length).toBeGreaterThanOrEqual(2);
    expect(mendRun.log.events.some((e) => e.kind === 'cohesion')).toBe(true);
  });

  it('synergies: phalanx, guardedBackline, healerSanctuary emit only on change and apply bonuses', () => {
    const phal = simulateBattleV4(
      side([sq('levy', 20, 0, 0)]),
      side([sq('spearman', 15, 0, 0, 'hold'), sq('spearman', 15, 0, 1, 'hold')]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 1, rows: 2, gap: 0 },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    const phalSyns = phal.log.events.filter(
      (e) => e.kind === 'synergy' && e.side === 'defender' && e.synergy === 'phalanx',
    );
    expect(phalSyns).toHaveLength(1);
    const hitPhal = phal.log.events.find((e) => e.kind === 'hit' && e.s === 0);
    expect(hitPhal && hitPhal.kind === 'hit' && hitPhal.dmg).toBe(
      20 * 2 * SYNERGIES_V3.phalanx.incomingMultiplier,
    );

    const sanc = simulateBattleV4(
      side([sq('levy', 40, 0, 0, 'hold'), sq('levy', 40, 0, 2, 'hold'), sq('healer', 10, 0, 1)]),
      side([sq('swordsman', 15, 0, 0)]),
      plain,
      1,
      fixedV4({
        base: {
          ...BATTLE_SIM_V4.base,
          board: { cols: 2, rows: 3, gap: 0 },
          luck: { ...BATTLE_SIM_V4.base.luck, rollMin: 1, rollMax: 1, critChance: 0, routChance: 0 },
        },
      }),
    );
    expect(
      sanc.log.events.some(
        (e) => e.kind === 'synergy' && e.side === 'attacker' && e.synergy === 'healerSanctuary',
      ),
    ).toBe(true);
    const guard = simulateBattleV4(
      side([sq('levy', 20, 0, 0, 'hold'), sq('archer', 10, 1, 0, 'hold')]),
      side([sq('levy', 40, 0, 0, 'hold')]),
      plain,
      1,
      fixedV4(),
    );
    expect(
      guard.log.events.some(
        (e) => e.kind === 'synergy' && e.side === 'attacker' && e.synergy === 'guardedBackline',
      ),
    ).toBe(true);
  });

  it('rout, cohesion break, and pursuit maintain exact troop accounting', () => {
    // High rout chance + tiny defender forces rout / cohesion break.
    let sawRout = false;
    let sawBreak = false;
    for (let s = 0; s < 20; s++) {
      const { log, result } = simulateBattleV4(
        side(MIXED),
        side([sq('levy', 30, 0, 1), sq('levy', 30, 0, 3), sq('levy', 15, null, null)]),
        plain,
        `coh-${s}`,
      );
      checkLog(log);
      if (log.events.some((e) => e.kind === 'rout')) sawRout = true;
      if (result.reason === 'broken') {
        sawBreak = true;
        expect(log.events.some((e) => e.kind === 'break')).toBe(true);
      }
    }
    expect(sawRout).toBe(true);
    expect(sawBreak).toBe(true);
  });
});

describe('Combat V4 balance sanity (SIMULATED)', () => {
  it('symmetric 4v4 mirror is roughly fair across 200 seeds', () => {
    const wins = { attacker: 0, defender: 0 };
    const reasons: Record<string, number> = {};
    let totalMs = 0;
    for (let s = 0; s < 200; s++) {
      const { result } = simulateBattleV4(side(MIXED), side(MIXED), plain, `mirror-${s}`);
      wins[result.winner]++;
      reasons[result.reason] = (reasons[result.reason] ?? 0) + 1;
      totalMs += result.durationMs;
    }
    console.log('V4 mirror 4v4 x200:', wins, reasons, 'mean ms', Math.round(totalMs / 200));
    expect(wins.attacker).toBeGreaterThan(50);
    expect(wins.defender).toBeGreaterThan(50);
  });

  it('+15% advantage mirror usually wins', () => {
    const big = MIXED.map((q) => ({ ...q, size: Math.round(q.size * 1.15) }));
    let w = 0;
    for (let s = 0; s < 100; s++) {
      if (simulateBattleV4(side(big), side(MIXED), plain, `big15-${s}`).result.winner === 'attacker') w++;
    }
    console.log('V4 +15% attacker wins x100:', w);
    expect(w).toBeGreaterThan(55);
  });

  it('+50% fort assault with catapult breaks through and wins regularly', () => {
    const cat185 = [
      sq('levy', 35, 0, 0),
      sq('levy', 35, 0, 4),
      sq('swordsman', 25, 0, 2),
      sq('swordsman', 25, 1, 0),
      sq('swordsman', 25, 1, 4),
      sq('archer', 25, 1, 2),
      sq('healer', 10, 2, 0),
      sq('catapult', 5, 2, 2),
    ];
    const fortDef = side(
      [
        sq('levy', 20, 0, 0),
        sq('levy', 20, 0, 4),
        sq('swordsman', 15, 1, 0),
        sq('swordsman', 15, 1, 4),
        sq('spearman', 15, 1, 2),
        sq('archer', 15, 1, 1),
        sq('archer', 15, 2, 3),
        sq('healer', 8, 2, 2),
      ],
      [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'wall', col: 0, row: 2 },
        { piece: 'wall', col: 0, row: 3 },
        { piece: 'tower', col: 1, row: 1 },
      ],
    );
    let w = 0;
    for (let s = 0; s < 100; s++) {
      const { result, log } = simulateBattleV4(
        side(cat185),
        fortDef,
        { terrain: 'plain', fortLevel: 2 },
        `fort50-${s}`,
      );
      checkLog(log);
      if (result.winner === 'attacker') w++;
    }
    console.log('V4 +50% fort assault with catapult x100:', w);
    expect(w).toBeGreaterThan(50);
  });
});

describe('Combat V4 opening deployment and legacy reserve input', () => {
  const MIX = {
    levy: 120,
    spearman: 140,
    swordsman: 120,
    archer: 140,
    healer: 40,
    cavalry: 30,
    catapult: 10,
  };
  const big = (): SimSide =>
    formationToSimSide({ cells: autoFormation(MIX, 0, 'attack', { fullDeployment: true }), fortPieces: [] });
  const sum = (s: SimSide): number => s.squads.reduce((n, q) => n + q.size, 0);

  it('the sim accepts all legal cells and rejects invalid cells or unbounded squad arrays', () => {
    expect(big().squads.length).toBeGreaterThan(8);
    const board = (n: number): SimSquadInput[] =>
      Array.from({ length: n }, (_, i) => sq('levy', 10, i % 3, Math.floor(i / 3)));
    expect(() => simulateBattleV4(side(board(15)), side(MIX_ONE), plain, 1)).not.toThrow();
    expect(() => simulateBattleV4(side(board(16)), side(MIX_ONE), plain, 1)).toThrow(/off the board/);
    const reserves = Array.from({ length: BATTLE_SIM_V4.maxSquadsPerSide + 1 }, () =>
      sq('levy', 5, null, null),
    );
    expect(() =>
      simulateBattleV4(side([sq('levy', 10, 0, 0), ...reserves]), side(MIX_ONE), plain, 1),
    ).toThrow(/more than/);
  });

  it('600 v 600: every soldier starts on the board, totals stay exact, and runs are deterministic', () => {
    const a = big();
    const d = big();
    expect(sum(a)).toBe(600);
    let entered = 0;
    for (let seed = 0; seed < 20; seed++) {
      const one = simulateBattleV4(a, d, plain, `reserve-${seed}`);
      const two = simulateBattleV4(a, d, plain, `reserve-${seed}`);
      expect(two).toEqual(one);
      checkLog(one.log);
      expect(one.log.squads.every((s) => s.x !== null && s.y !== null)).toBe(true);
      for (const who of ['attacker', 'defender'] as const) {
        const s = one.result[who];
        let start = 0;
        for (const u of ALL_SIM_UNITS) {
          start += s.start[u] ?? 0;
          expect((s.remaining[u] ?? 0) + (s.fled[u] ?? 0) + (s.lost[u] ?? 0)).toBe(s.start[u] ?? 0);
        }
        expect(start).toBe(600);
      }
      entered += one.log.events.filter((e) => e.kind === 'enter').length;
    }
    expect(entered).toBe(0);
  });

  it('a reserve that never enters still counts as survivors (and flees with pursuit on a break)', () => {
    // A strong attacker on the board with 2 reserve squads behind; the defender breaks quickly.
    const { result, log } = simulateBattleV4(
      side([sq('swordsman', 60, 0, 2), sq('swordsman', 60, null, null), sq('swordsman', 60, null, null)]),
      side([sq('levy', 5, 0, 2, 'hold')]),
      plain,
      3,
      fixedV4(),
    );
    checkLog(log);
    expect(result.winner).toBe('attacker');
    const a = result.attacker;
    expect(a.remaining.swordsman + a.fled.swordsman + a.lost.swordsman).toBe(180);
    expect(a.remaining.swordsman).toBeGreaterThanOrEqual(120);
  });
});

const MIX_ONE: SimSquadInput[] = [sq('levy', 10, 0, 2)];
