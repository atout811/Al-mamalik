/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_V6X, V6X_TERRAINS, V6X_TYPES, type V6xType } from '../../config/battleSimV6x.ts';
import { COMBAT_V6_FLAG, simulateCombatV6, type CombatV6Fighter, type CombatV6Input } from './combat.ts';
import { v6xSlotWorld } from './geometry.ts';

const T = (
  s: 'attacker' | 'defender',
  types: readonly V6xType[],
  level = 2,
): CombatV6Fighter[] =>
  types.map((type, i) => {
    const p = v6xSlotWorld('solo12', s, Math.floor(i / 4), i % 4);
    return { type, level, x: p.x, y: p.y };
  });

const BAL: V6xType[] = ['shieldbearer', 'swordsman', 'halberdier', 'shieldbearer', 'cavalry', 'swordsman', 'halberdier', 'cavalry', 'archer', 'sapper', 'hakim', 'archer'];
const DIVE: V6xType[] = ['cavalry', 'swordsman', 'swordsman', 'cavalry', 'cavalry', 'shieldbearer', 'cavalry', 'sapper', 'sapper', 'halberdier', 'sapper', 'cavalry'];
const WALL: V6xType[] = ['shieldbearer', 'shieldbearer', 'shieldbearer', 'swordsman', 'archer', 'swordsman', 'archer', 'archer', 'archer', 'hakim', 'hakim', 'swordsman'];

const mk = (seed: string, terrain: CombatV6Input['terrain'] = 'plain', a = BAL, d = BAL, lvl = 2): CombatV6Input => ({
  attacker: T('attacker', a, lvl),
  defender: T('defender', d, lvl),
  terrain,
  seed,
});

describe('Combat V6 production sim (sim_version 10)', () => {
  it('uses sim_version 10 and a 1.10 defender edge from config', () => {
    expect(BATTLE_SIM_V6X.simVersion).toBe(10);
    expect(BATTLE_SIM_V6X.defenderEdge).toBe(1.1);
    expect(simulateCombatV6(mk('v')).log.sim_version).toBe(10);
  });

  it('is deterministic: same input, same JSON', () => {
    for (const t of V6X_TERRAINS) {
      const a = simulateCombatV6(mk('same', t));
      const b = simulateCombatV6(mk('same', t));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
    expect(JSON.stringify(simulateCombatV6(mk('one')).log.events)).not.toBe(JSON.stringify(simulateCombatV6(mk('two')).log.events));
  });

  it('does not use Math.random', () => {
    const orig = Math.random;
    Math.random = () => {
      throw new Error('Math.random used');
    };
    try {
      simulateCombatV6(mk('norandom'));
    } finally {
      Math.random = orig;
    }
  });

  describe('input validation', () => {
    const base = mk('x');
    const bad = (patch: Partial<CombatV6Input>): void => {
      expect(() => simulateCombatV6({ ...base, ...patch })).toThrow(RangeError);
    };
    it('rejects bad input', () => {
      bad({ attacker: [] });
      bad({ defender: [] });
      bad({ attacker: [...base.attacker, base.attacker[0]!] });
      bad({ defender: [...base.defender, base.defender[0]!] });
      bad({ attacker: [{ ...base.attacker[0]!, type: 'dragon' as V6xType }] });
      bad({ attacker: [{ ...base.attacker[0]!, level: 0 }] });
      bad({ attacker: [{ ...base.attacker[0]!, level: 5 }] });
      bad({ attacker: [{ ...base.attacker[0]!, level: 2.5 }] });
      bad({ attacker: [{ ...base.attacker[0]!, x: Number.NaN }] });
      bad({ terrain: 'lava' as CombatV6Input['terrain'] });
      bad({ seed: '' });
    });
    it('accepts 1 fighter and 12 fighters, every level and type', () => {
      expect(() => simulateCombatV6({ ...base, attacker: base.attacker.slice(0, 1), defender: base.defender.slice(0, 1) })).not.toThrow();
      for (const lvl of [1, 2, 3, 4]) expect(() => simulateCombatV6(mk('lv', 'plain', BAL, BAL, lvl))).not.toThrow();
      expect(V6X_TYPES).toHaveLength(7);
    });
  });

  describe('result consistent with the log', () => {
    for (const [name, a, d] of [['balanced', BAL, BAL], ['dive', DIVE, WALL], ['wall', WALL, DIVE]] as const) {
      it(name, () => {
        const { result, log } = simulateCombatV6(mk(`rc-${name}`, 'forest', a, d, 3));
        const deaths = log.events.filter((e) => e.kind === 'death');
        const lastFrame = log.frames[log.frames.length - 1]!;
        for (const side of ['attacker', 'defender'] as const) {
          const r = result[side];
          expect(r.start).toBe(12);
          expect(r.remaining + r.lost).toBe(r.start);
          expect(r.survivors).toHaveLength(r.remaining);
          expect(deaths.filter((e) => log.units[e.s]!.side === side)).toHaveLength(r.lost);
          let rem = 0;
          for (const t of V6X_TYPES) {
            const c = r.byType[t];
            expect(c.remaining + c.lost).toBe(c.start);
            rem += c.remaining;
          }
          expect(rem).toBe(r.remaining);
          for (const u of r.survivors) {
            expect(u.hpShare).toBeGreaterThan(0);
            expect(u.hpShare).toBeLessThanOrEqual(1);
          }
        }
        const alive = lastFrame[1].filter((row) => row[4] & COMBAT_V6_FLAG.alive).length;
        expect(alive).toBe(result.attacker.remaining + result.defender.remaining);
        expect(log.summary).toEqual(result);
        const end = log.events[log.events.length - 1]!;
        expect(end.kind).toBe('end');
        if (result.reason === 'wiped') expect(result[result.winner === 'attacker' ? 'defender' : 'attacker'].remaining).toBe(0);
        else expect(result[result.winner].hpShare).toBeGreaterThanOrEqual(result[result.winner === 'attacker' ? 'defender' : 'attacker'].hpShare);
        expect(result.durationMs).toBeLessThanOrEqual(BATTLE_SIM_V6X.maxDurationMs);
      });
    }
  });

  it('defender edge is applied: mirror battles favour the defender, and edge 1 removes the lean', () => {
    const n = 60;
    let withEdge = 0;
    let noEdge = 0;
    let dmgDef = 0;
    let dmgAtk = 0;
    const flat = { ...BATTLE_SIM_V6X, defenderEdge: 1 };
    for (let i = 0; i < n; i++) {
      const r = simulateCombatV6(mk(`edge-${i}`));
      if (r.result.winner === 'defender') withEdge++;
      dmgDef += r.result.totalDamage.defender;
      dmgAtk += r.result.totalDamage.attacker;
      if (simulateCombatV6(mk(`edge-${i}`), flat).result.winner === 'defender') noEdge++;
    }
    expect(withEdge / n).toBeGreaterThan(0.5);
    expect(withEdge).toBeGreaterThan(noEdge);
    expect(dmgDef).toBeGreaterThan(dmgAtk);
  }, 60_000);

  describe('terrain', () => {
    it('terrain changes the outcome log, plain differs from every other', () => {
      const plain = JSON.stringify(simulateCombatV6(mk('t')).log.events);
      for (const t of ['forest', 'mountain', 'river'] as const) {
        const r = simulateCombatV6(mk('t', t));
        expect(r.log.terrain).toBe(t);
        expect(JSON.stringify(r.log.events)).not.toBe(plain);
      }
    });
    it('forest cuts archer damage by 15% and mountain adds 15% archer range (config)', () => {
      const mods = BATTLE_SIM_V6X.terrains;
      expect(mods.forest.mods).toContainEqual({ type: 'archer', stat: 'dmg', mult: 0.85 });
      expect(mods.mountain.mods).toContainEqual({ type: 'archer', stat: 'range', mult: 1.15 });
      // one archer vs one shield, forest: first arrow hit is lower than on plain
      const first = (terrain: CombatV6Input['terrain']): number => {
        const r = simulateCombatV6({
          attacker: [{ type: 'archer', level: 2, x: 50, y: 150 }],
          defender: [{ type: 'shieldbearer', level: 2, x: 50, y: 110 }],
          terrain,
          seed: 'arch',
        });
        const a = r.log.events.find((e) => e.kind === 'attack' && e.s === 0);
        return a && a.kind === 'attack' ? a.dmg : 0;
      };
      expect(first('forest')).toBeLessThan(first('plain'));
    });
  });

  describe('log', () => {
    it('is compact, versioned and decimated', () => {
      for (const [a, d] of [[BAL, BAL], [DIVE, WALL]] as const) {
        const { log } = simulateCombatV6(mk('size', 'plain', a, d, 4));
        const bytes = JSON.stringify(log).length;
        // measured ~60-80 KB for 12v12; keep a hard ceiling well under a sane jsonb row
        expect(bytes).toBeLessThan(150_000);
        expect(log.frameIntervalMs).toBe(400);
        for (const f of log.frames.slice(0, -1)) expect(f[0] % 400).toBe(0);
        expect(log.frames[0]![1]).toHaveLength(24);
        expect(log.events.some((e) => (e as { kind: string }).kind === 'member')).toBe(false);
      }
    });
  });

  describe('golden battles', () => {
    const cases: [string, CombatV6Input][] = [
      ['balanced-plain', mk('golden-1')],
      ['dive-vs-wall-river', mk('golden-2', 'river', DIVE, WALL, 3)],
      ['wall-vs-dive-mountain', mk('golden-3', 'mountain', WALL, DIVE, 4)],
    ];
    for (const [name, input] of cases) {
      it(name, async () => {
        const { result, log } = simulateCombatV6(input);
        const text =
          JSON.stringify({ result, head: { sim_version: log.sim_version, terrain: log.terrain, units: log.units } }) +
          '\n' +
          log.events.map((e) => JSON.stringify(e)).join('\n') +
          '\n' +
          log.frames.map((f) => JSON.stringify(f)).join('\n') +
          '\n';
        await expect(text).toMatchFileSnapshot(`./__golden__/${name}.txt`);
      });
    }
  });
});
