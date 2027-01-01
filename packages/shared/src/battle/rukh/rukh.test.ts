import { describe, expect, it } from 'vitest';
import type { Squad } from '../../config/den.ts';
import { RUKH, type Wing } from '../../config/rukh.ts';
import { coatsOf } from '../scorpion/rules.ts';
import { HANDS } from '../scorpion/bots.ts';
import { seeded, SQUADS } from '../den/rules.ts';
import { acts, fight, greedy, reader, rotates, type Head } from './bots.ts';
import { after, endure, high, newSky, outcome, strike, targets, total, type Sky } from './rules.ts';

const coats = (season: number) => {
  const c = coatsOf(season);
  return { wings: c.belly, talons: c.claws, beak: c.tail };
};
const even = (kinds: readonly Squad[]) =>
  kinds.map((squad, i) => ({
    squad,
    men: Math.floor(100 / kinds.length) + (i < 100 % kinds.length ? 1 : 0),
  }));
const TRIOS = SQUADS.flatMap((a, i) =>
  SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
);
const wins = (trio: readonly Squad[], hand: keyof typeof HANDS, head: Head) => {
  let won = 0;
  for (let i = 0; i < 36; i++)
    if (fight(even(trio), coats(i), HANDS[hand], head, i * 97 + 1).end === 'won') won += 1;
  return won / 36;
};
const mean = (all: readonly number[]) => all.reduce((n, x) => n + x, 0) / all.length;
/** Leaves the men in her talons where they are, while anything else can be done. */
const never: Head = (d, hand) => {
  const choice = reader(false)(d, hand);
  if (!d.carried || choice[1] !== 'talons') return choice;
  return acts(d).find((a) => a[1] !== 'talons') ?? choice;
};

const start = (raised: Wing): Sky => {
  const d = newSky(even(['sanad', 'haddam', 'watar']), coats(0), seeded(1));
  d.raised = raised;
  return d;
};
const grab = { kind: 'grab', blows: [{ at: 2000, tell: 700 }] } as const;

describe('the rukh', () => {
  it('is won by whoever reads her, and every squad can be left at home', () => {
    const table = TRIOS.map((t) => ({ t, read: wins(t, 'average', reader()) }));
    const read = mean(table.map((x) => x.read));
    expect(read).toBeGreaterThan(0.6);
    expect(mean(TRIOS.map((t) => wins(t, 'average', greedy)))).toBeLessThan(read * 0.65);
    expect(mean(TRIOS.map((t) => wins(t, 'average', rotates)))).toBeLessThan(read / 2);
    expect(mean(TRIOS.map((t) => wins(t, 'average', never)))).toBeLessThan(read - 0.1);
    for (const s of SQUADS) {
      expect(Math.max(...table.filter((x) => !x.t.includes(s)).map((x) => x.read)), s).toBeGreaterThan(0.8);
      expect(Math.max(...table.filter((x) => x.t.includes(s)).map((x) => x.read)), s).toBeGreaterThan(0.7);
    }
  });

  it('carries men up, and lets them go when her talons are struck from afar', () => {
    const d = start('talons');
    endure(d, grab, ['miss'], seeded(2));
    const men = d.carried?.men ?? 0;
    expect(men).toBeGreaterThan(5);
    expect(total(d)).toBe(100 - men);
    expect([high(d), d.raised]).toEqual([true, 'wings']);
    expect(targets(d)).toContain('talons');
    strike(d, 'haddam', 'talons', ['perfect', 'perfect', 'perfect']);
    expect(d.carried?.men).toBe(men);
    strike(d, 'watar', 'talons', ['perfect']);
    expect(d.carried).toBeNull();
    expect(total(d)).toBe(100);
  });

  it('flies off with them when nobody does, and the day is shorter for it', () => {
    const d = start('talons');
    endure(d, grab, ['miss'], seeded(2));
    for (let i = 0; i < RUKH.carries; i++) {
      strike(d, 'haddam', 'wings', ['miss', 'miss', 'miss']);
      after(d, false);
    }
    expect(d.carried).toBeNull();
    expect(d.gone).toBeGreaterThan(5);
    expect(d.turn).toBe(RUKH.carries + RUKH.away);
  });

  it('never rises again without her wings', () => {
    const d = start('talons');
    d.parts.wings.life = 0;
    endure(d, grab, ['miss'], seeded(2));
    expect([d.carried, high(d)]).toEqual([null, false]);
    expect(outcome(d)).toBeNull();
  });
});
