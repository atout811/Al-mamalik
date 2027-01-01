/**
 * The scorpion fought in turns. She raises the limb she will strike with; the player picks a squad and lands its
 * blow by hand, on that limb or on the one he caught before; then he raises the shields by hand. A coat over a limb
 * comes off layer by layer, each kind to its own weapons, and whoever strikes from close by stands in front for her
 * blow. At sunset she goes. Pure: the same setup, seed and orders always end the same way (`orders.ts`).
 */
import type { Grade, Squad } from '../../config/den.ts';
import { DUEL, PICKS, type AttackKind, type Coat, type Limb } from '../../config/scorpion.ts';
import { CLOSE, seeded, SQUADS, type Rng } from '../den/rules.ts';

export { CLOSE, judge, lockAfter, seeded, SQUADS, type Rng } from '../den/rules.ts';
export type { Grade, Squad } from '../../config/den.ts';
export type Lane = -1 | 0 | 1;

export const LIMBS: readonly Limb[] = ['tail', 'claws', 'belly'];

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
/** How the size of a squad tells: `per` men are worth 1, more of them less each, and no squad is worth more than `most`. */
export interface Weight {
  readonly per: number;
  readonly grow: number;
  readonly most?: number | undefined;
}
interface Free extends Weight {
  readonly scale: number;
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
  /** An army of any make, and its men against the usual sixty. */
  readonly free: Free | null;
  /** Only in the corridor of the dome: every limb can be struck; her next blows hurt nobody. */
  wide?: true;
  domed?: true;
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
  army?: Weight & { readonly men: Partial<Record<Squad, number>> },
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
    free: army ? { per: army.per, grow: army.grow, most: army.most, scale: sum / (DUEL.men * PICKS) } : null,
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
  d.free ? Math.min(d.free.most ?? Infinity, (d.men[s] / d.free.per) ** d.free.grow) : d.men[s] / DUEL.men;
export const scaled = (d: Duel, n: number): number => n * (d.free?.scale ?? 1);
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
  LIMBS.filter((l) => !off(d, l) && (d.wide || l === d.raised || l === d.open));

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
  if (d.domed) return lost;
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

/** What a blow of this quality would do. `arrives`: how much of it reaches the limb at all. */
export function worth(d: Duel, squad: Squad, limb: Limb | null, q: number, arrives = 1) {
  const { coats, strike: rule } = DUEL;
  const part = limb && d.parts[limb];
  const coated = !!part && part.layers > 0;
  const open = limb !== null && limb === d.open;
  const through = !coated ? 1 : open ? coats.held : coats.through;
  const more = !open ? 1 : squad === 'barq' ? rule.openBarq : rule.open;
  // A handful of men cannot strip what a squad can.
  const few = d.free ? Math.min(1, 1.3 * might(d, squad)) : 1;
  return {
    damage: Math.round(DUEL.men * might(d, squad) * rule[squad] * q * through * more * arrives),
    layers:
      part && q > rule.quality.miss
        ? Math.min(part.layers, Math.round(coats.off[squad][part.coat] * q * few * arrives))
        : 0,
    coated,
  };
}

/**
 * The player's blow with one squad. Changes `d`; the limb that lay open closes, unless Balsam only heals. `share`: only in
 * the reaper's corridor, what gets past those who stand before her. `arrives`: only for the rukh, while she is in the air.
 */
export function strike(
  d: Duel,
  squad: Squad,
  limb: Limb | null,
  grades: readonly Grade[],
  share = 1,
  arrives = 1,
): Struck {
  const { quality, rally, burn, swatted: caught } = DUEL.strike;
  d.turn += 1;
  d.braced = squad === 'sanad';
  if (CLOSE.has(squad)) d.lead = squad;
  if (squad === 'balsam')
    return { damage: 0, raised: none(), layers: 0, bared: false, broken: false, coated: false, swatted: 0 };
  const q = (share * grades.reduce((n, g) => n + quality[g], 0)) / Math.max(1, grades.length);
  const w = worth(d, squad, limb, q, arrives);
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
