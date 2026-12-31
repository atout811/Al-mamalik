/**
 * Trial: the scorpion fought in turns. The player picks a squad and lands its blow by hand; on her turn he raises the
 * shields by hand. Only rules and numbers here: no drawing, no clock. All times are milliseconds.
 */
export type Squad = 'sanad' | 'sakhr' | 'haddam' | 'barq' | 'balsam' | 'shoela' | 'watar';
export type Grade = 'perfect' | 'ok' | 'miss';
/** What a clean guard leaves open for the player's next turn. */
export type Opening = 'tail' | 'reel' | 'back' | null;
export type Lane = -1 | 0 | 1;
export type AttackKind = 'sting' | 'claw' | 'dive';

/** All seven, the ones who would rather stand in front first. */
export const SQUADS: readonly Squad[] = ['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar'];
/** How many of them come along. */
export const PICKS = 3;

export const DUEL = {
  health: 1100,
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
    /** Shields needed for a full guard. */
    shields: 8,
    /** Extra time after the shields closed ranks. */
    braced: 60,
    /** Share of a blow that gets through every guard when others than Sanad stand in front. */
    bare: 0.05,
  },
  /** Men lost to one blow that nobody stopped. */
  blow: { sting: 8, claw: 5, dive: 11 },
  okShare: 0.4,
  /** Share of the fallen who can still get up when the shields close ranks. */
  wounded: 0.5,
  /** The same while Balsam is there to reach them in time. */
  tended: 0.8,
  /** Time from the sign that a blow is coming to the blow itself: a ring closes on the shields all that while. */
  tell: { sting: 700, left: 740, right: 620, dive: 760 },
  /** What is left of it when she rages. */
  rush: 0.8,
  strike: {
    watar: 4.8,
    haddam: 3.8,
    sakhr: 3.6,
    barq: 4.4,
    shoela: 2.8,
    quality: { perfect: 1, ok: 0.6, miss: 0.25 },
    opening: {
      watar: { tail: 1.3, reel: 2, back: 1.7 },
      haddam: { tail: 3.2, reel: 1.4, back: 2.6 },
      sakhr: { tail: 1.4, reel: 1.4, back: 1.6 },
      barq: { tail: 1.2, reel: 2.3, back: 1.5 },
      shoela: { tail: 1.4, reel: 1.4, back: 1.4 },
    },
    /** Tail cuts it takes to have it off. */
    tailCuts: 2,
    rally: { perfect: 3, ok: 2, miss: 1 },
    /** Fire that stays on her: how many of her turns, and what it takes each time from a full squad. */
    burn: { perfect: { turns: 3, hit: 38 }, ok: { turns: 2, hit: 26 } },
    /** Riders she catches when they come too slowly. */
    swatted: 2,
  },
  beat: { perfect: 95, ok: 190 },
  /** Drawing the bow; then a ring closes on her chest, and the fingers let go as it shuts. */
  bow: { full: 800, tired: 5200, ring: 660, perfect: 110, late: 130, ok: 260 },
  /** How near the gold mark on her is a perfect throw (anywhere else on her is a fair one), and how long an arm holds. */
  spear: { leg: 20, chest: 26, tired: 6000 },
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
export interface Duel {
  health: number;
  readonly picked: readonly Squad[];
  readonly men: Record<Squad, number>;
  /** Fallen men who can still get up. */
  wounded: number;
  turn: number;
  opening: Opening;
  braced: boolean;
  tailCuts: number;
  /** Legs broken by spears; each one brings her down once. */
  readonly legs: Set<-1 | 1>;
  /** She lies there and loses her turn. */
  downed: boolean;
  burn: { turns: number; hit: number };
  last: AttackKind | null;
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

export const newDuel = (picked: readonly Squad[] = ['sanad', 'haddam', 'watar']): Duel => ({
  health: DUEL.health,
  picked: SQUADS.filter((s) => picked.includes(s)),
  men: { ...none(), ...Object.fromEntries(picked.map((s) => [s, DUEL.men])) },
  wounded: 0,
  turn: 0,
  opening: null,
  braced: false,
  tailCuts: 0,
  legs: new Set(),
  downed: false,
  burn: { turns: 0, hit: 0 },
  last: null,
});

export const total = (d: Duel): number => SQUADS.reduce((n, s) => n + d.men[s], 0);
/** Who stands in front now, and who behind on her left and right. */
export function ranks(d: Duel): { front: Squad; sides: readonly Squad[] } {
  const front = d.picked.find((s) => d.men[s] > 0) ?? (d.picked[0] as Squad);
  return { front, sides: d.picked.filter((s) => s !== front) };
}
/** Balsam has nothing to do while nobody can be helped. */
export const canAct = (d: Duel, s: Squad): boolean => d.men[s] > 0 && (s !== 'balsam' || d.wounded >= 1);
export const raging = (d: Duel): boolean => d.health <= DUEL.health * DUEL.rageAt;
export const tailGone = (d: Duel): boolean => d.tailCuts >= DUEL.strike.tailCuts;
export const outcome = (d: Duel): 'won' | 'lost' | null =>
  d.health <= 0 ? 'won' : total(d) < DUEL.breaks ? 'lost' : null;

/** What she does this turn. The first four turns show her moves one by one; after that she chooses. */
export function nextAttack(d: Duel, rng: Rng): Attack {
  const rage = raging(d);
  const between = (a: number, b: number) => a + (b - a) * rng();
  const lane = (): Lane => ([-1, 0, 1] as const)[Math.floor(rng() * 3)] ?? 0;
  const pool = (['sting', 'claw', 'dive'] as const).filter(
    // Without her tail two moves are left, and either may come again: else they would only alternate.
    (k) => (tailGone(d) ? k !== 'sting' : k !== d.last),
  );
  const lesson = (['sting', 'claw', 'sting', 'dive'] as const)[d.turn];
  const kind =
    lesson && !(lesson === 'sting' && tailGone(d))
      ? lesson
      : (pool[Math.floor(rng() * pool.length)] ?? 'claw');
  const haste = rage ? DUEL.rush : 1;
  if (kind === 'sting') {
    const blows: Blow[] = [];
    let t = 0;
    for (let i = 0; i < (rage && rng() < 0.6 ? 2 : 1); i++) {
      const tricks = d.turn === 0 ? false : d.turn === 2 || rng() < (rage ? 0.6 : 0.45);
      const hold = between(i ? 650 : 1000, i ? 1100 : 2000);
      const feint = tricks ? t + hold : undefined;
      const tell = DUEL.tell.sting * haste;
      t += hold + (tricks ? between(520, 900) : 0) + tell;
      blows.push({
        kind,
        lane: d.turn === 0 ? 0 : lane(),
        at: t,
        tell,
        ...(feint === undefined ? {} : { feint }),
      });
    }
    return { kind, blows };
  }
  if (kind === 'claw') {
    const n = rage ? 3 : 2;
    const blows: Blow[] = [];
    let t = between(900, 1500);
    let right = rng() < 0.5;
    for (let i = 0; i < n; i++) {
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

/** Men lost to a blow, taken from the squads it falls on. Changes `d`. */
export function takeBlow(d: Duel, blow: Blow, grade: Grade): Record<Squad, number> {
  const full = DUEL.blow[blow.kind];
  const { front, sides } = ranks(d);
  const thin = Math.max(0, 1 - d.men[front] / DUEL.guard.shields);
  const bare = front === 'sanad' ? 0 : DUEL.guard.bare;
  const share = grade === 'miss' ? 1 : grade === 'ok' ? DUEL.okShare + thin * 0.6 : thin * 0.7;
  let left = Math.round(full * (share + bare));
  const behind = (blow.lane < 0 ? sides[0] : sides[1]) ?? front;
  const saved = d.men.balsam > 0 ? DUEL.tended : DUEL.wounded;
  const lost = none();
  /** The front line stands between her and the rest, and every third man is hit behind it. */
  const order: readonly Squad[] =
    blow.kind === 'dive' || blow.lane === 0 ? [front, ...sides] : [front, behind, front];
  for (let i = 0; left > 0 && total(d) > 0; i++) {
    let s = order[i % order.length] as Squad;
    if (d.men[s] <= 0) s = ranks(d).front;
    d.men[s] -= 1;
    lost[s] += 1;
    left -= 1;
    d.wounded += saved;
  }
  return lost;
}

/** After her last blow: what is open now. A guard that failed anywhere leaves nothing open. */
export function endAttack(d: Duel, attack: Attack, grades: readonly Grade[]): Opening {
  d.turn += 1;
  d.last = attack.kind;
  d.braced = false;
  const clean = !grades.includes('miss') && grades.at(-1) === 'perfect' && total(d) > 0;
  d.opening = !clean ? null : attack.kind === 'sting' ? 'tail' : attack.kind === 'claw' ? 'reel' : 'back';
  return d.opening;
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
  /** This blow took her tail off. */
  readonly tailOff: boolean;
  /** Riders lost in a slow charge. */
  readonly swatted: number;
}

/** The player's blow with one squad. Changes `d` and closes the opening. */
export function strike(d: Duel, squad: Squad, grades: readonly Grade[], leg: -1 | 1 | null = null): Struck {
  const { quality, opening, rally, tailCuts, burn } = DUEL.strike;
  const raised = none();
  const open = d.opening;
  d.opening = null;
  if (squad === 'sanad') {
    d.braced = true;
    let back = Math.min(
      Math.floor(d.wounded),
      grades.reduce((n, g) => n + rally[g], 0),
    );
    while (back > 0) {
      const s = [...d.picked].sort((a, b) => d.men[a] - d.men[b])[0] as Squad;
      if (d.men[s] >= DUEL.men) break;
      d.men[s] += 1;
      raised[s] += 1;
      d.wounded -= 1;
      back -= 1;
    }
    return { damage: 0, raised, tailOff: false, swatted: 0 };
  }
  if (squad === 'balsam') return { damage: 0, raised, tailOff: false, swatted: 0 };
  const q = grades.reduce((n, g) => n + quality[g], 0) / Math.max(1, grades.length);
  const damage = Math.round(d.men[squad] * DUEL.strike[squad] * q * (open ? opening[squad][open] : 1));
  d.health = Math.max(0, d.health - damage);
  let tailOff = false;
  if (squad === 'haddam' && open === 'tail' && !tailGone(d)) {
    d.tailCuts += 1;
    tailOff = d.tailCuts === tailCuts;
  }
  if (squad === 'sakhr' && leg && grades[0] === 'perfect' && !d.legs.has(leg)) {
    d.legs.add(leg);
    d.downed = true;
  }
  if (squad === 'shoela' && grades[0] && grades[0] !== 'miss') {
    const { turns, hit } = burn[grades[0]];
    d.burn = { turns: Math.max(turns, d.burn.turns), hit: Math.round((hit * d.men.shoela) / DUEL.men) };
  }
  let swatted = 0;
  if (squad === 'barq' && grades[0] === 'miss') {
    swatted = Math.min(DUEL.strike.swatted, d.men.barq);
    d.men.barq -= swatted;
    d.wounded += swatted * (d.men.balsam > 0 ? DUEL.tended : DUEL.wounded);
  }
  return { damage, raised, tailOff, swatted };
}

/** Balsam's hand on one fallen man. False when he is past help. */
export function tend(d: Duel, squad: Squad): boolean {
  if (d.wounded < 1 || d.men[squad] >= DUEL.men) return false;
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

/** Instead of her attack: she has fallen, and lies open. */
export function lieDown(d: Duel): void {
  d.downed = false;
  d.braced = false;
  d.opening = 'back';
}
