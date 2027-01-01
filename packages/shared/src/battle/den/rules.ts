/**
 * A bandits' den stormed in turns, in three places: the road, the way in, the yard. Each place has three posts
 * with men on them. The player picks a post and a squad and lands its blow by hand; the bandits answer what he did by
 * running to where they are afraid, which leaves another post thin. Once that trick has worked on them they may only
 * pretend to run. The army is one to eight squads, as in any attack. A crowded post strikes along with the one that aims.
 * A small den is only the yard, a middling one has a way in before it. Pure: the same setup, seed and orders always end
 * the same way (`orders.ts`).
 */
import {
  DEN,
  DEN_PLANS,
  HAND,
  type DenPlan,
  type Grade,
  type Kind,
  type Onset,
  type Part,
  type Place,
  type Shape,
  type Spot,
  type Squad,
} from '../../config/den.ts';
import { DEN_POWER, type PowerId } from '../../config/powers.ts';
import { DEN_SKILL, type SkillId } from '../../config/skills.ts';

export const PLACES: readonly Place[] = ['road', 'entry', 'yard'];
export const SPOTS: readonly Spot[] = ['left', 'mid', 'right'];
/** All seven, the ones who would rather stand in front first. */
export const SQUADS: readonly Squad[] = ['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar'];
/** They strike from close by, and so they stand in front afterwards. */
export const CLOSE: ReadonlySet<Squad> = new Set(['sanad', 'sakhr', 'haddam', 'barq']);
/** These reach a post without going near it. */
export const AFAR: ReadonlySet<Squad> = new Set(['sakhr', 'shoela', 'watar']);

export type Rng = () => number;
export function seeded(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** `late` is the tap's time minus the blow's: negative is early. No tap: null. */
export function judge(late: number | null, braced = false): Grade {
  const g = HAND.guard;
  if (late === null || late > g.after) return 'miss';
  if (late >= -g.perfectBefore - (braced ? g.braced : 0)) return 'perfect';
  return late >= -g.okBefore ? 'ok' : 'miss';
}
/** How long the shields stay down after a tap; `wasted` counts taps in a row that met no blow, this one too. */
export const lockAfter = (wasted: number): number =>
  Math.min(HAND.guard.lockMost, HAND.guard.lock + HAND.guard.lockMore * Math.max(0, wasted - 1));

export interface Post {
  readonly spot: Spot;
  readonly kind: Kind;
  /** Without their stones they come running. */
  onset: Onset;
  /** Its oil or its stones are gone. */
  spent: boolean;
  readonly full: number;
  life: number;
  /** Bandits who stand there for all to see. */
  men: number;
  /** Bandits who only pretended to leave. */
  hidden: number;
  /** Bandits with jars of water in their hands: they guard nothing. */
  busy: number;
  burn: { turns: number; hit: number };
}
/** One squad of the army. */
export interface Troop {
  readonly id: number;
  readonly squad: Squad;
  /** What it set out with. */
  readonly full: number;
  /** How hard it strikes and how much it stands, by its level; 1 for the first. */
  readonly might: number;
  readonly ally?: true;
  /** What its character has learned. */
  readonly skills?: readonly SkillId[];
  men: number;
}
export interface Recruit {
  readonly squad: Squad;
  readonly men: number;
  readonly level?: number;
  readonly skills?: readonly SkillId[] | undefined;
  /** Another kingdom's soldiers: its dead, not his. */
  readonly ally?: true;
}
export type Muster = readonly Recruit[];
export interface Raid {
  readonly seed: number;
  readonly shape: Shape;
  /** Bandits in the whole den, and the places they hold. */
  readonly size: number;
  readonly places: readonly Place[];
  /** How many stand on a post against the numbers in `DEN_PLANS`, and what their blows cost against those in `DEN`. */
  readonly crew: number;
  readonly harm: number;
  /** What a post takes, against `DEN.life`. */
  readonly tough: number;
  readonly sunset: number;
  /**
   * Only in a stage (the camps, the paths of the powers), never in a den: the size of a squad tells more, every blow fells more of them, rain
   * leaves this much of a fire; and with `cull` the army wins as soon as so many bandits have fallen.
   */
  readonly grow?: number;
  readonly deadly?: number;
  readonly rain?: number;
  readonly cull?: number;
  /** Stages as well: both sides have to fall, not the middle; what reaches the middle while a side stands; who comes each round. */
  readonly both?: true;
  readonly shielded?: number;
  readonly wave?: number;
  /** Only in the reaper's corridor: who fell at which post since it was last asked. They do not count as `felled` yet. */
  readonly fallen?: Record<Spot, number>;
  /** Only in a corridor: a squad with more men than this strikes no harder for it. */
  readonly room?: number;
  /** What the army set out with. */
  readonly army: number;
  readonly troops: readonly Troop[];
  /** The blows are theirs to strike now, not his. */
  theirs: boolean;
  /** He called the army back. */
  left: boolean;
  /** Volleys on whoever takes aim, in this turn. */
  pelts: number;
  wounded: number;
  turn: number;
  stage: number;
  posts: Post[];
  /** Who gets ready to strike next, one after the other. */
  raised: Spot[];
  /** Who struck first the last time. */
  struck: Spot | null;
  /** They struck, were met by the right squad and stand with empty hands. */
  open: Spot | null;
  /** The squad in front. */
  lead: number;
  braced: boolean;
  /** All their blows are broken off. */
  stopped: boolean;
  last: Squad | null;
  /** They have made ready for this squad: it struck twice in a row. */
  ready: Squad | null;
  /** The post that gave its men away, for all the player can see. */
  thin: Spot | null;
  /** How often that was used against them. */
  tricked: number;
  /** Rounds until the chief rides away; null: he has no horses. */
  flee: number | null;
  felled: number;
  /** The kingdom's power he took along, and whether it was called. */
  readonly power: PowerId | null;
  powerUsed: boolean;
  /** Under the dome their next blows hurt nobody. */
  domed: boolean;
  /** The dead who stand in front of his men; nobody counts them. */
  ghosts: number;
  /** Sanad has pushed a post back in this place. */
  shoved?: true;
  /** Each time something a character has learned did its work. */
  readonly knacks: SkillId[];
  /** The post his net lies on: its men run nowhere this round. */
  netted: Spot | null;
}

const MOMENTS = ['raise', 'answer', 'attack', 'burst', 'pelt'] as const;
/** Luck, drawn apart for each moment of the raid: what is rolled in one never moves what comes in another. */
export function luck(d: Raid, moment: (typeof MOMENTS)[number], n = 0): Rng {
  let h = 2166136261;
  for (const x of [d.seed, d.turn, d.stage, MOMENTS.indexOf(moment), n]) {
    h = Math.imul(h ^ x, 16777619);
    h ^= h >>> 13;
  }
  return seeded(h);
}

/** How a den of so many is laid out. */
export const sizeOf = (size: number) => DEN.sizes.find((s) => size <= s.upTo) as (typeof DEN.sizes)[number];
export type Riches = keyof typeof DEN.held.rich;
/** The bandits on a free land, for a kingdom that has taken `lands` before. */
export function banditsFor(lands: number, riches: Riches = 'normal'): number {
  const { first, free, whole, rich } = DEN.held;
  const k = Math.max(0, Math.min(1, (lands - free + 1) / (whole - free + 1)));
  return Math.min(DEN.army, Math.round((first + (DEN.army - first) * k) * rich[riches]));
}

/** One of the eight dens. Two in a row never share the road, nor the way in. */
export function denOf(n: number): Shape {
  const i = ((Math.floor(n) % 8) + 8) % 8;
  return {
    road: i % 2 ? 'pass' : 'towers',
    entry: (i + (i >> 1)) % 2 ? 'fence' : 'gate',
    yard: (i >> 2) % 2 ? 'horses' : 'ring',
  };
}

export const placeOf = (d: Raid): Place => d.places[d.stage] ?? 'yard';
export const post = (d: Raid, spot: Spot): Post => d.posts[SPOTS.indexOf(spot)] as Post;
export const stands = (p: Post): boolean => p.life > 0;
export const crew = (p: Post): number => p.men + p.hidden + p.busy;
export const standing = (d: Raid): Post[] => d.posts.filter(stands);
export const total = (d: Raid): number => d.troops.reduce((n, t) => n + t.men, 0);
export const troop = (d: Raid, id: number): Troop => d.troops[id] as Troop;
/** Whoever would rather stand in front takes the place of a squad that is gone. */
export const frontOf = (d: Raid): Troop => {
  const lead = troop(d, d.lead);
  if (lead.men > 0) return lead;
  const alive = d.troops.filter((t) => t.men > 0);
  return [...alive].sort((a, b) => SQUADS.indexOf(a.squad) - SQUADS.indexOf(b.squad))[0] ?? lead;
};
export const canAct = (d: Raid, t: Troop): boolean => t.men > 0 && (t.squad !== 'balsam' || d.wounded >= 1);

export function planOf(shape: Shape, place: Place): DenPlan {
  return DEN_PLANS[shape[place]] as DenPlan;
}
/** A number of bandits, as it is in a den of this size. */
const few = (d: Raid, n: number): number => Math.max(1, Math.round(n * d.crew));
/** Men a full den would cost, as this one does. */
const toll = (d: Raid, n: number): number => Math.max(1, Math.round(n * d.harm));
/** Men of a full army who are up again, as in this one. */
const part = (d: Raid, n: number): number => Math.round((n * d.army) / DEN.army);

function build(shape: Shape, place: Place, share: number, tough: number): Post[] {
  return planOf(shape, place).map(([kind, onset, planned], i) => {
    const men = Math.round(planned * share);
    const full = Math.round(tough * (kind === 'chief' ? DEN.life.chief : DEN.life[place]));
    const spot = SPOTS[i] as Spot;
    return {
      spot,
      kind,
      onset,
      spent: false,
      full,
      life: full,
      men,
      hidden: 0,
      busy: 0,
      burn: { turns: 0, hit: 0 },
    };
  });
}

/** The army shared out as evenly as it goes, the first squads one more. */
export function share(squads: readonly Squad[], army: number = DEN.army): Muster {
  const each = Math.floor(army / squads.length);
  const over = army - each * squads.length;
  return squads.map((squad, i) => ({ squad, men: each + (i < over ? 1 : 0) }));
}
const count = (muster: Muster): number => muster.reduce((n, t) => n + t.men, 0);
/** How many squads so many men make. */
export const squadsOf = (army: number): number =>
  Math.max(1, Math.min(DEN.squads.most, Math.floor(army / DEN.squads.least)));
/** The same squads in an army of another size; a small one has no room for all of them. */
export function redraw(muster: Muster, army: number): Muster {
  const kept = muster.slice(0, squadsOf(army));
  const [first] = kept;
  return first ? resize(kept, 0, Math.round((first.men * army) / count(kept)), army) : [];
}
/** Squad `at` gets `men`, the others share out the rest as they stood; nobody goes below the least. */
export function resize(muster: Muster, at: number, men: number, army = count(muster)): Muster {
  const { least } = DEN.squads;
  const others = muster.filter((_, i) => i !== at);
  if (!others.length) return muster.map((t) => ({ ...t, men: army }));
  const mine = Math.max(least, Math.min(army - least * others.length, men));
  const left = army - mine - least * others.length;
  const spare = others.reduce((n, t) => n + Math.max(0, t.men - least), 0);
  const parts = others.map((t) =>
    spare ? (left * Math.max(0, t.men - least)) / spare : left / others.length,
  );
  const whole = parts.map(Math.floor);
  const order = parts.map((p, i) => [p - (whole[i] as number), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = left - whole.reduce((n, p) => n + p, 0), i = 0; k > 0; k--, i++) {
    const [, to] = order[i % order.length] as readonly [number, number];
    whole[to] = (whole[to] as number) + 1;
  }
  let i = 0;
  return muster.map((t, k) => ({ ...t, men: k === at ? mine : least + (whole[i++] as number) }));
}
export const enlist = (muster: Muster, squad: Squad): Muster =>
  muster.length >= squadsOf(count(muster))
    ? muster
    : resize([...muster, { squad, men: 0 }], muster.length, Math.floor(count(muster) / (muster.length + 1)));
export function dismiss(muster: Muster, at: number): Muster {
  const rest = muster.filter((_, i) => i !== at);
  const [first] = rest;
  const gone = muster[at]?.men ?? 0;
  const army = count(muster);
  return first ? resize(rest, 0, first.men + Math.round((gone * first.men) / (army - gone)), army) : [];
}

export function newRaid(
  muster: Muster,
  shape: Shape,
  seed: number,
  size: number = DEN.army,
  power: PowerId | null = null,
): Raid {
  const row = sizeOf(size);
  const crew =
    size / row.places.reduce((n, p) => n + planOf(shape, p).reduce((m, [, , men]) => m + men, 0), 0);
  const troops = muster.map(({ squad, men, level = 1, ally, skills }, id): Troop => ({
    id,
    squad,
    full: men,
    might: 1 + DEN.level * (level - 1),
    ...(ally ? { ally } : {}),
    ...(skills?.length ? { skills } : {}),
    men,
  }));
  const [first] = [...troops].sort((a, b) => SQUADS.indexOf(a.squad) - SQUADS.indexOf(b.squad));
  const d: Raid = {
    seed,
    shape,
    size,
    places: row.places,
    crew,
    harm: (row.harm * size) / row.of,
    tough: row.life,
    sunset: row.sunset,
    army: count(muster),
    troops,
    theirs: false,
    left: false,
    pelts: 0,
    wounded: 0,
    knacks: [],
    turn: 0,
    stage: 0,
    posts: build(shape, row.places[0] ?? 'yard', crew, row.life),
    raised: [],
    struck: null,
    open: null,
    lead: first?.id ?? 0,
    braced: false,
    stopped: false,
    last: null,
    ready: null,
    thin: null,
    tricked: 0,
    flee: null,
    felled: 0,
    power,
    powerUsed: false,
    domed: false,
    ghosts: 0,
    netted: null,
  };
  saddle(d);
  raise(d);
  return d;
}

/** One place that is no den: three posts of its own, and what has to be done there. */
export interface Stage {
  readonly harm: number;
  readonly sunset: number;
  /** From left to right: what stands there, how it strikes, its men and what it takes. */
  readonly posts: readonly (readonly [Kind, Onset, number, number])[];
  /** Bandits on a post against one of the den: what counts as few, and as a crowd. */
  readonly crew: number;
  readonly grow?: number;
  readonly deadly?: number;
  readonly rain?: number;
  readonly cull?: number;
  readonly both?: true;
  readonly shielded?: number;
  readonly wave?: number;
  /** Rounds until the carts are gone; only while a pen stands. */
  readonly flee?: number;
}
export function newStage(muster: Muster, { posts, flee, ...rest }: Stage, seed: number): Raid {
  const d: Raid = {
    ...newRaid(muster, denOf(0), seed),
    ...rest,
    size: posts.reduce((n, [, , men]) => n + men, 0),
    places: ['yard'],
    flee: flee ?? null,
    struck: null,
    posts: posts.map(([kind, onset, men, full], i): Post => ({
      spot: SPOTS[i] as Spot,
      kind,
      onset,
      spent: false,
      full,
      life: full,
      men,
      hidden: 0,
      busy: 0,
      burn: { turns: 0, hit: 0 },
    })),
  };
  raise(d);
  return d;
}

/** Where there are horses, the chief has them made ready. */
function saddle(d: Raid): void {
  d.flee = d.posts.some((p) => p.kind === 'pen') ? DEN.flee : null;
}

export type End = 'won' | 'lost' | 'night' | 'fled' | 'left';
export function outcome(d: Raid): End | null {
  if (d.cull !== undefined) {
    if (d.felled >= d.cull || !d.posts.some(stands)) return 'won';
  } else if (d.both) {
    if (!stands(post(d, 'left')) && !stands(post(d, 'right'))) return 'won';
  } else if (placeOf(d) === 'yard' && !stands(post(d, 'mid'))) return 'won';
  if (total(d) < d.army * DEN.breaks) return 'lost';
  if (d.flee !== null && d.flee <= 0) return 'fled';
  if (d.left) return 'left';
  return d.turn >= d.sunset ? 'night' : null;
}
/** The way on is open: any post on the road or at the way in will do. */
export const through = (d: Raid): boolean => placeOf(d) !== 'yard' && d.posts.some((p) => !stands(p));

/**
 * Who strikes next: not the ones who just did, while others can. The chief strikes even alone. Past the road a crowded
 * post strikes after them.
 */
export function raise(d: Raid, rng: Rng = luck(d, 'raise')): void {
  const can = standing(d).filter((p) => p.men >= few(d, DEN.least) || p.kind === 'chief');
  const pool = can.length > 1 ? can.filter((p) => p.spot !== d.struck) : can;
  const first = pool[Math.floor(rng() * pool.length)];
  const [second] =
    placeOf(d) !== 'road'
      ? can.filter((p) => p !== first && p.men >= few(d, DEN.crowd)).sort((a, b) => b.men - a.men)
      : [];
  d.raised = [first, second].flatMap((p) => (p ? [p.spot] : []));
  d.struck = first?.spot ?? null;
}

/** Share of a blow that gets past the men on a post. */
export function cover(d: Raid, p: Post, open = false): number {
  const { bare, man, least } = DEN.cover;
  return open ? bare : Math.max(least, bare - (man * (p.men + p.hidden)) / d.crew);
}
export const oily = (d: Raid, p: Post): boolean =>
  p.kind === 'gate' && !p.spent && p.men >= few(d, DEN.oil.from);

/** The shields at its sides, over whoever stands in the middle. */
const shield = (d: Raid, p: Post): number =>
  d.shielded !== undefined && p.spot === 'mid' && d.posts.some((o) => o !== p && stands(o)) ? d.shielded : 1;

/** How hard so many men strike; 1 for a third of the army. */
export const might = (men: number, grow: number = DEN.grow): number => (men / DEN.squad) ** grow;
/** Oil over a gate, stones on a ledge: whoever hits them brings them down on those below. */
export const loaded = (p: Post): boolean => (p.kind === 'gate' || p.kind === 'ledge') && !p.spent;

/** What a blow of this quality would do. */
export function worth(d: Raid, id: number, spot: Spot, q: number, part: Part | null = null) {
  const { squad, men, might: skill } = troop(d, id);
  const p = post(d, spot);
  const wet = squad === 'shoela' ? (d.rain ?? 1) : 1;
  const share =
    might(Math.min(men, d.room ?? men), d.grow) * wet * skill * q * (d.ready === squad ? DEN.ready : 1);
  const at = part ? DEN.parts[part] : { life: 1, men: 1 };
  const more = part === 'load' && loaded(p) ? few(d, DEN.parts.load.more) : 0;
  const high = (p.kind === 'tower' || p.kind === 'ledge') && !AFAR.has(squad) ? DEN.above : 1;
  // Shot at from afar, those who hide close together fall twice as fast; so do those who are caught in a net.
  const packed = (p.hidden && AFAR.has(squad)) || d.netted === spot ? 2 : 1;
  return {
    damage: Math.round(
      DEN.power[squad] *
        DEN.suits[p.kind][squad] *
        share *
        at.life *
        cover(d, p, d.open === spot) *
        shield(d, p),
    ),
    kills: Math.min(
      crew(p),
      Math.round(DEN.kills[squad] * (d.deadly ?? 1) * share * at.men * high * packed) + more,
    ),
  };
}

export interface Struck {
  readonly damage: number;
  readonly kills: number;
  /** Lost to men who were hiding, to the oil over the gate, and in a slow charge. */
  readonly ambushed: number;
  readonly oiled: number;
  readonly swatted: number;
  /** They were found out from afar. */
  readonly exposed: boolean;
  readonly lit: boolean;
  readonly broken: boolean;
  /** It came to nothing much because they were waiting for this squad. */
  readonly awaited: boolean;
  readonly scared: boolean;
  /** The oil or the stones came down. */
  readonly spilt: boolean;
  /** The pot went off in their hands: so many fell. */
  readonly burst: number;
  /** Sanad's push: this post does not strike. */
  readonly shoved?: true;
  /** Who got up, squad by squad. */
  readonly raised: readonly number[];
}

function lose(d: Raid, t: Troop, n: number): number {
  const gone = Math.min(n, t.men);
  t.men -= gone;
  d.wounded += gone * HAND.wounded;
  return gone;
}
/** Up to `n` of the fallen get up, where most are missing. */
function lift(d: Raid, n: number): number[] {
  const up = d.troops.map(() => 0);
  for (let i = Math.min(Math.floor(d.wounded), n); i > 0; i--) {
    const [t] = [...d.troops].sort((a, b) => b.full - b.men - (a.full - a.men));
    if (!t || t.men >= t.full) break;
    t.men += 1;
    up[t.id] = (up[t.id] ?? 0) + 1;
    d.wounded -= 1;
  }
  return up;
}
/** The ones in the open fall first. */
function fell(d: Raid, p: Post, n: number): void {
  for (let i = 0; i < n; i++) {
    if (p.hidden > 0) p.hidden -= 1;
    else if (p.men > 0) p.men -= 1;
    else if (p.busy > 0) p.busy -= 1;
    else return;
    if (d.fallen) d.fallen[p.spot] += 1;
    else d.felled += 1;
  }
}

/** Whoever stood ready there strikes no more this turn. */
function stop(d: Raid, spot: Spot): void {
  if (!d.raised.includes(spot)) return;
  d.raised = d.raised.filter((s) => s !== spot);
  d.stopped = !d.raised.length;
}

/** A throw: how good it became while it was held, and what it hits; null: the sand. */
export interface Aim {
  readonly q: number;
  readonly part: Part | null;
  readonly burst?: boolean;
}
/** What came of a throw that was held for so long at that part of the post. */
export function thrown(d: Raid, squad: Squad, part: Part | null, ms: number): { aim: Aim; grade: Grade } {
  const fire = squad === 'shoela';
  if (fire && ms >= burstAt(d)) return { aim: { q: 0, part: null, burst: true }, grade: 'miss' };
  const sure = ms >= (fire ? DEN.fuse.safe : DEN.steady.ripe * 0.7);
  return {
    aim: { q: fire ? heated(ms) : steadied(ms), part },
    grade: !part ? 'miss' : sure ? 'perfect' : 'ok',
  };
}
/** How sure the spears are after so long, and how hot the pot. */
export const steadied = (ms: number): number => {
  const { from, to, ripe } = DEN.steady;
  const k = Math.min(1, ms / ripe);
  return from + (to - from) * (1 - (1 - k) ** 2);
};
export const heated = (ms: number): number => DEN.fuse.from + (DEN.fuse.gain * ms) / 1000;
/** When this pot goes off: seldom early, ever more likely later. */
export const burstAt = (d: Raid, rng: Rng = luck(d, 'burst')): number =>
  DEN.fuse.safe + (DEN.fuse.last - DEN.fuse.safe) * Math.sqrt(rng());
/** A volley on a squad that stands and takes aim. Changes `d`. */
export function pelt(d: Raid, id: number, rng: Rng = luck(d, 'pelt', d.pelts)): number {
  d.pelts += 1;
  const men = d.posts.reduce((n, p) => n + (stands(p) ? p.men : 0), 0) / d.crew / DEN.steady.per;
  return lose(d, troop(d, id), Math.floor(men * d.harm + rng()));
}

/** Whether the power can be called now, and there. The reaper comes by himself. */
export const mayCall = (d: Raid, at: Spot | null): boolean =>
  !!d.power &&
  !d.powerUsed &&
  !d.theirs &&
  !outcome(d) &&
  d.power !== 'reaper' &&
  (d.power === 'dome' ? at === null : at !== null && stands(post(d, at)));
/** Calls it, before his blow. Changes `d`; what it did to the post, for the scene. */
export function callPower(d: Raid, at: Spot | null): { damage: number; kills: number } {
  const none = { damage: 0, kills: 0 };
  d.powerUsed = true;
  if (d.power === 'dome' || at === null) {
    d.domed = true;
    return none;
  }
  const p = post(d, at);
  if (d.power === 'net') {
    stop(d, at);
    d.open = d.netted = at;
    return none;
  }
  const damage = Math.min(p.life, Math.round(p.full * DEN_POWER.storm.life));
  const kills = Math.ceil(crew(p) * DEN_POWER.storm.men);
  p.life -= damage;
  fell(d, p, kills);
  if (!stands(p)) {
    leave(d, p);
    stop(d, at);
  }
  return { damage, kills };
}
/** The reaper: once a post is down, its dead get up and stand in front. How many did. */
export function reap(d: Raid): number {
  if (d.power !== 'reaper' || d.powerUsed || d.posts.every(stands)) return 0;
  d.powerUsed = true;
  d.ghosts = few(d, DEN_POWER.reaper.men);
  return d.ghosts;
}

/** The player's blow with one squad on one post. Changes `d`. */
export function strike(d: Raid, id: number, spot: Spot, grades: readonly Grade[], aim?: Aim): Struck {
  const mine = troop(d, id);
  const { squad } = mine;
  const { quality, rally } = HAND;
  d.turn += 1;
  d.pelts = 0;
  d.braced = squad === 'sanad';
  if (CLOSE.has(squad)) d.lead = id;
  const awaited = d.ready === squad;
  const nothing: Struck = {
    damage: 0,
    kills: 0,
    ambushed: 0,
    oiled: 0,
    swatted: 0,
    exposed: false,
    lit: false,
    broken: false,
    awaited: false,
    scared: false,
    spilt: false,
    burst: 0,
    raised: d.troops.map(() => 0),
  };
  if (squad === 'balsam') {
    d.last = squad;
    d.ready = null;
    return nothing;
  }
  if (aim?.burst) {
    d.open = null;
    d.ready = d.last === squad ? squad : null;
    d.last = squad;
    return { ...nothing, burst: lose(d, mine, Math.max(1, part(d, DEN.fuse.lost))) };
  }
  const p = post(d, spot);
  const q = aim
    ? aim.q * (aim.part ? 1 : DEN.sand)
    : grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const at = aim?.part ?? null;
  const spilt = at === 'load' && loaded(p);
  const w = worth(d, id, spot, q, at);
  const damage = Math.min(p.life, w.damage);
  const crewed = p.men;
  const near = !AFAR.has(squad);
  const ambushed = near && p.hidden ? lose(d, mine, toll(d, DEN.ambush)) : 0;
  const oiled = near && oily(d, p) ? lose(d, mine, toll(d, DEN.oil.lost)) : 0;
  const exposed = !near && p.hidden > 0;
  p.life -= damage;
  fell(d, p, w.kills);
  if (spilt) {
    p.spent = true;
    if (p.onset === 'rocks') p.onset = 'charge';
  }
  const swatted = squad === 'barq' && grades[0] === 'miss' ? lose(d, mine, toll(d, DEN.swatted)) : 0;
  const grade = grades[0];
  let lit = false;
  if (
    squad === 'shoela' &&
    grade &&
    grade !== 'miss' &&
    (!aim || at) &&
    DEN.burns.includes(p.kind) &&
    stands(p)
  ) {
    const { turns, hit } = DEN.burn[grade];
    p.burn = {
      turns,
      hit: Math.round(hit * might(Math.min(mine.men, d.room ?? mine.men), d.grow) * (d.rain ?? 1)),
    };
    lit = true;
  }
  const raised =
    squad === 'sanad'
      ? lift(
          d,
          part(
            d,
            DEN.rally *
              might((mine.men * DEN.army) / d.army, d.grow) *
              grades.reduce((n, g) => n + rally[g], 0),
          ),
        )
      : nothing.raised;
  const shoved = mayShove(d, mine, spot) && !grades.includes('miss') && stands(p);
  if (shoved) {
    d.shoved = true;
    d.knacks.push('shove');
  }
  if (shoved || spilt || !stands(p) || (w.kills > 0 && p.men <= crewed / 2 && p.kind !== 'chief'))
    stop(d, spot);
  d.open = null;
  d.ready = d.last === squad ? squad : null;
  d.last = squad;
  const scared = lit || damage >= p.full * DEN.scare.life || w.kills >= few(d, DEN.scare.men);
  return {
    damage,
    kills: w.kills,
    ambushed,
    oiled,
    swatted,
    exposed,
    lit,
    broken: !stands(p),
    awaited,
    scared,
    spilt,
    burst: 0,
    ...(shoved ? { shoved: true as const } : {}),
    raised,
  };
}

/** A post that falls in the yard: its men run to their chief. */
export function leave(d: Raid, p: Post): void {
  const mid = post(d, 'mid');
  if (placeOf(d) !== 'yard' || p === mid || !stands(mid)) return;
  mid.men += crew(p);
  p.men = p.hidden = p.busy = 0;
}

/** What they do about it. `brace` and `water` leave `from` thin; `bluff` only looks as if it did. */
export interface Answer {
  readonly kind: 'brace' | 'water' | 'bluff' | 'letBurn';
  readonly from: Spot | null;
  readonly to: Spot;
  readonly men: number;
}
export function answer(d: Raid, spot: Spot, hit: Struck, rng: Rng = luck(d, 'answer')): Answer | null {
  const wasThin = d.thin;
  const bluffed = d.posts.some((p) => p.hidden > 0) || hit.ambushed > 0 || hit.exposed;
  // Whoever hid or carried water stands where he is again.
  for (const p of d.posts) {
    p.men += p.hidden + p.busy;
    p.hidden = p.busy = 0;
  }
  const to = post(d, spot);
  if (!stands(to)) {
    leave(d, to);
    d.thin = null;
    return null;
  }
  if (wasThin === spot && !bluffed && hit.scared) d.tricked += 1;
  d.thin = null;
  if (!hit.scared) return null;
  const { each, first, most } = DEN.bluff;
  const wise = d.tricked > 0 && rng() < Math.min(most, first + each * d.tricked);
  const others = standing(d).filter((p) => p !== to && p.spot !== d.netted && p.men >= few(d, DEN.spare));
  // Rather not from where they are about to strike.
  const free = (p: Post) => p.men - (d.raised.includes(p.spot) ? few(d, DEN.spare) : 0);
  const [from] = others.sort((a, b) => free(b) - free(a));
  const fire = to.burn.turns > 0;
  if (fire && wise) return { kind: 'letBurn', from: null, to: spot, men: 0 };
  if (!from) return null;
  const men = Math.min(few(d, fire ? DEN.water : DEN.run), from.men - 1);
  from.men -= men;
  d.thin = from.spot;
  if (fire) {
    to.busy = men;
    to.burn = { turns: 0, hit: 0 };
    return { kind: 'water', from: from.spot, to: spot, men };
  }
  // Round the chief there is nothing to hide behind.
  if (wise && from.kind !== 'chief') {
    from.hidden = men;
    return { kind: 'bluff', from: from.spot, to: spot, men };
  }
  to.men += men;
  return { kind: 'brace', from: from.spot, to: spot, men };
}

/** The fire takes its share, and a few men with it. */
export function burnTick(d: Raid): { spot: Spot; hit: number }[] {
  return standing(d).flatMap((p) => {
    if (p.burn.turns <= 0) return [];
    p.burn.turns -= 1;
    const hit = Math.min(p.life, p.burn.hit);
    p.life -= hit;
    fell(d, p, DEN.burn.men);
    if (!stands(p)) {
      leave(d, p);
      stop(d, p.spot);
    }
    return [{ spot: p.spot, hit }];
  });
}

/** On to the next place. Some of those who got away stand there too. */
export function advance(d: Raid): number[] {
  const away = d.posts.reduce((n, p) => n + crew(p), 0);
  d.stage += 1;
  delete d.shoved;
  const place = placeOf(d);
  d.posts = build(d.shape, place, d.crew, d.tough);
  post(d, 'mid').men += Math.round(away * DEN.joins);
  d.struck = d.open = d.thin = d.netted = null;
  d.stopped = false;
  saddle(d);
  raise(d);
  return lift(d, part(d, DEN.rest));
}

export interface Blow {
  /** When it lands, from the start of their turn. */
  readonly at: number;
  readonly tell: number;
  readonly feint?: number;
}
export interface Attack {
  readonly spot: Spot;
  readonly onset: Onset;
  /** How much of its force is behind it. */
  readonly part: number;
  readonly blows: readonly Blow[];
}
/** How the raised posts strike, one after the other. Empty: nobody has his hands free. */
export const nextAttacks = (d: Raid, rng: Rng = luck(d, 'attack')): Attack[] =>
  d.raised.flatMap((spot) => attackFrom(post(d, spot), spot === d.struck ? 1 : DEN.second, d, rng) ?? []);
function attackFrom(p: Post, part: number, d: Raid, rng: Rng): Attack | null {
  if (!stands(p) || (p.men < 1 && p.kind !== 'chief')) return null;
  const between = (a: number, b: number) => a + (b - a) * rng();
  const tell = DEN.tell[p.onset];
  const blows: Blow[] = [];
  if (p.onset === 'arrows') {
    let t = between(900, 1500);
    for (let i = 0; i < 2; i++) {
      t += tell;
      blows.push({ at: t, tell });
      t += between(380, 800);
    }
  } else {
    const hold = between(1000, 2000);
    const tricks = p.onset === 'rocks' && d.turn > 3 && rng() < 0.45;
    const at = hold + (tricks ? between(520, 900) : 0) + tell;
    blows.push({ at, tell, ...(tricks ? { feint: hold } : {}) });
  }
  return { spot: p.spot, onset: p.onset, part, blows };
}

export const fits = (s: Squad, onset: Onset): boolean => DEN.fits[onset] === s;
export function weight(s: Squad, onset: Onset): number {
  const { fit, sanad, close, far } = HAND.front;
  return fits(s, onset) ? fit : s === 'sanad' ? sanad : CLOSE.has(s) ? close : far;
}
/** What his character learned counts only while he stands. */
export const knows = (t: Troop, id: SkillId): boolean => t.men > 0 && !!t.skills?.includes(id);
/** Once in each place, on a post that is about to strike. */
export const mayShove = (d: Raid, t: Troop, spot: Spot): boolean =>
  knows(t, 'shove') && !d.shoved && d.raised.includes(spot);
/** Whether the squad in front is the one for this blow. */
export const suited = (d: Raid, onset: Onset, t: Troop = frontOf(d)): boolean => fits(t.squad, onset);
/** How much of a blow falls on the squad in front. */
export function burden(d: Raid, onset: Onset, t: Troop = frontOf(d)): number {
  const at = suited(d, onset, t) ? HAND.front.fit : weight(t.squad, onset);
  const arrows = onset === 'arrows' && d.troops.some((o) => knows(o, 'cover')) ? DEN_SKILL.cover.share : 1;
  return at * arrows * (placeOf(d) === 'yard' && knows(t, 'banner') ? DEN_SKILL.banner.share : 1);
}
/** The more of them on the post, the harder it falls. */
export function force(d: Raid, p: Post): number {
  const { men, chief, least, most } = DEN.crew;
  const n = p.kind === 'chief' ? p.men + chief : p.men;
  return Math.max(least, Math.min(most, n / men / d.crew));
}

/** What his soldiers have learned that softens this blow. */
const helping = (d: Raid, onset: Onset, grade: Grade): SkillId[] => {
  const t = frontOf(d);
  return [
    ...(onset === 'arrows' && d.troops.some((o) => knows(o, 'cover')) ? (['cover'] as const) : []),
    ...(onset === 'charge' && grade === 'perfect' && knows(t, 'stop') ? (['stop'] as const) : []),
    ...(placeOf(d) === 'yard' && knows(t, 'banner') ? (['banner'] as const) : []),
  ];
};
/** Men lost to a blow: the front line first. Changes `d`. */
export function takeBlow(d: Raid, attack: Attack, grade: Grade): number[] {
  const { might: skill } = frontOf(d);
  const met = suited(d, attack.onset)
    ? 0
    : attack.onset === 'charge' && knows(frontOf(d), 'stop')
      ? DEN_SKILL.stop.perfect
      : DEN.through.perfect;
  const share = grade === 'miss' ? 1 : grade === 'ok' ? DEN.through.ok : met;
  const lost = d.troops.map(() => 0);
  if (d.domed) return lost;
  const hard =
    attack.part *
    DEN.blow[attack.onset] *
    force(d, post(d, attack.spot)) *
    (burden(d, attack.onset) / skill) *
    d.harm;
  const all = Math.round(hard * share);
  if (hard * share > 0) d.knacks.push(...helping(d, attack.onset, grade));
  const spared = Math.min(d.ghosts, all);
  d.ghosts -= spared;
  for (let left = all - spared; left > 0 && total(d) > 0; left--) {
    const t = frontOf(d);
    lost[t.id] = (lost[t.id] ?? 0) + lose(d, t, 1);
  }
  return lost;
}

/** After the blows of one post. The right squad with a sure hand leaves them open for the next one. */
export function endAttack(d: Raid, attack: Attack, grades: readonly Grade[]): boolean {
  const held = !grades.includes('miss') && suited(d, attack.onset) && total(d) > 0;
  if (held) d.open = attack.spot;
  return held;
}
/** Their turn is over, or was taken from them. */
export function endRound(d: Raid): void {
  d.stopped = d.theirs = d.domed = false;
  d.netted = null;
  if (d.flee !== null) {
    d.flee = d.posts.some((p) => p.kind === 'pen' && stands(p)) ? d.flee - 1 : null;
  }
  // More of them, to the post that has the fewest.
  if (d.wave && !outcome(d)) {
    const [to] = standing(d).sort((a, b) => crew(a) - crew(b));
    if (to) to.men += d.wave;
  }
  raise(d);
}

/** While Balsam lives, a few get up after every blow of the others. */
export const nurse = (d: Raid): number[] => {
  const healers = d.troops.reduce((n, t) => n + (t.squad === 'balsam' ? t.men : 0), 0);
  return lift(d, Math.round(DEN.nurse * Math.min((1.4 * d.army) / DEN.army, healers / DEN.squad)));
};
/** How many may call for the hand of so many healers. */
export const calls = (d: Raid, healers: number): number =>
  Math.max(2, part(d, DEN.tend * Math.min(1.2, might((healers * DEN.army) / d.army, d.grow))));
/** Balsam's hand on one fallen man. False when he is past help. */
export function tend(d: Raid, id: number): boolean {
  const t = troop(d, id);
  if (d.wounded < 1 || t.men >= t.full) return false;
  d.wounded -= 1;
  t.men += 1;
  return true;
}
