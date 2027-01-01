/** Players made of numbers against the rukh, with the hands of the scorpion's tests. */
import type { Grade, Squad } from '../../config/den.ts';
import { RUKH, type Wing } from '../../config/rukh.ts';
import { DUEL, type Coat } from '../../config/scorpion.ts';
import { CLOSE, judge, lockAfter, seeded, SQUADS, type Rng } from '../den/rules.ts';
import type { Hand } from '../scorpion/bots.ts';
import { beatsOf } from '../scorpion/orders.ts';
import type { Attack } from '../scorpion/rules.ts';
import * as R from './rules.ts';

export type Act = readonly [Squad, Wing | null];
export type Head = (d: R.Sky, hand: Hand) => Act;
export const acts = (d: R.Sky): Act[] => {
  const at = R.targets(d);
  const all = d.picked
    .filter((s) => R.canAct(d, s))
    .flatMap((s): Act[] => (s === 'balsam' || !at.length ? [[s, d.raised]] : at.map((l) => [s, l])));
  return all.length ? all : [[R.front(d), d.raised]];
};
const best = (d: R.Sky, value: (a: Act) => number): Act =>
  acts(d)
    .map((a) => [value(a), a] as const)
    .sort((a, b) => b[0] - a[0])[0]?.[1] as Act;

/** One turn ahead, as against the scorpion; `saves`: he also counts the men in her talons. */
export const reader =
  (saves = true): Head =>
  (d, hand) =>
    best(d, ([s, limb]) => {
      const man = 7 / d.scale;
      const missing = SQUADS.reduce((n, k) => n + d.full[k], 0) - R.total(d);
      const thin = Math.max(0, 30 - R.total(d) / d.scale) / 10;
      let v = 0;
      let stop = 0;
      if (s === 'balsam') v = Math.min(R.calls(d), d.wounded, missing) * man * 0.9 + thin * 40;
      else {
        const w = R.worth(d, s, limb, hand.q);
        const part = limb && d.parts[limb];
        v = w.damage + w.layers * 38 * Math.min(1, (RUKH.sunset - d.turn) / 5);
        if (part && limb === d.raised && (w.coated ? w.layers >= part.layers : part.life <= w.damage))
          stop = 0.8;
        if (s === 'shoela') v += Math.max(0, 2.4 - d.burn.turns) * 26;
        if (s === 'sanad') v += Math.min(4 * d.scale, d.wounded, missing) * man;
        if (saves && d.carried && limb === 'talons' && R.reach(d, s) === 1)
          v += (d.carried.men * man * (1 + thin) + RUKH.away * 55) * (d.carried.turns === 1 ? 1 : 0.8);
      }
      const front = CLOSE.has(s) ? s : R.front(d);
      const kind = R.kindOf(d);
      const cost =
        RUKH.blow[kind] * d.scale * (kind === 'peck' ? RUKH.pecks : 1) * R.weight(front, kind) * hand.take;
      return v - cost * (1 - stop) * man * (1 + thin);
    });
export const greedy: Head = (d, hand) =>
  best(d, ([s, limb]) =>
    s === 'balsam' ? (R.total(d) < 30 * d.scale ? 200 : 0) : R.worth(d, s, limb, hand.q).damage,
  );
export const rotates: Head = (d) => {
  const all = acts(d);
  for (let i = 0; i < d.picked.length; i++) {
    const s = d.picked[(d.turn + i) % d.picked.length];
    const mine = all.filter((a) => a[0] === s);
    if (mine.length) return mine.at(-1) as Act;
  }
  return all[0] as Act;
};

export function guard(d: R.Sky, a: R.Gust, hand: Hand, rng: Rng): Grade[] {
  let free = 0;
  let wasted = 0;
  const real: number[] = [];
  for (const t of hand.taps(a as unknown as Attack, rng).sort((x, y) => x - y)) {
    if (t < free) continue;
    real.push(t);
    const met = a.blows.some((b) => judge(t - b.at, d.braced) !== 'miss');
    wasted = met ? 0 : wasted + 1;
    free = t + (met ? DUEL.guard.lockGood : lockAfter(wasted));
  }
  return a.blows.map((b): Grade => {
    const all = real.map((t) => judge(t - b.at, d.braced));
    return all.includes('perfect') ? 'perfect' : all.includes('ok') ? 'ok' : 'miss';
  });
}

export type Army = readonly { readonly squad: Squad; readonly men: number }[];
export function fight(army: Army, coats: Readonly<Record<Wing, Coat>>, hand: Hand, head: Head, seed: number) {
  const rng = seeded(seed);
  const own = seeded(seed + 7919);
  const d = R.newSky(army, coats, rng);
  let taken = 0;
  let saved = 0;
  while (!R.outcome(d)) {
    const [s, limb] = head(d, hand);
    const [had, gone] = [d.carried?.men ?? 0, d.gone];
    if (s === 'balsam')
      R.heal(d, Math.floor(R.calls(d) * { perfect: 1, ok: 0.75, miss: 0.42 }[hand.hit(own)]));
    else {
      const at = R.targets(d).length ? limb : null;
      R.strike(
        d,
        s,
        at,
        Array.from({ length: beatsOf(s) }, () => hand.hit(own)),
      );
    }
    R.after(d, s === 'balsam');
    if (had && !d.carried && d.gone === gone) saved += had;
    if (R.outcome(d)) break;
    if (d.stopped) R.lieDown(d, rng);
    else {
      const before = d.carried;
      const a = R.nextSwoop(d, rng);
      R.endure(d, a, guard(d, a, hand, own), rng);
      if (d.carried && d.carried !== before) taken += d.carried.men;
    }
  }
  return { end: R.outcome(d), turns: d.turn, damage: RUKH.health - d.health, men: R.total(d), taken, saved };
}
