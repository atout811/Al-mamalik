import { describe, expect, it } from 'vitest';
import { ALL_SIM_UNITS, type SimTerrain, type SimUnit } from '../../config/battleSim.ts';
import { BATTLE_SIM_V5 } from '../../config/battleSimV5.ts';
import { buildArenaV5 } from './arena.ts';
import { simulateBattleV5 } from './sim.ts';
import {
  blankArena,
  checkLogV5,
  fixedCfg,
  fortDeployment,
  layoutSide,
  mirror,
  mixedSpecs,
  paintRows,
  type Spec,
} from './testkit.ts';
import { isSimV5Log, type SimV5Arena, type SimV5Event, type SimV5Log, type SimV5Side } from './types.ts';

const TERRAINS: SimTerrain[] = ['plain', 'river', 'forest', 'mountain'];
const K = BATTLE_SIM_V5.scale;

const mirrored = (arena: SimV5Arena, specs: Spec[]): { a: SimV5Side; d: SimV5Side } => {
  const a = layoutSide(arena, 'attacker', specs);
  return { a: { squads: a }, d: { squads: mirror(arena, a) } };
};

const countKind = (log: SimV5Log, kind: SimV5Event['kind']): number =>
  log.events.filter((e) => e.kind === kind).length;

function accounting(log: SimV5Log): void {
  for (const side of ['attacker', 'defender'] as const) {
    const sum = log.summary[side];
    for (const u of ALL_SIM_UNITS) {
      const start = sum.start[u] ?? 0;
      expect((sum.remaining[u] ?? 0) + (sum.fled[u] ?? 0) + (sum.lost[u] ?? 0)).toBe(start);
    }
  }
}

describe('Combat V5 config', () => {
  it('derives every timing and range from V4 and the scale', () => {
    expect(BATTLE_SIM_V5.simVersion).toBe(8);
    expect(BATTLE_SIM_V5.scale).toBe(3);
    expect(BATTLE_SIM_V5.maxDurationMs).toBe(120_000);
    expect(BATTLE_SIM_V5.spacing).toBe(K);
    expect(BATTLE_SIM_V5.timing.levy.moveMs).toBe(Math.round(1000 / K));
    expect(BATTLE_SIM_V5.timing.levy.attackMs).toBe(1000);
    expect(BATTLE_SIM_V5.timing.archer.flightMsPerCell).toBe(Math.round(120 / K));
    expect(BATTLE_SIM_V5.rangeCells.archer).toBe(4 * K);
    expect(BATTLE_SIM_V5.rangeCells.spearman).toBe(2 * K);
    expect(BATTLE_SIM_V5.rangeCells.catapult).toBe(5 * K);
    expect(BATTLE_SIM_V5.minRangeCells).toBe(2 * K);
    expect(BATTLE_SIM_V5.wadeDelayMs * K).toBeGreaterThanOrEqual(1999);
  });
});

describe('Combat V5 core invariants', () => {
  it('is deterministic (same input + seed = identical log); other seeds differ; the geometry is stored', () => {
    const arena = buildArenaV5({ terrain: 'river', key: 'det' });
    const { a, d } = mirrored(arena, mixedSpecs(240, 16));
    const one = simulateBattleV5(a, d, arena, 'seed-1');
    const two = simulateBattleV5(a, d, arena, 'seed-1');
    expect(two).toEqual(one);
    const other = simulateBattleV5(a, d, arena, 'seed-2');
    expect(other.log.events).not.toEqual(one.log.events);
    expect(one.log.sim_version).toBe(8);
    expect(isSimV5Log(one.log)).toBe(true);
    expect(isSimV5Log({ sim_version: 7 })).toBe(false);
    expect(one.log.scale).toBe(K);
    expect(one.log.arena).toEqual(arena);
    expect(one.log.squads).toHaveLength(32);
    expect(one.log.events.at(-1)).toMatchObject({ kind: 'end', winner: one.result.winner });
  });

  it('keeps squads off each other and off blocked ground, with exact accounting, on every terrain', () => {
    for (const terrain of TERRAINS) {
      for (const key of ['v1', 'v2']) {
        const arena = buildArenaV5({ terrain, key, fortLevel: 2 });
        const specs = mixedSpecs(300, 20);
        const atk = layoutSide(arena, 'attacker', specs);
        const dep = fortDeployment(arena, specs, true);
        const { log } = simulateBattleV5(
          { squads: atk },
          { squads: dep.squads, fortPieces: dep.pieces },
          arena,
          `inv-${terrain}-${key}`,
        );
        checkLogV5(log);
        accounting(log);
        expect(log.events.some((e) => e.kind === 'move')).toBe(true);
      }
    }
  });

  it('every squad keeps its own clock and a battle ends within the time limit', () => {
    const arena = buildArenaV5({ terrain: 'plain', key: 'clock' });
    const { a, d } = mirrored(arena, mixedSpecs(240, 16));
    const { result, log } = simulateBattleV5(a, d, arena, 'clock');
    expect(result.durationMs).toBeLessThanOrEqual(BATTLE_SIM_V5.maxDurationMs);
    const starts = new Set(log.events.filter((e) => e.kind === 'attack').map((e) => e.t));
    expect(starts.size).toBeGreaterThan(20);
    expect(new Set(log.events.filter((e) => e.kind === 'move').map((e) => e.s)).size).toBeGreaterThan(5);
  });

  it('nobody wiped before the limit = defender holds; a fight that runs out of time goes to the defender', () => {
    const arena = blankArena(buildArenaV5({ terrain: 'plain', key: 'timeout' }));
    const cfg = fixedCfg({ maxDurationMs: 4000 });
    const { result } = simulateBattleV5(
      { squads: [{ unit: 'levy', size: 15, x: 18, y: 40 }] },
      { squads: [{ unit: 'levy', size: 15, x: 18, y: 5 }] },
      arena,
      1,
      cfg,
    );
    expect(result).toMatchObject({ winner: 'defender', reason: 'timeout', durationMs: 4000 });
  });

  it('an empty defender loses undefended; an empty attacker and bad placements are rejected', () => {
    const arena = buildArenaV5({ terrain: 'plain', key: 'rej' });
    const squad = { unit: 'levy' as const, size: 15, x: 18, y: 40 };
    const { result, log } = simulateBattleV5({ squads: [squad] }, { squads: [] }, arena, 1);
    expect(result).toMatchObject({ winner: 'attacker', reason: 'undefended' });
    expect(log.events.filter((e) => e.kind === 'move')).toHaveLength(0);
    expect(() => simulateBattleV5({ squads: [] }, { squads: [squad] }, arena, 1)).toThrow(RangeError);
    const d = { unit: 'levy' as const, size: 15, x: 18, y: 5 };
    expect(() =>
      simulateBattleV5({ squads: [squad, { ...squad, x: 19 }] }, { squads: [d] }, arena, 1),
    ).toThrow(/overlap/);
    expect(() => simulateBattleV5({ squads: [{ ...squad, y: 5 }] }, { squads: [d] }, arena, 1)).toThrow(
      /out_of_zone/,
    );
    expect(() => simulateBattleV5({ squads: [{ ...squad, size: 0 }] }, { squads: [d] }, arena, 1)).toThrow(
      /size/,
    );
    expect(() =>
      simulateBattleV5(
        { squads: [squad] },
        { squads: [d], fortPieces: [{ piece: 'wall', x: 18, y: 5 }] },
        arena,
        1,
      ),
    ).toThrow(/wall/);
  });

  it('600 v 600 mixed battles stay far under a second on every terrain', () => {
    for (const terrain of TERRAINS) {
      const arena = buildArenaV5({ terrain, key: 'perf' });
      const { a, d } = mirrored(arena, mixedSpecs(600, arena.squadCap));
      expect(a.squads.length).toBeGreaterThanOrEqual(32);
      simulateBattleV5(a, d, arena, 'warm');
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        const { result } = simulateBattleV5(a, d, arena, `perf-${i}`);
        best = Math.min(best, performance.now() - t0);
        expect(result.durationMs).toBeGreaterThan(5000);
      }
      expect(best).toBeLessThan(1000);
    }
  });
});

describe('Combat V5 units, abilities and synergies', () => {
  it('every unit acts: attacks (healers heal), the catapult too', () => {
    const arena = buildArenaV5({ terrain: 'plain', key: 'units' });
    const roster: SimUnit[] = ['spearman', 'swordsman', 'levy', 'cavalry', 'archer', 'healer', 'catapult'];
    const specs: Spec[] = [...roster, ...roster].map((unit) => ({ unit, size: 14 }));
    const a = layoutSide(arena, 'attacker', specs);
    const d = mirror(arena, a);
    const acted = new Set<SimUnit>();
    for (let i = 0; i < 6 && acted.size < roster.length; i++) {
      const { log } = simulateBattleV5({ squads: a }, { squads: d }, arena, `units-${i}`);
      checkLogV5(log);
      const unitOf = new Map(log.squads.map((s) => [s.id, s.unit]));
      for (const e of log.events) {
        if ((e.kind === 'attack' || e.kind === 'heal') && unitOf.has(e.s))
          acted.add(unitOf.get(e.s) as SimUnit);
      }
    }
    expect([...acted].sort()).toEqual([...roster].sort());
  });

  it('every charged ability and every synergy fires, and flanking shows up', () => {
    const casts = new Set<string>();
    const synergies = new Set<string>();
    let flanks = 0;
    let counters = 0;
    for (const terrain of ['plain', 'forest'] as const) {
      const arena = buildArenaV5({ terrain, key: 'abilities' });
      const { a, d } = mirrored(arena, mixedSpecs(600, arena.squadCap));
      for (let i = 0; i < 3; i++) {
        const { log } = simulateBattleV5(a, d, arena, `ab-${terrain}-${i}`);
        for (const e of log.events) {
          if (e.kind === 'cast') casts.add(e.ability);
          if (e.kind === 'synergy' && e.squads.length > 0) synergies.add(e.synergy);
          if (e.kind === 'hit' && e.flank) flanks++;
          if (e.kind === 'hit' && e.counter) counters++;
        }
      }
    }
    expect([...casts].sort()).toEqual(['brace', 'cleave', 'massMend', 'volley']);
    expect([...synergies].sort()).toEqual(['guardedBackline', 'healerSanctuary', 'phalanx']);
    expect(flanks).toBeGreaterThan(0);
    expect(counters).toBeGreaterThan(0);
  });

  it('synergy events only fire on change and hold real squad ids', () => {
    const arena = buildArenaV5({ terrain: 'plain', key: 'syn' });
    const { a, d } = mirrored(arena, mixedSpecs(300, 20));
    const { log } = simulateBattleV5(a, d, arena, 'syn');
    const last = new Map<string, string>();
    let phalanxStart = false;
    for (const e of log.events) {
      if (e.kind !== 'synergy') continue;
      const key = `${e.side}/${e.synergy}`;
      const val = e.squads.join(',');
      expect(last.get(key) ?? '').not.toBe(val);
      last.set(key, val);
      for (const id of e.squads) expect(log.squads[id]?.side).toBe(e.side);
      if (e.t === 0 && e.synergy === 'phalanx' && e.squads.length > 0) phalanxStart = true;
    }
    expect(phalanxStart).toBe(true);
  });
});

describe('Combat V5 healer movement', () => {
  const arena = blankArena(buildArenaV5({ terrain: 'plain', key: 'healer' }));
  const target: SimV5Side = { squads: [{ unit: 'levy', size: 60, x: 18, y: 8, order: 'hold' }] };
  type Squads = SimV5Side['squads'];
  const run = (squads: Squads): SimV5Log => {
    const { log } = simulateBattleV5({ squads }, target, arena, 'healer', fixedCfg());
    checkLogV5(log);
    return log;
  };
  const cheb = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
    Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const firstWoundT = (log: SimV5Log): number =>
    log.events.find((e) => e.kind === 'hit' && e.dmg > 0 && log.squads[e.target]?.side === 'attacker')?.t ??
    Infinity;
  /** Where squad `id` stands (or is stepping to) just before `t`. */
  const posAt = (log: SimV5Log, id: number, t: number): { x: number; y: number } => {
    const start = log.squads[id] as { x: number; y: number };
    let at = { x: start.x, y: start.y };
    for (const e of log.events) if (e.kind === 'move' && e.s === id && e.t < t) at = e.to;
    return at;
  };

  it('marches with the infantry before anyone is wounded, past the archers and catapults beside it', () => {
    const log = run([
      { unit: 'swordsman', size: 30, x: 18, y: 35 },
      { unit: 'archer', size: 15, x: 15, y: 41, order: 'hold' },
      { unit: 'catapult', size: 5, x: 21, y: 41, order: 'hold' },
      { unit: 'healer', size: 10, x: 18, y: 41 },
    ]);
    const t = firstWoundT(log);
    expect(t).toBeLessThan(Infinity);
    // It starts 6 cells behind; the gap must not grow during the whole advance (over 20 cells).
    expect(posAt(log, 0, t).y).toBeLessThan(15);
    expect(cheb(posAt(log, 3, t), posAt(log, 0, t))).toBeLessThanOrEqual(6);
    const firstHeal = log.events.find((e) => e.kind === 'heal');
    expect(firstHeal?.kind === 'heal' && firstHeal.target).toBe(0);
    expect((firstHeal?.t ?? Infinity) - t).toBeLessThanOrEqual(2000);
  });

  it.each(['swordsman', 'spearman', 'levy'] as const)('counts %s as infantry', (unit) => {
    const log = run([
      { unit, size: 30, x: 18, y: 35 },
      { unit: 'archer', size: 15, x: 15, y: 41, order: 'hold' },
      { unit: 'healer', size: 10, x: 18, y: 41 },
    ]);
    const t = firstWoundT(log);
    expect(cheb(posAt(log, 2, t), posAt(log, 0, t))).toBeLessThanOrEqual(6);
  });

  it('stays beside any other ally when the army has no infantry', () => {
    const log = run([
      { unit: 'cavalry', size: 10, x: 18, y: 35 },
      { unit: 'archer', size: 15, x: 15, y: 41, order: 'hold' },
      { unit: 'healer', size: 10, x: 18, y: 41 },
    ]);
    expect(posAt(log, 2, firstWoundT(log))).toEqual({ x: 18, y: 41 });
  });

  it('a healer ordered to hold does not follow the infantry', () => {
    const log = run([
      { unit: 'swordsman', size: 30, x: 18, y: 35 },
      { unit: 'healer', size: 10, x: 18, y: 41, order: 'hold' },
    ]);
    expect(log.events.some((e) => e.kind === 'move' && e.s === 1)).toBe(false);
  });
});

describe('Combat V5 terrain and forts', () => {
  const base = buildArenaV5({ terrain: 'plain', key: 'scenario' });
  /** Both bands reach into the middle, so a ranged duel can start at a chosen distance. */
  const near = (arena: SimV5Arena, attackerY0 = 22): SimV5Arena => ({
    ...arena,
    zones: { attacker: { y0: attackerY0, y1: 47 }, defender: { y0: 0, y1: 25 } },
  });
  const firstAttackT = (log: SimV5Log, squad: number): number | undefined =>
    log.events.find((e) => e.kind === 'attack' && e.s === squad)?.t;

  it('river water slows a crossing (wade events), bridges are dry and fast (ford events)', () => {
    const cfg = fixedCfg();
    const run = (ch: string, terrain: SimTerrain) => {
      const arena = paintRows(blankArena(base, terrain), 23, 25, ch);
      return simulateBattleV5(
        { squads: [{ unit: 'swordsman', size: 15, x: 18, y: 42 }] },
        { squads: [{ unit: 'swordsman', size: 15, x: 18, y: 8, order: 'hold' }] },
        arena,
        1,
        cfg,
      ).log;
    };
    const wet = run('~', 'river');
    const dry = run('=', 'river');
    const open = run('.', 'plain');
    expect(countKind(wet, 'wade')).toBe(1);
    expect(countKind(wet, 'dry')).toBe(1);
    expect(countKind(dry, 'wade')).toBe(0);
    expect(countKind(dry, 'ford')).toBe(1);
    const tWet = firstAttackT(wet, 0) as number;
    const tDry = firstAttackT(dry, 0) as number;
    const tOpen = firstAttackT(open, 0) as number;
    expect(tDry).toBe(tOpen);
    // Three water rows, each step +wadeDelayMs: about the 2000 ms V4 charged for its one-cell river.
    expect(tWet - tDry).toBe(3 * cfg.wadeDelayMs);
    expect(Math.abs(tWet - tDry - 2000)).toBeLessThanOrEqual(3);
  });

  it('squads cross a generated river over its bridges rather than wading', () => {
    let fords = 0;
    let wades = 0;
    for (const key of ['b1', 'b2', 'b3']) {
      const arena = buildArenaV5({ terrain: 'river', key });
      const { a, d } = mirrored(arena, mixedSpecs(300, 20));
      const { log } = simulateBattleV5(a, d, arena, key);
      checkLogV5(log);
      fords += countKind(log, 'ford');
      wades += countKind(log, 'wade');
    }
    expect(fords).toBeGreaterThan(10);
    expect(wades).toBeLessThan(fords / 2);
  });

  it('trees: an archer near a tree reaches +1 V4 cell further, and arrows against a squad on a tree lose half', () => {
    const cfg = fixedCfg();
    const reach = BATTLE_SIM_V5.rangeCells.archer;
    const duel = (tree: boolean) => {
      let arena = near(blankArena(base, 'forest'));
      if (tree)
        arena = {
          ...arena,
          rows: arena.rows.map((r, y) => (y === 30 ? r.slice(0, 18) + 'T' + r.slice(19) : r)),
        };
      return simulateBattleV5(
        { squads: [{ unit: 'archer', size: 15, x: 18, y: 30 }] },
        { squads: [{ unit: 'swordsman', size: 30, x: 18, y: 30 - reach - 1, order: 'hold' }] },
        arena,
        1,
        cfg,
      ).log;
    };
    // Distance reach+1 is out of range on bare ground (the archer walks first) but in range near a tree.
    expect(firstAttackT(duel(true), 0)).toBe(0);
    expect(firstAttackT(duel(false), 0)).toBeGreaterThan(0);

    const cover = (tree: boolean) => {
      let arena = near(blankArena(base, 'forest'));
      if (tree)
        arena = {
          ...arena,
          rows: arena.rows.map((r, y) => (y === 20 ? r.slice(0, 18) + 'T' + r.slice(19) : r)),
        };
      const { log } = simulateBattleV5(
        { squads: [{ unit: 'archer', size: 15, x: 18, y: 30 }] },
        { squads: [{ unit: 'swordsman', size: 30, x: 18, y: 20, order: 'hold' }] },
        arena,
        1,
        cfg,
      );
      return log.events.find((e) => e.kind === 'hit' && e.s === 0 && e.dmg > 0);
    };
    const covered = cover(true);
    const bare = cover(false);
    expect(covered?.kind === 'hit' && covered.cover).toBe(true);
    expect(bare?.kind === 'hit' && bare.cover).toBeFalsy();
    if (covered?.kind !== 'hit' || bare?.kind !== 'hit') throw new Error('no hits');
    expect(covered.dmg / bare.dmg).toBeGreaterThan(0.45);
    expect(covered.dmg / bare.dmg).toBeLessThan(0.55);
  });

  it('mountain: defender archers on the high rear ground deal +20%; elsewhere they do not', () => {
    const cfg = fixedCfg();
    const arena0 = near(blankArena(base, 'mountain'), 6);
    const arena = paintRows(arena0, 0, BATTLE_SIM_V5.arena.highGroundMaxY, '^');
    const shot = (archerY: number) => {
      const { log } = simulateBattleV5(
        { squads: [{ unit: 'swordsman', size: 40, x: 18, y: archerY + 10, order: 'hold' }] },
        { squads: [{ unit: 'archer', size: 15, x: 18, y: archerY, order: 'hold' }] },
        arena,
        1,
        cfg,
      );
      return log.events.find((e) => e.kind === 'hit' && e.s === 1 && e.dmg > 0);
    };
    const high = shot(2);
    const low = shot(9);
    if (high?.kind !== 'hit' || low?.kind !== 'hit') throw new Error('no hits');
    expect(high.high).toBe(true);
    expect(low.high).toBeUndefined();
    expect(high.dmg / low.dmg).toBeGreaterThan(1.15);
    expect(high.dmg / low.dmg).toBeLessThan(1.25);
  });

  it('forts give the defender a clear advantage over the same army without them', () => {
    const arena = buildArenaV5({ terrain: 'plain', key: 'fort', fortLevel: 2 });
    const specs = mixedSpecs(240, 16);
    const atk = layoutSide(arena, 'attacker', specs);
    let walled = 0;
    let bare = 0;
    let wallHits = 0;
    const R = 24;
    for (let i = 0; i < R; i++) {
      const w = fortDeployment(arena, specs, true);
      const n = fortDeployment(arena, specs, false);
      const withFort = simulateBattleV5(
        { squads: atk },
        { squads: w.squads, fortPieces: w.pieces },
        arena,
        `f${i}`,
      );
      const without = simulateBattleV5({ squads: atk }, { squads: n.squads }, arena, `f${i}`);
      if (withFort.result.winner === 'attacker') walled++;
      if (without.result.winner === 'attacker') bare++;
      wallHits += withFort.log.events.filter(
        (e) => (e.kind === 'hit' && e.piece !== undefined) || e.kind === 'wall',
      ).length;
      checkLogV5(withFort.log);
    }
    expect(walled / R).toBeLessThan(bare / R - 0.15);
    expect(wallHits).toBeGreaterThan(0);
  });

  it('attackers walk up to and break blocking walls in a walled-off mountain choke instead of idling', () => {
    const cfg = fixedCfg();
    // Narrow 5-cell pass at x = 16..20 through solid rock at y = 13..15, sealed by a wall at (18, 13).
    const baseA = blankArena(base, 'mountain');
    const rows = baseA.rows.map((r, y) => {
      if (y < 13 || y > 15) return r;
      return r
        .split('')
        .map((_, x) => (x >= 16 && x <= 20 ? '.' : '#'))
        .join('');
    });
    const arena = { ...baseA, fortLevel: 2, rows };
    const { result, log } = simulateBattleV5(
      { squads: [{ unit: 'swordsman', size: 40, x: 18, y: 38 }] },
      {
        squads: [{ unit: 'levy', size: 10, x: 18, y: 5, order: 'hold' }],
        fortPieces: [{ piece: 'wall', x: 18, y: 13 }],
      },
      arena,
      'walled-choke',
      cfg,
    );
    checkLogV5(log);
    expect(result.brokenPieces).toContain(0);
    expect(result.winner).toBe('attacker');
    expect(result.reason).not.toBe('timeout');
    expect((globalThis as { __v5stat?: unknown }).__v5stat).toBeUndefined();
  });
});
