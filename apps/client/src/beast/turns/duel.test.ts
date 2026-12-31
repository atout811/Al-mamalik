import { describe, expect, it } from 'vitest';
import {
  burnTick,
  canAct,
  DUEL,
  endAttack,
  judge,
  lieDown,
  lockAfter,
  newDuel,
  nextAttack,
  outcome,
  seeded,
  SQUADS,
  strike,
  takeBlow,
  tend,
  total,
  type Attack,
  type Duel,
  type Grade,
  type Rng,
  type Squad,
} from './duel.ts';

interface Bot {
  /** Times this bot taps during her turn. */
  taps(a: Attack, rng: Rng): number[];
  pick(d: Duel): Squad;
  hit(rng: Rng): Grade;
}
const bell = (rng: Rng) => rng() + rng() + rng() + rng() - 2;
const smart = (d: Duel): Squad =>
  d.opening === 'tail' || d.opening === 'back'
    ? 'haddam'
    : d.opening === null && total(d) < 40
      ? 'sanad'
      : 'watar';
/** Reacts to every sign with this much spread, and falls for a feint this often. */
const reader =
  (spread: number, fooled: number, asleep = 0): Bot['taps'] =>
  (a, rng) =>
    a.blows.flatMap((b) => [
      ...(b.feint !== undefined && rng() < fooled ? [b.feint + 250] : []),
      ...(rng() < asleep ? [] : [b.at - 45 + bell(rng) * spread]),
    ]);
const hits =
  (perfect: number, ok: number) =>
  (rng: Rng): Grade => {
    const r = rng();
    return r < perfect ? 'perfect' : r < perfect + ok ? 'ok' : 'miss';
  };
const BOTS: Record<string, Bot> = {
  good: { taps: reader(110, 0.1), pick: smart, hit: hits(0.8, 0.2) },
  average: { taps: reader(230, 0.45, 0.05), pick: smart, hit: hits(0.45, 0.4) },
  beginner: { taps: reader(380, 0.8, 0.15), pick: () => 'watar', hit: hits(0.25, 0.4) },
  masher: {
    taps: (_, rng) => Array.from({ length: 80 }, (_v, i) => i * 90 + rng() * 60),
    pick: smart,
    hit: hits(0.3, 0.3),
  },
  sleeper: { taps: () => [], pick: smart, hit: hits(0.8, 0.2) },
  'guards well, picks blindly': {
    taps: reader(110, 0.1),
    pick: (d) => (['sanad', 'haddam', 'watar'] as const)[d.turn % 3] as Squad,
    hit: hits(0.8, 0.2),
  },
  'arrows only': { taps: reader(110, 0.1), pick: () => 'watar', hit: hits(0.8, 0.2) },
};

/** Takes what promises most right now; knows every rule. */
const greedy = (d: Duel): Squad => {
  const worth = (s: Squad): number => {
    if (!canAct(d, s)) return -1;
    if (s === 'sanad' || s === 'balsam') {
      const need = 60 - total(d) > 15 && d.wounded >= 4 && !d.opening ? 170 : 1;
      return s === 'balsam' ? need + 5 : need;
    }
    const hit = d.men[s] * DUEL.strike[s] * (d.opening ? DUEL.strike.opening[s][d.opening] : 1);
    if (s === 'sakhr') return hit + (d.legs.size < 2 ? 120 : 0);
    if (s === 'shoela') return hit + (3 - d.burn.turns) * 30;
    return hit;
  };
  return [...d.picked].sort((a, b) => worth(b) - worth(a))[0] as Squad;
};

function play(bot: Bot, seed: number, picked?: readonly Squad[]) {
  const rng = seeded(seed);
  const d = newDuel(picked);
  let blows = 0;
  let caught = 0;
  while (!outcome(d) && d.turn < 40) {
    const squad = bot.pick(d);
    const leg = d.legs.has(-1) ? 1 : -1;
    const beats = squad === 'haddam' || squad === 'sanad' ? 3 : 1;
    strike(
      d,
      squad,
      Array.from({ length: beats }, () => bot.hit(rng)),
      leg,
    );
    if (squad === 'balsam') {
      d.opening = null;
      const reach = { perfect: 9, ok: 6, miss: 3 }[bot.hit(rng)];
      for (let i = 0; i < reach; i++) d.picked.some((s) => tend(d, s));
    }
    if (outcome(d)) break;
    burnTick(d);
    if (outcome(d)) break;
    if (d.downed) {
      lieDown(d);
      continue;
    }
    const a = nextAttack(d, rng);
    const taps = bot.taps(a, rng).sort((x, y) => x - y);
    let free = 0;
    let wasted = 0;
    const real: number[] = [];
    for (const t of taps) {
      if (t < free) continue;
      real.push(t);
      const met = a.blows.some((b) => judge(t - b.at, d.braced) !== 'miss');
      wasted = met ? 0 : wasted + 1;
      free = t + (met ? DUEL.guard.lockGood : lockAfter(wasted));
    }
    const grades = a.blows.map((b): Grade => {
      const all = real.map((t) => judge(t - b.at, d.braced));
      return all.includes('perfect') ? 'perfect' : all.includes('ok') ? 'ok' : 'miss';
    });
    a.blows.forEach((b, i) => takeBlow(d, b, grades[i] as Grade));
    blows += grades.length;
    caught += grades.filter((g) => g === 'perfect').length;
    endAttack(d, a, grades);
  }
  return {
    won: outcome(d) === 'won',
    turns: d.turn,
    men: total(d),
    health: d.health,
    caught: caught / blows,
  };
}
const trios = SQUADS.flatMap((a, i) =>
  SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
);
const byTrio = trios.map((picked) => {
  const rate = (name: 'good' | 'average' | 'masher') => {
    const bot = { ...(BOTS[name] as Bot), pick: greedy };
    const runs = Array.from({ length: 120 }, (_, i) => play(bot, i + 1, picked));
    return {
      won: runs.filter((r) => r.won).length / runs.length,
      turns: runs.reduce((n, r) => n + r.turns, 0) / runs.length,
    };
  };
  const [good, average, masher] = [rate('good'), rate('average'), rate('masher')];
  return { picked, good: good.won, turns: good.turns, average: average.won, masher: masher.won };
});
const table = Object.fromEntries(
  Object.entries(BOTS).map(([name, bot]) => {
    const runs = Array.from({ length: 400 }, (_, i) => play(bot, i + 1));
    const mean = (f: (r: (typeof runs)[number]) => number) =>
      runs.reduce((n, r) => n + f(r), 0) / runs.length;
    return [
      name,
      {
        won: mean((r) => (r.won ? 1 : 0)),
        turns: mean((r) => r.turns),
        men: mean((r) => r.men),
        left: mean((r) => r.health),
        caught: mean((r) => r.caught),
      },
    ];
  }),
);

describe('the scorpion in turns', () => {
  it('is won by the hand, not by tapping without looking', () => {
    if (process.env.SHOW) console.table(table);
    expect(table.good?.won).toBeGreaterThan(0.9);
    expect(table.masher?.won).toBeLessThan(0.1);
    expect(table.sleeper?.won).toBeLessThan(0.05);
    expect(table.average?.won).toBeGreaterThan(0.15);
    expect(table.average?.won).toBeLessThan(0.9);
  });

  it('makes the choice of squad count', () => {
    expect(table['arrows only']?.turns).toBeGreaterThan((table.good?.turns ?? 0) + 1);
  });

  it('lets a good hand win with nearly any three', () => {
    if (process.env.SHOW) console.table(byTrio.map((t) => ({ ...t, picked: t.picked.join(' ') })));
    for (const t of byTrio) expect(t.masher, t.picked.join(' ')).toBeLessThan(0.15);
    expect(byTrio.filter((t) => t.good > 0.8).length).toBeGreaterThan(trios.length * 0.8);
    // Nobody is dead weight, and no three win by themselves.
    for (const s of SQUADS)
      expect(
        Math.max(...byTrio.filter((t) => t.picked.includes(s)).map((t) => t.average)),
        s,
      ).toBeGreaterThan(0.3);
    // Sanad's shields forgive an average hand much, yet not everything; without him it is a real fight.
    expect(Math.max(...byTrio.map((t) => t.average))).toBeLessThan(0.99);
    const alone = byTrio.filter((t) => !t.picked.includes('sanad'));
    expect(alone.reduce((n, t) => n + t.average, 0) / alone.length).toBeLessThan(0.75);
  });

  it('brings her down once for each leg', () => {
    const d = newDuel(['sakhr', 'haddam', 'watar']);
    strike(d, 'sakhr', ['perfect'], -1);
    expect(d.downed).toBe(true);
    lieDown(d);
    expect([d.downed, d.opening]).toEqual([false, 'back']);
    strike(d, 'sakhr', ['perfect'], -1);
    expect(d.downed).toBe(false);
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
    for (let s = 0; s < 200; s++) {
      const a = nextAttack({ ...newDuel(), turn: 2 }, seeded(s));
      const b = a.blows[0];
      expect(b?.feint).toBeDefined();
      expect((b?.at ?? 0) - (b?.feint ?? 0)).toBeGreaterThan(DUEL.tell.sting + 500);
    }
  });

  it('cannot be learned by heart once her tail is off', () => {
    const d = { ...newDuel(), tailCuts: DUEL.strike.tailCuts, turn: 9 };
    const after = (last: 'claw' | 'dive') =>
      new Set(Array.from({ length: 40 }, (_, s) => nextAttack({ ...d, last }, seeded(s)).kind));
    expect(after('claw')).toEqual(new Set(['claw', 'dive']));
    expect(after('dive')).toEqual(new Set(['claw', 'dive']));
  });

  it('keeps every squad at zero or above', () => {
    const d = newDuel();
    for (let i = 0; i < 12; i++) takeBlow(d, { kind: 'dive', lane: 0, at: 0, tell: 0 }, 'miss');
    expect(Math.min(...Object.values(d.men))).toBe(0);
    expect(total(d)).toBe(0);
  });
});
