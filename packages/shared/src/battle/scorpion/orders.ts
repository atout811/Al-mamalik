/**
 * What the player did against her, turn by turn: with the setup and the seed it is the whole fight. His hand is told by
 * the phone (how sure each blow and each guard was); everything that follows from it is worked out here. Pure.
 */
import { z } from 'zod';
import { DUEL, HUNT, SCORPION_VERSION, type Coat, type Limb } from '../../config/scorpion.ts';
import {
  burnTick,
  calls,
  canAct,
  endAttack,
  lieDown,
  newDuel,
  nextAttack,
  nurse,
  outcome,
  seeded,
  SQUADS,
  strike,
  takeBlow,
  targets,
  tend,
  total,
  type Attack,
  type Blow,
  type Duel,
  type Grade,
  type Rng,
  type Squad,
  type Weight,
} from './rules.ts';

const squad = z.enum(['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar']);
const grade = z.enum(['perfect', 'ok', 'miss']);

/** A hundred men in squads that are large enough, no kind twice. */
export const ArmySchema = z
  .array(z.strictObject({ squad, men: z.number().int().min(HUNT.least).max(HUNT.army) }))
  .min(1)
  .max(7)
  .refine((all) => new Set(all.map((t) => t.squad)).size === all.length)
  .refine((all) => all.reduce((n, t) => n + t.men, 0) === HUNT.army);
export type Army = readonly { readonly squad: Squad; readonly men: number }[];
export const isArmy = (army: unknown): army is Army => ArmySchema.safeParse(army).success;

export const OrderSchema = z.discriminatedUnion('do', [
  /** A blow timed by hand: three beats, or one. `limb` null: nothing is left on her but her weight. */
  z.strictObject({
    do: z.literal('hit'),
    squad,
    limb: z.enum(['tail', 'claws', 'belly']).nullable(),
    grades: z.array(grade).min(1).max(3).readonly(),
  }),
  /** The squads of the fallen his finger reached, one by one. */
  z.strictObject({ do: z.literal('heal'), men: z.array(squad).max(60).readonly() }),
  /** The shields, for every blow of her turn. */
  z.strictObject({ do: z.literal('guard'), grades: z.array(grade).max(3).readonly() }),
  z.strictObject({ do: z.literal('leave') }),
]);
export type Order = z.infer<typeof OrderSchema>;
/** Fourteen turns and as many of hers, and going home; a little more for nothing lost. */
export const OrdersSchema = z.array(OrderSchema).max(DUEL.sunset * 2 + 4);

/** Both sides as they stood when the fight was opened. */
export interface Setup {
  /** Three squads of twenty on the trial page; else an army of any make. */
  readonly army: Army | readonly Squad[];
  readonly coats: Readonly<Record<Limb, Coat>>;
  /** What is left of her, if it is less than one fight can take. */
  readonly health?: number;
}
/** A beast fought in this duel: the scorpion, or another one with rules of its own (`battle/rukh/orders.ts`). */
export interface Foe {
  readonly version: number;
  /** What one fight can take of her at the most. */
  readonly health: number;
  start(
    army: Weight & { readonly men: Partial<Record<Squad, number>> },
    coats: Readonly<Record<Limb, Coat>>,
    rng: Rng,
  ): Duel;
  targets(d: Duel): Limb[];
  strike(d: Duel, squad: Squad, limb: Limb | null, grades: readonly Grade[]): unknown;
  /** After his turn and the fire, before hers. */
  between?(d: Duel): void;
  nextAttack(d: Duel, rng: Rng): Attack;
  takeBlow(d: Duel, blow: Blow, grade: Grade): Record<Squad, number>;
  endAttack(d: Duel, attack: Attack, grades: readonly Grade[], rng: Rng): Limb | null;
  lieDown(d: Duel, rng: Rng): void;
}
export const SCORPION: Foe = {
  version: SCORPION_VERSION,
  health: DUEL.health,
  start: (army, coats, rng) =>
    newDuel(
      SQUADS.filter((s) => (army.men[s] ?? 0) > 0),
      coats,
      rng,
      army,
    ),
  targets,
  strike: (d, squad, limb, grades) => strike(d, squad, limb, grades),
  nextAttack,
  takeBlow,
  endAttack,
  lieDown,
};

export interface Hunt {
  readonly d: Duel;
  /** Whom it is fought against; left out: the scorpion. */
  readonly foe?: Foe;
  readonly rng: Rng;
  /** She is about to strike: only the shields can answer. */
  attack: Attack | null;
  left: boolean;
}
export type End = 'won' | 'lost' | 'night' | 'left';

const free = (army: Setup['army']): army is Army => typeof army[0] === 'object';
export function start({ army, coats, health }: Setup, seed: number, foe: Foe = SCORPION): Hunt {
  const rng = seeded(seed);
  const d = free(army)
    ? foe.start(
        {
          men: Object.fromEntries(army.map((t) => [t.squad, t.men])),
          per: HUNT.squad,
          grow: HUNT.grow,
          most: HUNT.most,
        },
        coats,
        rng,
      )
    : newDuel(army, coats, rng);
  d.health = Math.min(foe.health, health ?? foe.health);
  return { d, foe, rng, attack: null, left: false };
}

export const endOf = (h: Hunt): End | null => (h.left ? 'left' : outcome(h.d));

/** Three blows of the ones who hammer at her, one of the others. */
export const beatsOf = (s: Squad): number => (s === 'haddam' || s === 'sanad' ? 3 : 1);
/** Balsam goes only when somebody can be helped, unless nobody else is left. */
const mayAct = (d: Duel, s: Squad): boolean =>
  d.men[s] > 0 && (canAct(d, s) || !d.picked.some((o) => canAct(d, o)));

/** Whether that can be done now. */
export function may(h: Hunt, o: Order): boolean {
  const { d } = h;
  if (endOf(h)) return false;
  if (o.do === 'guard') return h.attack !== null;
  if (h.attack) return false;
  if (o.do === 'leave') return true;
  if (o.do === 'heal') return mayAct(d, 'balsam');
  if (o.squad === 'balsam' || !mayAct(d, o.squad) || o.grades.length !== beatsOf(o.squad)) return false;
  const at = (h.foe ?? SCORPION).targets(d);
  return o.limb === null ? !at.length : at.includes(o.limb);
}

/** Does it, with all that follows until the next choice; or says no and leaves the fight as it was. */
export function obey(h: Hunt, o: Order): boolean {
  if (!may(h, o)) return false;
  const { d, rng, foe = SCORPION } = h;
  if (o.do === 'leave') {
    h.left = true;
    return true;
  }
  if (o.do === 'guard') {
    const attack = h.attack as Attack;
    const grades = attack.blows.map((_, i): Grade => o.grades[i] ?? 'miss');
    attack.blows.forEach((b, i) => foe.takeBlow(d, b, grades[i] as Grade));
    foe.endAttack(d, attack, grades, rng);
    h.attack = null;
    return true;
  }
  if (o.do === 'heal') {
    const most = calls(d);
    foe.strike(d, 'balsam', null, []);
    for (const s of o.men.slice(0, most)) tend(d, s);
  } else {
    foe.strike(d, o.squad, o.limb, o.grades);
    if (d.health > 0) nurse(d);
  }
  if (d.health > 0) burnTick(d);
  if (d.health > 0) foe.between?.(d);
  if (outcome(d)) return true;
  if (d.stopped) foe.lieDown(d, rng);
  else h.attack = foe.nextAttack(d, rng);
  return true;
}

export function replay(setup: Setup, seed: number, orders: readonly Order[], foe?: Foe): Hunt {
  const h = start(setup, seed, foe);
  for (const o of orders) if (!obey(h, o)) break;
  return h;
}

/** A fight as it is kept. */
export interface HuntSetup extends Setup {
  readonly army: Army;
  readonly health: number;
  readonly version: number;
}
export const setupOf = (army: Army, coats: Setup['coats'], left: number, foe: Foe = SCORPION): HuntSetup => ({
  army,
  coats,
  health: Math.min(foe.health, left),
  version: foe.version,
});
/** What it came to. Whoever stopped half way went home, and what he did to her stays done. */
export function resultOf(h: Hunt, setup: Setup) {
  const { health } = h.foe ?? SCORPION;
  return {
    end: endOf(h) ?? ('left' as const),
    damage: Math.min(health, setup.health ?? health) - h.d.health,
    men: total(h.d),
    turns: h.d.turn,
  };
}
