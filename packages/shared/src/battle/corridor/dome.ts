/**
 * The dome's corridor. One rule holds from the first stage to the beast at its end: the dome closes over the place the
 * player has just struck, and while it is there nothing goes in and nothing comes out. Whoever is under it does not
 * strike this turn, and cannot be hurt in the next. Where only one place is left there is no dome any more.
 * The stage is a scene of the den, the beast is the scorpion. Pure.
 */
import { DOME, type DomeRow } from '../../config/corridorDome.ts';
import { HAND, type Spot } from '../../config/den.ts';
import { DUEL, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import {
  crew,
  outcome,
  post,
  SPOTS,
  standing,
  stands,
  strike,
  thrown,
  total,
  troop,
  type Raid,
  type Struck,
} from '../den/rules.ts';
import {
  LIMBS,
  off,
  outcome as beaten,
  raging,
  strike as strikeHer,
  type Duel,
  type Rng,
  type Struck as HerStruck,
} from '../scorpion/rules.ts';
import { fate, way, type DenBlow, type HerBlow, type Walk } from './engine.ts';

/* ------------------------------------------------------------- the stage */

export interface Domes {
  /** The dome that follows his blows. */
  at: Spot | null;
  /** The one that walks by itself. */
  roam: Spot | null;
  /** Where he struck in this turn, until the dome has moved. */
  struck: Spot | null;
}
export const domeRow = (n: number): DomeRow => DOME.stages[n] as DomeRow;
/** Under a dome now. */
export const domed = (x: Domes, spot: Spot): boolean => x.at === spot || x.roam === spot;
/** Where the walking dome goes next: from left to right and round again, while all three stand. */
export function onward(d: Raid, x: Domes): Spot | null {
  if (!x.roam || !d.posts.every(stands)) return null;
  return SPOTS[(SPOTS.indexOf(x.roam) + 1) % SPOTS.length] as Spot;
}

/** It opens over the middle, where he would like to begin. */
export const firstDomes = (d: Raid, stage: number): Domes => ({
  at: 'mid',
  roam: domeRow(stage).roams ? (fate(d)() < 0.5 ? 'left' : 'right') : null,
  struck: null,
});

/** Men of a squad who are thrown down by their own blow when it rings on a dome. */
export const rung = (men: number): number => Math.ceil(men * DOME.ring);
/** His blow: on a dome it comes to nothing, though whoever gave it still stands where it has led him. */
export function blowOn({ d, x }: Walk<Domes>, o: DenBlow): Struck {
  x.struck = o.do === 'heal' ? null : o.at;
  if (o.do === 'heal' || !domed(x, o.at)) return den.blow(d, o);
  const p = post(d, o.at);
  const { spent } = p;
  // Nobody runs out from under it either, and no oil comes down.
  p.men += p.hidden;
  p.hidden = 0;
  p.spent = true;
  const thrown_ = o.do === 'throw' ? thrown(d, troop(d, o.id).squad, o.part, o.ms) : null;
  const grades = o.do === 'hit' ? o.grades : [thrown_?.grade ?? 'miss'];
  const hit = strike(d, o.id, o.at, grades, { ...thrown_?.aim, q: 0, part: null });
  p.spent = spent;
  const mine = troop(d, o.id);
  const back = rung(mine.men);
  mine.men -= back;
  d.wounded += back * HAND.wounded;
  return hit;
}

/** What the dome has done: where it stands now, and whom it has shut in. */
export interface Closed {
  readonly from: Spot | null;
  readonly to: Spot | null;
  /** A side has fallen and its dome went to the middle. */
  readonly crowned: boolean;
  /** They were about to strike. */
  readonly shut: readonly Spot[];
}
/** After his blow and their answer: the dome goes where he struck, the other one walks on. */
export function close(w: Walk<Domes>): Closed {
  const { d, x, stage } = w;
  const from = x.at;
  if (x.struck) x.at = x.struck;
  let crowned = false;
  if (x.at && !stands(post(d, x.at))) {
    crowned = !!domeRow(stage).crowns && stands(post(d, 'mid'));
    x.at = crowned ? 'mid' : null;
  }
  if (standing(d).length < 2) x.at = null;
  x.roam = onward(d, x);
  x.struck = null;
  const shut = d.raised.filter((s) => domed(x, s));
  if (shut.length) {
    d.raised = d.raised.filter((s) => !shut.includes(s));
    d.stopped = !d.raised.length;
  }
  return { from, to: x.at, crowned: crowned && x.at === 'mid', shut };
}
/** More of them, under the dome; where there is none, to the post that has the fewest. */
export function gather({ d, x }: Walk<Domes>, men: number): Spot | null {
  const to = x.at ? post(d, x.at) : standing(d).sort((a, b) => crew(a) - crew(b))[0];
  if (!to || !stands(to)) return null;
  to.men += men;
  return to.spot;
}
/** His own, over his men: their next blows hurt nobody. */
export const ownDome = (d: Raid): void => {
  d.domed = true;
};

/* ------------------------------------------------------------- the beast */

export interface Shell {
  /** The limb under the dome: the one he struck last. */
  at: Limb | null;
  /** It has shut itself in, and so many blows break that. */
  shut: number;
  /** It does so once, when it begins to rage. */
  raged: boolean;
}
export const sheltered = (x: Shell, limb: Limb | null): boolean =>
  x.shut > 0 || (limb !== null && x.at === limb);
const others = (d: Duel, not: Limb | null): Limb[] => LIMBS.filter((l) => l !== not && !off(d, l));

/**
 * What it holds up next has to be free to strike. `anew`: any limb that is free, the one it has just used as well; else
 * only what the dome holds down is changed, so that doing it twice is doing it once.
 */
export function wake(d: Duel, x: Shell, rng: Rng, anew = false): void {
  if (x.at && (off(d, x.at) || !others(d, x.at).length)) x.at = null;
  if (raging(d) && !x.raged) {
    x.raged = true;
    x.shut = DOME.beast.shut;
    x.at = null;
  }
  if (!x.at) return;
  if (d.open === x.at) d.open = null;
  if (d.raised !== x.at && !anew) return;
  const free = others(d, x.at);
  d.raised = free[Math.floor(rng() * free.length)] as Limb;
}
/** His blow; what a dome took of it is as if it had never been. */
export function blowAt(d: Duel, x: Shell, o: HerBlow): HerStruck {
  if (!sheltered(x, o.limb)) return strikeHer(d, o.squad, o.limb, o.grades);
  const { health, burn, stopped } = d;
  const part = o.limb && d.parts[o.limb];
  const kept = part && { layers: part.layers, life: part.life };
  const hit = strikeHer(d, o.squad, o.limb, o.grades);
  d.health = health;
  d.burn = burn;
  d.stopped = stopped;
  if (part && kept) Object.assign(part, kept);
  const back = rung(d.men[o.squad]);
  d.men[o.squad] -= back;
  d.wounded += back * DUEL.wounded;
  return { ...hit, damage: 0, layers: 0, bared: false, broken: false };
}
export interface Shifted {
  readonly from: Limb | null;
  readonly to: Limb | null;
  /** The limb it strikes with after all; null: the one it held up. */
  readonly instead: Limb | null;
}
/** After his blow: the dome closes over the limb he struck. Had it meant to strike with that one, the freed one does. */
export function shift(d: Duel, x: Shell, limb: Limb | null, rng: Rng): Shifted {
  const from = x.at;
  if (x.shut > 0) {
    x.shut -= 1;
    return { from, to: null, instead: null };
  }
  if (!limb || limb === from) return { from, to: from, instead: null };
  const free = others(d, limb);
  x.at = off(d, limb) || !free.length ? null : limb;
  if (!x.at || d.raised !== limb || d.stopped) return { from, to: x.at, instead: null };
  const instead = from && free.includes(from) ? from : (free[Math.floor(rng() * free.length)] as Limb);
  d.raised = instead;
  return { from, to: limb, instead };
}

/** Its turn is behind them. Held by the squad that is made for it, it could not pull the dome shut behind it. */
export function settle(d: Duel, x: Shell, open: Limb | null, rng: Rng): { readonly jammed: boolean } {
  const jammed = open !== null && x.shut > 0;
  if (jammed) x.shut = 0;
  delete d.domed;
  // A blow that was struck out of it: what hung there is still to be told, so it wakes later.
  if (!beaten(d) && !d.stopped) wake(d, x, rng, true);
  return { jammed };
}
/** His own, over his men: its next blows hurt nobody. */
export const coverMen = (d: Duel): void => {
  d.domed = true;
};

/* ---------------------------------------------------------- the corridor */

export const domeWay = way<Domes, Shell>({
  numbers: DOME,
  stage: {
    fresh: firstDomes,
    blow: blowOn,
    between: (w) => void close(w),
    closing: (w) => {
      const more = domeRow(w.stage).wave;
      if (more && !outcome(w.d)) gather(w, more);
    },
    own: ({ d }) => ownDome(d),
  },
  beast: {
    fresh: (d) => {
      d.wide = true;
      return { at: LIMBS.find((l) => l !== d.raised) ?? null, shut: 0, raged: false };
    },
    dawn: ({ d, x, rng }) => {
      if (!beaten(d)) wake(d, x, rng);
    },
    blow: ({ d, x }, o) => blowAt(d, x, o),
    between: ({ d, x, rng }, o) => {
      if (o) shift(d, x, o.limb, rng);
    },
    met: ({ d, x, rng }, open) => {
      settle(d, x, open, rng);
    },
    own: ({ d }) => coverMen(d),
  },
  habits: {
    /** The middle is worth more while nothing lies over it. */
    eye: ({ d, x }) => (d.cull === undefined && !outcome(d) && domed(x, 'mid') ? -15 : 0),
    /** When two of them are about to strike, or few are left. */
    calls: ({ d }) =>
      d.raised.length > 1 || total(d) < d.army * 0.5 ? (standing(d)[0]?.spot ?? null) : null,
  },
});
