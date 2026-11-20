import { describe, expect, it } from 'vitest';
import { DEFENCE_RULES, DEFENCE_RULE_IDS, GARRISON_CAPACITY } from '../config/garrison.ts';
import { garrisonCapacity, resolveGarrison, validateGarrison } from './garrison.ts';

const pieces = [
  { kind: 'wall_wood' as const },
  { kind: 'wall_stone' as const },
  { kind: 'tower' as const },
  { kind: 'gate' as const },
];
const base = { stationed: { spearman: 20, archer: 10 }, pieces, rule: 'reserve_to_breach' };

describe('garrison', () => {
  it('computes capacity from pieces', () => {
    expect(garrisonCapacity(pieces)).toEqual({
      wall: 2 * GARRISON_CAPACITY.perWall + GARRISON_CAPACITY.perTower,
      gate: GARRISON_CAPACITY.perGate,
    });
  });
  it('accepts a valid split and drops zeros', () => {
    const r = validateGarrison({ ...base, wall: { archer: 10, spearman: 0 }, gate: { spearman: 15 } });
    expect(r).toEqual({
      ok: true,
      orders: { wall: { archer: 10 }, gate: { spearman: 15 }, rule: 'reserve_to_breach' },
    });
  });
  it('rejects bad rule, bad unit, negative and fractional counts', () => {
    const err = (e: string) => ({ ok: false, error: e });
    expect(validateGarrison({ ...base, wall: {}, gate: {}, rule: 'x' })).toEqual(err('garrison_bad_rule'));
    expect(validateGarrison({ ...base, wall: { dragon: 1 }, gate: {} })).toEqual(err('garrison_bad_unit'));
    expect(validateGarrison({ ...base, wall: { archer: -1 }, gate: {} })).toEqual(err('garrison_bad_unit'));
    expect(validateGarrison({ ...base, wall: { archer: 1.5 }, gate: {} })).toEqual(err('garrison_bad_unit'));
  });
  it('rejects more units than stationed, counting both groups', () => {
    const err = { ok: false, error: 'garrison_not_enough_units' };
    expect(validateGarrison({ ...base, wall: { spearman: 12 }, gate: { spearman: 12 } })).toEqual(err);
    expect(validateGarrison({ ...base, wall: { knight: 1 }, gate: {} })).toEqual(err);
  });
  it('rejects overfull wall or gate', () => {
    const tight = {
      ...base,
      stationed: { spearman: 100 },
      pieces: [{ kind: 'wall_wood' as const }, { kind: 'gate' as const }],
    };
    expect(validateGarrison({ ...tight, wall: { spearman: 5 }, gate: {} })).toEqual({
      ok: false,
      error: 'garrison_wall_full',
    });
    expect(validateGarrison({ ...tight, wall: {}, gate: { spearman: 31 } })).toEqual({
      ok: false,
      error: 'garrison_gate_full',
    });
    expect(validateGarrison({ ...tight, wall: {}, gate: {}, pieces: [] }).ok).toBe(true);
  });
  it('resolves: the rest is reserve, and totals always match', () => {
    const g = resolveGarrison(
      { spearman: 20, archer: 10 },
      { wall: { archer: 6 }, gate: { spearman: 8 }, rule: 'knights_sortie' },
    );
    expect(g.wall).toEqual({ archer: 6 });
    expect(g.gate).toEqual({ spearman: 8 });
    expect(g.reserve).toEqual({ archer: 4, spearman: 12 });
    expect(g.params).toEqual(DEFENCE_RULES.knights_sortie.params);
  });
  it('clamps stale orders when troops left or died', () => {
    const g = resolveGarrison(
      { spearman: 5 },
      { wall: { spearman: 4, archer: 3 }, gate: { spearman: 4 }, rule: 'reserve_to_breach' },
    );
    expect(g.wall).toEqual({ spearman: 4 });
    expect(g.gate).toEqual({ spearman: 1 });
    expect(g.reserve).toEqual({});
  });
  it('has the three GDD rules with distinct behaviour', () => {
    expect(DEFENCE_RULE_IDS).toHaveLength(3);
    const keys = DEFENCE_RULE_IDS.map((id) => JSON.stringify(DEFENCE_RULES[id].params));
    expect(new Set(keys).size).toBe(3);
  });
});
