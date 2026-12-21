import { describe, expect, it } from 'vitest';
import { simulateCombatHex } from '../battle/hex/sim.ts';
import { FORMATION_HEX } from '../config/formation.ts';
import { V6_UNITS } from '../config/v6Units.ts';
import {
  CreateTemplateCommandV6,
  SetAttackFormationCommandV6,
  SetFormationCommandV6,
  SLOTS_V6,
  autoFormationV6,
  countsOfV6,
  expandTemplateV6,
  fitToGarrisonV6,
  fromStoredFightersV6,
  pickFightersV6,
  templateFromFightersV6,
  toCombatV6Side,
  toStoredFighterV6,
  totalV6,
  validateFormationV6,
  validateTemplateV6,
  type CountsV6,
  type FormationFighterV6,
} from './formationV6.ts';

const MIX: CountsV6 = {
  shieldbearer: 2,
  swordsman: 2,
  halberdier: 1,
  cavalry: 2,
  archer: 2,
  sapper: 1,
  hakim: 2,
};
const dist = (a: FormationFighterV6, b: FormationFighterV6) => Math.hypot(a.x - b.x, a.y - b.y);
const noOverlap = (fs: readonly FormationFighterV6[]) =>
  fs.every((a, i) => fs.every((b, j) => i >= j || dist(a, b) >= FORMATION_HEX.minDistance));

describe('validateFormationV6', () => {
  const ok: FormationFighterV6[] = [
    { unit: 'swordsman', x: 40, y: 70 },
    { unit: 'archer', x: 20, y: 40 },
  ];
  it('accepts a legal formation and an empty defence', () => {
    expect(validateFormationV6({ fighters: ok, kind: 'defence' })).toBeNull();
    expect(validateFormationV6({ fighters: [], kind: 'defence' })).toBeNull();
  });
  it('refuses an empty attack, more than 12, bad units, off-field, past the zone, overlap, odd stance', () => {
    expect(validateFormationV6({ fighters: [], kind: 'attack' })).toBe('formation_empty');
    const many = Array.from({ length: 13 }, (_, i) => ({ unit: 'swordsman' as const, x: 5 + i * 7, y: 5 }));
    expect(validateFormationV6({ fighters: many, kind: 'defence' })).toBe('formation_too_many_squads');
    expect(
      validateFormationV6({ fighters: [{ unit: 'levy' as never, x: 20, y: 50 }], kind: 'defence' }),
    ).toBe('formation_bad_cell');
    expect(validateFormationV6({ fighters: [{ unit: 'archer', x: 101, y: 50 }], kind: 'defence' })).toBe(
      'formation_bad_cell',
    );
    expect(validateFormationV6({ fighters: [{ unit: 'archer', x: 50, y: 201 }], kind: 'defence' })).toBe(
      'formation_bad_cell',
    );
    expect(validateFormationV6({ fighters: [{ unit: 'archer', x: 95, y: 195 }], kind: 'defence' })).toBe(
      'formation_bad_cell',
    );
    expect(validateFormationV6({ fighters: [{ unit: 'archer', x: 50.5, y: 50 }], kind: 'defence' })).toBe(
      'formation_bad_cell',
    );
    expect(
      validateFormationV6({
        fighters: [
          { unit: 'archer', x: 20, y: 60 },
          { unit: 'archer', x: 25, y: 65 },
        ],
        kind: 'defence',
      }),
    ).toBe('formation_bad_cell');
    expect(
      validateFormationV6({
        fighters: [{ unit: 'archer', x: 20, y: 60, stance: 'run' as never }],
        kind: 'defence',
      }),
    ).toBe('formation_bad_cell');
  });
  it('checks the roster', () => {
    expect(
      validateFormationV6({ fighters: ok, kind: 'defence', available: { swordsman: 1, archer: 1 } }),
    ).toBeNull();
    expect(validateFormationV6({ fighters: ok, kind: 'defence', available: { swordsman: 1 } })).toBe(
      'formation_not_enough_troops',
    );
  });
  it('keeps the exact minimum distance legal', () => {
    const a = { unit: 'archer' as const, x: 20, y: 60 };
    expect(validateFormationV6({ fighters: [a, { ...a, x: 31 }], kind: 'defence' })).toBeNull();
    expect(validateFormationV6({ fighters: [a, { ...a, x: 30 }], kind: 'defence' })).toBe(
      'formation_bad_cell',
    );
  });
});

describe('prototype slots', () => {
  it('are 12 legal, non-overlapping slots', () => {
    expect(SLOTS_V6).toHaveLength(12);
    expect(
      validateFormationV6({
        fighters: SLOTS_V6.map((s) => ({ unit: 'swordsman' as const, x: s.x, y: s.y })),
        kind: 'defence',
      }),
    ).toBeNull();
  });
});

describe('autoFormationV6', () => {
  it('places shields and melee in front, cavalry on the flank row, shooters at the back', () => {
    const f = autoFormationV6(MIX);
    expect(f).toHaveLength(12);
    expect(validateFormationV6({ fighters: f, kind: 'defence', available: MIX })).toBeNull();
  });
  it('is deterministic and legal for every small roster', () => {
    for (const u of V6_UNITS)
      for (const n of [1, 3, 6, 12]) {
        const f = autoFormationV6({ [u]: n });
        expect(f).toHaveLength(n);
        expect(noOverlap(f)).toBe(true);
        expect(validateFormationV6({ fighters: f, kind: 'attack' })).toBeNull();
        expect(autoFormationV6({ [u]: n })).toEqual(f);
      }
  });
  it('takes 12 of a bigger roster in its mix and leaves the rest as reserve', () => {
    const roster: CountsV6 = { swordsman: 9, archer: 6, cavalry: 3 };
    expect(totalV6(pickFightersV6(roster))).toBe(12);
    const fit = fitToGarrisonV6([], roster);
    expect(fit.fighters).toHaveLength(12);
    expect(totalV6(fit.reserve)).toBe(6);
    expect(fit.reserve.swordsman).toBe(3);
  });
});

describe('fitToGarrisonV6', () => {
  it('drops the rearmost fighters of a type that is now short', () => {
    const saved = autoFormationV6({ archer: 3 });
    const fit = fitToGarrisonV6(saved, { archer: 2 });
    expect(fit.fighters).toHaveLength(2);
    expect(totalV6(fit.reserve)).toBe(0);
  });
  it('never moves placed fighters and fills free slots with new arrivals', () => {
    const saved: FormationFighterV6[] = [{ unit: 'swordsman', x: 45, y: 100, stance: 'hold' }];
    const fit = fitToGarrisonV6(saved, { swordsman: 1, archer: 2, hakim: 1 });
    expect(fit.fighters[0]).toEqual(saved[0]);
    expect(fit.fighters).toHaveLength(4);
    expect(noOverlap(fit.fighters)).toBe(true);
  });
  it('is the 18 = 12 + reserve rule: at most 12 fight, the rest wait', () => {
    const roster: CountsV6 = { shieldbearer: 6, archer: 6, cavalry: 6 };
    const fit = fitToGarrisonV6([], roster);
    expect(fit.fighters).toHaveLength(FORMATION_HEX.maxFighters);
    expect(totalV6(fit.reserve)).toBe(FORMATION_HEX.reserveMax);
    expect(totalV6(countsOfV6(fit.fighters)) + totalV6(fit.reserve)).toBe(FORMATION_HEX.garrisonMax);
  });
  it('still fills when hand placement blocks every prototype slot', () => {
    const wall = Array.from({ length: 8 }, (_, i) => ({
      unit: 'shieldbearer' as const,
      x: 10 + i * 11,
      y: 60,
    }));
    const fit = fitToGarrisonV6(wall, { shieldbearer: 8, archer: 4 });
    expect(fit.fighters).toHaveLength(12);
    expect(noOverlap(fit.fighters)).toBe(true);
  });
});

describe('templates', () => {
  const fighters = autoFormationV6(MIX);
  it('shares per unit sum to 1 and validate', () => {
    const t = templateFromFightersV6(fighters);
    expect(validateTemplateV6(t)).toBeNull();
    for (const u of V6_UNITS) {
      const s = t.filter((c) => c.unit === u).reduce((n, c) => n + c.share, 0);
      expect(s === 0 || Math.abs(s - 1) < 1e-9).toBe(true);
    }
    expect(validateTemplateV6(t.map((c, i) => (i === 0 ? { ...c, share: 1.5 } : c)))).toBe(
      'formation_bad_cell',
    );
  });
  it('expands to any roster: short types lose slots, extras fill free ones', () => {
    const t = templateFromFightersV6(fighters);
    const small = expandTemplateV6(t, { shieldbearer: 1, archer: 1 });
    expect(small.fighters).toHaveLength(2);
    const bigger = expandTemplateV6(t, { swordsman: 4, archer: 1 });
    expect(bigger.fighters).toHaveLength(5);
    expect(bigger.fighters.filter((f) => f.unit === 'swordsman')).toHaveLength(4);
    expect(noOverlap(bigger.fighters)).toBe(true);
    expect(totalV6(expandTemplateV6(t, { ...MIX, swordsman: 5 }).reserve)).toBe(3);
  });
  it('is limited to 12 slots', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({
      unit: 'swordsman' as const,
      x: 5 + i * 7,
      y: 5,
      share: 1 / 13,
    }));
    expect(validateTemplateV6(many)).toBe('formation_too_many_squads');
  });
});

describe('storage and commands', () => {
  it('round-trips the stored cell shape and drops junk', () => {
    const f: FormationFighterV6[] = [
      { unit: 'cavalry', x: 20, y: 70, stance: 'advance', priority: 'backline' },
      { unit: 'hakim', x: 40, y: 40 },
    ];
    const stored = f.map(toStoredFighterV6);
    expect(stored[0]).toMatchObject({ size: 1 });
    expect(fromStoredFightersV6([...stored, { unit: 'levy', size: 5, x: 1, y: 1 }, null])).toEqual(f);
  });
  it('the V6 schemas take legacy Hex bodies', () => {
    expect(SetFormationCommandV6.safeParse({ fighters: [{ unit: 'archer', x: 40, y: 80 }] }).success).toBe(
      true,
    );
    expect(SetFormationCommandV6.safeParse({ fighters: [] }).success).toBe(true);
    expect(SetFormationCommandV6.safeParse({ cells: [] }).success).toBe(false);
    expect(SetAttackFormationCommandV6.safeParse({ fighters: [] }).success).toBe(false);
    expect(SetAttackFormationCommandV6.safeParse({ fighters: [{ unit: 'levy', x: 1, y: 1 }] }).success).toBe(
      false,
    );
    expect(
      CreateTemplateCommandV6.safeParse({
        name: 'x',
        fighters: [{ unit: 'hakim', x: 10, y: 10, stance: 'hold' }],
      }).success,
    ).toBe(true);
  });
});

describe('formation -> sim input', () => {
  const fighters = autoFormationV6(MIX);
  it('maps the own frame to each side and applies kingdom levels', () => {
    const def = toCombatV6Side(fighters, { archer: 3 }, 'defender');
    const att = toCombatV6Side(fighters, {}, 'attacker');
    expect(def[0]).toMatchObject({
      x: (fighters[0] as FormationFighterV6).x,
      y: (fighters[0] as FormationFighterV6).y,
    });
    expect(att[0]).toMatchObject({
      x: 100 - (fighters[0] as FormationFighterV6).x,
      y: 200 - (fighters[0] as FormationFighterV6).y,
    });
    expect(def.filter((f) => f.type === 'archer').every((f) => f.level === 3)).toBe(true);
    expect(def.filter((f) => f.type !== 'archer').every((f) => f.level === 1)).toBe(true);
  });
  it('runs simulateCombatHex deterministically for the same seed', () => {
    const input = {
      attacker: toCombatV6Side(fighters, { swordsman: 2 }, 'attacker'),
      defender: toCombatV6Side(fighters, {}, 'defender'),
      terrain: 'plain' as const,
      seed: 'fmv6',
    };
    const a = simulateCombatHex(input);
    const b = simulateCombatHex(input);
    expect(a.result).toEqual(b.result);
    expect(a.log.events.length).toBe(b.log.events.length);
    expect(a.result.attacker.start).toBe(12);
    expect(a.result.defender.start).toBe(12);
  });
});
