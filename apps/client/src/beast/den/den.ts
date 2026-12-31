/**
 * Trial: a bandits' den stormed in turns, in three places: the road, the way in, the yard. Each place has three posts
 * with men on them. The player picks a post and a squad and lands its blow by hand; the bandits answer what he did by
 * running to where they are afraid, which leaves another post thin. Once that trick has worked on them they may only
 * pretend to run. A crowded post strikes along with the one that aims. Only rules and numbers here: no drawing, no clock.
 */
import { CLOSE, DUEL, SQUADS, type Grade, type Rng, type Squad } from '../turns/duel.ts';

export type Place = 'road' | 'entry' | 'yard';
export type Spot = 'left' | 'mid' | 'right';
export type Kind = 'tower' | 'ledge' | 'barricade' | 'gate' | 'wall' | 'fence' | 'tent' | 'pen' | 'chief';
/** Volleys from above, stones that roll, and men who run out. */
export type Onset = 'arrows' | 'rocks' | 'charge';
export interface Shape {
  readonly road: 'towers' | 'pass';
  readonly entry: 'gate' | 'fence';
  readonly yard: 'ring' | 'horses';
}

export const PLACES: readonly Place[] = ['road', 'entry', 'yard'];
export const SPOTS: readonly Spot[] = ['left', 'mid', 'right'];
/** These reach a post without going near it. */
export const AFAR: ReadonlySet<Squad> = new Set(['sakhr', 'shoela', 'watar']);

type Plan = readonly (readonly [Kind, Onset, number])[];
const PLANS: Readonly<Record<string, Plan>> = {
  towers: [
    ['tower', 'arrows', 9],
    ['barricade', 'charge', 12],
    ['tower', 'arrows', 9],
  ],
  pass: [
    ['ledge', 'rocks', 9],
    ['barricade', 'charge', 12],
    ['ledge', 'rocks', 9],
  ],
  gate: [
    ['tower', 'arrows', 10],
    ['gate', 'charge', 13],
    ['wall', 'rocks', 10],
  ],
  fence: [
    ['fence', 'rocks', 11],
    ['tower', 'arrows', 11],
    ['fence', 'rocks', 11],
  ],
  ring: [
    ['tent', 'arrows', 10],
    ['chief', 'charge', 15],
    ['tent', 'arrows', 10],
  ],
  horses: [
    ['tent', 'arrows', 10],
    ['chief', 'charge', 14],
    ['pen', 'charge', 10],
  ],
};

export const DEN = {
  /** As many as march on any land, shared out over the squads; with fewer than `breaks` left the army breaks. */
  army: 100,
  breaks: 13,
  /** Turns until the sun is down. */
  sunset: 18,
  /** What a post of each place takes before it falls, and the chief. */
  life: { road: 80, entry: 95, yard: 60, chief: 210 },
  /** Share of a blow that reaches the post itself: this much when nobody guards it, less for every man there. */
  cover: { bare: 1.3, man: 0.05, least: 0.3 },
  /** What a full squad with a perfect hand does to a post, and how many men it fells there. */
  power: { sanad: 42, sakhr: 40, haddam: 56, barq: 52, balsam: 0, shoela: 38, watar: 30 },
  kills: { sanad: 5, sakhr: 7, haddam: 5, barq: 8, balsam: 0, shoela: 7, watar: 12 },
  /** Up on a tower or a ledge the ones who fight from close by reach half of them. */
  above: 0.5,
  suits: {
    tower: { sanad: 0.6, sakhr: 1, haddam: 0.9, barq: 0.4, balsam: 0, shoela: 1.3, watar: 0.7 },
    ledge: { sanad: 0.6, sakhr: 1, haddam: 1, barq: 0.4, balsam: 0, shoela: 0.5, watar: 0.7 },
    barricade: { sanad: 1, sakhr: 0.8, haddam: 1.2, barq: 0.5, balsam: 0, shoela: 1.5, watar: 0.5 },
    gate: { sanad: 0.9, sakhr: 0.5, haddam: 1.4, barq: 0.6, balsam: 0, shoela: 0.9, watar: 0.2 },
    wall: { sanad: 1.1, sakhr: 0.6, haddam: 1.2, barq: 0.9, balsam: 0, shoela: 0.3, watar: 0.2 },
    fence: { sanad: 0.8, sakhr: 0.6, haddam: 1, barq: 0.6, balsam: 0, shoela: 1.8, watar: 0.3 },
    tent: { sanad: 0.9, sakhr: 0.9, haddam: 0.9, barq: 1.5, balsam: 0, shoela: 1.8, watar: 0.8 },
    pen: { sanad: 0.9, sakhr: 1.4, haddam: 1, barq: 1.1, balsam: 0, shoela: 1.4, watar: 0.9 },
    chief: { sanad: 1, sakhr: 1, haddam: 1, barq: 1.2, balsam: 0, shoela: 1, watar: 1.2 },
  } satisfies Record<Kind, Record<Squad, number>>,
  /** What burns, and what the fire takes each round until somebody puts it out. */
  burns: ['tower', 'barricade', 'gate', 'fence', 'tent', 'pen'] as readonly Kind[],
  burn: { perfect: { turns: 3, hit: 20 }, ok: { turns: 2, hit: 15 }, men: 2 },
  /** Boiling oil over the gate, for as long as this many stand up there. */
  oil: { from: 7, lost: 8 },
  /** Men who hide behind a post that looks empty: what a squad loses that runs into them. */
  ambush: 12,
  /** A blow scares them when it takes this share of a post, or this many men. */
  scare: { life: 0.14, men: 4 },
  /** How many run to a post in danger, and with water to a fire. */
  run: 7,
  water: 5,
  /** A post with fewer than this sends nobody away; with fewer than `least` it does not strike. */
  spare: 5,
  least: 3,
  /** From the way in on, a second post strikes in the same turn while this many stand there. */
  crowd: 11,
  /** How likely they only pretend to run, for every time they were tricked before. */
  bluff: { each: 0.4, first: 0.15, most: 0.8 },
  /** Against a squad that struck twice in a row. */
  ready: 0.6,
  /** Men lost to one blow that nobody stopped, thrown by this many bandits; fewer or more change it. */
  blow: { arrows: 12, rocks: 24, charge: 26 },
  crew: { men: 10, chief: 5, least: 0.65, most: 1.4 },
  /** The ones who strike second do so with less behind it. */
  second: 0.5,
  /** Share of a blow that a half-good guard lets through, and a perfect one of a squad that is not made for it. */
  through: { ok: 0.5, perfect: 0.45 },
  /** Whom each of them suits, in front. */
  fits: { arrows: 'sanad', rocks: 'haddam', charge: 'sakhr' },
  /** Those who got away and stand with the others in the next place. */
  joins: 0.34,
  /** The fallen who get up while the army moves on. */
  rest: 18,
  /** While Balsam lives, so many get up after each of the player's turns. */
  nurse: 9,
  /** So many call for Balsam's hand in one turn. */
  tend: 18,
  /** The fallen Sanad gets up, for each one he would in a squad of twenty; riders caught in a slow charge. */
  rally: 1.6,
  swatted: 4,
  /** Rounds in the yard until the horses are saddled and the chief is gone. */
  flee: 9,
  tell: { arrows: 680, rocks: 760, charge: 720 },
} as const;

export interface Post {
  readonly spot: Spot;
  readonly kind: Kind;
  readonly onset: Onset;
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
export interface Raid {
  readonly shape: Shape;
  readonly picked: readonly Squad[];
  readonly men: Record<Squad, number>;
  /** What they set out with. */
  readonly full: Readonly<Record<Squad, number>>;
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
  lead: Squad;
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
}

const none = (): Record<Squad, number> =>
  Object.fromEntries(SQUADS.map((s) => [s, 0])) as Record<Squad, number>;

/** One of the eight dens. Two in a row never share the road, nor the way in. */
export function denOf(n: number): Shape {
  const i = ((Math.floor(n) % 8) + 8) % 8;
  return {
    road: i % 2 ? 'pass' : 'towers',
    entry: (i + (i >> 1)) % 2 ? 'fence' : 'gate',
    yard: (i >> 2) % 2 ? 'horses' : 'ring',
  };
}

export const placeOf = (d: Raid): Place => PLACES[d.stage] ?? 'yard';
export const post = (d: Raid, spot: Spot): Post => d.posts[SPOTS.indexOf(spot)] as Post;
export const stands = (p: Post): boolean => p.life > 0;
export const crew = (p: Post): number => p.men + p.hidden + p.busy;
export const standing = (d: Raid): Post[] => d.posts.filter(stands);
export const total = (d: Raid): number => SQUADS.reduce((n, s) => n + d.men[s], 0);
export const frontOf = (d: Raid): Squad =>
  d.men[d.lead] > 0 ? d.lead : (d.picked.find((s) => d.men[s] > 0) ?? d.lead);
export const canAct = (d: Raid, s: Squad): boolean => d.men[s] > 0 && (s !== 'balsam' || d.wounded >= 1);

export function planOf(shape: Shape, place: Place): Plan {
  return PLANS[shape[place]] as Plan;
}
function build(shape: Shape, place: Place): Post[] {
  return planOf(shape, place).map(([kind, onset, men], i) => {
    const full = kind === 'chief' ? DEN.life.chief : DEN.life[place];
    const spot = SPOTS[i] as Spot;
    return { spot, kind, onset, full, life: full, men, hidden: 0, busy: 0, burn: { turns: 0, hit: 0 } };
  });
}

/** The army shared out as evenly as it goes, the first squads one more. */
export function musterOf(picked: readonly Squad[]): Record<Squad, number> {
  const each = Math.floor(DEN.army / picked.length);
  const over = DEN.army - each * picked.length;
  return { ...none(), ...Object.fromEntries(picked.map((s, i) => [s, each + (i < over ? 1 : 0)])) };
}

export function newRaid(picked: readonly Squad[], shape: Shape, rng: Rng): Raid {
  const mine = SQUADS.filter((s) => picked.includes(s));
  const d: Raid = {
    shape,
    picked: mine,
    men: musterOf(mine),
    full: musterOf(mine),
    wounded: 0,
    turn: 0,
    stage: 0,
    posts: build(shape, 'road'),
    raised: [],
    struck: null,
    open: null,
    lead: mine[0] ?? 'sanad',
    braced: false,
    stopped: false,
    last: null,
    ready: null,
    thin: null,
    tricked: 0,
    flee: null,
    felled: 0,
  };
  raise(d, rng);
  return d;
}

export type End = 'won' | 'lost' | 'night' | 'fled';
export function outcome(d: Raid): End | null {
  if (placeOf(d) === 'yard' && !stands(post(d, 'mid'))) return 'won';
  if (total(d) < DEN.breaks) return 'lost';
  if (d.flee !== null && d.flee <= 0) return 'fled';
  return d.turn >= DEN.sunset ? 'night' : null;
}
/** The way on is open: any post on the road or at the way in will do. */
export const through = (d: Raid): boolean => placeOf(d) !== 'yard' && d.posts.some((p) => !stands(p));

/**
 * Who strikes next: not the ones who just did, while others can. The chief strikes even alone. Past the road a crowded
 * post strikes after them.
 */
export function raise(d: Raid, rng: Rng): void {
  const can = standing(d).filter((p) => p.men >= DEN.least || p.kind === 'chief');
  const pool = can.length > 1 ? can.filter((p) => p.spot !== d.struck) : can;
  const first = pool[Math.floor(rng() * pool.length)];
  const [second] =
    d.stage > 0 ? can.filter((p) => p !== first && p.men >= DEN.crowd).sort((a, b) => b.men - a.men) : [];
  d.raised = [first, second].flatMap((p) => (p ? [p.spot] : []));
  d.struck = first?.spot ?? null;
}

/** Share of a blow that gets past the men on a post. */
export function cover(p: Post, open = false): number {
  const { bare, man, least } = DEN.cover;
  return open ? bare : Math.max(least, bare - man * (p.men + p.hidden));
}
export const oily = (p: Post): boolean => p.kind === 'gate' && p.men >= DEN.oil.from;

/** What a blow of this quality would do. */
export function worth(d: Raid, squad: Squad, spot: Spot, q: number) {
  const p = post(d, spot);
  const share = (d.men[squad] / d.full[squad]) * q * (d.ready === squad ? DEN.ready : 1);
  const high = (p.kind === 'tower' || p.kind === 'ledge') && !AFAR.has(squad) ? DEN.above : 1;
  // Shot at from afar, those who hide close together fall twice as fast.
  const packed = p.hidden && AFAR.has(squad) ? 2 : 1;
  return {
    damage: Math.round(DEN.power[squad] * DEN.suits[p.kind][squad] * share * cover(p, d.open === spot)),
    kills: Math.min(crew(p), Math.round(DEN.kills[squad] * share * high * packed)),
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
  readonly raised: Record<Squad, number>;
}

function lose(d: Raid, squad: Squad, n: number): number {
  const gone = Math.min(n, d.men[squad]);
  d.men[squad] -= gone;
  d.wounded += gone * DUEL.wounded;
  return gone;
}
/** Up to `n` of the fallen get up, where most are missing. */
function lift(d: Raid, n: number): Record<Squad, number> {
  const up = none();
  for (let i = Math.min(Math.floor(d.wounded), n); i > 0; i--) {
    const s = [...d.picked].sort((a, b) => d.men[a] - d.men[b])[0];
    if (!s || d.men[s] >= d.full[s]) break;
    d.men[s] += 1;
    up[s] += 1;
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
    d.felled += 1;
  }
}

/** Whoever stood ready there strikes no more this turn. */
function stop(d: Raid, spot: Spot): void {
  if (!d.raised.includes(spot)) return;
  d.raised = d.raised.filter((s) => s !== spot);
  d.stopped = !d.raised.length;
}

/** The player's blow with one squad on one post. Changes `d`. */
export function strike(d: Raid, squad: Squad, spot: Spot, grades: readonly Grade[]): Struck {
  const { quality, rally } = DUEL.strike;
  d.turn += 1;
  d.braced = squad === 'sanad';
  if (CLOSE.has(squad)) d.lead = squad;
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
    raised: none(),
  };
  if (squad === 'balsam') {
    d.last = squad;
    d.ready = null;
    return nothing;
  }
  const p = post(d, spot);
  const q = grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const w = worth(d, squad, spot, q);
  const damage = Math.min(p.life, w.damage);
  const crewed = p.men;
  const near = !AFAR.has(squad);
  const ambushed = near && p.hidden ? lose(d, squad, DEN.ambush) : 0;
  const oiled = near && oily(p) ? lose(d, squad, DEN.oil.lost) : 0;
  const exposed = !near && p.hidden > 0;
  p.life -= damage;
  fell(d, p, w.kills);
  const swatted = squad === 'barq' && grades[0] === 'miss' ? lose(d, squad, DEN.swatted) : 0;
  const grade = grades[0];
  let lit = false;
  if (squad === 'shoela' && grade && grade !== 'miss' && DEN.burns.includes(p.kind) && stands(p)) {
    const { turns, hit } = DEN.burn[grade];
    p.burn = { turns, hit: Math.round((hit * d.men.shoela) / d.full.shoela) };
    lit = true;
  }
  const raised =
    squad === 'sanad' ? lift(d, Math.round(DEN.rally * grades.reduce((n, g) => n + rally[g], 0))) : none();
  if (!stands(p) || (w.kills > 0 && p.men <= crewed / 2 && p.kind !== 'chief')) stop(d, spot);
  d.open = null;
  d.ready = d.last === squad ? squad : null;
  d.last = squad;
  const scared = lit || damage >= p.full * DEN.scare.life || w.kills >= DEN.scare.men;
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
    raised,
  };
}

/** A post that falls in the yard: its men run to their chief. */
function leave(d: Raid, p: Post): void {
  const chief = d.posts.find((o) => o.kind === 'chief' && stands(o));
  if (!chief) return;
  chief.men += crew(p);
  p.men = p.hidden = p.busy = 0;
}

/** What they do about it. `brace` and `water` leave `from` thin; `bluff` only looks as if it did. */
export interface Answer {
  readonly kind: 'brace' | 'water' | 'bluff' | 'letBurn';
  readonly from: Spot | null;
  readonly to: Spot;
  readonly men: number;
}
export function answer(d: Raid, spot: Spot, hit: Struck, rng: Rng): Answer | null {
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
  const others = standing(d).filter((p) => p !== to && p.men >= DEN.spare);
  // Rather not from where they are about to strike.
  const free = (p: Post) => p.men - (d.raised.includes(p.spot) ? DEN.spare : 0);
  const [from] = others.sort((a, b) => free(b) - free(a));
  const fire = to.burn.turns > 0;
  if (fire && wise) return { kind: 'letBurn', from: null, to: spot, men: 0 };
  if (!from) return null;
  const men = Math.min(fire ? DEN.water : DEN.run, from.men - 1);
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
export function advance(d: Raid, rng: Rng): Record<Squad, number> {
  const away = d.posts.reduce((n, p) => n + crew(p), 0);
  d.stage += 1;
  const place = placeOf(d);
  d.posts = build(d.shape, place);
  post(d, 'mid').men += Math.round(away * DEN.joins);
  d.struck = d.open = d.thin = null;
  d.stopped = false;
  d.flee = d.posts.some((p) => p.kind === 'pen') ? DEN.flee : null;
  raise(d, rng);
  return lift(d, DEN.rest);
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
export const nextAttacks = (d: Raid, rng: Rng): Attack[] =>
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
  const { fit, sanad, close, far } = DUEL.front;
  return fits(s, onset) ? fit : s === 'sanad' ? sanad : CLOSE.has(s) ? close : far;
}
/** The more of them on the post, the harder it falls. */
export function force(p: Post): number {
  const { men, chief, least, most } = DEN.crew;
  const n = p.kind === 'chief' ? p.men + chief : p.men;
  return Math.max(least, Math.min(most, n / men));
}

/** Men lost to a blow: the front line first. Changes `d`. */
export function takeBlow(d: Raid, attack: Attack, grade: Grade): Record<Squad, number> {
  const front = frontOf(d);
  const share =
    grade === 'miss'
      ? 1
      : grade === 'ok'
        ? DEN.through.ok
        : fits(front, attack.onset)
          ? 0
          : DEN.through.perfect;
  const lost = none();
  const hard =
    attack.part * DEN.blow[attack.onset] * force(post(d, attack.spot)) * weight(front, attack.onset);
  for (let left = Math.round(hard * share); left > 0 && total(d) > 0; left--) {
    const s = frontOf(d);
    lost[s] += lose(d, s, 1);
  }
  return lost;
}

/** After the blows of one post. The right squad with a sure hand leaves them open for the next one. */
export function endAttack(d: Raid, attack: Attack, grades: readonly Grade[]): boolean {
  const held = !grades.includes('miss') && fits(frontOf(d), attack.onset) && total(d) > 0;
  if (held) d.open = attack.spot;
  return held;
}
/** Their turn is over, or was taken from them. */
export function endRound(d: Raid, rng: Rng): void {
  d.stopped = false;
  if (d.flee !== null) {
    const pen = d.posts.find((p) => p.kind === 'pen');
    d.flee = pen && stands(pen) ? d.flee - 1 : null;
  }
  raise(d, rng);
}

/** While Balsam lives, a few get up after every blow of the others. */
export const nurse = (d: Raid): Record<Squad, number> => (d.men.balsam > 0 ? lift(d, DEN.nurse) : none());
/** Balsam's hand on one fallen man. False when he is past help. */
export function tend(d: Raid, squad: Squad): boolean {
  if (d.wounded < 1 || d.men[squad] >= d.full[squad]) return false;
  d.wounded -= 1;
  d.men[squad] += 1;
  return true;
}
