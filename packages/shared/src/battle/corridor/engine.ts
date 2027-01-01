/**
 * The two fights every corridor is made of: a stage, played by the den's rules, and the beast, played by the scorpion's.
 * What a corridor adds is a set of hooks between their blows (`Way`), with a state of its own in `x`. Pure: the same
 * setup, seed and orders always end the same way, so a hook draws its luck from `fate` or from the beast's own dice.
 */
import type { StageRow } from '../../config/corridors.ts';
import type { Grade, Spot } from '../../config/den.ts';
import type { PowerId } from '../../config/powers.ts';
import { DUEL, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import {
  answer,
  burnTick,
  calls,
  endAttack,
  endRound,
  luck,
  newStage as newDenStage,
  nextAttacks,
  nurse,
  outcome,
  pelt,
  post,
  stands,
  takeBlow,
  tend,
  troop,
  type Attack,
  type Muster,
  type Raid,
  type Rng,
  type Struck,
} from '../den/rules.ts';
import * as scorpion from '../scorpion/orders.ts';
import * as her from '../scorpion/rules.ts';
import type { Own, Setup, StageOrder, BeastOrder } from './orders.ts';

/** The numbers every corridor has, whatever its rule. */
export interface WayNumbers {
  /** What an even army of three has in a squad. */
  readonly squad: number;
  readonly stage: {
    readonly grow: number;
    readonly crew: number;
    readonly deadly: number;
    readonly rain?: number;
  };
  /** The four on the way to the beast. */
  readonly stages: readonly StageRow[];
  readonly beast: { readonly grow: number };
}

/* ------------------------------------------------------------- the stage */

export interface Walk<X extends object = object> {
  readonly d: Raid;
  readonly stage: number;
  /** The corridor's power is still his to call, once. */
  own: boolean;
  /** What the corridor itself remembers. Plain data: it is copied and compared. */
  readonly x: X;
}
export type DenBlow = Extract<den.Order, { id: number }>;
/** What a corridor does on a stage, in the order it happens in a round. */
export interface StageRules<X extends object> {
  readonly fresh: (d: Raid, stage: number) => X;
  /** A squad that cannot act now, though the den would let it. */
  readonly may?: (w: Walk<X>, id: number) => boolean;
  /** His blow, in place of the den's. */
  readonly blow?: (w: Walk<X>, o: DenBlow) => Struck;
  /** After his blow and what the bandits did about it, before theirs. */
  readonly between?: (w: Walk<X>) => void;
  /** One of their posts has struck. `held`: the right squad stood in front with a sure hand. */
  readonly met?: (w: Walk<X>, attack: Attack, held: boolean) => void;
  /** Both have struck, or theirs was broken off. */
  readonly closing?: (w: Walk<X>) => void;
  /** The corridor's power on a post that stands, called down in three beats. */
  readonly own: (w: Walk<X>, at: Spot, grades: readonly Grade[]) => void;
}

/** Step `n` of a corridor: three posts in one place. */
export function newStage(way: WayNumbers, muster: Muster, n: number, seed: number, risk = 1): Raid {
  const { crew, grow, deadly, rain } = way.stage;
  const { harm, sunset, posts, cull, flee } = way.stages[n] as StageRow;
  return newDenStage(
    muster,
    {
      crew,
      grow,
      deadly,
      ...(rain === undefined ? {} : { rain }),
      harm: harm * risk,
      sunset,
      posts,
      ...(cull === undefined ? {} : { cull }),
      ...(flee === undefined ? {} : { flee }),
    },
    seed,
  );
}
/** A corridor's own luck this round, drawn apart from the den's. */
export const fate = (d: Raid, n = 0): Rng => luck(d, 'raise', 100 + n);

export function startStage(way: Way, s: Setup, seed: number): Walk {
  const d = newStage(way.numbers, s.troops, s.stage, seed, s.risk);
  const own = !!way.numbers.stages[s.stage]?.power;
  return { d, stage: s.stage, own, x: way.stage.fresh(d, s.stage) };
}
/** Whether this squad can do that now. */
export const mayStage = (way: Way, w: Walk, o: DenBlow): boolean =>
  den.may(w.d, o) && (way.stage.may?.(w, o.id) ?? true);

function close(way: Way, w: Walk): void {
  way.stage.closing?.(w);
  if (!outcome(w.d)) endRound(w.d);
}
/** Does it, with all that follows until the next choice; or says no and leaves the fight as it was. */
export function obeyStage(way: Way, w: Walk, o: StageOrder): boolean {
  const { d } = w;
  const { stage } = way;
  if (outcome(d)) return false;
  if (o.do === 'power') return false;
  if (o.do === 'leave') {
    if (d.theirs) return false;
    d.left = true;
    return true;
  }
  if (o.do === 'own') {
    const at = o.at;
    if (!w.own || d.theirs || (at !== 'left' && at !== 'mid' && at !== 'right') || !stands(post(d, at)))
      return false;
    w.own = false;
    stage.own(w, at, o.grades);
    return true;
  }
  if (o.do === 'guard') {
    if (!d.theirs) return false;
    nextAttacks(d).forEach((a, i) => {
      if (outcome(d)) return;
      const grades = a.blows.map((_, k): Grade => o.grades[i]?.[k] ?? 'miss');
      for (const g of grades) takeBlow(d, a, g);
      // Not inside the call: where a corridor has no `met`, what stands between its brackets is never done.
      const held = endAttack(d, a, grades);
      stage.met?.(w, a, held);
    });
    if (!outcome(d)) close(way, w);
    return true;
  }
  if (!mayStage(way, w, o)) return false;
  const mine = troop(d, o.id);
  if (o.do === 'throw' && mine.squad === 'sakhr') for (let i = 0; i < o.pelts; i++) pelt(d, o.id);
  const hit = stage.blow ? stage.blow(w, o) : den.blow(d, o);
  if (o.do === 'heal') {
    const most = Math.floor(calls(d, mine.men));
    for (const m of o.men.slice(0, most)) if (d.troops[m]) tend(d, m);
  } else {
    nurse(d);
    if (!outcome(d)) answer(d, o.at, hit);
  }
  if (!outcome(d)) burnTick(d);
  if (!outcome(d)) stage.between?.(w);
  if (outcome(d)) return true;
  if (!d.stopped && nextAttacks(d).length) d.theirs = true;
  else close(way, w);
  return true;
}

/* ------------------------------------------------------------- the beast */

export interface Bout<X extends object = object> extends scorpion.Hunt {
  own: boolean;
  readonly x: X;
}
export type HerBlow = Extract<scorpion.Order, { do: 'hit' }>;
/** What a corridor does in the fight with its beast, in the order it happens in a round. */
export interface BeastRules<X extends object> {
  readonly fresh: (d: her.Duel) => X;
  /** A new round, before his turn; the first one too. */
  readonly dawn?: (h: Bout<X>) => void;
  /** A squad that cannot act now, though the scorpion's rules would let it. */
  readonly may?: (h: Bout<X>, squad: her.Squad) => boolean;
  /** His blow, in place of the scorpion's. */
  readonly blow?: (h: Bout<X>, o: HerBlow) => her.Struck;
  /** After his blow. `hit` null: Balsam went to the fallen. `raised` is what she held up before it. */
  readonly between?: (h: Bout<X>, o: HerBlow | null, hit: her.Struck | null, raised: Limb | null) => void;
  /** One of her blows took so many men. */
  readonly lost?: (h: Bout<X>, men: number) => void;
  /** Her turn is over, or she lost it. `open`: the limb his front line caught. */
  readonly met?: (h: Bout<X>, open: Limb | null) => void;
  /** The corridor's power on a limb, or on her where nothing is left of them. */
  readonly own: (h: Bout<X>, limb: Limb | null, grades: readonly Grade[]) => void;
}

export function newBeast(
  way: WayNumbers,
  muster: Muster,
  coats: NonNullable<Setup['coats']>,
  rng: Rng,
): her.Duel {
  return her.newDuel(
    muster.map((t) => t.squad),
    coats,
    rng,
    { men: Object.fromEntries(muster.map((t) => [t.squad, t.men])), per: way.squad, grow: way.beast.grow },
  );
}
export function startBeast(way: Way, s: Setup, seed: number): Bout {
  const rng = her.seeded(seed);
  const d = newBeast(way.numbers, s.troops, s.coats ?? { tail: 'stone', claws: 'fur', belly: 'thorn' }, rng);
  d.health = Math.min(DUEL.health, s.health ?? DUEL.health);
  const h: Bout = { d, rng, attack: null, left: false, own: true, x: way.beast.fresh(d) };
  way.beast.dawn?.(h);
  return h;
}
export const mayBeast = (way: Way, h: Bout, o: scorpion.Order): boolean =>
  scorpion.may(h, o) &&
  ((o.do !== 'hit' && o.do !== 'heal') || (way.beast.may?.(h, o.do === 'hit' ? o.squad : 'balsam') ?? true));
export const mayOwn = (h: Bout, at: Own['at']): at is Limb | null => {
  if (!h.own || h.attack || at === 'left' || at === 'mid' || at === 'right') return false;
  const limbs = her.targets(h.d);
  return at === null ? !limbs.length : limbs.includes(at);
};
export function obeyBeast(way: Way, h: Bout, o: BeastOrder): boolean {
  const { d, rng } = h;
  const { beast } = way;
  if (scorpion.endOf(h)) return false;
  if (o.do === 'own') {
    if (!mayOwn(h, o.at)) return false;
    h.own = false;
    beast.own(h, o.at, o.grades);
    return true;
  }
  if (!mayBeast(way, h, o)) return false;
  if (o.do === 'leave') {
    h.left = true;
    return true;
  }
  if (o.do === 'guard') {
    const attack = h.attack as her.Attack;
    const grades = attack.blows.map((_, i): Grade => o.grades[i] ?? 'miss');
    attack.blows.forEach((b, i) => {
      const lost = her.takeBlow(d, b, grades[i] as Grade);
      beast.lost?.(
        h,
        Object.values(lost).reduce((n, k) => n + k, 0),
      );
    });
    const open = her.endAttack(d, attack, grades, rng);
    beast.met?.(h, open);
    h.attack = null;
    beast.dawn?.(h);
    return true;
  }
  const { raised } = d;
  let hit: her.Struck | null = null;
  if (o.do === 'heal') {
    const most = her.calls(d);
    her.strike(d, 'balsam', null, []);
    for (const s of o.men.slice(0, most)) her.tend(d, s);
  } else {
    hit = beast.blow ? beast.blow(h, o) : her.strike(d, o.squad, o.limb, o.grades);
    if (d.health > 0) her.nurse(d);
  }
  if (d.health > 0) beast.between?.(h, o.do === 'hit' ? o : null, hit, raised);
  if (d.stopped) beast.met?.(h, null);
  if (d.health > 0) her.burnTick(d);
  if (her.outcome(d)) return true;
  if (d.stopped) {
    her.lieDown(d, rng);
    beast.dawn?.(h);
  } else h.attack = her.nextAttack(d, rng);
  return true;
}

/* -------------------------------------------------------- one corridor */

/** What only players made of numbers ask for. */
export interface Habits<X extends object> {
  /** Where they call the power on a stage, if now is the moment. */
  readonly calls: (w: Walk<X>) => Spot | null;
  /** What the corridor makes of how things stand, for those who watch it; added to what the den is worth. */
  readonly eye?: (w: Walk<X>) => number;
  readonly eyeHer?: (h: Bout<X>) => number;
  /** Where the rule has to be read from signs: what somebody believes who has read them wrongly this time. */
  readonly misread?: (w: Walk<X>, rng: Rng) => X;
}
export interface Way {
  readonly numbers: WayNumbers;
  readonly stage: StageRules<object>;
  readonly beast: BeastRules<object>;
  readonly habits: Habits<object>;
}
/** Each corridor is written with its own state; to the others it is a closed box. */
export const way = <S extends object, B extends object>(w: {
  readonly numbers: WayNumbers;
  readonly stage: StageRules<S>;
  readonly beast: BeastRules<B>;
  readonly habits: Omit<Habits<S>, 'eyeHer'> & { readonly eyeHer?: (h: Bout<B>) => number };
}): Way => w as unknown as Way;

/** Every corridor that is built. */
export type Ways = Readonly<Partial<Record<PowerId, Way>>>;
