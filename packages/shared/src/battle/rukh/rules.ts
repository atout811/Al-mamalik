/**
 * The rukh: the scorpion's duel with another beast in it. `belly` stands for her wings, `claws` for her talons and `tail`
 * for her beak. Her own rule: with her wings raised, or with men in her talons, she is up in the air, where only what is
 * thrown or shot arrives in full. Whoever she carries comes back if her talons are struck in time; else she flies to her
 * nest with them and the day grows shorter. Without wings she never rises again. Pure.
 */
import type { Grade, Squad } from '../../config/den.ts';
import { RUKH, type Swoop } from '../../config/rukh.ts';
import { DUEL, type Coat, type Limb } from '../../config/scorpion.ts';
import { AFAR, CLOSE, SQUADS, type Rng } from '../den/rules.ts';
import * as her from '../scorpion/rules.ts';
import type { Blow, Duel, Lane, Struck, Weight } from '../scorpion/rules.ts';

export interface Sky extends Duel {
  /** Men in her talons, and after how many of the player's turns she is off with them. */
  carried: { readonly squad: Squad; readonly men: number; turns: number } | null;
  /** Men she flew away with for good. */
  gone: number;
}
export type SwoopBlow = Omit<Blow, 'kind' | 'right'> & { readonly kind: Swoop };
export interface Onset {
  readonly kind: Swoop;
  readonly blows: readonly SwoopBlow[];
}

export const raging = (d: Duel): boolean => d.health <= RUKH.health * DUEL.rageAt;
/** Up in the air, out of the reach of swords. */
export const high = (d: Sky): boolean => !her.off(d, 'belly') && (d.raised === 'belly' || d.carried !== null);
export const reach = (d: Sky, s: Squad): number => (high(d) && !AFAR.has(s) ? RUKH.reach : 1);
export const kindOf = (d: Duel): Swoop => (d.raised ? RUKH.blows[d.raised] : 'grab');
export const fits = (s: Squad, kind: Swoop): boolean => RUKH.fits[kind] === s;
export function weight(s: Squad, kind: Swoop): number {
  const { fit, sanad, close, far } = DUEL.front;
  return fits(s, kind) ? fit : s === 'sanad' ? sanad : CLOSE.has(s) ? close : far;
}

export function newSky(
  army: Weight & { readonly men: Partial<Record<Squad, number>> },
  coats: Readonly<Record<Limb, Coat>>,
  rng: Rng,
  health: number = RUKH.health,
): Sky {
  const picked = SQUADS.filter((s) => (army.men[s] ?? 0) > 0);
  const d = her.newDuel(picked, coats, rng, army);
  return Object.assign(d, { health: Math.min(RUKH.health, health), carried: null, gone: 0 });
}

/** With men in her talons she can only beat her wings; else never the same limb twice while she has another. */
export function raise(d: Sky, rng: Rng): void {
  if (d.carried && !her.off(d, 'belly')) d.raised = 'belly';
  else her.raise(d, rng);
}
export const targets = (d: Sky): Limb[] =>
  her.LIMBS.filter(
    (l) => !her.off(d, l) && (l === d.raised || l === d.open || (l === 'claws' && d.carried !== null)),
  );

/** How she strikes with what she has raised. In the first two turns she plays no tricks. */
export function nextAttack(d: Sky, rng: Rng): Onset {
  const kind = kindOf(d);
  const rage = raging(d);
  const between = (a: number, b: number) => a + (b - a) * rng();
  const lane = (): Lane => ([-1, 0, 1] as const)[Math.floor(rng() * 3)] ?? 0;
  const tell = RUKH.tell[kind] * (rage ? DUEL.rush : 1);
  if (kind === 'gust') return { kind, blows: [{ kind, lane: 0, at: between(1400, 2600) + tell, tell }] };
  if (kind === 'grab') {
    const tricks = d.turn > 2 && rng() < RUKH.circles[rage ? 1 : 0];
    const hold = between(1100, 2100);
    const at = hold + (tricks ? between(520, 900) : 0) + tell;
    return { kind, blows: [{ kind, lane: lane(), at, tell, ...(tricks ? { feint: hold } : {}) }] };
  }
  const blows: SwoopBlow[] = [];
  let t = between(900, 1600);
  for (let i = 0; i < RUKH.pecks; i++) {
    t += tell;
    blows.push({ kind, lane: lane(), at: t, tell });
    t += between(RUKH.between[0], RUKH.between[1]);
  }
  return { kind, blows };
}

/** Men lost to a blow. The talons take them up with her, if she can fly at all. Changes `d`. */
export function takeBlow(d: Sky, blow: SwoopBlow, grade: Grade): Record<Squad, number> {
  const { kind } = blow;
  const { front } = her.ranks(d);
  const share =
    grade === 'miss' ? 1 : grade === 'ok' ? DUEL.okShare : fits(front, kind) ? 0 : DUEL.front.leak;
  const lost = Object.fromEntries(SQUADS.map((s) => [s, 0])) as Record<Squad, number>;
  let left = Math.round(her.scaled(d, RUKH.blow[kind]) * weight(front, kind) * share);
  if (kind === 'grab' && d.raised === 'claws' && !her.off(d, 'belly')) {
    const men = Math.min(left, d.men[front]);
    d.men[front] -= men;
    lost[front] = men;
    if (men > 0) d.carried = { squad: front, men, turns: RUKH.carries };
    return lost;
  }
  for (let n = 0; left > 0 && her.total(d) > 0; n++, left--) {
    // The wind takes from every squad in turn, a peck from whoever stands in front.
    const all = d.picked.filter((s) => d.men[s] > 0);
    const s = kind === 'gust' ? (all[n % all.length] as Squad) : her.ranks(d).front;
    d.men[s] -= 1;
    lost[s] += 1;
    d.wounded += DUEL.wounded;
  }
  return lost;
}

/** After her last blow, as with the scorpion: whoever is made for it catches the limb. Then she raises the next one. */
export function endAttack(
  d: Sky,
  attack: { readonly kind: Swoop },
  grades: readonly Grade[],
  rng: Rng,
): Limb | null {
  const was = d.raised;
  const held =
    was !== null &&
    !grades.includes('miss') &&
    fits(her.ranks(d).front, attack.kind) &&
    her.total(d) > 0 &&
    // With a catch of her own she is up and away.
    d.carried?.turns !== RUKH.carries;
  d.open = held ? was : null;
  if (held && grades.every((g) => g === 'perfect'))
    d.parts[was].layers = Math.max(0, d.parts[was].layers - 1);
  raise(d, rng);
  return d.open;
}
export function lieDown(d: Sky, rng: Rng): void {
  d.stopped = false;
  d.open = d.raised && !her.off(d, d.raised) ? d.raised : null;
  raise(d, rng);
}

export interface Landed extends Struck {
  /** Men who fell out of her talons, and how many of them stand at once. */
  readonly freed: { readonly squad: Squad; readonly men: number; readonly up: number } | null;
}
/** The player's blow. Whoever throws at her talons while she carries men brings them back. */
export function strike(d: Sky, s: Squad, limb: Limb | null, grades: readonly Grade[]): Landed {
  const arrives = reach(d, s);
  const hit = her.strike(d, s, limb, grades, 1, arrives);
  const grade: Grade = grades.every((g) => g === 'perfect')
    ? 'perfect'
    : grades.includes('miss')
      ? 'miss'
      : 'ok';
  const struck = s !== 'balsam' && limb === 'claws' && arrives === 1 && grade !== 'miss';
  // Without her wings, or at her end, she lets go of them as well.
  if (!d.carried || !(struck || her.off(d, 'belly') || d.health <= 0)) return { ...hit, freed: null };
  const { squad, men } = d.carried;
  const up = Math.round(men * RUKH.freed[grade]);
  d.men[squad] += up;
  d.wounded += men - up;
  d.carried = null;
  return { ...hit, freed: { squad, men, up } };
}
/** After the player's turn and the fire: true if she has just flown off with the men she held. */
export function carryOff(d: Sky): boolean {
  if (!d.carried || d.health <= 0 || --d.carried.turns > 0) return false;
  d.gone += d.carried.men;
  d.carried = null;
  d.turn = Math.min(DUEL.sunset, d.turn + RUKH.away);
  return true;
}
