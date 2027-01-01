import { describe, expect, it } from 'vitest';
import type { Squad } from '../../config/den.ts';
import { RUKH } from '../../config/rukh.ts';
import { HUNT, type Limb } from '../../config/scorpion.ts';
import { coatsOf, outcome, total } from '../scorpion/rules.ts';
import { HANDS } from '../scorpion/bots.ts';
import { replay, resultOf, setupOf } from '../scorpion/orders.ts';
import { seeded, SQUADS } from '../den/rules.ts';
import { acts, fight, greedy, lead, reader, rotates, type Head } from './bots.ts';
import { FOE } from './orders.ts';
import { carryOff, endAttack, high, newSky, reach, strike, takeBlow, targets, type Sky } from './rules.ts';

const coats = coatsOf;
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
  if (!d.carried || choice[1] !== 'claws') return choice;
  return acts(d).find((a) => a[1] !== 'claws') ?? choice;
};

const start = (raised: Limb): Sky => {
  const army = {
    men: { sanad: 34, haddam: 33, watar: 33 },
    per: HUNT.squad,
    grow: HUNT.grow,
    most: HUNT.most,
  };
  return Object.assign(newSky(army, coats(0), seeded(1)), { raised });
};
/** She comes down on the front line, and nobody raises a shield. */
const grabbed = (d: Sky): number => {
  takeBlow(d, { kind: 'grab', lane: 0, at: 2000, tell: 700 }, 'miss');
  endAttack(d, { kind: 'grab' }, ['miss'], seeded(2));
  return d.carried?.men ?? 0;
};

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
    const d = start('claws');
    const men = grabbed(d);
    expect(men).toBeGreaterThan(5);
    expect(total(d)).toBe(100 - men);
    expect([high(d), d.raised, reach(d, 'haddam'), reach(d, 'watar')]).toEqual([
      true,
      'belly',
      RUKH.reach,
      1,
    ]);
    expect(targets(d)).toEqual(['claws', 'belly']);
    strike(d, 'haddam', 'claws', ['perfect', 'perfect', 'perfect']);
    expect(d.carried?.men).toBe(men);
    strike(d, 'watar', 'claws', ['perfect']);
    expect(d.carried).toBeNull();
    expect(total(d)).toBe(100);
  });

  it('flies off with them when nobody does, and the day is shorter for it', () => {
    const d = start('claws');
    grabbed(d);
    const off = Array.from({ length: RUKH.carries }, () => {
      strike(d, 'haddam', 'belly', ['miss', 'miss', 'miss']);
      return carryOff(d);
    });
    expect(off).toEqual([false, true]);
    expect(d.carried).toBeNull();
    expect(d.gone).toBeGreaterThan(5);
    expect(d.turn).toBe(RUKH.carries + RUKH.away);
  });

  it('never rises again without her wings', () => {
    const d = start('claws');
    d.parts.belly.life = 0;
    expect([grabbed(d), d.carried, high(d)]).toEqual([0, null, false]);
    expect(outcome(d)).toBeNull();
  });

  it('is the same fight again from its orders alone, and stops where they stop', () => {
    let flown = 0;
    for (let i = 1; i <= 40; i++) {
      const setup = setupOf(even(['sanad', 'barq', 'balsam', 'watar']), coats(i), i % 4 ? 5_000 : 300, FOE);
      const { hunt, orders } = lead(setup, i * 31, HANDS.average, i % 2 ? reader() : never, seeded(i));
      const again = replay(setup, i * 31, orders, FOE);
      expect(again.d).toEqual(hunt.d);
      expect(resultOf(again, setup).damage).toBe(Math.min(RUKH.health, setup.health) - hunt.d.health);
      flown += (hunt.d as Sky).gone;
      const half = replay(setup, i * 31, orders.slice(0, 5), FOE);
      expect(resultOf(half, setup).damage).toBeLessThanOrEqual(resultOf(again, setup).damage);
      // An order nobody could give ends it there.
      const wrong = replay(setup, i * 31, [{ do: 'guard', grades: ['perfect'] }, ...orders], FOE);
      expect(resultOf(wrong, setup).damage).toBe(0);
    }
    expect(flown).toBeGreaterThan(0);
  });
});
