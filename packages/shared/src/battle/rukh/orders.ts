/**
 * The rukh as the scorpion's duel asks for a beast: with this her fights are told by the same orders. Both strike with
 * the same three places, so a blow goes by the place it comes from: `dive` is the wind of her wings, `claw` the grab,
 * `sting` a peck. Pure.
 */
import type { Grade, Squad } from '../../config/den.ts';
import { RUKH, RUKH_VERSION, type Swoop } from '../../config/rukh.ts';
import type { AttackKind } from '../../config/scorpion.ts';
import type { Foe } from '../scorpion/orders.ts';
import type { Duel } from '../scorpion/rules.ts';
import * as sky from './rules.ts';

const OURS: Readonly<Record<Swoop, AttackKind>> = { gust: 'dive', grab: 'claw', peck: 'sting' };
const HERS: Readonly<Record<AttackKind, Swoop>> = { dive: 'gust', claw: 'grab', sting: 'peck' };
const her = (d: Duel) => d as sky.Sky;

export const FOE = {
  version: RUKH_VERSION,
  health: RUKH.health,
  start: (army, coats, rng) => sky.newSky(army, coats, rng),
  targets: (d) => sky.targets(her(d)),
  strike: (d, squad, limb, grades) => sky.strike(her(d), squad, limb, grades),
  between: (d) => void sky.carryOff(her(d)),
  nextAttack: (d, rng) => {
    const a = sky.nextAttack(her(d), rng);
    return { kind: OURS[a.kind], blows: a.blows.map((b) => ({ ...b, kind: OURS[b.kind], right: false })) };
  },
  takeBlow: (d, { kind, lane, at, tell }, grade: Grade) =>
    sky.takeBlow(her(d), { kind: HERS[kind], lane, at, tell }, grade),
  endAttack: (d, a, grades, rng) => sky.endAttack(her(d), { kind: HERS[a.kind] }, grades, rng),
  lieDown: (d, rng) => sky.lieDown(her(d), rng),
  raging: sky.raging,
  fits: (s: Squad, kind: AttackKind): boolean => sky.fits(s, HERS[kind]),
} satisfies Foe & Record<string, unknown>;
