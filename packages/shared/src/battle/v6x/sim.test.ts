/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_V6X, V6X_FORMATS, V6X_TERRAINS, type V6xFormat, type V6xTerrain, type V6xType } from '../../config/battleSimV6x.ts';
import { buildV6xGeometry, v6xSlotWorld } from './geometry.ts';
import { buildV6xScenario, buildV6xSide, V6X_SCENARIOS } from './scenarios.ts';
import { simulateBattleV6x, V6X_SKILL_BY_TYPE } from './sim.ts';
import type { V6xPassiveId, V6xSideInput, V6xSkillId } from './types.ts';

const SEEDS = 50;
const seedOf = (i: number): string => `v6x-${i}`;

describe('V6x deterministic duel sim', () => {
  it('same seed gives an identical log in both formats', () => {
    for (const fmt of V6X_FORMATS) {
      for (const sc of V6X_SCENARIOS) {
        const { attacker, defender } = buildV6xScenario(sc, fmt);
        const a = simulateBattleV6x(fmt, attacker, defender, 'same');
        const b = simulateBattleV6x(fmt, attacker, defender, 'same');
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
      }
    }
  });

  it('different seeds can give different logs', () => {
    const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[0]!, 'solo12');
    const a = simulateBattleV6x('solo12', attacker, defender, 'one');
    const b = simulateBattleV6x('solo12', attacker, defender, 'two');
    expect(JSON.stringify(a.log.events)).not.toBe(JSON.stringify(b.log.events));
  });

  it('rejects too many slots for a format', () => {
    const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[0]!, 'solo12');
    expect(() => simulateBattleV6x('squad8', attacker, defender, 's')).toThrow(RangeError);
  });

  it('squads lose members one by one and heals never revive them', () => {
    const sc = V6X_SCENARIOS[0]!;
    const { attacker, defender } = buildV6xScenario(sc, 'squad8');
    const { log } = simulateBattleV6x('squad8', attacker, defender, 'squad');
    const memberEvents = log.events.filter((e) => e.kind === 'member');
    expect(memberEvents.length).toBeGreaterThan(5);
    for (const u of log.units) {
      const seq = log.frames.map((f) => f.units[u.id]!.m);
      for (let i = 1; i < seq.length; i++) expect(seq[i]!).toBeLessThanOrEqual(seq[i - 1]!);
      expect(seq[0]).toBe(5);
    }
  });

  describe.each(V6X_FORMATS)('%s over scenarios', (fmt: V6xFormat) => {
    const casts: Record<V6xSkillId, number> = {
      wall: 0,
      sweep: 0,
      brace: 0,
      charge: 0,
      rain: 0,
      cauldron: 0,
      antidote: 0,
    };
    let total = 0;
    let timeouts = 0;
    let lenSum = 0;
    const perScenario: number[] = [];

    for (const sc of V6X_SCENARIOS) {
      const { attacker, defender } = buildV6xScenario(sc, fmt);
      let len = 0;
      for (let i = 0; i < SEEDS; i++) {
        const { result, log } = simulateBattleV6x(fmt, attacker, defender, seedOf(i));
        total++;
        len += result.durationMs;
        if (result.reason === 'timeout') timeouts++;
        for (const k of Object.keys(casts) as V6xSkillId[]) casts[k] += result.casts[k];
        if (i < 5) {
          for (const f of log.frames) {
            for (const u of f.units) {
              expect(Number.isFinite(u.x) && Number.isFinite(u.y) && Number.isFinite(u.hp)).toBe(true);
              expect(u.x).toBeGreaterThanOrEqual(0);
              expect(u.x).toBeLessThanOrEqual(100);
              expect(u.y).toBeGreaterThanOrEqual(0);
              expect(u.y).toBeLessThanOrEqual(200);
              expect(u.mana).toBeGreaterThanOrEqual(0);
              expect(u.mana).toBeLessThanOrEqual(1);
            }
          }
        }
      }
      lenSum += len;
      perScenario.push(len / SEEDS);
    }

    it('every skill casts at least once', () => {
      for (const t of Object.values(V6X_SKILL_BY_TYPE)) expect(casts[t]).toBeGreaterThan(0);
    });

    it('mean battle length is 15-30 s and timeouts are under 5%', () => {
      const mean = lenSum / total / 1000;
      expect(mean).toBeGreaterThanOrEqual(15);
      expect(mean).toBeLessThanOrEqual(30);
      expect(timeouts / total).toBeLessThan(0.05);
      for (const m of perScenario) {
        expect(m / 1000).toBeGreaterThanOrEqual(12);
        // squad8 is kept but not tuned (solo12 is the format), so it gets more room
        expect(m / 1000).toBeLessThanOrEqual(fmt === 'solo12' ? 34 : 40);
      }
    });
  });

  describe('levels and second skills', () => {
    const withLevel = (side: V6xSideInput, level: number): V6xSideInput => ({ ...side, level });
    const IDS: V6xPassiveId[] = [
      'sanad_stop',
      'haddam_crack',
      'sakhr_shoulder',
      'barq_flank',
      'watar_eye',
      'shoela_oil',
      'balsam_bandage',
    ];
    const tally = (level: number): Record<V6xPassiveId, number> => {
      const out = Object.fromEntries(IDS.map((i) => [i, 0])) as Record<V6xPassiveId, number>;
      for (const sc of V6X_SCENARIOS) {
        const { attacker, defender } = buildV6xScenario(sc, 'solo12');
        for (let i = 0; i < 20; i++) {
          const { result } = simulateBattleV6x('solo12', withLevel(attacker, level), withLevel(defender, level), seedOf(i));
          for (const id of IDS) out[id] += result.passiveProcs[id];
        }
      }
      return out;
    };

    it('is deterministic at levels 1, 3 and 4', () => {
      const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[1]!, 'solo12');
      for (const lv of [1, 3, 4]) {
        const a = simulateBattleV6x('solo12', withLevel(attacker, lv), withLevel(defender, lv), 'lv');
        const b = simulateBattleV6x('solo12', withLevel(attacker, lv), withLevel(defender, lv), 'lv');
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
      }
    });

    it('level scales HP: L1 < L2 < L3 < L4 and L2 equals the unlevelled baseline', () => {
      const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[0]!, 'solo12');
      const hp = (lv: number | undefined): number =>
        simulateBattleV6x('solo12', lv === undefined ? attacker : withLevel(attacker, lv), defender, 'hp').log.units[0]!.maxHp;
      expect(hp(1)).toBeLessThan(hp(2));
      expect(hp(2)).toBeLessThan(hp(3));
      expect(hp(3)).toBeLessThan(hp(4));
      expect(hp(2)).toBe(hp(undefined));
    });

    it('level 1 has no passive procs', () => {
      const t = tally(1);
      for (const id of IDS) expect(t[id]).toBe(0);
    });

    it('every second skill procs at level 3 and at level 4', () => {
      for (const lv of [3, 4]) {
        const t = tally(lv);
        for (const id of IDS) expect(t[id], `${id} at L${lv}`).toBeGreaterThan(0);
      }
    });
  });

  describe('endgame movement', () => {
    it('nobody on the winning side retreats once the enemy is down to its last fighters', () => {
      for (const fmt of V6X_FORMATS) {
        for (const sc of V6X_SCENARIOS) {
          for (let i = 0; i < 6; i++) {
            const { attacker, defender } = buildV6xScenario(sc, fmt);
            const { log } = simulateBattleV6x(fmt, attacker, defender, seedOf(i));
            // a fighter drops its retreat on its next decision, so skip the frame in which the enemy count fell
            log.frames.forEach((f, fi) => {
              const prev = log.frames[fi - 1];
              if (!prev) return;
              for (const side of ['attacker', 'defender'] as const) {
                const foesIn = (fr: typeof f): number => fr.units.filter((u, k) => u.alive && log.units[k]!.side !== side).length;
                const foes = foesIn(f);
                if (foes === 0 || foesIn(prev) > BATTLE_SIM_V6X.ai.finishFoes) continue;
                f.units.forEach((u, k) => {
                  if (u.alive && log.units[k]!.side === side) expect(u.retreating).toBe(false);
                });
              }
            });
          }
        }
      }
    });
  });

  describe('diagonal field', () => {
    const geo = buildV6xGeometry();
    it('red deploys top-left and teal bottom-right, mirrored by a 180 degree turn', () => {
      for (const fmt of V6X_FORMATS) {
        const rows = BATTLE_SIM_V6X.deploy.rowDepths[fmt].length;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < BATTLE_SIM_V6X.deploy.columns.length; c++) {
            const red = v6xSlotWorld(fmt, 'defender', r, c);
            const teal = v6xSlotWorld(fmt, 'attacker', r, c);
            expect(teal.x).toBeCloseTo(BATTLE_SIM_V6X.arenaWidth - red.x, 6);
            expect(teal.y).toBeCloseTo(BATTLE_SIM_V6X.arenaHeight - red.y, 6);
            const rad = BATTLE_SIM_V6X.formats[fmt].radius;
            for (const p of [red, teal]) {
              expect(p.x).toBeGreaterThanOrEqual(rad - 1e-6);
              expect(p.x).toBeLessThanOrEqual(BATTLE_SIM_V6X.arenaWidth - rad);
              expect(p.y).toBeGreaterThanOrEqual(rad - 1e-6);
              expect(p.y).toBeLessThanOrEqual(BATTLE_SIM_V6X.arenaHeight - rad);
            }
            expect(red.x + red.y).toBeLessThan(teal.x + teal.y);
            expect(geo.depth('defender', red.x, red.y)).toBeCloseTo(geo.depth('attacker', teal.x, teal.y), 6);
            expect(geo.lateral('defender', red.x, red.y)).toBeCloseTo(geo.lateral('attacker', teal.x, teal.y), 6);
          }
        }
      }
    });

    it('depth grows from each own corner towards the enemy along the diagonal', () => {
      expect(geo.depth('defender', 0, 0)).toBeCloseTo(0, 6);
      expect(geo.depth('attacker', 100, 200)).toBeCloseTo(0, 6);
      expect(geo.depth('defender', 100, 200)).toBeCloseTo(geo.length, 6);
      expect(geo.depth('defender', 50, 100)).toBeCloseTo(geo.length / 2, 6);
      expect(geo.depth('attacker', 50, 100)).toBeCloseTo(geo.length / 2, 6);
    });

    it('the same comp on both sides wins about half of the time (mirror symmetry, defender edge off)', () => {
      const comps: V6xType[][] = [
        ['shieldbearer', 'swordsman', 'halberdier', 'shieldbearer', 'cavalry', 'swordsman', 'halberdier', 'cavalry', 'archer', 'sapper', 'hakim', 'archer'],
        ['cavalry', 'cavalry', 'archer', 'swordsman', 'swordsman', 'cavalry', 'hakim', 'sapper', 'shieldbearer', 'archer', 'halberdier', 'cavalry'],
      ];
      for (const comp of comps) {
        const rows = [comp.slice(0, 4), comp.slice(4, 8), comp.slice(8, 12)];
        const red = buildV6xSide('solo12', 'defender', rows);
        const teal = buildV6xSide('solo12', 'attacker', rows);
        let tealWins = 0;
        const n = 160;
        for (let i = 0; i < n; i++) {
          if (simulateBattleV6x('solo12', teal, red, `mirror-${i}`, { ...BATTLE_SIM_V6X, defenderEdge: 1 }).result.winner === 'attacker') tealWins++;
        }
        expect(tealWins / n).toBeGreaterThan(0.38);
        expect(tealWins / n).toBeLessThan(0.62);
      }
    }, 60_000);

    it('cavalry swings round the front line and reaches the back line', () => {
      const S: V6xType = 'shieldbearer';
      const P: V6xType = 'halberdier';
      const R: V6xType = 'archer';
      const H: V6xType = 'hakim';
      const N: V6xType = 'sapper';
      const C: V6xType = 'cavalry';
      const A: V6xType = 'swordsman';
      const def = buildV6xSide('solo12', 'defender', [[S, P, P, S], [P, S, S, P], [R, H, N, R]]);
      const att = buildV6xSide('solo12', 'attacker', [[A, A, A, A], [C, C, C, C], [A, A, A, A]]);
      let reached = 0;
      let earlyHits = 0;
      const n = 20;
      for (let i = 0; i < n; i++) {
        const { log } = simulateBattleV6x('solo12', att, def, `flank-${i}`);
        const back = new Set(log.units.filter((u) => u.side === 'defender' && ['archer', 'hakim', 'sapper'].includes(u.type)).map((u) => u.id));
        const cav = new Set(log.units.filter((u) => u.side === 'attacker' && u.type === 'cavalry').map((u) => u.id));
        const firstFront = log.events.find((e) => e.kind === 'attack' && cav.has(e.s) && !back.has(e.target) && e.t > 0);
        const firstBack = log.events.find((e) => e.kind === 'attack' && cav.has(e.s) && back.has(e.target));
        if (firstBack) reached++;
        if (firstBack && (!firstFront || firstBack.t <= firstFront.t + 6_000)) earlyHits++;
      }
      expect(reached).toBeGreaterThanOrEqual(Math.floor(n * 0.7));
      expect(earlyHits).toBeGreaterThanOrEqual(Math.floor(n * 0.5));
    }, 60_000);
  });

  describe('terrain', () => {
    it('config: at most two modifiers per terrain, plain buffs only', () => {
      for (const t of V6X_TERRAINS) expect(BATTLE_SIM_V6X.terrains[t].mods.length).toBeLessThanOrEqual(2);
      expect(BATTLE_SIM_V6X.terrains.plain.mods.every((m) => m.mult > 1)).toBe(true);
    });

    it('is deterministic for every terrain', () => {
      const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[0]!, 'solo12');
      for (const terrain of V6X_TERRAINS) {
        const a = simulateBattleV6x('solo12', attacker, defender, 'terr', BATTLE_SIM_V6X, terrain);
        const b = simulateBattleV6x('solo12', attacker, defender, 'terr', BATTLE_SIM_V6X, terrain);
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
        expect(a.log.terrain).toBe(terrain);
      }
    });

    it('defaults to plain', () => {
      const { attacker, defender } = buildV6xScenario(V6X_SCENARIOS[0]!, 'solo12');
      const a = simulateBattleV6x('solo12', attacker, defender, 'dflt');
      const b = simulateBattleV6x('solo12', attacker, defender, 'dflt', BATTLE_SIM_V6X, 'plain');
      expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
    });

    it('forest cuts archer damage by 15% for both sides alike', () => {
      const firstShot = (archerSide: 'attacker' | 'defender', terrain: V6xTerrain): number => {
        const arch: V6xType[] = ['archer'];
        const dummy: V6xType[] = ['shieldbearer'];
        const a = buildV6xSide('solo12', archerSide, [arch]);
        const d = buildV6xSide('solo12', archerSide === 'attacker' ? 'defender' : 'attacker', [dummy]);
        const att = archerSide === 'attacker' ? a : d;
        const def = archerSide === 'attacker' ? d : a;
        const { log } = simulateBattleV6x('solo12', att, def, 'forest-shot', BATTLE_SIM_V6X, terrain);
        const ev = log.events.find((e) => e.kind === 'attack' && log.units[e.s]!.type === 'archer');
        if (!ev || ev.kind !== 'attack') throw new Error('no archer shot');
        return ev.dmg;
      };
      for (const side of ['attacker', 'defender'] as const) {
        const ratio = firstShot(side, 'forest') / firstShot(side, 'plain');
        expect(ratio).toBeGreaterThan(0.8);
        expect(ratio).toBeLessThan(0.9);
      }
    });

    it('each terrain changes the intended types and nothing else', () => {
      const expected: Record<V6xTerrain, readonly string[]> = {
        plain: ['cavalry:chargeDmg', 'hakim:heal'],
        forest: ['swordsman:dmg', 'archer:dmg'],
        mountain: ['archer:range', 'swordsman:speed'],
        river: ['halberdier:dmg', 'cavalry:speed'],
      };
      for (const t of V6X_TERRAINS) {
        expect(BATTLE_SIM_V6X.terrains[t].mods.map((m) => `${m.type}:${m.stat}`)).toEqual(expected[t]);
      }
    });
  });
});
