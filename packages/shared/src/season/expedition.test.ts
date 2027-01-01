import { describe, expect, it } from 'vitest';
import { EXPEDITION, EXPEDITION_ROADS, FINDS } from '../config/expedition.ts';
import { expeditionDead, expeditionPays, findOf, nextExpeditionAt, part } from './expedition.ts';

const sum = (c: object) => Object.values(c).reduce((n: number, x) => n + (x as number), 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('expedition', () => {
  it('takes each kind by its share, exactly as many as asked', () => {
    expect(part({ shieldbearer: 50, archer: 50 }, 40)).toEqual({ shieldbearer: 20, archer: 20 });
    for (const n of [1, 7, 40, 59, 60]) expect(sum(part({ a: 33, b: 17, c: 10 }, n))).toBe(n);
    expect(part({ a: 5, b: 0 }, 40)).toEqual({ a: 5 });
    expect(part({}, 40)).toEqual({});
  });

  it('every road has chances that add up to one, and the last of them is reached', () => {
    for (const road of EXPEDITION_ROADS) {
      const { finds } = EXPEDITION.roads[road];
      expect(FINDS.reduce((n, f) => n + finds[f].chance, 0)).toBeCloseTo(1, 9);
      expect(findOf(road, 0)).toBe('plain');
      expect(findOf(road, finds.plain.chance)).toBe('good');
      expect(findOf(road, 0.9999)).toBe('treasure');
    }
  });

  it('everybody comes home by the safe road, and nine of sixty do not by the other', () => {
    expect(expeditionDead('safe', { a: 40 })).toEqual({});
    expect(sum(expeditionDead('risky', { a: 31, b: 29 }))).toBe(9);
    expect(sum(expeditionPays('safe', 'plain', 500))).toBe(750);
  });

  it('once in a day of the season, and never two at once', () => {
    expect(nextExpeditionAt(0, DAY, null, 5)).toBeNull();
    const last = { leftAt: 20 * HOUR, backAt: 28 * HOUR };
    // The day is over at 24, but they are home at 28.
    expect(nextExpeditionAt(0, DAY, last, 25 * HOUR)).toBe(28 * HOUR);
    expect(nextExpeditionAt(0, DAY, last, 28 * HOUR)).toBeNull();
    expect(nextExpeditionAt(0, DAY, { leftAt: HOUR, backAt: 9 * HOUR }, 10 * HOUR)).toBe(DAY);
  });
});
