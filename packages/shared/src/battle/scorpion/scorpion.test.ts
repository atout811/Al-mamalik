import { describe, expect, it } from 'vitest';
import { DUEL } from '../../config/scorpion.ts';
import { fight, greedy, HANDS, lead, rate, reads, rotates, TRIOS } from './bots.ts';
import type { Limb } from '../../config/scorpion.ts';
import { endOf, obey, resultOf, setupOf, start, type Army } from './orders.ts';
import {
  coatsOf,
  endAttack,
  judge,
  lieDown,
  LIMBS,
  newDuel,
  nextAttack,
  outcome,
  ranks,
  seeded,
  SQUADS,
  strike,
  takeBlow,
  targets,
  total,
  type Duel,
  type Squad,
} from './rules.ts';

const SEASONS = [0, 1, 2, 3, 4, 5];
const mean = (all: readonly number[]) => all.reduce((n, x) => n + x, 0) / all.length;
/** Every three, in every season, with an average hand that reads her. */
const table = TRIOS.map((t) => {
  const won = SEASONS.map((season) => rate(t, season, HANDS.average, reads, 30));
  return { t, won, mean: mean(won) };
}).sort((a, b) => b.mean - a.mean);
const strong = table.slice(0, 10).map((x) => x.t);
const share = (hand: keyof typeof HANDS, head: typeof reads) =>
  mean(strong.flatMap((t) => SEASONS.map((season) => rate(t, season, HANDS[hand], head, 25))));

describe('the scorpion in turns', () => {
  it('is won by whoever reads her, not by habit, and not without a hand', () => {
    const won = {
      reads: share('average', reads),
      greedy: share('average', greedy),
      rotates: share('average', rotates),
      good: share('good', reads),
      weak: share('weak', reads),
      masher: share('masher', reads),
      sleeper: share('sleeper', reads),
    };
    if (process.env.SHOW) {
      console.table(won);
      console.table(table.map((x) => ({ t: x.t.join(' '), ...x.won, mean: x.mean })));
    }
    expect(won.reads).toBeGreaterThan(0.7);
    expect(won.greedy).toBeLessThan(won.reads / 2);
    expect(won.rotates).toBeLessThan(won.reads / 2);
    expect(won.good).toBeGreaterThan(0.95);
    expect(won.weak).toBeGreaterThan(0.1);
    expect(won.weak).toBeLessThan(0.6);
    expect(won.masher).toBeLessThan(0.25);
    expect(won.sleeper).toBeLessThan(0.33);
  });

  it('leaves room for many threes, and for every squad in one of them', () => {
    expect(table.filter((x) => x.mean > 0.6).length).toBeGreaterThan(12);
    for (const s of SQUADS)
      expect(Math.max(...table.filter((x) => x.t.includes(s)).map((x) => x.mean)), s).toBeGreaterThan(0.6);
  });

  it('ends by sunset at the latest, and keeps what was done to her', () => {
    for (let i = 0; i < 60; i++) {
      const f = fight(['barq', 'balsam', 'watar'], i, HANDS.average, rotates, i + 1);
      expect(f.turns).toBeLessThanOrEqual(DUEL.sunset);
      if (f.end === 'night') expect(f.health).toBeLessThan(DUEL.health);
    }
  });

  it('gives each limb a coat of its own, six ways, the same for all in a season', () => {
    const ways = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(coatsOf(i))));
    expect(ways.size).toBe(6);
    for (const i of SEASONS) expect(new Set(Object.values(coatsOf(i))).size).toBe(3);
    expect(coatsOf(9)).toEqual(coatsOf(3));
  });
});

const raised = (limb: Duel['raised'], picked = ['sanad', 'haddam', 'watar'] as const): Duel => ({
  ...newDuel(picked, { tail: 'thorn', claws: 'stone', belly: 'fur' }),
  raised: limb,
});

describe('what a blow does', () => {
  it('takes a coat off with the right weapon and stops her there', () => {
    const d = raised('claws');
    const r = strike(d, 'haddam', 'claws', ['perfect', 'perfect', 'perfect']);
    expect(r).toMatchObject({ layers: 3, bared: true, coated: true });
    expect(d.stopped).toBe(true);
    lieDown(d, seeded(1));
    expect([d.stopped, d.open]).toEqual([false, 'claws']);
    expect(d.raised).not.toBe('claws');
    expect(targets(d)).toContain('claws');
  });

  it('takes nothing off with the wrong one', () => {
    const d = raised('tail');
    expect(strike(d, 'haddam', 'tail', ['perfect', 'perfect', 'perfect'])).toMatchObject({ layers: 0 });
    expect(d.stopped).toBe(false);
  });

  it('breaks a bare limb for good', () => {
    const d = raised('tail');
    d.parts.tail.layers = 0;
    d.parts.tail.life = 20;
    expect(strike(d, 'watar', 'tail', ['perfect']).broken).toBe(true);
    lieDown(d, seeded(1));
    expect(d.open).toBeNull();
    for (let i = 0; i < 20; i++) {
      endAttack(d, nextAttack(d, seeded(i)), ['miss'], seeded(i));
      expect(d.raised).not.toBe('tail');
    }
  });

  it('puts whoever strikes from close by in front', () => {
    const d = raised('claws');
    expect(ranks(d).front).toBe('sanad');
    strike(d, 'haddam', 'claws', ['ok', 'ok', 'ok']);
    expect(ranks(d).front).toBe('haddam');
    strike(d, 'watar', 'claws', ['ok']);
    expect(ranks(d).front).toBe('haddam');
  });
});

describe('her blows', () => {
  it('fall lightest on the squad made for them, and only that one catches her', () => {
    const lost = (front: 'sanad' | 'haddam') => {
      const d = { ...raised('tail'), lead: front } as Duel;
      const a = nextAttack(d, seeded(3));
      const men = a.blows.map((b) => takeBlow(d, b, 'perfect')[front]);
      return { men: Math.max(...men), open: endAttack(d, a, ['perfect'], seeded(3)), d };
    };
    expect(lost('sanad')).toMatchObject({ men: 0, open: 'tail' });
    expect(lost('sanad').d.parts.tail.layers).toBe(DUEL.coats.layers.thorn - 1);
    const other = lost('haddam');
    expect(other.men).toBeGreaterThan(0);
    expect(other.open).toBeNull();
  });

  it('never come from the same limb twice while she has another', () => {
    const d = raised('tail');
    for (let i = 0; i < 40; i++) {
      const was = d.raised;
      endAttack(d, nextAttack(d, seeded(i)), ['miss'], seeded(i));
      expect(d.raised).not.toBe(was);
      expect(LIMBS).toContain(d.raised);
    }
  });

  it('judges a tap by how near the blow it is', () => {
    expect([-60, -300, 60, 180, -500].map((t) => judge(t))).toEqual([
      'perfect',
      'ok',
      'perfect',
      'miss',
      'miss',
    ]);
    expect(judge(null)).toBe('miss');
  });

  it('lets a feint be answered by whoever waits', () => {
    let feints = 0;
    for (let s = 0; s < 200; s++) {
      const b = nextAttack({ ...raised('tail'), turn: 5 }, seeded(s)).blows[0];
      if (b?.feint === undefined) continue;
      feints += 1;
      expect(b.at - b.feint).toBeGreaterThan(DUEL.tell.sting + 500);
    }
    expect(feints).toBeGreaterThan(50);
  });

  it('keeps every squad at zero or above', () => {
    const d = newDuel();
    for (let i = 0; i < 12; i++) takeBlow(d, { kind: 'dive', lane: 0, at: 0, tell: 0 }, 'miss');
    expect(Math.min(...Object.values(d.men))).toBe(0);
    expect(total(d)).toBe(0);
    expect(outcome(d)).toBe('lost');
  });
});

describe('a hundred men of any make', () => {
  const COATS = coatsOf(2);
  const even = (kinds: readonly Squad[]): Army =>
    kinds.map((squad, i) => ({
      squad,
      men: Math.floor(100 / kinds.length) + (i < 100 % kinds.length ? 1 : 0),
    }));
  const wins = (kinds: readonly Squad[], head: typeof reads) => {
    let won = 0;
    for (const season of SEASONS)
      for (let i = 0; i < 5; i++) {
        const setup = { army: even(kinds), coats: coatsOf(season) };
        const { hunt } = lead(setup, i * 97 + season, HANDS.average, head, seeded(i * 31 + season));
        if (endOf(hunt) === 'won') won += 1;
      }
    return won / 30;
  };
  const all = Array.from({ length: 127 }, (_, m) => SQUADS.filter((_s, i) => ((m + 1) >> i) & 1));
  const rates = all.map((kinds) => ({
    n: kinds.length,
    read: wins(kinds, reads),
    blunt: wins(kinds, greedy),
  }));
  const of = (n: number, key: 'read' | 'blunt') => mean(rates.filter((r) => r.n === n).map((r) => r[key]));

  it('may bring few kinds or many, and has to read her with all of them', () => {
    for (const n of [3, 4, 5, 6]) {
      expect(of(n, 'read'), `${n} kinds`).toBeGreaterThan(0.6);
      expect(of(n, 'blunt'), `${n} kinds`).toBeLessThan(of(n, 'read') * 0.65);
    }
    // One kind alone is no way around her.
    expect(of(1, 'read')).toBeLessThan(of(3, 'read') / 2);
  });

  it('refuses what cannot be done and stays as it was', () => {
    const h = start({ army: even(['sanad', 'watar', 'balsam']), coats: COATS }, 5);
    const was = structuredClone(h.d);
    const other = LIMBS.find((l) => l !== h.d.raised) as Limb;
    const hit = { do: 'hit', squad: 'watar', limb: h.d.raised, grades: ['perfect'] } as const;
    expect(obey(h, { ...hit, limb: other })).toBe(false);
    expect(obey(h, { ...hit, limb: null })).toBe(false);
    expect(obey(h, { ...hit, squad: 'barq' })).toBe(false);
    expect(obey(h, { ...hit, grades: ['perfect', 'perfect'] })).toBe(false);
    // Nobody has fallen yet.
    expect(obey(h, { do: 'heal', men: ['sanad'] })).toBe(false);
    expect(obey(h, { do: 'guard', grades: ['perfect'] })).toBe(false);
    expect(h.d).toEqual(was);
    expect(obey(h, hit)).toBe(true);
    expect(h.attack).not.toBeNull();
    // Her blow is in the air: nobody runs from it, and no second blow comes before it.
    expect(obey(h, hit)).toBe(false);
    expect(obey(h, { do: 'leave' })).toBe(false);
    expect(obey(h, { do: 'guard', grades: [] })).toBe(true);
    expect(obey(h, { do: 'leave' })).toBe(true);
    expect(endOf(h)).toBe('left');
    expect(obey(h, hit)).toBe(false);
  });

  it('takes no more from her than one fight can, or than is left of her', () => {
    for (const left of [150, 5_000]) {
      const setup = setupOf(even(['sanad', 'haddam', 'watar']), COATS, left);
      const { hunt } = lead(setup, 3, HANDS.good, reads, seeded(4));
      expect(resultOf(hunt, setup)).toMatchObject({ end: 'won', damage: Math.min(left, DUEL.health) });
    }
  });
});
