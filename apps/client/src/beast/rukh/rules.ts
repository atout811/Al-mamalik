/**
 * The rukh's rules as the scorpion's film asks for them. Both strike with the same three places, so a blow goes by the
 * place it comes from: `dive` is the wind of her wings, `claw` the grab, `sting` a peck.
 */
import { rukh } from '@mamalik/shared';
import type { Attack, AttackKind, Blow, Duel, Limb } from '../turns/duel.ts';

export type Sky = rukh.Sky;
export const { RUKH, carryOff, high, newSky, reach, strike } = rukh;

const OURS: Record<rukh.Swoop, AttackKind> = { gust: 'dive', grab: 'claw', peck: 'sting' };
export const HERS: Record<AttackKind, rukh.Swoop> = { dive: 'gust', claw: 'grab', sting: 'peck' };
const sky = (d: Duel) => d as Sky;

export const HER = {
  health: RUKH.health as number,
  raging: rukh.raging,
  targets: (d: Duel): Limb[] => rukh.targets(sky(d)),
  nextAttack: (d: Duel, rng: () => number): Attack => {
    const a = rukh.nextAttack(sky(d), rng);
    return { kind: OURS[a.kind], blows: a.blows.map((b) => ({ ...b, kind: OURS[b.kind], right: false })) };
  },
  endAttack: (d: Duel, a: Attack, grades: Parameters<typeof rukh.endAttack>[2], rng: () => number) =>
    rukh.endAttack(sky(d), { kind: HERS[a.kind] }, grades, rng),
  lieDown: (d: Duel, rng: () => number): void => rukh.lieDown(sky(d), rng),
  takeBlow: (d: Duel, b: Blow, grade: Parameters<typeof rukh.takeBlow>[2]) =>
    rukh.takeBlow(sky(d), { kind: HERS[b.kind], lane: b.lane, at: b.at, tell: b.tell }, grade),
  fits: (s: Parameters<typeof rukh.fits>[0], kind: AttackKind): boolean => rukh.fits(s, HERS[kind]),
};
