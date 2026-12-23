import { describe, expect, it } from 'vitest';
import { pacedSettings, seasonEndFor } from '../time/clock.ts';
import { toLocal } from '../time/zoned.ts';
import { castleOpensAt } from './landmarks.ts';
import { eraOfSeason, eraPeaceUntil, eraPlanFrom, planEras, unitsAtSeasonTime } from './eras.ts';
import { treatyKeepPoints } from './scoreV6.ts';

const at = (hour: number) => Date.UTC(2026, 11, 26, hour); // Cairo is two hours ahead
const plan = (days: number, startsAt: number) => {
  const settings = pacedSettings(days);
  if (!settings) throw new Error('bad days');
  const endsAt = seasonEndFor(settings, startsAt);
  return { startsAt, endsAt, arabianDawn: true, eraPlan: planEras(settings, startsAt, endsAt) };
};
const when = (t: number) => {
  const l = toLocal(t);
  return [l.day, l.hour, l.minute];
};

describe('era plan (2026-12-23)', () => {
  it.each([
    [7, 8, 27, 28, 30],
    [7, 12, 27, 28, 30], // 14:00 Cairo: still the next morning
    [7, 13, 28, 29, 30], // 15:00 Cairo: the first era gets the whole next day
    [7, 21, 28, 29, 30],
    [14, 8, 28, 29, 6],
    [21, 8, 29, 30, 13],
  ])('%i days started at %i:00 UTC opens everything at 09:00', (days, hour, war, secrets, castle) => {
    const s = plan(days, at(hour));
    expect(when(s.eraPlan.warAt)).toEqual([war, 9, 0]);
    expect(when(s.eraPlan.secretsAt)).toEqual([secrets, 9, 0]);
    expect(when(s.eraPlan.castleAt)).toEqual([castle, 9, 0]);
    expect(castleOpensAt(s)).toBe(s.eraPlan.castleAt);
  });

  it('changes era, units and the peace exactly at the openings', () => {
    const s = plan(7, at(8));
    const { warAt, secretsAt, castleAt } = s.eraPlan;
    const name = (t: number) => eraOfSeason(s, t).era.nameAr;
    expect([name(warAt - 1), name(warAt), name(castleAt - 1), name(castleAt)]).toEqual([
      'عصر الأرض',
      'عصر العهود',
      'عصر العهود',
      'عصر القلعة',
    ]);
    expect([unitsAtSeasonTime(s, warAt - 1).length, unitsAtSeasonTime(s, warAt).length]).toEqual([5, 7]);
    expect(eraPeaceUntil(s.eraPlan, warAt - 1)).toBe(warAt);
    expect(eraPeaceUntil(s.eraPlan, warAt)).toBeNull();
    expect(eraOfSeason(s, secretsAt - 1).era.trapsAndRelicsOpen).toBe(false);
    expect(eraOfSeason(s, secretsAt).era.trapsAndRelicsOpen).toBe(true);
  });

  it('keeps the order in test seasons of any length and speed', () => {
    for (const days of [1, 4, 7, 21])
      for (const speed of [1, 8]) {
        const endsAt = (days * 86_400_000) / speed;
        const p = planEras({ days, speed, truce: false }, 0, endsAt);
        expect(0 < p.warAt && p.warAt < p.secretsAt).toBe(true);
        expect(p.secretsAt < p.castleAt && p.castleAt < endsAt).toBe(true);
      }
  });

  it('leaves a season without a plan on the older table, with no peace', () => {
    expect(eraPlanFrom({ arabianDawn: true })).toBeNull();
    expect(eraPlanFrom({ eraPlan: { warAt: 1 } })).toBeNull();
    expect(eraPeaceUntil(null, 0)).toBeNull();
    expect(eraOfSeason({ startsAt: 0, endsAt: 7 }, 0).era.nameAr).toBe('عصر التأسيس');
  });

  it('pays alliances double in the pact era only', () => {
    const { eraPlan } = plan(7, at(8));
    const pay = (kind: string, t: number) => treatyKeepPoints(kind, eraPlan, t);
    expect(pay('defensive', eraPlan.warAt - 1)).toBe(5);
    expect([pay('defensive', eraPlan.warAt), pay('full', eraPlan.warAt)]).toEqual([10, 10]);
    expect(pay('nonAggression', eraPlan.warAt)).toBe(5);
    expect(pay('full', eraPlan.castleAt)).toBe(5);
    expect(treatyKeepPoints('full', null, eraPlan.warAt)).toBe(5);
  });
});
