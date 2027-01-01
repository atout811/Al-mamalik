/**
 * The rukh, fought in turns with the army, the hand and the coats of the scorpion. Her own rule: with her wings raised,
 * or with men in her talons, she is up in the air, where only what is thrown or shot reaches her in full. Whoever she
 * carries comes back if her talons are struck in time. Without wings she never rises again. Pure.
 */
import type { Grade, Squad } from '../../config/den.ts';
import { RUKH, type Swoop, type Wing } from '../../config/rukh.ts';
import { DUEL, HUNT, type Coat } from '../../config/scorpion.ts';
import { AFAR, CLOSE, SQUADS, type Rng } from '../den/rules.ts';

export const WINGS: readonly Wing[] = ['wings', 'talons', 'beak'];
export interface Gust {
  readonly kind: Swoop;
  readonly blows: readonly { readonly at: number; readonly tell: number; readonly feint?: number }[];
}
export interface Sky {
  health: number;
  readonly picked: readonly Squad[];
  readonly full: Readonly<Record<Squad, number>>;
  readonly men: Record<Squad, number>;
  readonly scale: number;
  wounded: number;
  turn: number;
  readonly parts: Readonly<Record<Wing, { readonly coat: Coat; layers: number; life: number }>>;
  raised: Wing | null;
  open: Wing | null;
  lead: Squad;
  braced: boolean;
  stopped: boolean;
  burn: { turns: number; hit: number };
  carried: { readonly squad: Squad; men: number; turns: number } | null;
  /** Men she flew away with for good. */
  gone: number;
}

const none = () => Object.fromEntries(SQUADS.map((s) => [s, 0])) as Record<Squad, number>;
export const total = (d: Sky): number => SQUADS.reduce((n, s) => n + d.men[s], 0);
export const off = (d: Sky, w: Wing): boolean => d.parts[w].life <= 0;
export const might = (d: Sky, s: Squad): number => Math.min(HUNT.most, (d.men[s] / HUNT.squad) ** HUNT.grow);
export const front = (d: Sky): Squad =>
  d.men[d.lead] > 0 ? d.lead : (d.picked.find((s) => d.men[s] > 0) ?? d.lead);
export const canAct = (d: Sky, s: Squad): boolean => d.men[s] > 0 && (s !== 'balsam' || d.wounded >= 1);
export const raging = (d: Sky): boolean => d.health <= RUKH.health * DUEL.rageAt;
export const outcome = (d: Sky) =>
  d.health <= 0 ? 'won' : total(d) < d.scale * DUEL.breaks ? 'lost' : d.turn >= RUKH.sunset ? 'night' : null;
/** Up in the air, out of the reach of swords. */
export const high = (d: Sky): boolean => !off(d, 'wings') && (d.raised === 'wings' || d.carried !== null);

export function newSky(
  army: readonly { readonly squad: Squad; readonly men: number }[],
  coats: Readonly<Record<Wing, Coat>>,
  rng: Rng,
  health: number = RUKH.health,
): Sky {
  const full = { ...none(), ...Object.fromEntries(army.map((t) => [t.squad, t.men])) };
  const picked = SQUADS.filter((s) => full[s] > 0);
  const part = (w: Wing) => ({ coat: coats[w], layers: DUEL.coats.layers[coats[w]], life: DUEL.limb });
  const d: Sky = {
    health: Math.min(RUKH.health, health),
    picked,
    full,
    men: { ...full },
    scale: SQUADS.reduce((n, s) => n + full[s], 0) / 60,
    wounded: 0,
    turn: 0,
    parts: { wings: part('wings'), talons: part('talons'), beak: part('beak') },
    raised: null,
    open: null,
    lead: picked[0] ?? 'sanad',
    braced: false,
    stopped: false,
    burn: { turns: 0, hit: 0 },
    carried: null,
    gone: 0,
  };
  raise(d, rng);
  return d;
}

/** With men in her talons she can only beat her wings; else never the same limb twice while she has another. */
export function raise(d: Sky, rng: Rng): void {
  if (d.carried && !off(d, 'wings')) {
    d.raised = 'wings';
    return;
  }
  const left = WINGS.filter((w) => !off(d, w));
  const pool = left.length > 1 ? left.filter((w) => w !== d.raised) : left;
  d.raised = pool[Math.floor(rng() * pool.length)] ?? null;
}
export const targets = (d: Sky): Wing[] =>
  WINGS.filter((w) => !off(d, w) && (w === d.raised || w === d.open || (w === 'talons' && !!d.carried)));
export const kindOf = (d: Sky): Swoop =>
  d.raised === 'wings' ? 'gust' : d.raised === 'beak' ? 'peck' : 'grab';

export function nextSwoop(d: Sky, rng: Rng): Gust {
  const kind = kindOf(d);
  const rage = raging(d);
  const between = (a: number, b: number) => a + (b - a) * rng();
  const tell = RUKH.tell[kind] * (rage ? DUEL.rush : 1);
  if (kind === 'gust') return { kind, blows: [{ at: between(1400, 2600) + tell, tell }] };
  if (kind === 'grab') {
    const tricks = d.turn > 2 && rng() < RUKH.circles[rage ? 1 : 0];
    const hold = between(1100, 2100);
    return {
      kind,
      blows: [
        { at: hold + (tricks ? between(520, 900) : 0) + tell, tell, ...(tricks ? { feint: hold } : {}) },
      ],
    };
  }
  let t = between(900, 1600);
  return {
    kind,
    blows: Array.from({ length: RUKH.pecks }, () => {
      t += tell;
      const at = t;
      t += between(RUKH.between[0], RUKH.between[1]);
      return { at, tell };
    }),
  };
}

export const fits = (s: Squad, kind: Swoop): boolean => RUKH.fits[kind] === s;
export function weight(s: Squad, kind: Swoop): number {
  const f = DUEL.front;
  return fits(s, kind) ? f.fit : s === 'sanad' ? f.sanad : CLOSE.has(s) ? f.close : f.far;
}
function fall(d: Sky, s: Squad, n: number): number {
  const down = Math.min(n, d.men[s]);
  d.men[s] -= down;
  return down;
}

/** The shields against all of her blows, and what follows from it; then she raises the next limb. */
export function endure(d: Sky, swoop: Gust, grades: readonly Grade[], rng: Rng): void {
  const was = d.raised;
  const flies = !off(d, 'wings');
  swoop.blows.forEach((_, i) => {
    const grade = grades[i] ?? 'miss';
    const lead = front(d);
    const share =
      grade === 'miss' ? 1 : grade === 'ok' ? DUEL.okShare : fits(lead, swoop.kind) ? 0 : DUEL.front.leak;
    let left = Math.round(RUKH.blow[swoop.kind] * d.scale * weight(lead, swoop.kind) * share);
    if (swoop.kind === 'grab' && flies && was === 'talons') {
      const men = fall(d, lead, left);
      if (men > 0) d.carried = { squad: lead, men, turns: RUKH.carries };
      return;
    }
    for (let n = 0; left > 0 && total(d) > 0; n++) {
      // The wind takes from every squad in turn, a peck from whoever stands in front.
      const all = d.picked.filter((s) => d.men[s] > 0);
      const s = swoop.kind === 'gust' ? (all[n % all.length] as Squad) : front(d);
      left -= fall(d, s, 1);
      d.wounded += DUEL.wounded;
    }
  });
  const held = was !== null && !grades.includes('miss') && fits(front(d), swoop.kind) && total(d) > 0;
  d.open = held ? was : null;
  if (held && grades.every((g) => g === 'perfect'))
    d.parts[was].layers = Math.max(0, d.parts[was].layers - 1);
  raise(d, rng);
}
export function lieDown(d: Sky, rng: Rng): void {
  d.stopped = false;
  d.open = d.raised && !off(d, d.raised) ? d.raised : null;
  raise(d, rng);
}

function lift(d: Sky, n: number): void {
  for (let i = Math.min(Math.floor(d.wounded), n); i > 0; i--) {
    const s = [...d.picked].sort((a, b) => d.full[b] - d.men[b] - (d.full[a] - d.men[a]))[0];
    if (!s || d.men[s] >= d.full[s]) break;
    d.men[s] += 1;
    d.wounded -= 1;
  }
}

/** How much of a blow arrives: everything from afar, little from close by while she is up. */
export const reach = (d: Sky, s: Squad): number => (high(d) && !AFAR.has(s) ? RUKH.reach : 1);
export function worth(d: Sky, s: Squad, limb: Wing | null, q: number) {
  const { coats, strike: rule } = DUEL;
  const part = limb && d.parts[limb];
  const coated = !!part && part.layers > 0;
  const open = limb !== null && limb === d.open;
  const through = !coated ? 1 : open ? coats.held : coats.through;
  const more = !open ? 1 : s === 'barq' ? rule.openBarq : rule.open;
  const arrives = reach(d, s);
  return {
    damage: Math.round(DUEL.men * might(d, s) * rule[s] * q * through * more * arrives),
    layers:
      part && q > rule.quality.miss
        ? Math.min(
            part.layers,
            Math.round(coats.off[s][part.coat] * q * arrives * Math.min(1, 1.3 * might(d, s))),
          )
        : 0,
    coated,
  };
}

/** The player's blow. Whoever throws at the talons while she carries men brings them back. */
export function strike(d: Sky, s: Squad, limb: Wing | null, grades: readonly Grade[]): void {
  const { quality, rally, burn, swatted } = DUEL.strike;
  d.turn += 1;
  d.braced = s === 'sanad';
  if (CLOSE.has(s)) d.lead = s;
  const q = grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const w = worth(d, s, limb, q);
  const damage = Math.min(d.health, w.damage);
  const reaches = reach(d, s) === 1;
  d.health -= damage;
  d.open = null;
  const part = limb && d.parts[limb];
  if (part && limb) {
    part.layers -= w.layers;
    if (!w.coated) part.life = Math.max(0, part.life - damage);
    if (limb === d.raised && ((w.coated && part.layers === 0) || part.life <= 0)) d.stopped = true;
  }
  // Struck hard enough, or with her wings gone, she lets go.
  const grade: Grade = grades.every((g) => g === 'perfect')
    ? 'perfect'
    : grades.includes('miss')
      ? 'miss'
      : 'ok';
  if (d.carried && ((limb === 'talons' && reaches && grade !== 'miss') || off(d, 'wings') || d.health <= 0)) {
    const { squad, men } = d.carried;
    const up = Math.round(men * RUKH.freed[grade]);
    d.men[squad] += up;
    d.wounded += men - up;
    d.carried = null;
  }
  if (s === 'sanad') lift(d, Math.round(d.scale * might(d, s) * grades.reduce((n, g) => n + rally[g], 0)));
  if (s === 'shoela' && grades[0] && grades[0] !== 'miss') {
    const b = burn[grades[0]];
    d.burn = { turns: Math.max(b.turns, d.burn.turns), hit: Math.round(b.hit * might(d, s)) };
  }
  if (s === 'barq' && grades[0] === 'miss')
    d.wounded += fall(d, 'barq', Math.round(d.scale * swatted)) * DUEL.wounded;
}

export const calls = (d: Sky): number =>
  Math.max(3, Math.round(d.scale * DUEL.tend.most * Math.min(1.2, might(d, 'balsam'))));
/** Balsam's turn: so many of the fallen are reached. */
export function heal(d: Sky, n: number): void {
  d.turn += 1;
  d.braced = false;
  lift(d, Math.min(n, calls(d)));
}
/** After the player's turn: the ones Balsam gets up, the fire, and the men who are still up there. */
export function after(d: Sky, healed: boolean): void {
  if (d.health <= 0) return;
  if (!healed && d.men.balsam > 0)
    lift(d, Math.round(d.scale * DUEL.nurse * Math.min(1.3, might(d, 'balsam'))));
  if (d.burn.turns > 0) {
    d.burn.turns -= 1;
    d.health = Math.max(0, d.health - d.burn.hit);
  }
  if (d.carried && --d.carried.turns <= 0) {
    d.gone += d.carried.men;
    d.carried = null;
    d.turn = Math.min(RUKH.sunset, d.turn + RUKH.away);
  }
}
