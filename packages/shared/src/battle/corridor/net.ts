/**
 * The net's corridor. One rule holds from the first stage to the beast at its end: a net on the ground catches the first who
 * walk over it, his men or theirs; a net in their hands comes down on those who strike from afar. Whoever is caught loses
 * the blow and sits there. A blow from afar over a net is free once: then they take it up for a turn. The stage is a scene
 * of the den, the beast is the scorpion. Pure.
 */
import { NET, type NetRow } from '../../config/corridorNet.ts';
import type { Grade, Spot } from '../../config/den.ts';
import { DUEL, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import {
  AFAR,
  canAct,
  outcome,
  post,
  SQUADS,
  standing,
  stands,
  strike as strikePost,
  troop,
  type Raid,
  type Struck,
} from '../den/rules.ts';
import * as her from '../scorpion/rules.ts';
import type { Duel, Rng, Squad } from '../scorpion/rules.ts';
import { fate, way, type DenBlow, type HerBlow } from './engine.ts';
import { wave } from './storm.ts';

export { NET };
export const netStage = (n: number): NetRow => NET.stages[n] as NetRow;
/** They go to what they strike, and so they step on what lies before it. */
export const onFoot = (s: Squad): boolean => !AFAR.has(s) && s !== 'balsam';

/* ------------------------------------------------------------- the stage */

export interface Snares {
  /** Before which posts a net lies now. */
  nets: Spot[];
  /** Which post has its net in its hands: it flies at the next who strike there from afar. */
  up: Spot | null;
  /** Where a blow from afar has just gone over a net. */
  over: Spot | null;
  /** Raked sand with nothing in it. */
  fake: Spot | null;
  /** Rounds until they have another one ready. */
  wait: number;
  /** For each of his squads: rounds until it is out of the net. */
  held: number[];
  /** And where it sits meanwhile; null: in its own row, the net was thrown. */
  where: (Spot | null)[];
  /** The bandits who sit in their own net. */
  tied: Spot | null;
  /** Where he struck last. */
  last: Spot | null;
}

/** Lays what is missing, each before another post; then the false one beside it. */
export function lay(d: Raid, stage: number, x: Snares): void {
  const { nets, follows, fake } = netStage(stage);
  const rng = fate(d, 1);
  const bare = () => standing(d).filter((p) => !x.nets.includes(p.spot) && p.spot !== x.up);
  while (x.nets.length + (x.up ? 1 : 0) < nets && bare().length) {
    const all = bare();
    const mid = all.find((p) => p.spot === 'mid');
    const sides = all.filter((p) => p !== mid);
    const there = follows && all.find((p) => p.spot === x.last);
    const [roll, side] = [rng(), sides[Math.floor(rng() * sides.length)]];
    const at = there || (mid && (!side || roll < NET.stage.middle) ? mid : side);
    if (!at) return;
    x.nets.push(at.spot);
  }
  const rest = bare();
  x.fake = fake ? (rest[Math.floor(rng() * rest.length)]?.spot ?? null) : null;
}
export function newSnares(d: Raid, stage: number): Snares {
  const x: Snares = {
    nets: [],
    up: null,
    over: null,
    fake: null,
    wait: 0,
    held: d.troops.map(() => 0),
    where: d.troops.map(() => null),
    tied: null,
    last: null,
  };
  lay(d, stage, x);
  return x;
}
/** Whether this blow goes over a net. */
export const stepsIn = (d: Raid, x: Snares, id: number, at: Spot): boolean =>
  onFoot(troop(d, id).squad) && x.nets.includes(at);
/** Whether the net in their hands comes down on the ones who strike. */
export const thrownAt = (d: Raid, x: Snares, id: number, at: Spot): boolean =>
  AFAR.has(troop(d, id).squad) && x.up === at;
/** Nobody is free: then whoever is caught may spend the turn cutting himself loose. */
export const allHeld = (d: Raid, x: Snares): boolean => !d.troops.some((t) => canAct(d, t) && !x.held[t.id]);
const spring = (x: Snares, at: Spot): void => {
  x.nets = x.nets.filter((s) => s !== at);
  if (x.up === at) x.up = null;
  x.wait = NET.stage.gap + 1;
};

/** The turn goes by and nobody gets as far as the post: no blow, and nothing that waits for them there either. */
function lostTurn(d: Raid, id: number, at: Spot): Struck {
  const mine = troop(d, id);
  const { shoved, wounded } = d;
  const { men } = mine;
  d.shoved = true;
  const hit = strikePost(d, id, at, [], { q: 0, part: null });
  if (!shoved) delete d.shoved;
  mine.men = men;
  d.wounded = wounded;
  return { ...hit, ambushed: 0, oiled: 0, swatted: 0 };
}
/** His squad runs into the net, or has it thrown over it: no blow, a few of it fall, and somebody else stands in front. */
export function caught(d: Raid, x: Snares, id: number, at: Spot): Struck {
  const mine = troop(d, id);
  const before = d.lead;
  const hit = lostTurn(d, id, at);
  d.braced = false;
  const fell = Math.min(mine.men - 1, Math.ceil(mine.men * NET.stage.hurt));
  mine.men -= fell;
  d.wounded += fell * DUEL.wounded;
  x.held[id] = NET.stage.hold + 1;
  x.where[id] = onFoot(mine.squad) ? at : null;
  spring(x, at);
  d.lead = inFront(d, x, before);
  return hit;
}
/** Who stands in front while others sit in nets. */
function inFront(d: Raid, x: Snares, before: number): number {
  const free = d.troops.filter((t) => t.men > 0 && !x.held[t.id]);
  if (!free.length || free.some((t) => t.id === before)) return before;
  return [...free].sort((a, b) => SQUADS.indexOf(a.squad) - SQUADS.indexOf(b.squad))[0]?.id ?? before;
}
/** With everybody in a net, one squad cuts itself out and does nothing else. */
function cutLoose(d: Raid, x: Snares, o: DenBlow): Struck {
  x.held[o.id] = 0;
  x.where[o.id] = null;
  return lostTurn(d, o.id, o.do === 'heal' ? 'mid' : o.at);
}

export interface Trip {
  readonly at: Spot;
  readonly foes: number;
}
/** Bandits who would run out to strike over a net that still lies there: no blow, and they sit in it in his next turn. */
export function trip(d: Raid, x: Snares): Trip | null {
  const at = d.raised.find((s) => {
    const p = post(d, s);
    return x.nets.includes(s) && p.onset === 'charge' && stands(p) && p.men > 0;
  });
  if (!at) return null;
  const p = post(d, at);
  const foes = Math.ceil(p.men * NET.stage.fells);
  p.men -= foes;
  d.felled += foes;
  halt(d, at);
  d.open = x.tied = at;
  spring(x, at);
  return { at, foes };
}
function halt(d: Raid, at: Spot): void {
  if (!d.raised.includes(at)) return;
  d.raised = d.raised.filter((s) => s !== at);
  d.stopped = !d.raised.length;
}
/** The round is over: the caught ones work themselves free, and the nets are laid anew. */
export function mend(d: Raid, stage: number, x: Snares): void {
  const { moves, follows } = netStage(stage);
  x.held = x.held.map((n) => Math.max(0, n - 1));
  x.where = x.where.map((s, i) => (x.held[i] ? s : null));
  x.nets = x.nets.filter((s) => stands(post(d, s)));
  x.wait = Math.max(0, x.wait - 1);
  // In their hands for one of his turns, then it is laid somewhere again.
  const { over } = x;
  x.up = over && x.nets.includes(over) ? over : null;
  x.over = null;
  if (x.up) {
    x.nets = x.nets.filter((s) => s !== over);
    return;
  }
  if (x.wait) {
    x.fake = null;
    return;
  }
  if (follows ? x.last !== null && !x.nets.includes(x.last) : fate(d, 2)() < moves) x.nets = [];
  lay(d, stage, x);
}
/** His own net, pegged down with three blows. Whoever lies under it strikes nobody and runs nowhere. */
export function ownNet(d: Raid, at: Spot, grades: readonly Grade[]): boolean {
  if (grades.filter((g) => g !== 'miss').length < NET.stage.pegs) return false;
  halt(d, at);
  d.open = d.netted = at;
  return true;
}

/* ------------------------------------------------------------- the beast */

export interface Webs {
  /** The limb she has spun over. */
  web: Limb | null;
  wait: number;
  /** Whom her net will fall on when this round is over, unless they are gone from there. */
  aim: Squad | null;
  /** Rounds until she throws again. */
  next: number;
  held: Partial<Record<Squad, number>>;
  /** Who went out in this round. */
  out: Squad | null;
}
export const noWebs = (): Webs => ({
  web: null,
  wait: 0,
  aim: null,
  next: NET.beast.every,
  held: {},
  out: null,
});
export const stuck = (x: Webs, s: Squad): boolean => (x.held[s] ?? 0) > 0;
export const allStuck = (d: Duel, x: Webs): boolean =>
  !d.picked.some((s) => her.canAct(d, s) && !stuck(x, s));
export const sticks = (x: Webs, s: Squad, limb: Limb | null): boolean =>
  onFoot(s) && limb !== null && limb === x.web;

/** A new round: some are out again, she spins, and shows whom she will throw at. */
export function spin(d: Duel, x: Webs, rng: Rng): void {
  const { raised, every, rage } = NET.beast;
  for (const s of d.picked) if (x.held[s]) x.held[s] -= 1;
  x.out = x.aim = null;
  if (x.web && her.off(d, x.web)) x.web = null;
  x.wait = Math.max(0, x.wait - 1);
  const [a, b] = [rng(), rng()];
  if (!x.web && !x.wait) {
    const limbs = her.LIMBS.filter((l) => !her.off(d, l));
    const others = limbs.filter((l) => l !== d.raised);
    x.web =
      d.raised && (a < raised || !others.length) ? d.raised : (others[Math.floor(b * others.length)] ?? null);
  }
  x.next -= 1;
  if (x.next > 0) return;
  x.next = her.raging(d) ? rage : every;
  const free = d.picked.filter((s) => d.men[s] > 0 && !stuck(x, s));
  x.aim = free[Math.floor(rng() * free.length)] ?? null;
}
function drop(d: Duel, s: Squad): number {
  const gone = Math.min(Math.max(0, d.men[s] - 1), Math.ceil(d.men[s] * NET.beast.hurt));
  d.men[s] -= gone;
  d.wounded += gone * DUEL.wounded;
  return gone;
}
/** In the web over her limb: no blow. */
export function stickTo(d: Duel, x: Webs, s: Squad, limb: Limb): her.Struck {
  const { lead } = d;
  const hit = her.strike(d, s, limb, []);
  d.braced = false;
  drop(d, s);
  x.held[s] = NET.beast.hold + 1;
  x.web = null;
  x.wait = NET.beast.gap + 1;
  leadOff(d, x, lead);
  return hit;
}
function leadOff(d: Duel, x: Webs, before: Squad): void {
  const free = d.picked.filter((s) => d.men[s] > 0 && !stuck(x, s));
  d.lead = !free.length || free.includes(before) ? before : (free[0] as Squad);
}
/** Her net comes down; null: the sand, for they had run out at her or she lost her turn. How many fell under it. */
export function netFalls(d: Duel, x: Webs): number | null {
  const { aim } = x;
  x.aim = null;
  if (!aim || d.stopped || (aim === x.out && onFoot(aim)) || d.men[aim] < 1) return null;
  const n = drop(d, aim);
  x.held[aim] = NET.beast.hold + 1;
  leadOff(d, x, d.lead);
  return n;
}
/** Held by the limb that wears her own web: it closes on her. */
export function ownWeb(d: Duel, x: Webs, open: Limb | null): number {
  if (!open || open !== x.web) return 0;
  x.web = null;
  x.wait = NET.beast.gap + 1;
  const part = d.parts[open];
  part.layers = Math.max(0, part.layers - 1);
  const damage = Math.min(d.health, NET.beast.held);
  d.health -= damage;
  return damage;
}
/** His own net on her: she loses her turn, and the limb lies open at once. */
export function bind(d: Duel, limb: Limb | null, grades: readonly Grade[]): number {
  const { pegs, each } = NET.beast.power;
  if (grades.filter((g) => g !== 'miss').length >= pegs) {
    d.stopped = true;
    d.open = limb;
  }
  const damage = Math.min(
    d.health - 1,
    grades.reduce((n, g) => n + each[g], 0),
  );
  d.health -= damage;
  return damage;
}
const blowOnHer = (d: Duel, x: Webs, o: HerBlow): her.Struck => {
  if (stuck(x, o.squad)) {
    // Everybody is: this one cuts itself out.
    x.held[o.squad] = 0;
    return her.strike(d, o.squad, o.limb, []);
  }
  return o.limb && sticks(x, o.squad, o.limb)
    ? stickTo(d, x, o.squad, o.limb)
    : her.strike(d, o.squad, o.limb, o.grades);
};

/* ---------------------------------------------------------- the corridor */

export const netWay = way<Snares, Webs>({
  numbers: NET,
  stage: {
    fresh: newSnares,
    may: ({ d, x }, id) => !x.held[id] || allHeld(d, x),
    blow: ({ d, x }, o) => {
      // The ones who sit in their net run nowhere and fall faster.
      if (x.tied && !d.netted) d.netted = x.tied;
      x.last = o.do === 'heal' ? x.last : o.at;
      if (x.held[o.id]) return cutLoose(d, x, o);
      if (o.do === 'heal') return den.blow(d, o);
      if (stepsIn(d, x, o.id, o.at) || thrownAt(d, x, o.id, o.at)) return caught(d, x, o.id, o.at);
      if (AFAR.has(troop(d, o.id).squad) && x.nets.includes(o.at)) x.over = o.at;
      return den.blow(d, o);
    },
    between: ({ d, x }) => {
      if (x.tied) halt(d, x.tied);
      x.tied = null;
      trip(d, x);
    },
    closing: ({ d, stage, x }) => {
      if (outcome(d)) return;
      const more = netStage(stage).wave;
      if (more) wave(d, more);
      mend(d, stage, x);
    },
    own: ({ d }, at, grades) => void ownNet(d, at, grades),
  },
  beast: {
    fresh: noWebs,
    dawn: ({ d, x, rng }) => {
      if (!her.outcome(d)) spin(d, x, rng);
    },
    may: ({ d, x }, s) => !stuck(x, s) || allStuck(d, x),
    blow: ({ d, x }, o) => blowOnHer(d, x, o),
    between: ({ x }, o) => {
      x.out = o ? o.squad : 'balsam';
    },
    met: ({ d, x }, open) => {
      ownWeb(d, x, open);
      if (!her.outcome(d)) netFalls(d, x);
    },
    own: ({ d }, limb, grades) => void bind(d, limb, grades),
  },
  habits: {
    calls: ({ d }) => (d.raised.includes('mid') || d.turn > d.sunset / 2 ? 'mid' : null),
    /** One turn ahead the den sees no rope: who sits in it, whom it has caught, and what it still bars. */
    eye: ({ d, x }) =>
      (x.tied === 'mid' ? 40 : x.tied ? 12 : 0) -
      (x.nets.includes('mid') ? 14 : 0) -
      d.troops.reduce((n, t) => n + (x.held[t.id] ? (40 * t.men) / d.army : 0), 0),
    /** One of the nets is thought to lie somewhere else. */
    misread: ({ d, x }, rng) => {
      const free = standing(d).filter((p) => !x.nets.includes(p.spot));
      const to = free[Math.floor(rng() * free.length)];
      const from = x.nets[Math.floor(rng() * x.nets.length)];
      return { ...x, nets: to && from ? x.nets.map((s) => (s === from ? to.spot : s)) : x.nets };
    },
    eyeHer: ({ d, x }) => -her.SQUADS.reduce((n, s) => n + (x.held[s] ? (80 * d.men[s]) / 100 : 0), 0),
  },
});
