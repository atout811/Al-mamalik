/* eslint-disable @typescript-eslint/no-non-null-assertion -- squads and cells are looked up by their own number. */
/**
 * The assault (owner decisions 2026-12-30 and 31): the attacker drops his squads, one touch each, and fires each squad's
 * skill once, on land its owner prepared with walls, a gate, a tower, traps and men. What the attacker takes works for
 * him in the same battle. Pure and seeded: the same setup and the same touches give the same battle, to the last digit,
 * on the phone and on the server. So only sums, products and roots here, never `Math.hypot` or `Math.sin`.
 */
import {
  cell,
  cellAt,
  centre,
  clear,
  CELLS,
  colOf,
  dist,
  fieldTo,
  GRID,
  nextCell,
  rowOf,
  type Costs,
  type Point,
} from './nav.ts';
import { FLAG_CELL, canStand, thingAt, type Plan } from './plan.ts';
import {
  ASSAULT_KINDS as KINDS,
  ASSAULT_LAND,
  ASSAULT_LEVEL,
  ASSAULT_RETREAT,
  ASSAULT_MOST as MOST,
  ASSAULT_TUNE as TUNE,
} from '../../config/assault.ts';
import { ASSAULT_POWER as POWER, type PowerId } from '../../config/powers.ts';
import { ASSAULT_SKILL as SKILL, type SkillId, type Skills } from '../../config/skills.ts';
import type { V6xTerrain, V6xType } from '../../config/battleSimHex.ts';

export type Kind = V6xType;

export const FIELD = {
  wide: 100,
  long: 150,
  /** Squads are dropped below this line, or behind a gate that was taken. */
  drop: { from: 7, to: 29 },
  behind: { from: 10, to: 27, half: 18 },
  flag: centre(FLAG_CELL),
} as const;

/** `KINDS` tells of a squad of this many men; more or fewer are worth more or less. */
export const FULL = 16;
export type Army = Readonly<Partial<Record<Kind, number>>>;
/** A squad that waits outside, under its own number. */
export interface Card {
  readonly id: number;
  readonly kind: Kind;
  readonly men: number;
  readonly level: number;
  /** Soldiers an ally sent: a squad of their own, on top of the hundred. */
  readonly ally: boolean;
  /** What its character has learned. */
  readonly skills?: readonly SkillId[] | undefined;
}
export interface Ally {
  readonly kind: Kind;
  readonly men: number;
  readonly level: number;
}
export type Levels = Readonly<Partial<Record<Kind, number>>>;
export interface Side {
  readonly army: Army;
  readonly levels?: Levels | undefined;
  /** An ally's men know none of them. */
  readonly skills?: Skills | undefined;
  readonly ally?: Ally | null | undefined;
  /** The attacker's power; the owner's stands in his plan. */
  readonly power?: PowerId | null | undefined;
}
/** Everything a battle starts from, besides its seed. */
export interface Setup {
  readonly plan: Plan;
  readonly terrain: V6xTerrain;
  readonly attack: Side;
  readonly defence: Side;
}
const HEAL = 5;
const SOFT: readonly Kind[] = ['archer', 'sapper', 'hakim'];

export interface Squad {
  readonly id: number;
  readonly mine: boolean;
  readonly kind: Kind;
  /** How many men it began with, and the card it came from. */
  readonly men: number;
  readonly card: number | null;
  readonly level: number;
  readonly ally: boolean;
  /** What the land and the level make of its blows, its pace and its reach. */
  readonly might: number;
  readonly speed: number;
  readonly range: number;
  x: number;
  y: number;
  hp: number;
  readonly max: number;
  state: 'stand' | 'walk' | 'fight' | 'shoot' | 'heal' | 'take' | 'dead';
  target: number | null;
  /** An attacker dropped beside the tower goes for it before the flag. */
  readonly tower: boolean;
  readonly post: Point;
  dazed: number;
  /** Ground covered since it last fought: riders hit hard after a run. */
  run: number;
  nextPot: number;
  /** Its skill: fired once, and how long it lasts. */
  used: boolean;
  until: number;
  /** The wall it is breaking now. */
  breaks: number | null;
  /** When a pot last burned it. */
  burned: number;
  /** What its character has learned, and whether it pushed the first one back. */
  readonly skills?: readonly SkillId[];
  shoved?: true;
  /** When the ones that work all the time were last seen to. */
  told?: Partial<Record<SkillId, number>>;
  /** Who struck it last, and when. */
  stung: { by: number; t: number } | null;
  /** Raised from the other side's dead: it fights, but is nobody's soldier when men are counted. */
  readonly ghost?: true;
}

/** A side's power in this battle. */
export interface Power {
  readonly id: PowerId;
  used: boolean;
  /** Where it was called, or where the owner placed it. */
  at: Point | null;
  /** A bolt or a net: when it falls. A dome: when it is over. */
  due: number;
  /** It is called and has not fallen yet, or still stands. */
  on: boolean;
}

export interface Event {
  readonly t: number;
  readonly what:
    | 'drop'
    | 'wall'
    | 'gate'
    | 'tower'
    | 'flag'
    | 'trap'
    | 'pot'
    | 'arrow'
    | 'charge'
    | 'spears'
    | 'skill'
    /** Something its character has learned did its work. */
    | 'knack'
    /** A power is called; `struck` is the bolt or the net itself, `rise` a squad of the dead. */
    | 'power'
    | 'struck'
    | 'rise'
    | 'fell'
    | 'end';
  readonly x: number;
  readonly y: number;
  readonly squad?: number;
  readonly by?: number;
  readonly mine?: boolean;
  readonly cell?: number;
  readonly power?: PowerId;
  readonly knack?: SkillId;
}

export const HAND: readonly Kind[] = [
  'shieldbearer',
  'swordsman',
  'archer',
  'halberdier',
  'cavalry',
  'hakim',
  'sapper',
];
export const ARMY: Army = {
  shieldbearer: 16,
  swordsman: 16,
  archer: 16,
  halberdier: 16,
  cavalry: 16,
  hakim: 16,
};
export const GARRISON: Army = {
  shieldbearer: 16,
  halberdier: 16,
  swordsman: 16,
  archer: 16,
  sapper: 16,
  cavalry: 16,
};
export const menIn = (army: Army): number => HAND.reduce((n, k) => n + (army[k] ?? 0), 0);

/** Any army as squads of one kind each: every kind has one, and the largest are split until there are about fifteen in each. */
export function muster(army: Army): { kind: Kind; men: number }[] {
  const kinds = HAND.filter((k) => (army[k] ?? 0) > 0).map((kind) => ({
    kind,
    men: army[kind] ?? 0,
    squads: 1,
  }));
  const want = Math.min(MOST.squads, Math.max(kinds.length, Math.round(menIn(army) / 15)));
  for (let n = kinds.length; n < want; n++) {
    const big = [...kinds].sort((p, q) => q.men / q.squads - p.men / p.squads)[0];
    if (!big || big.men < big.squads + 1) break;
    big.squads += 1;
  }
  return kinds.flatMap((k) =>
    Array.from({ length: k.squads }, (_, i) => ({
      kind: k.kind,
      men: Math.floor(k.men / k.squads) + (i < k.men % k.squads ? 1 : 0),
    })),
  );
}

export interface Battle {
  t: number;
  readonly plan: Plan;
  readonly terrain: V6xTerrain;
  readonly squads: Squad[];
  /** Squads that still wait outside. */
  hand: Card[];
  /** Men on each side when it began. */
  readonly men: { readonly mine: number; readonly theirs: number };
  /** Ground that Shoela set on fire. */
  fires: { readonly at: Point; readonly until: number; readonly by: number }[];
  nextDrop: number;
  /** What still stands, and the work already done on each. */
  walls: { readonly at: number; hold: number; down: boolean }[];
  gate: { readonly at: number | null; open: boolean; hold: number };
  tower: { readonly at: Point; mine: boolean; hold: number; next: number };
  readonly traps: { readonly at: Point; sprung: boolean }[];
  flag: { hold: number };
  readonly powers: { readonly mine: Power | null; readonly theirs: Power | null };
  readonly events: Event[];
  /** Health lost to each thing, for the words at the end. */
  readonly tally: { towerOnMe: number; towerForMe: number; trap: number; pots: number; charge: number };
  won: boolean | null;
  left: boolean;
}

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const alive = (s: Squad): boolean => s.hp > 0;
/** A squad with fewer men strikes less, but not as much less as it has fewer: they stand in ranks. */
const strength = (s: Squad): number => Math.sqrt(s.hp / (KINDS[s.kind].hp * levelUp(s.level))) * s.might;

const levelUp = (level: number): number => 1 + ASSAULT_LEVEL * (Math.max(1, level) - 1);

function squad(
  id: number,
  terrain: V6xTerrain,
  card: Card | null,
  { kind, men, level, ally, skills }: Omit<Card, 'id'>,
  at: Point,
  tower = false,
): Squad {
  const k = KINDS[kind];
  const land = ASSAULT_LAND[terrain][kind];
  const up = levelUp(level);
  const max = (k.hp * up * men) / FULL;
  return {
    id,
    mine: card !== null,
    kind,
    men,
    card: card?.id ?? null,
    level,
    ally,
    might: up * (land?.might ?? 1),
    speed: k.speed * (land?.speed ?? 1),
    range: k.range * (land?.range ?? 1),
    x: at.x,
    y: at.y,
    hp: max,
    max,
    state: 'stand',
    target: null,
    tower,
    post: at,
    dazed: 0,
    run: 0,
    nextPot: 0,
    used: false,
    until: 0,
    breaks: null,
    burned: -1e9,
    stung: null,
    ...(skills?.length ? { skills } : {}),
  };
}
const knows = (s: Squad, id: SkillId): boolean => !!s.skills?.includes(id);

/** The squads of one side, and the ally's behind them. */
const cardsOf = ({ army, levels, ally, skills }: Side): Omit<Card, 'id'>[] => [
  ...muster(army).map((c) => ({ ...c, level: levels?.[c.kind] ?? 1, ally: false, skills: skills?.[c.kind] })),
  ...(ally && ally.men > 0 ? [{ ...ally, ally: true }] : []),
];
const menOn = (side: Side): number => menIn(side.army) + (side.ally?.men ?? 0);

/** Squads of one kind stand at its post, and beside it when there are more of them. */
function posts(plan: Plan, defence: Side): (Omit<Card, 'id'> & { at: number })[] {
  const taken = new Set<number>();
  const squads = cardsOf(defence);
  const own = new Set(squads.map((q) => plan.guards[q.kind]));
  return squads.map((q) => {
    const post = plan.guards[q.kind];
    let at = post;
    if (taken.has(post)) {
      const near = Array.from({ length: CELLS }, (_, c) => c)
        .filter(
          (c) =>
            canStand(c) &&
            !taken.has(c) &&
            !own.has(c) &&
            [undefined, 'guard'].includes(thingAt(plan, c)?.what),
        )
        .sort((p, q) => dist(centre(p), centre(post)) - dist(centre(q), centre(post)) || p - q);
      at = near[0] ?? post;
    }
    taken.add(at);
    return { ...q, at };
  });
}

export function start({ plan, terrain, attack, defence }: Setup, seed: number): Battle {
  // Men of one plan never stand exactly alike twice.
  const r = random(seed);
  const near = (c: number): Point => {
    const p = centre(c);
    return { x: p.x + (r() - 0.5) * 3, y: p.y + (r() - 0.5) * 3 };
  };
  return {
    t: 0,
    plan,
    terrain,
    squads: posts(plan, defence).map((g, i) => squad(i, terrain, null, g, near(g.at))),
    hand: cardsOf(attack).map((c, id) => ({ id, ...c })),
    men: { mine: menOn(attack), theirs: menOn(defence) },
    fires: [],
    nextDrop: 0,
    walls: plan.walls.map((at) => ({ at, hold: 0, down: false })),
    gate: { at: plan.gate, open: false, hold: 0 },
    tower: { at: centre(plan.tower), mine: false, hold: 0, next: 0 },
    traps: plan.traps.map((c) => ({ at: centre(c), sprung: false })),
    flag: { hold: 0 },
    powers: {
      mine: attack.power ? { id: attack.power, used: false, at: null, due: 0, on: false } : null,
      theirs: plan.power
        ? {
            id: plan.power.id,
            used: false,
            at: plan.power.id === 'dome' ? FIELD.flag : plan.power.at === null ? null : centre(plan.power.at),
            due: 0,
            on: false,
          }
        : null,
    },
    events: [],
    tally: { towerOnMe: 0, towerForMe: 0, trap: 0, pots: 0, charge: 0 },
    won: null,
    left: false,
  };
}

/* -------------------------------------------------------------------- the land for each kind of foot */

type Foot = 'guard' | 'swordsman' | 'foot' | 'cavalry';
const footOf = (s: Squad): Foot =>
  !s.mine ? 'guard' : s.kind === 'swordsman' || s.kind === 'cavalry' ? s.kind : 'foot';
/** Ways that were worked out, until a wall falls. Kept beside the battle: they are not part of it. */
const known = new WeakMap<
  Battle,
  { standing: number; costs: Map<Foot, Costs>; far: Map<string, number[]> }
>();
function ways(b: Battle) {
  const standing = b.walls.filter((w) => !w.down).length * 2 + (b.gate.open ? 0 : 1);
  let k = known.get(b);
  if (!k || k.standing !== standing) known.set(b, (k = { standing, costs: new Map(), far: new Map() }));
  return k;
}
export function costsFor(b: Battle, foot: Foot): Costs {
  const { costs } = ways(b);
  const had = costs.get(foot);
  if (had) return had;
  const list = new Array<number>(CELLS).fill(0);
  // An attacker breaks through when that is quicker than walking round.
  const speed = foot === 'cavalry' ? KINDS.cavalry.speed : 7;
  const work = (seconds: number) => (seconds / (foot === 'swordsman' ? TUNE.swordsman : 1)) * speed;
  for (const w of b.walls) if (!w.down) list[w.at] = foot === 'guard' ? Infinity : work(TUNE.take.wall);
  if (b.gate.at !== null && !b.gate.open) list[b.gate.at] = foot === 'guard' ? 0 : work(TUNE.take.gate);
  list[b.plan.tower] = Infinity;
  costs.set(foot, list);
  return list;
}
function farTo(b: Battle, foot: Foot, goal: number): number[] {
  const { far } = ways(b);
  const key = `${foot}${goal}`;
  let had = far.get(key);
  if (!had) far.set(key, (had = fieldTo(goal, costsFor(b, foot))));
  return had;
}
/** How far on foot, walls walked round or counted by the work they take. */
function far(b: Battle, foot: Foot, a: Point, c: Point): number {
  const costs = costsFor(b, foot);
  const goal = cellAt(c);
  if (clear(a, c, costs, goal, 1.5)) return dist(a, c);
  return Math.max(dist(a, c), farTo(b, foot, goal)[cellAt(a)] ?? Infinity);
}

/** The next step of the way to `to`, or the wall that is in it. */
function route(b: Battle, s: Squad, to: Point): { to: Point; wall: number | null } | null {
  const foot = footOf(s);
  const costs = costsFor(b, foot);
  const goal = cellAt(to);
  if (clear(s, to, costs, goal)) return { to, wall: null };
  const down = farTo(b, foot, goal);
  let c = cellAt(s);
  let best: Point | null = null;
  for (let i = 0; i < 16 && c !== goal; i++) {
    const n = nextCell(c, goal, down, costs);
    if (n < 0 || down[n] === Infinity) return best ? { to: best, wall: null } : null;
    if (n !== goal && costs[n]! > 0) return best ? { to: best, wall: null } : { to: centre(n), wall: n };
    const p = n === goal ? to : centre(n);
    if (!clear(s, p, costs, goal)) {
      // Round a corner: to the middle of this cell first, if even the next one is hidden.
      if (!best) best = dist(s, centre(c)) > 2.5 && !clear(s, p, costs, goal, 1.5) ? centre(c) : p;
      break;
    }
    best = p;
    c = n;
  }
  return best ? { to: best, wall: null } : null;
}

/* -------------------------------------------------------------------- the player's three acts */

const clampTo = (v: number, a: number, z: number) => Math.max(a, Math.min(z, v));
/** Behind the gate he took, if it is his. */
export function inner(b: Battle): { x1: number; x2: number; y1: number; y2: number } | null {
  if (!b.gate.open || b.gate.at === null) return null;
  const g = centre(b.gate.at);
  const { from, to, half } = FIELD.behind;
  return {
    x1: Math.max(7, g.x - half),
    x2: Math.min(93, g.x + half),
    y1: Math.min(138, g.y + from),
    y2: Math.min(140, g.y + to),
  };
}
/** The nearest place to `p` where a squad may be dropped now. */
export function dropAt(b: Battle, p: Point): Point {
  const { drop } = FIELD;
  const out = { x: clampTo(p.x, 8, 92), y: clampTo(p.y, drop.from, drop.to) };
  const z = inner(b);
  if (!z) return out;
  const costs = costsFor(b, 'foot');
  let at: Point = { x: clampTo(p.x, z.x1, z.x2), y: clampTo(p.y, z.y1, z.y2) };
  if (costs[cellAt(at)] !== 0) {
    const free = costs
      .map((n, c) => ({ n, p: centre(c) }))
      .filter((q) => q.n === 0 && q.p.x >= z.x1 && q.p.x <= z.x2 && q.p.y >= z.y1 - 3 && q.p.y <= z.y2 + 3)
      .sort((q, w) => dist(q.p, at) - dist(w.p, at))[0];
    if (!free) return out;
    at = free.p;
  }
  return dist(p, at) < dist(p, out) ? at : out;
}

const forTower = (b: Battle, kind: Kind, at: Point): boolean =>
  !b.tower.mine &&
  kind !== 'cavalry' &&
  at.y < b.tower.at.y + 8 &&
  Math.abs(at.x - b.tower.at.x) < TUNE.column;

export function drop(b: Battle, id: number, p: Point): boolean {
  const card = b.hand.find((c) => c.id === id);
  if (b.won !== null || b.t < b.nextDrop || !card) return false;
  const at = dropAt(b, p);
  const s = squad(b.squads.length, b.terrain, card, card, at, forTower(b, card.kind, at));
  b.hand = b.hand.filter((c) => c !== card);
  b.squads.push(s);
  b.nextDrop = b.t + TUNE.gap;
  tell(b, 'drop', s, { squad: s.id });
  return true;
}

export const mySquad = (b: Battle, card: number): Squad | undefined => b.squads.find((s) => s.card === card);

/** Fires a squad's one skill. Says no, and keeps it, when there is nothing for it to do. */
export function skill(b: Battle, card: number): boolean {
  const s = mySquad(b, card);
  if (!s || b.won !== null || !alive(s) || s.used || s.dazed > b.t) return false;
  const k = TUNE.skill;
  const { kind } = s;
  // A handful of men is not a whole squad.
  const part = Math.min(1, s.men / k.full);
  const foes = b.squads.filter((q) => !q.mine && alive(q));
  let at: Point = s;
  if (kind === 'shieldbearer' || kind === 'halberdier' || kind === 'cavalry')
    s.until = b.t + k[kind].ms * part;
  else if (kind === 'swordsman') {
    const near = [
      ...b.walls.filter((w) => !w.down).map((w) => w.at),
      ...(b.gate.at !== null && !b.gate.open ? [b.gate.at] : []),
    ]
      .filter((c) => dist(centre(c), s) < k.swordsman.reach)
      // The one he is at, then the nearest.
      .sort(
        (p, q) => Number(q === s.breaks) - Number(p === s.breaks) || dist(centre(p), s) - dist(centre(q), s),
      )[0];
    const hit = foes.filter((q) => dist(q, s) < k.swordsman.wide);
    if (near === undefined && !hit.length) return false;
    if (near !== undefined && (s.breaks !== null || !hit.length)) {
      at = centre(near);
      const w = near === b.gate.at ? b.gate : b.walls.find((q) => q.at === near);
      if (w) w.hold += part * TUNE.take.wall;
      if (part === 1 || (w && w.hold >= (near === b.gate.at ? TUNE.take.gate : TUNE.take.wall)))
        fall(b, near);
    } else for (const q of hit) hurt(b, q, k.swordsman.hurt * part * s.might, s);
  } else if (kind === 'archer') {
    const foe = (s.target !== null && foes.find((q) => q.id === s.target)) || nearest(s, foes);
    if (!foe || dist(foe, s) > k.archer.reach) return false;
    at = { x: foe.x, y: foe.y };
    for (const q of foes) if (dist(q, at) < k.archer.wide) hurt(b, q, k.archer.hurt * part * s.might, s);
  } else if (kind === 'sapper') {
    const foe = (s.target !== null && foes.find((q) => q.id === s.target)) || nearest(s, foes);
    if (!foe || dist(foe, s) > k.sapper.reach) return false;
    at = { x: foe.x, y: foe.y };
    b.fires.push({ at, until: b.t + k.sapper.ms * part, by: s.id });
  } else if (kind === 'hakim') {
    const friends = b.squads.filter(
      (q) => q.mine && alive(q) && q.hp < q.max - 2 && dist(q, s) < k.hakim.near,
    );
    if (!friends.length) return false;
    for (const q of friends) q.hp = Math.min(q.max, q.hp + q.max * k.hakim.part * part * s.might);
  }
  s.used = true;
  tell(b, 'skill', at, { squad: s.id });
  return true;
}

/** The attacker's power, called by hand where he points. The reaper waits by himself for the first of their dead. */
export function callPower(b: Battle, p: Point): boolean {
  const mine = b.powers.mine;
  if (!mine || mine.used || mine.id === 'reaper' || b.won !== null) return false;
  if (!b.squads.some((s) => s.mine && alive(s))) return false;
  const wait = { storm: POWER.storm.warn, dome: POWER.dome.attack.ms, net: POWER.net.attack.warn }[mine.id];
  call(b, mine, true, { x: clampTo(p.x, 4, 96), y: clampTo(p.y, 4, 146) }, wait);
  return true;
}
function call(b: Battle, p: Power, mine: boolean, at: Point, wait: number): void {
  p.used = p.on = true;
  p.at = at;
  p.due = b.t + wait;
  tell(b, 'power', at, { mine, power: p.id });
}
const domeWide = (mine: boolean): number => POWER.dome[mine ? 'attack' : 'defence'].wide;
/** Under his own side's dome nothing touches him. */
function domed(b: Battle, s: Squad): boolean {
  const p = s.mine ? b.powers.mine : b.powers.theirs;
  return !!p?.on && p.id === 'dome' && !!p.at && dist(s, p.at) < domeWide(s.mine);
}
/** The owner's power works by itself once somebody comes near it; then every power does what it does. */
function powers(b: Battle): void {
  const own = b.powers.theirs;
  if (own && !own.used && own.at && own.id !== 'reaper') {
    const near = { storm: POWER.storm.wide, dome: POWER.dome.defence.near, net: POWER.net.defence.near }[
      own.id
    ];
    const at = own.at;
    if (b.squads.some((s) => s.mine && alive(s) && dist(s, at) < near))
      call(
        b,
        own,
        false,
        at,
        { storm: POWER.storm.warn, dome: POWER.dome.defence.ms, net: POWER.net.defence.warn }[own.id],
      );
  }
  for (const mine of [true, false]) {
    const p = mine ? b.powers.mine : b.powers.theirs;
    if (!p) continue;
    if (p.id === 'reaper') {
      if (!p.used && b.won === null) rise(b, p, mine);
      continue;
    }
    if (!p.on || !p.at || b.t < p.due) continue;
    p.on = false;
    if (p.id === 'dome') continue;
    const { wide } = POWER[p.id];
    const { hurt: n, daze } = p.id === 'storm' ? POWER.storm : POWER.net[mine ? 'attack' : 'defence'];
    tell(b, 'struck', p.at, { mine, power: p.id });
    for (const s of b.squads) {
      if (s.mine === mine || !alive(s) || dist(s, p.at) >= wide || domed(b, s)) continue;
      s.dazed = Math.max(s.dazed, b.t + daze);
      s.run = 0;
      hurt(b, s, n);
    }
  }
}
function rise(b: Battle, p: Power, mine: boolean): void {
  const fell = b.events.find((e) => e.what === 'fell' && e.mine !== mine && !b.squads[e.squad!]?.ghost);
  const dead = fell && b.squads[fell.squad!];
  if (!dead) return;
  p.used = true;
  const at = { x: dead.x, y: dead.y };
  b.squads.push({
    ...dead,
    id: b.squads.length,
    mine,
    card: null,
    ally: false,
    ghost: true,
    hp: dead.max * POWER.reaper[mine ? 'attack' : 'defence'],
    state: 'stand',
    target: null,
    tower: false,
    post: at,
    dazed: b.t + POWER.reaper.daze,
    run: 0,
    nextPot: 0,
    used: true,
    until: 0,
    breaks: null,
    burned: -1e9,
    stung: null,
  });
  tell(b, 'rise', at, { squad: b.squads.length - 1, mine, power: 'reaper' });
}

const active = (b: Battle, s: Squad): boolean => s.until > b.t;
/** Raised shields keep off most of what flies. */
function flying(b: Battle, q: Squad, n: number): number {
  const { near, share } = TUNE.skill.shieldbearer;
  const beside = b.squads.filter((s) => s.mine === q.mine && s.kind === 'shieldbearer' && alive(s));
  if (beside.some((s) => active(b, s) && dist(s, q) < near)) return n * share;
  const over = beside.find((s) => knows(s, 'cover') && dist(s, q) < SKILL.cover.near);
  if (!over) return n;
  always(b, over, 'cover');
  return n * SKILL.cover.share;
}

/** A wall or the gate is gone. */
function fall(b: Battle, c: number): void {
  if (c === b.gate.at) {
    b.gate.open = true;
    tell(b, 'gate', centre(c), { cell: c });
    return;
  }
  const w = b.walls.find((q) => q.at === c);
  if (!w || w.down) return;
  w.down = true;
  tell(b, 'wall', centre(c), { cell: c });
}

/** The attacker goes home with the men he still has. */
export function retreat(b: Battle): void {
  if (b.won !== null) return;
  b.left = true;
  b.won = false;
  tell(b, 'end', FIELD.flag);
}

/** Where a squad dropped here would go, and the first thing it would do: nothing about how that ends. */
export function preview(
  b: Battle,
  kind: Kind,
  p: Point,
): { path: Point[]; goal: 'wall' | 'gate' | 'tower' | 'flag' | 'foe'; at: Point } {
  const from = dropAt(b, p);
  const card: Card = { id: -1, kind, men: FULL, level: 1, ally: false };
  const s = squad(-1, b.terrain, card, card, from, forTower(b, kind, from));
  const path: Point[] = [from];
  for (let i = 0; i < 400; i++) {
    const foe = seen(b, s);
    if (foe) return { path: [...path, { x: foe.x, y: foe.y }], goal: 'foe', at: foe };
    const goal = aim(b, s);
    const next = route(b, s, goal.at);
    if (!next) break;
    if (next.wall !== null)
      return { path: [...path, next.to], goal: next.wall === b.gate.at ? 'gate' : 'wall', at: next.to };
    if (dist(s, goal.at) < 4) return { path: [...path, goal.at], goal: goal.what, at: goal.at };
    const { to } = next;
    const d = Math.max(0.01, dist(s, to));
    const go = Math.min(2, d);
    s.x += ((to.x - s.x) / d) * go;
    s.y += ((to.y - s.y) / d) * go;
    if (i % 3 === 0) path.push({ x: s.x, y: s.y });
  }
  return { path, goal: 'flag', at: FIELD.flag };
}

/* -------------------------------------------------------------------- how squads think */

/** What an attacker walks to while nobody stands in his way. */
function aim(b: Battle, s: Squad): { what: 'tower' | 'flag' | 'foe'; at: Point } {
  if (s.kind === 'cavalry') {
    const prey = nearest(
      s,
      b.squads.filter((q) => !q.mine && alive(q) && SOFT.includes(q.kind) && far(b, 'cavalry', s, q) < 60),
    );
    if (prey) return { what: 'foe', at: prey };
  }
  if (s.tower && !b.tower.mine) return { what: 'tower', at: b.tower.at };
  return { what: 'flag', at: FIELD.flag };
}

function nearest(s: Point, list: readonly Squad[]): Squad | null {
  let best: Squad | null = null;
  for (const q of list) if (!best || dist(s, q) < dist(s, best)) best = q;
  return best;
}

function called(b: Battle, s: Squad, q: Squad): boolean {
  const { answer } = b.plan;
  // By the flag they answer together, once somebody is near it.
  if (answer === 'stay' ? dist(q, FIELD.flag) > TUNE.alarm.flag : q.y < TUNE.alarm.from) return false;
  if (answer === 'half' && q.x < 50 !== s.post.x < 50) return false;
  return far(b, 'guard', s.post, q) < TUNE.alarm.far;
}

/** The enemy this squad turns on now, if one is near enough. */
function seen(b: Battle, s: Squad): Squad | null {
  const k = KINDS[s.kind];
  if (s.kind === 'hakim') return null;
  const foes = b.squads.filter((q) => q.mine !== s.mine && alive(q));
  const foot = footOf(s);
  const reach = (q: Squad) => (k.range ? dist(s, q) : far(b, foot, s, q));
  // Whoever shoots sees as far as he reaches.
  const sees = s.range || k.sees;
  const within = (q: Squad, n: number) => dist(s, q) <= n && reach(q) <= n;
  if (s.mine) {
    // Riders go through to the men who shoot, unless somebody already holds them.
    if (s.kind === 'cavalry') {
      const soft = foes.filter((q) => SOFT.includes(q.kind) && within(q, 40));
      const held = foes.filter((q) => within(q, TUNE.melee));
      return nearest(s, held.length && !active(b, s) ? held : soft.length ? soft : held);
    }
    return nearest(
      s,
      foes.filter((q) => within(q, sees)),
    );
  }
  if (foes.some((q) => dist(q, FIELD.flag) < 27)) {
    const close = foes.filter((q) => within(q, sees));
    return nearest(s, close) ?? nearest(FIELD.flag, k.range ? foes : foes.filter((q) => reach(q) < Infinity));
  }
  if (s.kind === 'cavalry' && b.plan.answer !== 'stay') {
    const soft = foes.filter((q) => SOFT.includes(q.kind) && within(q, 62) && q.y > 34);
    if (soft.length) return nearest(s, soft);
  }
  // Help the tower while somebody is taking it.
  if (b.tower.hold > 0 && dist(s.post, b.tower.at) < 46) {
    const thief = nearest(
      b.tower.at,
      foes.filter((q) => dist(q, b.tower.at) < TUNE.nearTower + 2 && reach(q) < 90),
    );
    if (thief) return thief;
  }
  const near = nearest(
    s,
    foes.filter((q) => within(q, sees)),
  );
  if (near) return near;
  // Nobody stands still under arrows.
  const archer = s.stung && b.t - s.stung.t < 2500 ? b.squads[s.stung.by] : undefined;
  if (archer && alive(archer) && far(b, foot, s, archer) < 70) return archer;
  // They run to the side that is attacked: a squad on one side draws them away from the other.
  return nearest(
    s.post,
    foes.filter((q) => called(b, s, q)),
  );
}

function tell(b: Battle, what: Event['what'], at: Point, more: Partial<Event> = {}): void {
  b.events.push({ t: b.t, what, x: at.x, y: at.y, ...more });
}

const knack = (b: Battle, s: Squad, id: SkillId): void =>
  tell(b, 'knack', s, { squad: s.id, mine: s.mine, knack: id });

/** The same for what never stops working: told now and then. */
function always(b: Battle, s: Squad, id: SkillId): void {
  s.told ??= {};
  if (b.t < (s.told[id] ?? -Infinity) + SKILL.again) return;
  s.told[id] = b.t;
  knack(b, s, id);
}

function hurt(b: Battle, s: Squad, all: number, by?: Squad): void {
  if (!alive(s) || domed(b, s)) return;
  const stands = knows(s, 'banner') && dist(s, FIELD.flag) < SKILL.banner.near;
  if (stands) always(b, s, 'banner');
  const n = stands ? all * SKILL.banner.share : all;
  if (by) s.stung = { by: by.id, t: b.t };
  s.hp = Math.max(0, s.hp - n);
  if (s.hp > 0) return;
  s.state = 'dead';
  s.target = null;
  tell(b, 'fell', s, { squad: s.id, mine: s.mine });
}

/* -------------------------------------------------------------------- one step */

export function step(b: Battle): void {
  if (b.won !== null) return;
  const dt = TUNE.stepMs / 1000;
  b.t += TUNE.stepMs;
  const blows: (() => void)[] = [];
  const was = b.squads.map((s) => ({ x: s.x, y: s.y }));
  for (const s of b.squads) {
    if (!alive(s) || s.dazed > b.t) continue;
    act(b, s, dt, blows);
  }
  for (const blow of blows) blow();
  spread(b, dt, was);
  for (const trap of b.traps) springTrap(b, trap);
  burn(b, dt);
  shoot(b);
  take(b, dt);
  finish(b);
  powers(b);
}

function act(b: Battle, s: Squad, dt: number, blows: (() => void)[]): void {
  const k = KINDS[s.kind];
  s.breaks = null;
  const walk = (to: Point, stop = 0.8): boolean => {
    if (dist(s, to) <= stop) return false;
    const next = route(b, s, to);
    if (!next) {
      s.state = 'stand';
      return true;
    }
    const d = dist(s, next.to);
    if (next.wall !== null && d < TUNE.arm) {
      s.state = 'take';
      s.breaks = s.kind === 'hakim' ? null : next.wall;
      return true;
    }
    const go = Math.min(
      d,
      s.speed * (s.kind === 'cavalry' && active(b, s) ? TUNE.skill.cavalry.speed : 1) * dt,
    );
    if (d > 0.01) {
      s.x += ((next.to.x - s.x) / d) * go;
      s.y += ((next.to.y - s.y) / d) * go;
    }
    s.run += go;
    s.state = 'walk';
    return true;
  };
  if (s.kind === 'hakim') return heal(b, s, dt, walk, blows);
  const foe = seen(b, s);
  s.target = foe?.id ?? null;
  if (foe) {
    const d = k.range ? dist(s, foe) : far(b, footOf(s), s, foe);
    if (d > (s.range || TUNE.melee)) {
      walk(foe);
      return;
    }
    s.state = k.range ? 'shoot' : 'fight';
    if (knows(s, 'shove') && !s.shoved) {
      s.shoved = true;
      const close = b.squads.filter((q) => q.mine !== s.mine && alive(q) && dist(q, s) < SKILL.shove.wide);
      blows.push(() => {
        for (const q of close) {
          q.dazed = Math.max(q.dazed, b.t + SKILL.shove.daze);
          q.run = 0;
        }
        knack(b, s, 'shove');
      });
    }
    const wall =
      s.kind === 'cavalry' &&
      s.run > TUNE.charge.run &&
      b.squads.find(
        (q) => q.mine === foe.mine && alive(q) && knows(q, 'stop') && dist(q, foe) < SKILL.stop.near,
      );
    if (wall)
      blows.push(() => {
        s.dazed = Math.max(s.dazed, b.t + SKILL.stop.daze);
        knack(b, wall, 'stop');
      });
    else if (s.kind === 'cavalry' && s.run > TUNE.charge.run) {
      const braced = foe.kind === 'halberdier';
      const rush = active(b, s) ? TUNE.skill.cavalry.charge : 1;
      const n =
        TUNE.charge.hurt *
        // Into spears, the weight of the charge is what hurts the rider.
        (braced ? 1 : rush * s.might) *
        (braced ? 1.2 : foe.kind === 'shieldbearer' ? 0.4 : SOFT.includes(foe.kind) ? 1.5 : 1);
      const hit = braced ? s : foe;
      blows.push(() => {
        if (hit.mine) b.tally.charge += n;
        hurt(b, hit, n);
        tell(b, braced ? 'spears' : 'charge', hit, {
          squad: hit.id,
          by: braced ? foe.id : s.id,
          mine: s.mine,
        });
      });
    }
    s.run = 0;
    const might = strength(s);
    if (s.kind === 'sapper') {
      if (b.t >= s.nextPot) {
        s.nextPot = b.t + TUNE.pot.every;
        const at = { x: foe.x, y: foe.y };
        blows.push(() => {
          tell(b, 'pot', at, { by: s.id, mine: s.mine });
          for (const q of b.squads)
            if (q.mine !== s.mine && alive(q) && dist(q, at) < TUNE.pot.wide) {
              const again = b.t - q.burned < TUNE.pot.again ? TUNE.pot.share : 1;
              if (again === 1) q.burned = b.t;
              const n = flying(b, q, TUNE.pot.hurt * might * again);
              if (q.mine) b.tally.pots += n;
              hurt(b, q, n, s);
            }
        });
      }
      return;
    }
    const braced = s.kind === 'halberdier' && active(b, s) ? TUNE.skill.halberdier.might : 1;
    const n = TUNE.pace * k.dps * (k.versus[foe.kind] ?? 1) * might * braced * dt;
    blows.push(() => {
      const stands = !k.range && foe.kind === 'halberdier' && active(b, foe);
      hurt(b, foe, k.range ? flying(b, foe, n) : stands ? n * TUNE.skill.halberdier.share : n, s);
    });
    return;
  }
  if (!s.mine) {
    if (!walk(s.post, 1.5)) s.state = 'stand';
    return;
  }
  const goal = aim(b, s);
  if (!walk(goal.at, goal.what === 'tower' ? 15.5 : 7)) s.state = 'take';
}

function heal(
  b: Battle,
  s: Squad,
  dt: number,
  walk: (to: Point, stop?: number) => boolean,
  blows: (() => void)[],
): void {
  // A healer on guard goes no further than his own side of the land.
  const friends = b.squads.filter(
    (q) => q.mine === s.mine && q !== s && alive(q) && (s.mine || dist(q, s.post) < 45),
  );
  const hurtOnes = friends.filter((q) => q.hp < q.max - 1 && far(b, footOf(s), s, q) < 60);
  const who = hurtOnes.sort((p, q) => p.hp / p.max - q.hp / q.max)[0] ?? nearest(s, friends);
  s.target = null;
  if (!s.mine && !hurtOnes.length) {
    if (!walk(s.post, 1.5)) s.state = 'stand';
    return;
  }
  if (!who) {
    if (!walk(FIELD.flag, 8)) s.state = 'take';
    return;
  }
  // Behind a wall that others are breaking, he waits and heals from where he is.
  if (dist(s, who) > s.range - 4 && walk(who) && s.state === 'walk') return;
  if (dist(s, who) > s.range + 6) return;
  if (who.hp >= who.max - 1) {
    s.state = 'stand';
    return;
  }
  s.state = 'heal';
  s.target = who.id;
  blows.push(() => {
    if (alive(who)) who.hp = Math.min(who.max, who.hp + HEAL * strength(s) * dt);
  });
}

/** Squads never stand in each other or in a wall. */
function spread(b: Battle, dt: number, was: readonly Point[]): void {
  const on = b.squads.filter(alive);
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const p = on[i]!;
      const q = on[j]!;
      // They close up to go through a pass, one behind the other.
      const tight = narrow(b, p) || narrow(b, q);
      const room = p.mine !== q.mine ? TUNE.room.foes : tight ? TUNE.room.pass : TUNE.room.friends;
      const d = dist(p, q);
      if (d >= room) continue;
      const push = Math.min(0.5, (room - d) * 3 * dt);
      // Only sums, products and roots: the server must reach the phone's own battle to the last digit.
      const ux = d > 0.05 ? (q.x - p.x) / d : p.id % 2 ? 1 : -1;
      const uy = d > 0.05 ? (q.y - p.y) / d : 0;
      p.x -= ux * push;
      p.y -= uy * push;
      q.x += ux * push;
      q.y += uy * push;
    }
  for (const s of on) {
    const from = was[s.id]!;
    s.x = clampTo(s.x, 6, 94);
    s.y = clampTo(s.y, 5, 141);
    if (!inWall(b, s, s)) continue;
    const { x, y } = s;
    s.y = from.y;
    if (!inWall(b, s, s)) continue;
    s.x = from.x;
    s.y = y;
    if (!inWall(b, s, s)) continue;
    // Pushed against a corner from both sides: he stays; from inside a wall he is let out.
    if (inWall(b, s, from)) s.x = x;
    else s.y = from.y;
  }
}
const inWall = (b: Battle, s: Squad, p: Point): boolean => {
  const costs = costsFor(b, footOf(s));
  return [-3, 3].some(
    (d) => costs[cellAt({ x: p.x + d, y: p.y })] !== 0 || costs[cellAt({ x: p.x, y: p.y + d })] !== 0,
  );
};
/** Something solid on both sides of him. */
function narrow(b: Battle, s: Squad): boolean {
  const costs = costsFor(b, 'foot');
  const c = cellAt(s);
  const x = colOf(c);
  const y = rowOf(c);
  const solid = (q: number, w: number) =>
    q < 0 || q >= GRID.cols || w < 0 || w >= GRID.rows || costs[cell(q, w)] !== 0;
  return (solid(x - 1, y) && solid(x + 1, y)) || (solid(x, y - 1) && solid(x, y + 1));
}

function springTrap(b: Battle, trap: Battle['traps'][number]): void {
  if (trap.sprung) return;
  const who = nearest(
    trap.at,
    b.squads.filter((s) => s.mine && alive(s)),
  );
  if (!who || dist(who, trap.at) > TUNE.trap.reach) return;
  trap.sprung = true;
  const n = TUNE.trap.hurt * (who.kind === 'cavalry' ? TUNE.trap.riders : 1);
  b.tally.trap += Math.min(n, who.hp);
  who.dazed = b.t + TUNE.trap.daze;
  who.run = 0;
  tell(b, 'trap', trap.at, { squad: who.id });
  hurt(b, who, n);
}

function burn(b: Battle, dt: number): void {
  b.fires = b.fires.filter((f) => f.until > b.t);
  const { hurt: n, wide } = TUNE.skill.sapper;
  // Two fires on one spot burn no hotter than one.
  for (const q of b.squads) {
    if (q.mine || !alive(q)) continue;
    const f = b.fires.find((p) => dist(q, p.at) < wide);
    if (f) hurt(b, q, flying(b, q, n * dt), b.squads[f.by]);
  }
}

function shoot(b: Battle): void {
  const w = b.tower;
  if (b.t < w.next) return;
  const foe = nearest(
    w.at,
    b.squads.filter((s) => s.mine !== w.mine && alive(s) && dist(s, w.at) <= TUNE.tower.range),
  );
  if (!foe) return;
  w.next = b.t + TUNE.tower.every;
  const n = flying(
    b,
    foe,
    TUNE.tower.hurt * (w.mine ? TUNE.tower.turned : 1) * (foe.kind === 'shieldbearer' ? 0.45 : 1),
  );
  if (w.mine) b.tally.towerForMe += n;
  else b.tally.towerOnMe += n;
  tell(b, 'arrow', w.at, { squad: foe.id, mine: w.mine });
  hurt(b, foe, n);
}

function take(b: Battle, dt: number): void {
  const mine = b.squads.filter((s) => s.mine && alive(s) && s.dazed <= b.t);
  const theirs = b.squads.filter((s) => !s.mine && alive(s));
  const work = (at: Point, r: number): number => {
    const hands = mine.filter((s) => s.kind !== 'hakim' && s.state !== 'fight' && dist(s, at) < r);
    return hands.length ? (hands.some((s) => s.kind === 'swordsman') ? TUNE.swordsman : 1) : 0;
  };
  const held = (at: Point, r: number = TUNE.contest) => theirs.some((q) => dist(q, at) < r);
  // The best hand at a wall sets the pace: a crowd is no faster.
  const broken = new Map<number, number>();
  for (const s of mine)
    if (s.breaks !== null)
      broken.set(s.breaks, Math.max(broken.get(s.breaks) ?? 0, s.kind === 'swordsman' ? TUNE.swordsman : 1));
  for (const [c, n] of broken) {
    const w = c === b.gate.at ? b.gate : b.walls.find((q) => q.at === c)!;
    w.hold += n * dt;
    if (w.hold >= (c === b.gate.at ? TUNE.take.gate : TUNE.take.wall)) fall(b, c);
  }
  if (!b.tower.mine) {
    const n = held(b.tower.at) ? 0 : work(b.tower.at, TUNE.nearTower);
    b.tower.hold = n ? b.tower.hold + n * dt : Math.max(0, b.tower.hold - dt);
    if (b.tower.hold >= TUNE.take.tower) {
      b.tower.mine = true;
      b.tower.next = b.t + 500;
      tell(b, 'tower', b.tower.at);
    }
  }
  const own = b.powers.theirs;
  const kept = own?.on && own.id === 'dome';
  const n = kept || held(FIELD.flag, TUNE.flagClear) ? 0 : work(FIELD.flag, TUNE.near);
  if (kept) b.flag.hold = 0;
  b.flag.hold = n ? b.flag.hold + dt : Math.max(0, b.flag.hold - dt);
}

function finish(b: Battle): void {
  // A healer alone takes no land.
  const mine = b.squads.some((s) => s.mine && alive(s) && s.kind !== 'hakim');
  const theirs = b.squads.some((s) => !s.mine && alive(s));
  if (b.flag.hold >= TUNE.take.flag || !theirs) b.won = true;
  else if ((!mine && !b.hand.length) || b.t >= TUNE.limit) b.won = false;
  if (b.won === null) return;
  if (b.won) tell(b, 'flag', FIELD.flag);
  tell(b, 'end', FIELD.flag);
}

/** At most a hundred of a larger army fight, each kind by its share; the others wait outside. */
export function pick(army: Army, most: number = MOST.men): Army {
  const all = menIn(army);
  if (all <= most) return army;
  const kinds = HAND.filter((k) => (army[k] ?? 0) > 0).map((kind) => {
    const exact = ((army[kind] ?? 0) * most) / all;
    return { kind, men: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = most - kinds.reduce((n, k) => n + k.men, 0);
  for (const k of [...kinds].sort((p, q) => q.rest - p.rest || HAND.indexOf(p.kind) - HAND.indexOf(q.kind))) {
    if (left <= 0) break;
    k.men += 1;
    left -= 1;
  }
  return Object.fromEntries(kinds.map((k) => [k.kind, k.men]));
}

export const menOf = (s: Squad): number =>
  s.hp <= 0 || s.ghost ? 0 : Math.min(s.men, Math.max(1, Math.ceil((s.hp / s.max) * s.men - 0.02)));
/** Men the attacker takes home: those on the field, and those who never went in. */
export const menHome = (b: Battle): number =>
  b.hand.reduce((n, c) => n + c.men, 0) + b.squads.filter((s) => s.mine).reduce((n, s) => n + menOf(s), 0);

export type Losses = Partial<Record<Kind, number>>;
/**
 * Who falls on the way home from a battle that was not won, by kind: a share of all who still stand, on the field or not,
 * whether he was called back or the time ran out. An ally's men are spared: the choice was not his.
 */
export function strays(b: Battle): Losses {
  if (b.won === true) return {};
  const standing: Losses = {};
  const add = (kind: Kind, n: number) => (standing[kind] = (standing[kind] ?? 0) + n);
  for (const c of b.hand) if (!c.ally) add(c.kind, c.men);
  for (const s of b.squads) if (s.mine && !s.ally && !s.ghost && alive(s)) add(s.kind, menOf(s));
  const all = menIn(standing);
  return all ? pick(standing, Math.ceil(all * ASSAULT_RETREAT)) : {};
}
/** Men the attacker has in the end, his ally's among them. */
export const menLeft = (b: Battle): number => menHome(b) - menIn(strays(b));

export interface Outcome {
  readonly won: boolean;
  /** The dead by kind, with those who fell on the way home, without the ally's. */
  readonly lost: { readonly attacker: Losses; readonly defender: Losses };
  /** How many of each ally's men still stand. */
  readonly allies: { readonly attacker: number; readonly defender: number };
}
/** What a finished battle means outside it. */
export function outcome(b: Battle): Outcome {
  const side = (mine: boolean): Losses => {
    const out: Losses = {};
    for (const s of b.squads)
      if (s.mine === mine && !s.ally && !s.ghost && menOf(s) < s.men)
        out[s.kind] = (out[s.kind] ?? 0) + s.men - menOf(s);
    return out;
  };
  const attacker = side(true);
  for (const [kind, n] of Object.entries(strays(b)) as [Kind, number][])
    if (n) attacker[kind] = (attacker[kind] ?? 0) + n;
  const ally = (mine: boolean): number =>
    b.squads.filter((s) => s.mine === mine && s.ally).reduce((n, s) => n + menOf(s), 0) +
    (mine ? b.hand.filter((c) => c.ally).reduce((n, c) => n + c.men, 0) : 0);
  return {
    won: b.won === true,
    lost: { attacker, defender: side(false) },
    allies: { attacker: ally(true), defender: ally(false) },
  };
}
