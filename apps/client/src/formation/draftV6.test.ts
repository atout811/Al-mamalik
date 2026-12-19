/* eslint-disable @typescript-eslint/no-non-null-assertion -- indexes into fixtures built in the test */
import { describe, expect, it } from 'vitest';
import { FORMATION_V6, validateFormationV6, type CountsV6, type FormationFighterV6 } from '@mamalik/shared';
import {
  autoDraftV6,
  benchFighter,
  bringFromReserve,
  draftFromTemplateV6,
  fighterAt,
  moveFighter,
  reserveList,
  reserveOf,
  sameDraftV6,
  spotProblem,
  type DraftV6,
} from './draftV6.ts';

const ROSTER: CountsV6 = {
  shieldbearer: 3,
  swordsman: 2,
  halberdier: 2,
  cavalry: 2,
  archer: 3,
  sapper: 2,
  hakim: 2,
};

describe('autoDraftV6', () => {
  it('places 12 of an 16-strong roster and the rest are the reserve', () => {
    const d = autoDraftV6(ROSTER);
    expect(d.fighters).toHaveLength(12);
    expect(validateFormationV6({ fighters: d.fighters, kind: 'defence', available: ROSTER })).toBeNull();
    const r = reserveOf(d, ROSTER);
    expect(Object.values(r).reduce((a, b) => a + (b ?? 0), 0)).toBe(4);
  });
  it('places everyone of a small roster and keeps the reserve empty', () => {
    const d = autoDraftV6({ archer: 2, shieldbearer: 1 });
    expect(d.fighters).toHaveLength(3);
    expect(reserveList(reserveOf(d, { archer: 2, shieldbearer: 1 }))).toEqual([]);
  });
});

describe('moveFighter', () => {
  const d: DraftV6 = {
    fighters: [
      { unit: 'archer', x: 20, y: 10 },
      { unit: 'cavalry', x: 50, y: 10 },
    ],
  };
  it('moves to a free legal spot', () => {
    const r = moveFighter(d, 0, 30, 20);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.draft.fighters[0]).toMatchObject({ x: 30, y: 20 });
  });
  it('refuses a spot inside another fighter (min spacing)', () => {
    const r = moveFighter(d, 0, 50 + FORMATION_V6.minDistance - 2, 10);
    expect(r).toMatchObject({ ok: false, reason: 'crowded' });
  });
  it('refuses a spot beyond the deploy zone depth', () => {
    expect(moveFighter(d, 0, 90, 150)).toMatchObject({ ok: false, reason: 'zone' });
    expect(spotProblem(d.fighters, 100, 120)).toBe('zone');
  });
  it('moving onto itself is fine and the result validates', () => {
    const r = moveFighter(d, 1, 50, 10);
    expect(r.ok).toBe(true);
    if (r.ok) expect(validateFormationV6({ fighters: r.draft.fighters, kind: 'defence' })).toBeNull();
  });
  it('unknown index is refused', () => {
    expect(moveFighter(d, 5, 10, 10)).toMatchObject({ ok: false, reason: 'none' });
  });
});

describe('reserve strip', () => {
  const full = autoDraftV6(ROSTER);
  const reserve = reserveOf(full, ROSTER);
  it('benching removes the fighter into the reserve (defence only)', () => {
    const r = benchFighter(full, 0, 'defence');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.draft.fighters).toHaveLength(11);
      expect(Object.values(reserveOf(r.draft, ROSTER)).reduce((a, b) => a + (b ?? 0), 0)).toBe(5);
    }
    expect(benchFighter(full, 0, 'attack')).toMatchObject({ ok: false, reason: 'attack_bench' });
  });
  it('a reserve fighter joins a free spot when there is room', () => {
    const b = benchFighter(full, 0, 'defence');
    if (!b.ok) throw new Error('bench');
    const unit = reserveList(reserveOf(b.draft, ROSTER))[0]!;
    const r = bringFromReserve(b.draft, unit, reserveOf(b.draft, ROSTER), 60, 20);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.draft.fighters).toHaveLength(12);
  });
  it('on a full field it swaps with the fighter under the drop, else refuses', () => {
    const unit = reserveList(reserve)[0]!;
    const target = full.fighters[3]!;
    const r = bringFromReserve(full, unit, reserve, target.x, target.y);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.swapped).toBe(target.unit);
      expect(r.draft.fighters[3]).toMatchObject({ unit, x: target.x, y: target.y });
      expect(r.draft.fighters).toHaveLength(12);
    }
    expect(bringFromReserve(full, unit, reserve, 99, 1)).toMatchObject({ ok: false, reason: 'full' });
  });
  it('refuses a unit that is not in the reserve', () => {
    expect(bringFromReserve({ fighters: [] }, 'hakim', {}, 20, 20)).toMatchObject({
      ok: false,
      reason: 'none',
    });
  });
});

describe('templates and helpers', () => {
  it('applying a template fits it to the roster that exists now', () => {
    const cells = autoDraftV6(ROSTER).fighters.map((f) => ({ ...f, share: 0.5 }));
    const small: CountsV6 = { shieldbearer: 1, archer: 1 };
    const d = draftFromTemplateV6(cells, small);
    expect(d.fighters).toHaveLength(2);
    expect(validateFormationV6({ fighters: d.fighters, kind: 'defence', available: small })).toBeNull();
  });
  it('sameDraftV6 ignores order', () => {
    const a: FormationFighterV6[] = [
      { unit: 'archer', x: 10, y: 10 },
      { unit: 'hakim', x: 40, y: 10 },
    ];
    expect(sameDraftV6({ fighters: a }, { fighters: [a[1]!, a[0]!] })).toBe(true);
    expect(sameDraftV6({ fighters: a }, { fighters: [a[0]!] })).toBe(false);
  });
  it('fighterAt finds the nearest within the radius', () => {
    const f: FormationFighterV6[] = [
      { unit: 'archer', x: 10, y: 10 },
      { unit: 'hakim', x: 40, y: 10 },
    ];
    expect(fighterAt(f, 12, 10, 5)).toBe(0);
    expect(fighterAt(f, 25, 10, 5)).toBe(-1);
  });
});
