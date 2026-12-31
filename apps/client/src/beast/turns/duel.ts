/**
 * Trial: the scorpion fought in turns. She raises the limb she will strike with; the player picks a squad and lands its
 * blow by hand, on that limb or on the one he caught before; then he raises the shields by hand. A coat over a limb
 * comes off layer by layer, each kind to its own weapons, and whoever strikes from close by stands in front for her
 * blow. At sunset she goes. Only rules and numbers here: no drawing, no clock. All times are milliseconds.
 */
export type Squad = 'sanad' | 'sakhr' | 'haddam' | 'barq' | 'balsam' | 'shoela' | 'watar';
export type Grade = 'perfect' | 'ok' | 'miss';
/** What she strikes with, and what can be stripped and broken. */
export type Limb = 'tail' | 'claws' | 'belly';
export type Coat = 'stone' | 'fur' | 'thorn';
export type Lane = -1 | 0 | 1;
export type AttackKind = 'sting' | 'claw' | 'dive';

/** All seven, the ones who would rather stand in front first. */
export const SQUADS: readonly Squad[] = ['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar'];
export const LIMBS: readonly Limb[] = ['tail', 'claws', 'belly'];
/** They strike from close by, and so they stand in front afterwards. */
export const CLOSE: ReadonlySet<Squad> = new Set(['sanad', 'sakhr', 'haddam', 'barq']);
/** How many of them come along. */
export const PICKS = 3;

export const DUEL = {
  health: 700,
  /** Her turns until the sun is down. */
  sunset: 14,
  men: 20,
  /** Fewer than this in all: the army breaks. */
  breaks: 8,
  /** She rages below this share of her health. */
  rageAt: 0.45,
  guard: {
    /** A tap this long before the blow, or this long after it lands, still counts. */
    perfectBefore: 150,
    okBefore: 380,
    after: 100,
    /** How long the shields stay up, and how long the arms are down after a tap that met nothing. */
    up: 380,
    lock: 850,
    lockMore: 250,
    lockMost: 1350,
    lockGood: 220,
    /** Extra time after the shields closed ranks. */
    braced: 60,
  },
  /** Men lost to one blow that nobody stopped. */
  blow: { sting: 14, claw: 7, dive: 16 },
  okShare: 0.45,
  /** Whom each attack suits, and how much of a blow falls on whoever stands in front. */
  front: {
    fits: { sting: 'sanad', claw: 'haddam', dive: 'sakhr' },
    fit: 0.4,
    sanad: 0.7,
    close: 1,
    far: 1.25,
    /** Share of it that gets through even a perfect guard when the front line is not made for it. */
    leak: 0.2,
  },
  /** Share of the fallen who can still get up. */
  wounded: 0.8,
  /** While Balsam lives, so many get up after each of the player's turns. */
  nurse: 4,
  /** Layers of each coat, and what the squads take off with a perfect hand. */
  coats: {
    layers: { stone: 3, fur: 2, thorn: 2 },
    off: {
      sanad: { stone: 1, fur: 0, thorn: 0 },
      sakhr: { stone: 1, fur: 1, thorn: 2 },
      haddam: { stone: 3, fur: 1, thorn: 0 },
      barq: { stone: 1, fur: 1, thorn: 0 },
      balsam: { stone: 0, fur: 0, thorn: 0 },
      shoela: { stone: 0, fur: 3, thorn: 1 },
      watar: { stone: 0, fur: 1, thorn: 3 },
    },
    /** Share of a blow that goes through a coat, and through the coat of a limb that is held. */
    through: 0.3,
    held: 0.6,
  },
  /** What a bare limb takes before it is off for good. */
  limb: 230,
  /** Time from the sign that a blow is coming to the blow itself: a ring closes on the shields all that while. */
  tell: { sting: 700, left: 740, right: 620, dive: 760 },
  /** What is left of it when she rages. */
  rush: 0.8,
  strike: {
    sanad: 3,
    watar: 4.1,
    haddam: 4.2,
    sakhr: 4,
    barq: 4.2,
    shoela: 2.4,
    balsam: 0,
    quality: { perfect: 1, ok: 0.85, miss: 0.5 },
    /** On a limb that was caught; the horses make the most of it. */
    open: 1.6,
    openBarq: 2,
    rally: { perfect: 2.4, ok: 1.8, miss: 1 },
    /** Fire that stays on her: how many of her turns, and what it takes each time from a full squad. */
    burn: { perfect: { turns: 3, hit: 22 }, ok: { turns: 2, hit: 16 } },
    /** Riders she catches when they come too slowly. */
    swatted: 2,
  },
  beat: { perfect: 95, ok: 190 },
  /** Drawing the bow; then a ring closes on her chest, and the fingers let go as it shuts. */
  bow: { full: 800, tired: 5200, ring: 660, perfect: 110, late: 130, ok: 260 },
  /** How near the gold mark on her is a perfect throw (anywhere else on her is a fair one), and how long an arm holds. */
  spear: { mark: 24, tired: 6000 },
  pot: { perfect: 30, flight: 620, tired: 7000 },
  /** The gallop: what a tap adds, what is lost in a second, how fast is fast. Then hands off, and one tap as they hit. */
  ride: {
    run: 2000,
    tap: 0.13,
    slack: 0.16,
    perfect: 0.8,
    ok: 0.45,
    dash: 1100,
    grace: 380,
    hit: { perfect: 110, ok: 230 },
  },
  /** One wounded man after another calls, each for this long. */
  tend: { every: 230, stay: 800, most: 12 },
} as const;

export interface Blow {
  readonly kind: AttackKind;
  readonly lane: Lane;
  /** Which claw. */
  readonly right?: boolean;
  /** When it lands, from the start of her turn. */
  readonly at: number;
  /** How long before that the true sign shows. */
  readonly tell: number;
  /** When she pretends to strike before it, if she does. */
  readonly feint?: number;
}
export interface Attack {
  readonly kind: AttackKind;
  readonly blows: readonly Blow[];
}
export interface Part {
  readonly coat: Coat;
  layers: number;
  /** What it still takes; at zero it is off. */
  life: number;
}
export interface Duel {
  health: number;
  readonly picked: readonly Squad[];
  readonly men: Record<Squad, number>;
  /** Fallen men who can still get up. */
  wounded: number;
  /** Turns the player has taken. */
  turn: number;
  readonly parts: Readonly<Record<Limb, Part>>;
  /** What she will strike with next; null: nothing is left but her weight. */
  raised: Limb | null;
  /** The limb the front line caught, or that has just lost its coat. */
  open: Limb | null;
  /** Who stands in front. */
  lead: Squad;
  braced: boolean;
  /** Her attack is broken off: she loses this turn. */
  stopped: boolean;
  burn: { turns: number; hit: number };
  /** What each squad set out with. */
  readonly full: Readonly<Record<Squad, number>>;
  /** An army of any make: how much the size of a squad tells, and its men against the usual sixty. */
  readonly free: { readonly per: number; readonly grow: number; readonly scale: number } | null;
}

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

const none = (): Record<Squad, number> => ({
  sanad: 0,
  sakhr: 0,
  haddam: 0,
  barq: 0,
  balsam: 0,
  shoela: 0,
  watar: 0,
});

/** Which limb wears which coat: one of six ways, the same for everybody in a season. */
export function coatsOf(season: number): Record<Limb, Coat> {
  const ways = [
    ['thorn', 'stone', 'fur'],
    ['stone', 'fur', 'thorn'],
    ['fur', 'thorn', 'stone'],
    ['thorn', 'fur', 'stone'],
    ['fur', 'stone', 'thorn'],
    ['stone', 'thorn', 'fur'],
  ] as const;
  const [tail, claws, belly] = ways[((Math.floor(season) % 6) + 6) % 6] ?? ways[0];
  return { tail, claws, belly };
}

export function newDuel(
  picked: readonly Squad[] = ['sanad', 'haddam', 'watar'],
  coats: Readonly<Record<Limb, Coat>> = coatsOf(0),
  rng: Rng = seeded(1),
  army?: { readonly men: Partial<Record<Squad, number>>; readonly per: number; readonly grow: number },
): Duel {
  const part = (limb: Limb): Part => ({
    coat: coats[limb],
    layers: DUEL.coats.layers[coats[limb]],
    life: DUEL.limb,
  });
  const mine = SQUADS.filter((s) => picked.includes(s));
  const full = { ...none(), ...(army?.men ?? Object.fromEntries(picked.map((s) => [s, DUEL.men]))) };
  const sum = SQUADS.reduce((n, s) => n + full[s], 0);
  const d: Duel = {
    health: DUEL.health,
    picked: mine,
    men: { ...full },
    full,
    free: army ? { per: army.per, grow: army.grow, scale: sum / (DUEL.men * PICKS) } : null,
    wounded: 0,
    turn: 0,
    parts: { tail: part('tail'), claws: part('claws'), belly: part('belly') },
    raised: null,
    open: null,
    lead: mine[0] ?? 'sanad',
    braced: false,
    stopped: false,
    burn: { turns: 0, hit: 0 },
  };
  raise(d, rng);
  return d;
}

export const total = (d: Duel): number => SQUADS.reduce((n, s) => n + d.men[s], 0);
/** How much a squad weighs: 1 for a full one. In a free army twice the men are not twice as strong. */
export const might = (d: Duel, s: Squad): number =>
  d.free ? (d.men[s] / d.free.per) ** d.free.grow : d.men[s] / DUEL.men;
const scaled = (d: Duel, n: number): number => n * (d.free?.scale ?? 1);
export const off = (d: Duel, limb: Limb): boolean => d.parts[limb].life <= 0;
/** Who stands in front now, and who behind on her left and right. */
export function ranks(d: Duel): { front: Squad; sides: readonly Squad[] } {
  const front = d.men[d.lead] > 0 ? d.lead : (d.picked.find((s) => d.men[s] > 0) ?? d.lead);
  return { front, sides: d.picked.filter((s) => s !== front) };
}
/** Balsam has nothing to do while nobody can be helped. */
export const canAct = (d: Duel, s: Squad): boolean => d.men[s] > 0 && (s !== 'balsam' || d.wounded >= 1);
export const raging = (d: Duel): boolean => d.health <= DUEL.health * DUEL.rageAt;
export const outcome = (d: Duel): 'won' | 'lost' | 'night' | null =>
  d.health <= 0 ? 'won' : total(d) < scaled(d, DUEL.breaks) ? 'lost' : d.turn >= DUEL.sunset ? 'night' : null;

/** She shows what comes next: never the limb she has just used, while she has another. */
export function raise(d: Duel, rng: Rng): void {
  const left = LIMBS.filter((l) => !off(d, l));
  const pool = left.length > 1 ? left.filter((l) => l !== d.raised) : left;
  d.raised = pool[Math.floor(rng() * pool.length)] ?? null;
}
/** What the player may strike: the raised limb, and the one that lies open. */
export const targets = (d: Duel): Limb[] =>
  LIMBS.filter((l) => !off(d, l) && (l === d.raised || l === d.open));

const KIND = { tail: 'sting', claws: 'claw', belly: 'dive' } as const;
export const attackOf = (d: Duel): AttackKind => (d.raised ? KIND[d.raised] : 'dive');

/** How she strikes with what she has raised. In the first two turns she plays no tricks. */
export function nextAttack(d: Duel, rng: Rng): Attack {
  const rage = raging(d);
  const between = (a: number, b: number) => a + (b - a) * rng();
  const lane = (): Lane => ([-1, 0, 1] as const)[Math.floor(rng() * 3)] ?? 0;
  const kind = attackOf(d);
  const haste = rage ? DUEL.rush : 1;
  if (kind === 'sting') {
    const tricks = d.turn > 2 && rng() < (rage ? 0.6 : 0.45);
    const hold = between(1000, 2000);
    const tell = DUEL.tell.sting * haste;
    const at = hold + (tricks ? between(520, 900) : 0) + tell;
    return { kind, blows: [{ kind, lane: lane(), at, tell, ...(tricks ? { feint: hold } : {}) }] };
  }
  if (kind === 'claw') {
    const blows: Blow[] = [];
    let t = between(900, 1500);
    let right = rng() < 0.5;
    for (let i = 0; i < 2; i++) {
      const tell = (right ? DUEL.tell.right : DUEL.tell.left) * haste;
      t += tell;
      blows.push({ kind, lane: right ? 1 : -1, right, at: t, tell });
      t += between(420, 820);
      right = rng() < 0.75 ? !right : right;
    }
    return { kind, blows };
  }
  const tell = DUEL.tell.dive * haste;
  return { kind, blows: [{ kind, lane: 0, at: between(1900, 3300) + tell, tell }] };
}

/** `late` is the tap's time minus the blow's: negative is early. No tap: null. */
export function judge(late: number | null, braced = false): Grade {
  const g = DUEL.guard;
  if (late === null || late > g.after) return 'miss';
  if (late >= -g.perfectBefore - (braced ? g.braced : 0)) return 'perfect';
  return late >= -g.okBefore ? 'ok' : 'miss';
}

/** How long the shields stay down after a tap; `wasted` counts taps in a row that met no blow, this one too. */
export const lockAfter = (wasted: number): number =>
  Math.min(DUEL.guard.lockMost, DUEL.guard.lock + DUEL.guard.lockMore * Math.max(0, wasted - 1));

/** Whether the front line is made for this attack. */
export const fits = (s: Squad, kind: AttackKind): boolean => DUEL.front.fits[kind] === s;
/** How hard this attack falls on a squad in front, against a full blow. */
export function weight(s: Squad, kind: AttackKind): number {
  const { fit, sanad, close, far } = DUEL.front;
  return fits(s, kind) ? fit : s === 'sanad' ? sanad : CLOSE.has(s) ? close : far;
}

/** Men lost to a blow: the front line first, and those behind it only when nobody is left there. Changes `d`. */
export function takeBlow(d: Duel, blow: Blow, grade: Grade): Record<Squad, number> {
  const { front } = ranks(d);
  const share =
    grade === 'miss' ? 1 : grade === 'ok' ? DUEL.okShare : fits(front, blow.kind) ? 0 : DUEL.front.leak;
  const lost = none();
  let left = Math.round(scaled(d, DUEL.blow[blow.kind]) * weight(front, blow.kind) * share);
  for (; left > 0 && total(d) > 0; left--) {
    const s = ranks(d).front;
    d.men[s] -= 1;
    lost[s] += 1;
    d.wounded += DUEL.wounded;
  }
  return lost;
}

/**
 * After her last blow. Whoever is made for the attack catches the limb if no blow got through, and a perfect guard
 * tears a layer off it. Then she raises the next one.
 */
export function endAttack(d: Duel, attack: Attack, grades: readonly Grade[], rng: Rng): Limb | null {
  const was = d.raised;
  const held = was !== null && !grades.includes('miss') && fits(ranks(d).front, attack.kind) && total(d) > 0;
  d.open = held ? was : null;
  if (held && grades.every((g) => g === 'perfect'))
    d.parts[was].layers = Math.max(0, d.parts[was].layers - 1);
  raise(d, rng);
  return d.open;
}

/** Instead of her attack: what was struck out of it lies open, if it is still on her. */
export function lieDown(d: Duel, rng: Rng): void {
  d.stopped = false;
  d.open = d.raised && !off(d, d.raised) ? d.raised : null;
  raise(d, rng);
}

/** One hand-timed beat (axes falling, swords on shields). */
export function beat(off: number | null): Grade {
  if (off === null) return 'miss';
  const a = Math.abs(off);
  return a <= DUEL.beat.perfect ? 'perfect' : a <= DUEL.beat.ok ? 'ok' : 'miss';
}

export interface Struck {
  readonly damage: number;
  readonly raised: Record<Squad, number>;
  /** Layers that came off, and whether the limb is bare now or came off itself. */
  readonly layers: number;
  readonly bared: boolean;
  readonly broken: boolean;
  /** It went into a coat. */
  readonly coated: boolean;
  /** Riders lost in a slow charge. */
  readonly swatted: number;
}

/** Up to `n` of the fallen get up, where most are missing. */
function lift(d: Duel, n: number): Record<Squad, number> {
  const up = none();
  for (let i = Math.min(Math.floor(d.wounded), n); i > 0; i--) {
    const s = [...d.picked].sort((a, b) => d.full[b] - d.men[b] - (d.full[a] - d.men[a]))[0];
    if (!s || d.men[s] >= d.full[s]) break;
    d.men[s] += 1;
    up[s] += 1;
    d.wounded -= 1;
  }
  return up;
}

/** What a blow of this quality would do. */
export function worth(d: Duel, squad: Squad, limb: Limb | null, q: number) {
  const { coats, strike: rule } = DUEL;
  const part = limb && d.parts[limb];
  const coated = !!part && part.layers > 0;
  const open = limb !== null && limb === d.open;
  const through = !coated ? 1 : open ? coats.held : coats.through;
  const more = !open ? 1 : squad === 'barq' ? rule.openBarq : rule.open;
  // A handful of men cannot strip what a squad can.
  const few = d.free ? Math.min(1, 1.3 * might(d, squad)) : 1;
  return {
    damage: Math.round(DUEL.men * might(d, squad) * rule[squad] * q * through * more),
    layers:
      part && q > rule.quality.miss
        ? Math.min(part.layers, Math.round(coats.off[squad][part.coat] * q * few))
        : 0,
    coated,
  };
}

/** The player's blow with one squad. Changes `d`; the limb that lay open closes, unless Balsam only heals. */
export function strike(d: Duel, squad: Squad, limb: Limb | null, grades: readonly Grade[]): Struck {
  const { quality, rally, burn, swatted: caught } = DUEL.strike;
  d.turn += 1;
  d.braced = squad === 'sanad';
  if (CLOSE.has(squad)) d.lead = squad;
  if (squad === 'balsam')
    return { damage: 0, raised: none(), layers: 0, bared: false, broken: false, coated: false, swatted: 0 };
  const q = grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const w = worth(d, squad, limb, q);
  const damage = Math.min(d.health, w.damage);
  d.health -= damage;
  d.open = null;
  let bared = false;
  let broken = false;
  const part = limb && d.parts[limb];
  if (part) {
    part.layers -= w.layers;
    if (!w.coated) part.life = Math.max(0, part.life - damage);
    bared = w.coated && part.layers === 0;
    broken = part.life <= 0;
    if (limb === d.raised && (bared || broken)) d.stopped = true;
  }
  const raised =
    squad === 'sanad'
      ? lift(
          d,
          Math.round(scaled(d, d.free ? might(d, squad) : 1) * grades.reduce((n, g) => n + rally[g], 0)),
        )
      : none();
  if (squad === 'shoela' && grades[0] && grades[0] !== 'miss') {
    const { turns, hit } = burn[grades[0]];
    d.burn = { turns: Math.max(turns, d.burn.turns), hit: Math.round(hit * might(d, squad)) };
  }
  let swatted = 0;
  if (squad === 'barq' && grades[0] === 'miss') {
    swatted = Math.min(Math.round(scaled(d, caught)), d.men.barq);
    d.men.barq -= swatted;
    d.wounded += swatted * DUEL.wounded;
  }
  return { damage, raised, layers: w.layers, bared, broken, coated: w.coated, swatted };
}

/** While Balsam lives, a few get up after every blow of the others. */
export const nurse = (d: Duel): Record<Squad, number> =>
  d.men.balsam > 0
    ? lift(d, Math.round(scaled(d, DUEL.nurse) * (d.free ? Math.min(1.3, might(d, 'balsam')) : 1)))
    : none();

/** How many call for Balsam's hand in one turn. */
export const calls = (d: Duel): number =>
  d.free
    ? Math.max(3, Math.round(scaled(d, DUEL.tend.most) * Math.min(1.2, might(d, 'balsam'))))
    : DUEL.tend.most;
/** Balsam's hand on one fallen man. False when he is past help. */
export function tend(d: Duel, squad: Squad): boolean {
  if (d.wounded < 1 || d.men[squad] >= d.full[squad]) return false;
  d.wounded -= 1;
  d.men[squad] += 1;
  return true;
}

/** The fire takes its share before she moves. */
export function burnTick(d: Duel): number {
  if (d.burn.turns <= 0) return 0;
  d.burn.turns -= 1;
  const hit = Math.min(d.health, d.burn.hit);
  d.health -= hit;
  return hit;
}
