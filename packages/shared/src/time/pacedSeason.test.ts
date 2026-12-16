import { describe, expect, it } from 'vitest';
import { SEASON_PACES, TRAIN_UNITS } from '../config/index.ts';
import { siteBuildMs, stockCap } from '../economy/economy.ts';
import { planMarchTimes, recallPlan, returnArrival } from '../march/march.ts';
import { quoteBundles } from '../market/market.ts';
import { paceRules, shieldActivationError, shieldRemaining } from '../index.ts';
import {
  addAwakeGameTime,
  daySpeed,
  fixedHoursMs,
  lobbySettingsFrom,
  NEW_SEASON_SETTINGS,
  pacedSettings,
  realMs,
  seasonDayEndsAt,
  seasonDayInfo,
  seasonEndFor,
  seasonSettingsFrom,
  truceAt,
  type SeasonSettings,
} from './clock.ts';
import { toLocal } from './zoned.ts';

const HOUR = 3_600_000;
const MIN = 60_000;
/** December: Cairo is UTC+2. */
const cairo = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 2, minute);
const season = (days: number): SeasonSettings => {
  const s = pacedSettings(days);
  if (!s) throw new Error(`no paced season of ${days} days`);
  return s;
};
const week = season(7);

describe('season lengths', () => {
  it('offers 7, 14 and 21 days, a week by default', () => {
    expect(SEASON_PACES.map((p) => p.days)).toEqual([7, 14, 21]);
    expect(NEW_SEASON_SETTINGS).toEqual({ days: 7, speed: 3, truce: true, paced: true });
    expect(pacedSettings(10)).toBeNull();
  });

  it('every length plays the same amount of economy', () => {
    for (const p of SEASON_PACES) expect(p.days * p.pace).toBe(21);
  });

  it('builds and trains in the approved real times', () => {
    const minutes = (days: number, level: number) => realMs(season(days), siteBuildMs(level)) / MIN;
    expect([7, 14, 21].map((d) => Math.round(minutes(d, 3)))).toEqual([20, 40, 60]);
    expect([7, 14, 21].map((d) => Math.round(minutes(d, 5)))).toEqual([100, 200, 300]);
    const batch = 20 * TRAIN_UNITS.spearman.seconds * 1000;
    expect([7, 14, 21].map((d) => realMs(season(d), batch) / MIN)).toEqual([5, 10, 15]);
  });

  it('keeps stored seasons as they were and moves untouched lobbies to the new default', () => {
    const old = { days: 21, speed: 8, truce: false };
    expect(seasonSettingsFrom(old)).toEqual(old);
    expect(lobbySettingsFrom(old)).toEqual(NEW_SEASON_SETTINGS);
    expect(lobbySettingsFrom({ ...old, paced: false })).toEqual(old);
    expect(seasonSettingsFrom({ ...season(14) })).toEqual(season(14));
    expect(seasonSettingsFrom({ days: 9, speed: 3, paced: true })).toEqual({
      days: 9,
      speed: 1,
      truce: true,
    });
  });

  it('ends at 22:00 Cairo on the last day, whatever hour it started', () => {
    for (const hour of [0, 9, 20, 23]) {
      expect(seasonEndFor(week, cairo(1, hour))).toBe(cairo(7, 22));
    }
  });

  it('counts Cairo calendar days', () => {
    const s = { startsAt: cairo(1, 20), endsAt: seasonEndFor(week, cairo(1, 20)), clock: week };
    expect(seasonDayInfo(s, cairo(1, 23))).toEqual({ day: 1, total: 7 });
    expect(seasonDayInfo(s, cairo(2, 0))).toEqual({ day: 2, total: 7 });
    expect(seasonDayInfo(s, cairo(7, 21))).toEqual({ day: 7, total: 7 });
    expect(seasonDayEndsAt(week, s.startsAt, 1)).toBe(cairo(2, 0));
    expect(daySpeed(week)).toBe(1);
  });
});

describe('rules that stay in real hours', () => {
  it('offers, shields and the 12-hour stockpile ignore the pace', () => {
    expect(fixedHoursMs(week, 12)).toBe(12 * HOUR);
    expect(fixedHoursMs({ speed: 8, truce: false }, 24)).toBe(3 * HOUR);
    expect(stockCap(100 * week.speed, 0)).toBe(100 * week.speed * 12);
  });

  it('a week has one shield day and shorter pacts; longer seasons have two', () => {
    expect(shieldRemaining(0, week)).toBe(24);
    expect(shieldActivationError(1, false, false, week)).toBe('shield_spent');
    expect(shieldActivationError(1, false, false, season(14))).toBeNull();
    expect(paceRules(week).pactHours).toEqual([12, 24, 48]);
    expect(paceRules(season(21)).pactHours).toEqual([24, 48, 72]);
  });

  it('market prices climb slower when income is higher', () => {
    const base = quoteBundles('buy', 'food', 0, 10).total;
    expect(quoteBundles('buy', 'food', 0, 30, 1, 3).total / 3).toBeCloseTo(base, -1);
    expect(quoteBundles('buy', 'food', 0, 10, 1, 1).total).toBe(base);
  });
});

describe('marches and the night truce', () => {
  const units = { swordsman: 20 };
  const march = (at: number, player: boolean, days = 7) =>
    planMarchTimes(at, 1, units, season(days), 1, player);

  it('an attack on a player takes 3 real hours at least; bandits 1, 2 or 3 by length', () => {
    const noon = cairo(1, 12);
    expect([7, 14, 21].map((d) => march(noon, true, d).arrivesAt - noon)).toEqual([
      3 * HOUR,
      3 * HOUR,
      3 * HOUR,
    ]);
    expect([7, 14, 21].map((d) => march(noon, false, d).arrivesAt - noon)).toEqual([
      HOUR,
      2 * HOUR,
      3 * HOUR,
    ]);
  });

  it('an attack on a player that would land from 02:00 to 09:00 is fought at 09:00', () => {
    expect(march(cairo(1, 22, 59), true).arrivesAt).toBe(cairo(2, 1, 59));
    expect(march(cairo(1, 23), true).arrivesAt).toBe(cairo(2, 9));
    expect(march(cairo(2, 5, 59), true).arrivesAt).toBe(cairo(2, 9));
    expect(march(cairo(2, 6), true).arrivesAt).toBe(cairo(2, 9));
    expect(march(cairo(2, 6, 1), true).arrivesAt).toBe(cairo(2, 9, 1));
  });

  it('never lands an attack on a player inside the truce, at any minute of the day', () => {
    for (const days of [7, 14, 21])
      for (let m = 0; m < 24 * 60; m += 7) {
        const at = cairo(1, 0) + m * MIN;
        const t = march(at, true, days);
        expect(t.arrivesAt - at).toBeGreaterThanOrEqual(3 * HOUR);
        const { hour } = toLocal(t.arrivesAt);
        expect(hour >= 2 && hour < 9).toBe(false);
      }
  });

  it('bandit attacks and other walks go on through the night', () => {
    const at = cairo(2, 3);
    expect(truceAt(week, at)).toBe(true);
    expect(march(at, false).arrivesAt).toBe(at + HOUR);
    expect(addAwakeGameTime(week, at, 3 * HOUR)).toBe(at + HOUR);
  });

  it('with the truce off nothing waits', () => {
    const open = { ...week, truce: false };
    expect(planMarchTimes(cairo(1, 23), 1, units, open, 1, true).arrivesAt).toBe(cairo(2, 2));
  });

  it('the way home never includes the wait', () => {
    const t = march(cairo(1, 23), true);
    expect(t.walkMs).toBe(3 * HOUR);
    expect(returnArrival(cairo(1, 23), t.arrivesAt, t.arrivesAt, week, t.walkMs)).toBe(cairo(2, 12));
    const trip = { path: ['a', 'b'], startFraction: 0, departsAt: cairo(1, 23), arrivesAt: t.arrivesAt };
    const back = recallPlan(trip, [0, 1], cairo(2, 8), week, t.walkMs);
    expect(back.arrivesAt - cairo(2, 8)).toBeLessThan(3 * HOUR);
  });
});
