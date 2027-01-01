/**
 * The reaper's corridor. One rule holds from the first stage to the beast at its end: whoever falls gets up again a round
 * later, on the side that still holds the place. On a stage the places are the bandits' posts: their own dead get up there,
 * pale, and so do the player's men who fell to that post, unless somebody got them up before. Once a post is broken all
 * who lie there get up with him instead. Before the beast the place is the ground at its feet: its risen guard holds it, and
 * when none of them stands it is his. The stage is a scene of the den, the beast is the scorpion. Pure.
 */
import { REAPER, type ReaperRow } from '../../config/corridorReaper.ts';
import type { Spot } from '../../config/den.ts';
import { DUEL, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import {
  crew,
  outcome,
  post,
  SPOTS,
  standing,
  stands,
  tend as help,
  total,
  type Attack,
  type Post,
  type Raid,
  type Struck,
} from '../den/rules.ts';
import {
  might,
  outcome as beaten,
  raging,
  ranks,
  SQUADS,
  strike,
  tend as helpHer,
  total as menOf,
  type Duel,
  type Grade,
  type Squad,
  type Struck as Hurt,
} from '../scorpion/rules.ts';
import { way, type Bout, type DenBlow, type HerBlow, type Walk } from './engine.ts';

export { REAPER } from '../../config/corridorReaper.ts';

/* ------------------------------------------------------------- the stage */

type Each = Record<Spot, number>;
const none = (): Each => ({ left: 0, mid: 0, right: 0 });
export const rowOf = (n: number): ReaperRow => REAPER.stages[n] as ReaperRow;

/** Who lies where. Those of the round before get up at the end of this one; those who fall now, a round later. */
export interface Graves {
  /** Bandits, and the player's men who fell to that post. */
  lie: Each;
  held: Each;
  /** The player's who fell in this round; the bandits of this round are in `d.fallen`. */
  taken: Each;
  /** Of the men on a post, so many are risen dead: they go down with it. */
  pale: Each;
  /** The player's men when they were last counted. */
  men: number;
}
type Yard = Walk<Graves>;
const fallen = (d: Raid): Each => d.fallen as Each;
/** How many get up at this post when the round ends. */
export const rising = ({ stage, x }: Yard, at: Spot): number =>
  Math.round((x.lie[at] + x.held[at]) * rowOf(stage).rises);

function dig(d: Raid): Graves {
  Object.assign(d, { fallen: none(), room: REAPER.room });
  return { lie: none(), held: none(), taken: none(), pale: none(), men: total(d) };
}
/** Up to `n` of the player's fallen get up, where most are missing. */
function lift(d: Raid, n: number): number {
  let up = 0;
  while (up < n) {
    const [t] = [...d.troops].sort((a, b) => b.full - b.men - (a.full - a.men));
    if (!t || !help(d, t.id)) break;
    up += 1;
  }
  return up;
}
/** So many were got up by their own: they lie nowhere any more, those who would rise first. */
function release(x: Graves, n: number): void {
  for (const from of [x.held, x.taken])
    for (; n > 0; n--) {
      const at = [...SPOTS].sort((a, b) => from[b] - from[a])[0] as Spot;
      if (!from[at]) break;
      from[at] -= 1;
    }
}

export interface Laid {
  readonly spot: Spot;
  /** The dead who get up on the player's side, and his own who come back to him. */
  readonly foes: number;
  readonly mine: number;
  /** What the dead do to another post as they run at it. */
  readonly rush: Rush | null;
}
export interface Rush {
  readonly at: Spot;
  readonly damage: number;
}
/** So many dead get up on his side: they run at the middle, and then stand before his men. */
function turn(d: Raid, n: number): Rush | null {
  d.ghosts += n;
  const mid = post(d, 'mid');
  const to = stands(mid) ? mid : standing(d)[0];
  if (!to || !n) return null;
  const damage = Math.min(to.life, Math.round(n * REAPER.stage.rush));
  to.life -= damage;
  return { at: to.spot, damage };
}
/** The posts that are broken: whoever lay or had risen there gets up on the player's side. */
export function rest({ d, x }: Yard): Laid[] {
  return d.posts.flatMap((p) => {
    const at = p.spot;
    const pale = Math.min(x.pale[at], crew(p) || crew(post(d, 'mid')));
    const foes = x.lie[at] + fallen(d)[at] + pale;
    const own = x.held[at] + x.taken[at];
    if (stands(p) || foes + own === 0) return [];
    // Its men may have run to the middle already, the dead with them.
    drain(crew(p) ? p : post(d, 'mid'), pale);
    d.felled += foes;
    x.lie[at] = x.pale[at] = x.held[at] = x.taken[at] = fallen(d)[at] = 0;
    const mine = lift(d, own);
    x.men = total(d);
    return [{ spot: at, foes, mine, rush: turn(d, foes) }];
  });
}
function drain(p: Post, n: number): number {
  let left = n;
  for (const role of ['hidden', 'busy', 'men'] as const) {
    const gone = Math.min(left, p[role]);
    p[role] -= gone;
    left -= gone;
  }
  return n - left;
}
/** Of the pale there are never more than there are men: the living fall first, and run first. */
function count({ d, x }: Yard): void {
  for (const p of d.posts) x.pale[p.spot] = Math.min(x.pale[p.spot], crew(p));
}

/** The blow, and who lies there after it. */
export function strikeAt(w: Yard, o: DenBlow): Struck {
  const { d, x } = w;
  const at = o.do === 'heal' ? 'mid' : o.at;
  // Shot at while he took aim.
  const shot = Math.max(0, x.men - total(d));
  const hit = den.blow(d, o);
  x.taken[at] += shot + hit.ambushed + hit.oiled + hit.swatted + hit.burst;
  release(
    x,
    hit.raised.reduce((n, k) => n + k, 0),
  );
  x.men = total(d);
  return hit;
}
/** After his blow and their answer: whom Balsam got up, and what the fire broke. */
export function tended(w: Yard): void {
  release(w.x, Math.max(0, total(w.d) - w.x.men));
  w.x.men = total(w.d);
}
/** One of their posts has struck: whoever fell to it lies there. */
export function took({ d, x }: Yard, a: Attack): number {
  const n = Math.max(0, x.men - total(d));
  x.taken[a.spot] += n;
  x.men = total(d);
  return n;
}

export interface Rise {
  readonly from: Spot;
  readonly to: Spot;
  readonly men: number;
  /** Of them the player's own. */
  readonly mine: number;
}
/** The round is over: the dead of the one before get up where their post still stands. */
export function rise(w: Yard): Rise[] {
  const { d, x, stage } = w;
  count(w);
  const up = standing(d).flatMap((p): Rise[] => {
    const men = rising(w, p.spot);
    const mine = x.held[p.spot];
    if (!men) return [];
    return [{ from: p.spot, to: rowOf(stage).runs ? 'mid' : p.spot, men, mine }];
  });
  for (const r of up) {
    post(d, r.to).men += r.men;
    x.pale[r.to] += r.men;
    // They are theirs now: nobody can help them any more.
    d.wounded = Math.max(0, d.wounded - r.mine * DUEL.wounded);
  }
  x.lie = { ...fallen(d) };
  x.held = x.taken;
  x.taken = none();
  Object.assign(fallen(d), none());
  return up;
}

/** The player's own harvest: who lies at a post and a share of who stands there get up on his side, before his men. */
export function harvest(
  { d, x }: Yard,
  at: Spot,
  grades: readonly Grade[],
): { men: number; rush: Rush | null } {
  const { own, reaps, stops } = REAPER.stage;
  const q = grades.reduce((n, g) => n + own[g], 0) / Math.max(1, grades.length);
  const p = post(d, at);
  const lay = Math.round(x.lie[at] * q);
  const fell = drain(p, Math.round(crew(p) * reaps * q));
  x.lie[at] -= lay;
  x.pale[at] = Math.min(x.pale[at], crew(p));
  d.felled += lay + fell;
  if (q >= stops && d.raised.includes(at)) {
    d.raised = d.raised.filter((s) => s !== at);
    d.stopped = !d.raised.length;
  }
  return { men: lay + fell, rush: turn(d, lay + fell) };
}

/* ------------------------------------------------------------- the beast */

/** Who stands before her, and who lies there. */
export interface Court {
  /** Risen dead before the limb she holds up. */
  guard: number;
  /** Of them who were felled the round before, and the player's men who fell then: they get up when this round is over. */
  lie: number;
  held: number;
  /** The same of this round. */
  fresh: number;
  taken: number;
  /** The player's men when they were last counted. */
  men: number;
  /** Her own harvest, once she rages: the scythe is up for a whole round, then it falls. */
  scythe: 'kept' | 'up' | 'spent';
}
type Hunted = Bout<Court>;

function court(d: Duel): Court {
  const { squad, room, beast } = REAPER;
  if (d.free) Object.assign(d.free, { most: (room / squad) ** beast.grow });
  return { guard: beast.guard, lie: 0, held: 0, fresh: 0, taken: 0, men: menOf(d), scythe: 'kept' };
}
/** A new round. True: she lifts the scythe. */
export function wake({ d, x }: Hunted): boolean {
  if (x.scythe !== 'kept' || !raging(d) || beaten(d)) return false;
  x.scythe = 'up';
  return true;
}
/** What a blow of this quality does to her guard, and the share of it that reaches the limb she holds up. */
export function parts({ d, x }: Hunted, squad: Squad, limb: Limb | null, q: number) {
  if (!x.guard || limb !== d.raised) return { kills: 0, share: 1 };
  const { fells, cover } = REAPER.beast;
  const kills = Math.min(x.guard, Math.round(fells[squad] * might(d, squad) * q));
  return { kills, share: Math.max(0, 1 - cover * x.guard) };
}
/** His blow goes through the ones who stand before her first. */
export function carve(h: Hunted, o: HerBlow): Hurt & { readonly kills: number } {
  const { d, x } = h;
  const { quality } = DUEL.strike;
  const q = o.grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, o.grades.length);
  const { kills, share } = parts(h, o.squad, o.limb, q);
  const hit = strike(d, o.squad, o.limb, o.grades, share);
  x.guard -= kills;
  x.fresh += kills;
  x.taken += hit.swatted;
  spare(
    x,
    SQUADS.reduce((n, s) => n + hit.raised[s], 0),
  );
  x.men = menOf(d);
  return { ...hit, kills };
}
/** So many of his were got up by their own. */
function spare(x: Court, n: number): void {
  const old = Math.min(n, x.held);
  x.held -= old;
  x.taken = Math.max(0, x.taken - (n - old));
}
/** After his blow: whom Balsam got up. */
export function saved({ d, x }: Hunted): void {
  spare(x, Math.max(0, menOf(d) - x.men));
  x.men = menOf(d);
}
function liftHer(d: Duel, n: number): number {
  let up = 0;
  while (up < n) {
    const [s] = [...d.picked].sort((a, b) => d.full[b] - d.men[b] - (d.full[a] - d.men[a]));
    if (!s || !helpHer(d, s)) break;
    up += 1;
  }
  return up;
}
/** So many of the dead turn on her. */
function against(d: Duel, n: number): number {
  const damage = Math.min(Math.max(0, d.health - 1), Math.round(n * REAPER.beast.turns));
  d.health -= damage;
  return damage;
}
/** Whoever stands before her strikes along with her: so many more fall to a blow that got through. */
export function crowd({ d, x }: Hunted, men: number): number {
  const { front } = ranks(d);
  const more = Math.min(d.men[front], Math.round(men * x.guard * REAPER.beast.joins));
  d.men[front] -= more;
  d.wounded += more * DUEL.wounded;
  x.taken += men + more;
  x.men = menOf(d);
  return more;
}
export interface Won {
  /** The dead who got up with him, his own who came back, and what the dead did to her. */
  readonly dead: number;
  readonly mine: number;
  readonly damage: number;
}
/** Nobody stands before her any more: the ground is his, and whoever lies there gets up with him. */
export function ground({ d, x }: Hunted): Won | null {
  const dead = x.lie + x.fresh;
  const own = x.held + x.taken;
  if (x.guard > 0 || !dead || d.health <= 0) return null;
  x.lie = x.fresh = x.held = x.taken = 0;
  const mine = liftHer(d, own);
  x.men = menOf(d);
  return { dead, mine, damage: against(d, dead) };
}
export interface Gathered {
  /** How many of the dead got up before her, and how many of his own men among them. */
  readonly up: number;
  readonly mine: number;
  /** Her scythe came down: those of this round got up as well, and more. */
  readonly scythe: boolean;
}
/** The round is over: the fallen of the one before get up before her, and a few more she wakes. */
export function gather({ d, x }: Hunted): Gathered {
  const { most, wakes, harvest } = REAPER.beast;
  const scythe = x.scythe === 'up';
  if (scythe) x.scythe = 'spent';
  const mine = x.held + (scythe ? x.taken : 0);
  const lay = x.lie + mine + (scythe ? x.fresh : 0);
  const up = Math.min(lay + wakes + (scythe ? harvest : 0), Math.max(0, most - x.guard));
  x.guard += up;
  // They are hers now: nobody can help them any more.
  d.wounded = Math.max(0, d.wounded - mine * DUEL.wounded);
  x.lie = scythe ? 0 : x.fresh;
  x.held = scythe ? 0 : x.taken;
  x.fresh = x.taken = 0;
  x.men = menOf(d);
  return { up, mine, scythe };
}
/** The player's own harvest: her guard and all who lie there get up with him. */
export function sweep({ d, x }: Hunted, grades: readonly Grade[]) {
  const { quality, stops, each } = REAPER.beast.power;
  const q = grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const stood = Math.round(x.guard * q);
  const lay = Math.round(x.lie * q);
  x.guard -= stood;
  x.lie -= lay;
  const damage = against(d, stood + lay + q * each);
  if (grades.filter((g) => g === 'perfect').length >= stops) d.stopped = true;
  return { dead: stood + lay, damage };
}

/* ---------------------------------------------------------- the corridor */

export const reaperWay = way<Graves, Court>({
  numbers: REAPER,
  stage: {
    fresh: dig,
    blow: (w, o) => {
      const hit = strikeAt(w, o);
      rest(w);
      return hit;
    },
    between: (w) => {
      tended(w);
      rest(w);
    },
    met: (w, a) => void took(w, a),
    closing: (w) => {
      if (!outcome(w.d)) rise(w);
    },
    own: (w, at, grades) => void harvest(w, at, grades),
  },
  beast: {
    fresh: court,
    dawn: (h) => void wake(h),
    blow: carve,
    between: (h) => {
      saved(h);
      ground(h);
    },
    lost: (h, men) => void crowd(h, men),
    met: (h) => {
      if (!beaten(h.d)) gather(h);
    },
    own: (h, _, grades) => void sweep(h, grades),
  },
  habits: {
    /** On the post with the most dead, if it is about to strike. */
    calls: (w) => {
      const [p] = standing(w.d)
        .filter((o) => w.d.raised.includes(o.spot))
        .sort((a, b) => worthOf(w, b) - worthOf(w, a));
      return p && worthOf(w, p) >= 14 ? p.spot : null;
    },
    eye: (w) => foresees(w),
    /** Her guard, and those who may yet join it. */
    eyeHer: ({ x }) => -3 * x.guard + (4 * (x.lie + x.fresh)) / (1 + x.guard / 6) - x.held - x.taken,
  },
});
const worthOf = ({ x }: Yard, p: Post): number => x.lie[p.spot] + crew(p) * REAPER.stage.reaps;
/** What is still to come of those who lie there: nothing the den's own eye can see. */
function foresees(w: Yard): number {
  const { d, x, stage } = w;
  if (outcome(d)) return 0;
  const { runs } = rowOf(stage);
  const mid = post(d, 'mid');
  let more = 0;
  let v = 0;
  for (const p of standing(d)) {
    const up = rising(w, p.spot);
    if (p === mid || runs) more += up;
    else v -= (1.5 * up) / d.crew;
    const dead = x.lie[p.spot] + x.pale[p.spot] + fallen(d)[p.spot];
    const near = 1.15 - p.life / p.full;
    if (d.cull !== undefined) v += 4 * dead * near - (40 * p.life) / p.full;
    else if (p !== mid) v += near * (20 + (40 * REAPER.stage.rush * dead) / 55);
    v -= (60 / d.army) * 1.5 * x.held[p.spot];
  }
  const turns = (men: number) => mid.life / (55 * Math.max(0.3, 1.3 - (0.05 * men) / d.crew));
  return v - 25 * (turns(mid.men + more) - turns(mid.men));
}
