/** Players made of numbers against the rukh, with the hands of the scorpion's tests. */
import type { Grade, Squad } from '../../config/den.ts';
import { RUKH } from '../../config/rukh.ts';
import { DUEL, HUNT, type Coat, type Limb } from '../../config/scorpion.ts';
import { CLOSE, judge, lockAfter, seeded, SQUADS, type Rng } from '../den/rules.ts';
import type { Hand } from '../scorpion/bots.ts';
import { beatsOf } from '../scorpion/orders.ts';
import * as S from '../scorpion/rules.ts';
import * as R from './rules.ts';

const scaleOf = (d: R.Sky) => d.free?.scale ?? 1;
export type Act = readonly [Squad, Limb | null];
export type Head = (d: R.Sky, hand: Hand) => Act;
export const acts = (d: R.Sky): Act[] => {
  const at = R.targets(d);
  const all = d.picked
    .filter((s) => S.canAct(d, s))
    .flatMap((s): Act[] => (s === 'balsam' || !at.length ? [[s, d.raised]] : at.map((l) => [s, l])));
  return all.length ? all : [[S.ranks(d).front, d.raised]];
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
      const man = 7 / scaleOf(d);
      const missing = SQUADS.reduce((n, k) => n + d.full[k], 0) - S.total(d);
      const thin = Math.max(0, 30 - S.total(d) / scaleOf(d)) / 10;
      let v = 0;
      let stop = 0;
      if (s === 'balsam') v = Math.min(S.calls(d), d.wounded, missing) * man * 0.9 + thin * 40;
      else {
        const w = S.worth(d, s, limb, hand.q, R.reach(d, s));
        const part = limb && d.parts[limb];
        v = w.damage + w.layers * 38 * Math.min(1, (DUEL.sunset - d.turn) / 5);
        if (part && limb === d.raised && (w.coated ? w.layers >= part.layers : part.life <= w.damage))
          stop = 0.8;
        if (s === 'shoela') v += Math.max(0, 2.4 - d.burn.turns) * 26;
        if (s === 'sanad') v += Math.min(4 * scaleOf(d), d.wounded, missing) * man;
        if (saves && d.carried && limb === 'claws' && R.reach(d, s) === 1)
          v += (d.carried.men * man * (1 + thin) + RUKH.away * 55) * (d.carried.turns === 1 ? 1 : 0.8);
      }
      const front = CLOSE.has(s) ? s : S.ranks(d).front;
      const kind = R.kindOf(d);
      const cost =
        RUKH.blow[kind] * scaleOf(d) * (kind === 'peck' ? RUKH.pecks : 1) * R.weight(front, kind) * hand.take;
      return v - cost * (1 - stop) * man * (1 + thin);
    });
/** Only counts damage; where it is the same he leaves the mark where the screen puts it, on the raised limb. */
export const greedy: Head = (d, hand) =>
  best(d, ([s, limb]) =>
    s === 'balsam'
      ? S.total(d) < 30 * scaleOf(d)
        ? 200
        : 0
      : S.worth(d, s, limb, hand.q, R.reach(d, s)).damage + (limb === d.raised ? 0.5 : 0),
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

export function guard(d: R.Sky, a: R.Onset, hand: Hand, rng: Rng): Grade[] {
  let free = 0;
  let wasted = 0;
  const real: number[] = [];
  for (const t of hand.taps(a as unknown as S.Attack, rng).sort((x, y) => x - y)) {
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
export function fight(army: Army, coats: Readonly<Record<Limb, Coat>>, hand: Hand, head: Head, seed: number) {
  const rng = seeded(seed);
  const own = seeded(seed + 7919);
  const men = Object.fromEntries(army.map((t) => [t.squad, t.men]));
  const d = R.newSky({ men, per: HUNT.squad, grow: HUNT.grow, most: HUNT.most }, coats, rng);
  let taken = 0;
  let saved = 0;
  while (!S.outcome(d)) {
    const [s, limb] = head(d, hand);
    if (s === 'balsam') {
      const n = Math.floor(S.calls(d) * { perfect: 1, ok: 0.75, miss: 0.42 }[hand.hit(own)]);
      S.strike(d, s, null, []);
      for (let i = 0; i < n; i++) {
        const [worst] = [...d.picked].sort((a, b) => d.full[b] - d.men[b] - (d.full[a] - d.men[a]));
        if (worst) S.tend(d, worst);
      }
    } else {
      const at = R.targets(d).length ? limb : null;
      const grades = Array.from({ length: beatsOf(s) }, () => hand.hit(own));
      saved += R.strike(d, s, at, grades).freed?.men ?? 0;
      if (d.health > 0) S.nurse(d);
    }
    if (d.health > 0) S.burnTick(d);
    R.carryOff(d);
    if (S.outcome(d)) break;
    if (d.stopped) R.lieDown(d, rng);
    else {
      const a = R.nextAttack(d, rng);
      const grades = guard(d, a, hand, own);
      a.blows.forEach((b, i) => {
        const lost = R.takeBlow(d, b, grades[i] as Grade);
        if (a.kind === 'grab' && d.carried) taken += SQUADS.reduce((n, k) => n + lost[k], 0);
      });
      R.endAttack(d, a, grades, rng);
    }
  }
  return { end: S.outcome(d), turns: d.turn, damage: RUKH.health - d.health, men: S.total(d), taken, saved };
}
