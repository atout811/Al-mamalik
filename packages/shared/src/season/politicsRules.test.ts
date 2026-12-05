import { describe, expect, it } from 'vitest';
import { kingdomEconomy } from '../economy/economy.ts';
import { planMarchTimes } from '../march/march.ts';
import { DECREES } from '../config/decrees.ts';
import { decreeForDay, decreeMultiplier } from './decree.ts';
import {
  activePact,
  betrayalMarkEnd,
  pactActionError,
  pactNoticeEnd,
  scoutError,
  scoutReport,
  shieldActivationError,
  shieldMarchError,
  shieldRemaining,
  timedActive,
  type PactState,
} from './politics.ts';

const hour = 3_600_000;
const clock = { speed: 4, truce: false };

describe('politics rules', () => {
  it('spends whole shield blocks and releases both march locks at expiry', () => {
    expect(shieldRemaining(1)).toBe(24);
    expect(shieldActivationError(0, false, true)).toBe('shield_armies_marching');
    expect(shieldActivationError(0, true, false)).toBe('shield_already_active');
    expect(shieldActivationError(1, false, false)).toBeNull();
    expect(shieldActivationError(2, false, false)).toBe('shield_spent');
    expect(shieldMarchError(10, null, 9)).toBe('own_shield_active');
    expect(shieldMarchError(null, 10, 9)).toBe('target_shield_active');
    expect(shieldMarchError(10, 10, 10)).toBeNull();
  });

  it('rounds scouts and scales the border report cooldown', () => {
    const report = scoutReport({ archer: 24, levy: 11 }, 2, clock, 0);
    expect(report).toEqual({
      approxTotal: 40,
      majority: 'archer',
      fortLevel: 2,
      scoutedAt: 0,
      nextScoutAt: 1.5 * hour,
    });
    expect(scoutReport({}, 0, clock, 0)).toMatchObject({ approxTotal: 0, majority: null });
    expect(scoutError(true, true, null, clock, 0)).toBe('scout_border_only');
    expect(scoutError(false, false, null, clock, 0)).toBe('scout_border_only');
    expect(scoutError(false, true, 0, clock, report.nextScoutAt - 1)).toBe('scout_cooldown');
    expect(scoutError(false, true, 0, clock, report.nextScoutAt)).toBeNull();
  });

  it('validates the proposal and notice and scales the mark expiry', () => {
    const p: PactState = {
      proposer: 'a',
      recipient: 'b',
      status: 'proposed',
      proposalEndsAt: 3 * hour,
      endsAt: null,
      cancelling: false,
    };
    expect(pactActionError(p, 'a', 'accept', 0, false)).toBe('pact_unavailable');
    expect(pactActionError(p, 'b', 'decline', 0, false)).toBeNull();
    expect(pactActionError(p, 'b', 'accept', 3 * hour, false)).toBe('pact_unavailable');
    expect(pactActionError(p, 'b', 'accept', 0, true)).toBe('pact_exists');
    expect(pactActionError(p, 'b', 'accept', 0, false)).toBeNull();
    const live: PactState = { ...p, status: 'active', endsAt: 12 * hour };
    expect(pactActionError(live, 'a', 'cancel', 0, false)).toBeNull();
    const endsAt = pactNoticeEnd(12 * hour, hour, clock);
    expect(endsAt).toBe(4 * hour);
    expect(activePact({ ...live, endsAt, cancelling: true }, endsAt - 1)).toBe(true);
    expect(activePact({ ...live, endsAt, cancelling: true }, endsAt)).toBe(false);
    expect(activePact({ ...live, status: 'betrayed' }, 0)).toBe(false);
    const mark = betrayalMarkEnd(hour, clock);
    expect(mark).toBe(19 * hour);
    expect(timedActive(mark, mark - 1)).toBe(true);
    expect(timedActive(mark, mark)).toBe(false);
  });
});

describe('daily decrees', () => {
  it('chooses deterministically with no adjacent repeats', () => {
    const series = (seed: string) => Array.from({ length: 21 }, (_, i) => decreeForDay(seed, i + 1));
    const days = series('room-season');
    expect(days).toEqual(series('room-season'));
    expect(days).not.toEqual(series('another-season'));
    expect(days.slice(1).every((day, i) => day !== days[i])).toBe(true);
    expect(DECREES.every((decree) => Math.abs(decree.multiplier - 1) <= 0.25)).toBe(true);
  });

  it('adjusts production and its cap, and applies march time before speed scaling', () => {
    const input = {
      kingdomId: 'a',
      capitalId: 'home',
      roads: [],
      regions: [
        { id: 'home', ownerId: 'a', slots: [], sites: [{ kind: 'farmland' as const, stars: 3, level: 3 }] },
      ],
    };
    const base = kingdomEconomy(input);
    const food = DECREES.find((d) => d.effect === 'food');
    const modified = kingdomEconomy({ ...input, decree: food ?? null });
    expect(modified.ratePerHour.food).toBeCloseTo(base.ratePerHour.food * 1.25);
    expect(modified.cap.food).toBeCloseTo(base.cap.food * 1.25);
    expect(modified.ratePerHour.gold).toBe(base.ratePerHour.gold);
    const march = DECREES.find((d) => d.effect === 'march');
    expect(planMarchTimes(0, 8, { levy: 20 }, clock, decreeMultiplier(march, 'march')).arrivesAt).toBe(
      2.5 * hour,
    );
    expect(planMarchTimes(0, 3, { levy: 20 }, clock, 0.75).travelHours).toBe(3);
  });
});
