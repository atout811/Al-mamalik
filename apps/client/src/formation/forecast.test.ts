import { describe, expect, it } from 'vitest';
import { FORMATION, formationCounts, validateFormation, type SimCounts } from '@mamalik/shared';
import { applyPreset, ATTACK_PRESETS, forecastLine, forecastMatchup, guessMix } from './forecast.ts';

const army: SimCounts = { levy: 30, swordsman: 30, spearman: 30, archer: 30, healer: 10 };

describe('forecast', () => {
  it('says unknown when nothing is known', () => {
    const f = forecastMatchup(army, null);
    expect(f.tier).toBe('unknown');
    expect(forecastLine(f, null)).toBe('التوقع: العدو مش معروف');
    expect(forecastMatchup(army, { units: null, approx: null }).tier).toBe('unknown');
    const empty = forecastMatchup({}, { units: army, approx: null });
    expect(forecastLine(empty, null)).toBe('التوقع: حط فرق على الساحة الأول');
  });

  it('is even for mirrored armies and tilts with size', () => {
    expect(forecastMatchup(army, { units: army, approx: null }).tier).toBe('even');
    const half = Object.fromEntries(Object.entries(army).map(([u, n]) => [u, Math.round(n / 2)]));
    expect(forecastMatchup(army, { units: half, approx: null }).tier).toBe('strong');
    expect(forecastMatchup(half, { units: army, approx: null }).tier).toBe('weak');
  });

  it('counts counters: spearmen against swordsmen', () => {
    const spears = forecastMatchup({ spearman: 40 }, { units: { swordsman: 40 }, approx: null });
    const swords = forecastMatchup({ swordsman: 40 }, { units: { spearman: 40 }, approx: null });
    expect(spears.ratio ?? 0).toBeGreaterThan(swords.ratio ?? 0);
    expect(spears.myCounter).toEqual({ from: 'spearman', to: 'swordsman' });
    expect(forecastLine(spears, null)).toContain('رماحة بتوعك بيكسروا سيافة');
    expect(forecastLine(swords, null)).toContain('بتوعهم بيكسروا');
  });

  it('a fort helps the side that defends', () => {
    const enemy = { units: army, approx: null };
    const open = forecastMatchup(army, enemy, { mineDefends: true, myFortLevel: 0 });
    const walled = forecastMatchup(army, enemy, { mineDefends: true, myFortLevel: 2 });
    expect(walled.ratio ?? 0).toBeGreaterThan(open.ratio ?? 0);
    const attackWalls = forecastMatchup(army, { ...enemy, fortLevel: 2 });
    expect(attackWalls.ratio ?? 0).toBeLessThan(1);
  });

  it('guesses a mix from a head count, and says so', () => {
    const g = guessMix(100);
    const total = Object.values(g).reduce((n, x) => n + (x ?? 0), 0);
    expect(total).toBeGreaterThan(95);
    expect(total).toBeLessThan(105);
    const f = forecastMatchup(army, { units: null, approx: 40 });
    expect(f.rough).toBe(true);
    expect(forecastLine(f, { units: null, approx: 40 })).toContain('حوالي ٤٠ عسكري');
  });

  it('supports heavy cavalry and V3 multi-counters when cavalry is present', () => {
    const cavVsArch = forecastMatchup({ cavalry: 15 }, { units: { archer: 20 }, approx: null });
    expect(cavVsArch.tier).not.toBe('empty');
    expect(cavVsArch.myCounter).toEqual({ from: 'cavalry', to: 'archer' });
    expect(forecastLine(cavVsArch, null)).toContain('فرسان بتوعك بيكسروا رماة');

    const cavVsCat = forecastMatchup({ cavalry: 10 }, { units: { catapult: 10 }, approx: null });
    expect(cavVsCat.myCounter).toEqual({ from: 'cavalry', to: 'catapult' });

    const spearVsCav = forecastMatchup({ spearman: 20 }, { units: { cavalry: 15 }, approx: null });
    expect(spearVsCav.myCounter).toEqual({ from: 'spearman', to: 'cavalry' });
  });
});

describe('attack presets', () => {
  it('fill a valid attack board from the troops, each its own shape', () => {
    const shapes = new Set<string>();
    for (const p of ATTACK_PRESETS) {
      const cells = applyPreset(p.id, army);
      expect(cells.length).toBeGreaterThan(0);
      expect(cells.length).toBeLessThanOrEqual(FORMATION.maxSquads);
      expect(validateFormation({ kind: 'attack', cells, available: army })).toBeNull();
      const used = formationCounts(cells);
      for (const [u, n] of Object.entries(used))
        expect(n).toBeLessThanOrEqual(army[u as keyof SimCounts] ?? 0);
      shapes.add(
        JSON.stringify(
          cells
            .filter((c) => c.col !== null)
            .map((c) => [c.col, c.row])
            .sort(),
        ),
      );
    }
    expect(shapes.size).toBe(3);
  });

  it('work with an army that lacks some units', () => {
    const cells = applyPreset('wedge', { levy: 40, archer: 15 });
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.every((c) => c.unit === 'levy' || c.unit === 'archer')).toBe(true);
    expect(applyPreset('pincer', {})).toEqual([]);
  });
});
