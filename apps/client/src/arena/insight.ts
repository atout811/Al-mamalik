/**
 * "ليه كسبت / ليه خسرت" (batch 2): why a battle went the way it did, read from the v2 sim log only. Pure:
 * the numbers come from the log's hit flags (counter, cover, high, wet, pieceDmg, broken) and the frames.
 * Egyptian Arabic, Arabic-Indic digits.
 */
import {
  BATTLE_SIM_V4,
  isSimV4Log,
  type AnySimLog,
  type SimAbilityId,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
  type SimV4Log,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { ABILITY_AR, PIECE_AR, SYNERGY_AR, UNIT_AR, type SideNames } from './narration.ts';
import { buildFrames } from './timeline.ts';
import { sampleV4 } from './timelineV4.ts';
import { asLegacy } from './v5Adapter.ts';

export interface SquadDamage {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly dmg: number;
  readonly kills: number;
}

export interface CounterPair {
  readonly from: SimUnit;
  readonly to: SimUnit;
  readonly dmg: number;
}

export interface BattleInsight {
  readonly winner: SimSideId;
  /** Whose "why": the viewer's side, else the winner's. */
  readonly me: SimSideId;
  readonly won: boolean;
  /** The viewer is a side of the battle (second person), not a spectator. */
  readonly personal: boolean;
  readonly top: Readonly<Record<SimSideId, SquadDamage | null>>;
  readonly dmg: Readonly<Record<SimSideId, number>>;
  /** Damage dealt by each side's counter hits (×1.5). */
  readonly counter: Readonly<Record<SimSideId, number>>;
  /** Each side's heaviest counter pairing (its unit → the unit it beat). */
  readonly counterPair: Readonly<Record<SimSideId, CounterPair | null>>;
  /** Hits taken under tree cover, per side. */
  readonly cover: Readonly<Record<SimSideId, number>>;
  /** Defender archer hits from high ground. */
  readonly high: number;
  /** Attacker hits struck from the water (weaker). */
  readonly wet: number;
  /** Damage the fort pieces took instead of the squads standing on them. */
  readonly soaked: number;
  /** Rounds attackers spent striking empty fort pieces. */
  readonly wallHits: number;
  /** Fort pieces brought down, with the round and kind. */
  readonly breaches: readonly { readonly round: number; readonly kind: 'fence' | 'wall' | 'tower' }[];
  readonly pieces: number;
  /** Combat V2 cohesion break (when `log.summary.reason === 'broken'`). */
  readonly breakEvent: { readonly side: SimSideId; readonly round: number } | null;
  /** First round a healer or catapult was wiped out/routed. */
  readonly earlyLoss: {
    readonly side: SimSideId;
    readonly unit: 'healer' | 'catapult';
    readonly round: number;
  } | null;
  /** First round a backline squad (archer/catapult) fell early (<= 6) without friendly melee ahead. */
  readonly unguardedBacklineLoss: {
    readonly side: SimSideId;
    readonly unit: 'archer' | 'catapult';
    readonly round: number;
  } | null;
  /** Total HP healed per side. */
  readonly healedHp: Readonly<Record<SimSideId, number>>;
  /** Total wounded soldiers restored per side. */
  readonly healedBack: Readonly<Record<SimSideId, number>>;
  /** Active ability casts per side and ability id (v6). */
  readonly casts: Readonly<Record<SimSideId, Readonly<Record<SimAbilityId, number>>>>;
  /** Spatial synergy active-round counts per side and synergy id (v6). */
  readonly synergies: Readonly<Record<SimSideId, Readonly<Record<SimSynergyId, number>>>>;
  /** Cavalry passive charge hits per side (v6). */
  readonly chargeHits: Readonly<Record<SimSideId, number>>;
  /** The round the battle turned toward the winner, with the swing of the lead (0..2). */
  readonly turning: { readonly round: number; readonly swing: number } | null;
  /** Lead after each round (or 1s bucket in V4), from the winner's side looking (−1..1): the strip under the bullets. */
  readonly strip: readonly number[];
  /** True when analyzed from a continuous Combat V4 (`sim_version: 7`) log. */
  readonly isV4?: true;
}

const sides = ['attacker', 'defender'] as const;
const other = (s: SimSideId): SimSideId => (s === 'attacker' ? 'defender' : 'attacker');
const zero = (): Record<SimSideId, number> => ({ attacker: 0, defender: 0 });

const emptyCasts = (): Record<SimAbilityId, number> => ({
  cleave: 0,
  brace: 0,
  volley: 0,
  massMend: 0,
});
const emptySynergies = (): Record<SimSynergyId, number> => ({
  phalanx: 0,
  guardedBackline: 0,
  healerSanctuary: 0,
});
const MELEE_GUARD = new Set<SimUnit>(['levy', 'swordsman', 'spearman', 'cavalry']);

/** A turning point must swing the lead at least this much in one round (or cross into the winner's favour). */
export const TURNING_MIN = 0.08;

function analyzeBattleV4(log: SimV4Log, viewer: SimSideId | null): BattleInsight {
  const roundMs = BATTLE_SIM_V4.roundMs;
  const winner = log.summary.winner;
  const me = viewer ?? winner;
  const sideOf = (id: number): SimSideId => log.squads[id]?.side ?? 'attacker';
  const per = new Map<number, { dmg: number; kills: number }>();
  const dmg = zero();
  const counter = zero();
  const cover = zero();
  const healedHp = zero();
  const healedBack = zero();
  const chargeHits = zero();
  const casts: Record<SimSideId, Record<SimAbilityId, number>> = {
    attacker: emptyCasts(),
    defender: emptyCasts(),
  };
  const synActiveSince: Record<SimSideId, Partial<Record<SimSynergyId, number | undefined>>> = {
    attacker: {},
    defender: {},
  };
  const synActiveMs: Record<SimSideId, Record<SimSynergyId, number>> = {
    attacker: emptySynergies(),
    defender: emptySynergies(),
  };
  const pairs = new Map<string, number>();
  let high = 0;
  let wet = 0;
  let soaked = 0;
  let wallHits = 0;
  const breaches: { round: number; kind: 'fence' | 'wall' | 'tower' }[] = [];
  let breakEvent: { side: SimSideId; round: number } | null = null;
  let earlyLoss: { side: SimSideId; unit: 'healer' | 'catapult'; round: number } | null = null;
  let unguardedBacklineLoss: { side: SimSideId; unit: 'archer' | 'catapult'; round: number } | null = null;

  const pos = log.squads.map((s) => ({
    side: s.side,
    unit: s.unit,
    x: s.x,
    y: s.y,
    alive: s.x !== null,
  }));

  for (const e of log.events) {
    const bucket = Math.floor(e.t / roundMs) + 1;
    switch (e.kind) {
      case 'enter': {
        const p = pos[e.s];
        if (p) {
          p.x = e.x;
          p.y = e.y;
          p.alive = true;
        }
        break;
      }
      case 'move': {
        const p = pos[e.s];
        if (p) {
          p.x = e.to.x;
          p.y = e.to.y;
        }
        break;
      }
      case 'break':
        breakEvent = { side: e.side, round: bucket };
        break;
      case 'cast':
        casts[sideOf(e.s)][e.ability] += 1;
        break;
      case 'synergy': {
        const active = e.squads.length > 0;
        const since = synActiveSince[e.side][e.synergy];
        if (active && since === undefined) {
          synActiveSince[e.side][e.synergy] = e.t;
        } else if (!active && since !== undefined) {
          synActiveMs[e.side][e.synergy] += Math.max(0, e.t - since);
          synActiveSince[e.side][e.synergy] = undefined;
        }
        break;
      }
      case 'heal': {
        const side = sideOf(e.s);
        healedHp[side] += e.hp;
        healedBack[side] += e.back;
        break;
      }
      case 'death':
      case 'rout': {
        const sq = log.squads[e.s];
        const p = pos[e.s];
        if (sq && e.t <= 6 * roundMs) {
          if (!earlyLoss && (sq.unit === 'healer' || sq.unit === 'catapult')) {
            earlyLoss = { side: sq.side, unit: sq.unit, round: bucket };
          }
          if (!unguardedBacklineLoss && (sq.unit === 'archer' || sq.unit === 'catapult')) {
            const sfx = p?.x ?? null;
            const sfy = p?.y ?? null;
            const fwd = sq.side === 'attacker' ? 1 : -1;
            const hasGuardAhead =
              sfx !== null &&
              sfy !== null &&
              pos.some(
                (o) =>
                  o.side === sq.side &&
                  o.alive &&
                  o.x !== null &&
                  o.y === sfy &&
                  MELEE_GUARD.has(o.unit) &&
                  fwd * (o.x - sfx) > 0,
              );
            if (!hasGuardAhead) {
              unguardedBacklineLoss = { side: sq.side, unit: sq.unit, round: bucket };
            }
          }
        }
        if (p) p.alive = false;
        break;
      }
      case 'wall':
        wallHits += 1;
        if (e.broken) breaches.push({ round: bucket, kind: log.pieces[e.piece]?.kind ?? 'wall' });
        break;
      case 'hit': {
        const side = sideOf(e.s);
        const rec = per.get(e.s) ?? { dmg: 0, kills: 0 };
        rec.dmg += e.dmg;
        rec.kills += e.killed;
        per.set(e.s, rec);
        dmg[side] += e.dmg;
        if (e.charge) chargeHits[side] += 1;
        if (e.counter) {
          counter[side] += e.dmg;
          const from = log.squads[e.s]?.unit;
          const to = log.squads[e.target]?.unit;
          if (from && to) {
            const key = `${side}:${from}:${to}`;
            pairs.set(key, (pairs.get(key) ?? 0) + e.dmg);
          }
        }
        if (e.cover) cover[other(side)] += 1;
        if (e.high) high += 1;
        if (e.wet) wet += 1;
        if (e.pieceDmg) soaked += e.pieceDmg;
        if (e.broken) breaches.push({ round: bucket, kind: log.pieces[e.piece ?? -1]?.kind ?? 'wall' });
        break;
      }
      case 'attack':
      case 'wade':
      case 'ford':
      case 'dry':
      case 'charge':
      case 'cohesion':
      case 'end':
        break;
    }
  }

  for (const side of sides) {
    for (const syn of ['phalanx', 'guardedBackline', 'healerSanctuary'] as const) {
      const since = synActiveSince[side][syn];
      if (since !== undefined) {
        synActiveMs[side][syn] += Math.max(0, log.durationMs - since);
      }
    }
  }
  const synergies: Record<SimSideId, Record<SimSynergyId, number>> = {
    attacker: {
      phalanx: Math.round(synActiveMs.attacker.phalanx / roundMs),
      guardedBackline: Math.round(synActiveMs.attacker.guardedBackline / roundMs),
      healerSanctuary: Math.round(synActiveMs.attacker.healerSanctuary / roundMs),
    },
    defender: {
      phalanx: Math.round(synActiveMs.defender.phalanx / roundMs),
      guardedBackline: Math.round(synActiveMs.defender.guardedBackline / roundMs),
      healerSanctuary: Math.round(synActiveMs.defender.healerSanctuary / roundMs),
    },
  };

  const top = {} as Record<SimSideId, SquadDamage | null>;
  const counterPair = {} as Record<SimSideId, CounterPair | null>;
  for (const side of sides) {
    let best: SquadDamage | null = null;
    for (const [id, p] of per) {
      const sq = log.squads[id];
      if (!sq || sq.side !== side) continue;
      if (!best || p.dmg > best.dmg)
        best = { id, side, unit: sq.unit, dmg: Math.round(p.dmg), kills: p.kills };
    }
    top[side] = best;
    let pair: CounterPair | null = null;
    for (const [key, d] of pairs) {
      const [s, from, to] = key.split(':') as [SimSideId, SimUnit, SimUnit];
      if (s === side && (!pair || d > pair.dmg)) pair = { from, to, dmg: Math.round(d) };
    }
    counterPair[side] = pair;
  }

  const sign = winner === 'attacker' ? 1 : -1;
  const buckets = Math.max(0, Math.ceil(log.durationMs / roundMs));
  const strip: number[] = [];
  for (let b = 1; b <= buckets; b++) {
    const f = sampleV4(log, Math.min(log.durationMs, b * roundMs));
    strip.push((f.strength.attacker - f.strength.defender) * sign);
  }

  return {
    winner,
    me,
    won: me === winner,
    personal: viewer !== null,
    top,
    dmg: { attacker: Math.round(dmg.attacker), defender: Math.round(dmg.defender) },
    counter: { attacker: Math.round(counter.attacker), defender: Math.round(counter.defender) },
    counterPair,
    cover,
    high,
    wet,
    soaked: Math.round(soaked),
    wallHits,
    breaches,
    pieces: log.pieces.filter((p) => p.kind !== 'tower').length,
    breakEvent,
    earlyLoss,
    unguardedBacklineLoss,
    healedHp: { attacker: Math.round(healedHp.attacker), defender: Math.round(healedHp.defender) },
    healedBack,
    casts,
    synergies,
    chargeHits,
    turning: turningPoint(strip),
    strip,
    isV4: true,
  };
}

export function analyzeBattle(any: AnySimLog, viewer: SimSideId | null): BattleInsight {
  const log = asLegacy(any);
  if (isSimV4Log(log)) return analyzeBattleV4(log, viewer);
  const frames = buildFrames(log);
  const winner = log.summary.winner;
  const me = viewer ?? winner;
  const sideOf = (id: number): SimSideId => log.squads[id]?.side ?? 'attacker';
  const per = new Map<number, { dmg: number; kills: number }>();
  const dmg = zero();
  const counter = zero();
  const cover = zero();
  const healedHp = zero();
  const healedBack = zero();
  const chargeHits = zero();
  const casts: Record<SimSideId, Record<SimAbilityId, number>> = {
    attacker: emptyCasts(),
    defender: emptyCasts(),
  };
  const synergies: Record<SimSideId, Record<SimSynergyId, number>> = {
    attacker: emptySynergies(),
    defender: emptySynergies(),
  };
  const pairs = new Map<string, number>();
  let high = 0;
  let wet = 0;
  let soaked = 0;
  let wallHits = 0;
  const breaches: { round: number; kind: 'fence' | 'wall' | 'tower' }[] = [];
  let breakEvent: { side: SimSideId; round: number } | null = null;
  let earlyLoss: { side: SimSideId; unit: 'healer' | 'catapult'; round: number } | null = null;
  let unguardedBacklineLoss: { side: SimSideId; unit: 'archer' | 'catapult'; round: number } | null = null;

  log.rounds.forEach((events, i) => {
    const startFrame = frames[i];
    for (const e of events) {
      if (e.t === 'break') {
        breakEvent = { side: e.side, round: i + 1 };
        continue;
      }
      if (e.t === 'cast') {
        casts[sideOf(e.s)][e.ability] += 1;
        continue;
      }
      if (e.t === 'synergy') {
        synergies[e.side][e.synergy] += 1;
        continue;
      }
      if (e.t === 'heal') {
        const side = sideOf(e.s);
        healedHp[side] += e.hp;
        healedBack[side] += e.back;
        continue;
      }
      if (e.t === 'die' || e.t === 'rout') {
        const sq = log.squads[e.s];
        if (sq && i + 1 <= 6) {
          if (!earlyLoss && (sq.unit === 'healer' || sq.unit === 'catapult')) {
            earlyLoss = { side: sq.side, unit: sq.unit, round: i + 1 };
          }
          if (!unguardedBacklineLoss && (sq.unit === 'archer' || sq.unit === 'catapult')) {
            const sf = startFrame?.squads[e.s];
            const sfx = sf?.x ?? null;
            const sfy = sf?.y ?? null;
            const fwd = sq.side === 'attacker' ? 1 : -1;
            const hasGuardAhead =
              sfx !== null &&
              sfy !== null &&
              startFrame?.squads.some(
                (o) =>
                  o.side === sq.side &&
                  o.state === 'field' &&
                  o.men > 0 &&
                  o.x !== null &&
                  o.y === sfy &&
                  MELEE_GUARD.has(o.unit) &&
                  fwd * (o.x - sfx) > 0,
              );
            if (!hasGuardAhead) {
              unguardedBacklineLoss = { side: sq.side, unit: sq.unit, round: i + 1 };
            }
          }
        }
        continue;
      }
      if (e.t === 'wall') {
        wallHits += 1;
        if (e.broken) breaches.push({ round: i + 1, kind: log.pieces[e.piece]?.kind ?? 'wall' });
        continue;
      }
      if (e.t !== 'hit') continue;
      const side = sideOf(e.s);
      const p = per.get(e.s) ?? { dmg: 0, kills: 0 };
      p.dmg += e.dmg;
      p.kills += e.kill;
      per.set(e.s, p);
      dmg[side] += e.dmg;
      if (e.charge) chargeHits[side] += 1;
      if (e.counter) {
        counter[side] += e.dmg;
        const from = log.squads[e.s]?.unit;
        const to = log.squads[e.to]?.unit;
        if (from && to) {
          const key = `${side}:${from}:${to}`;
          pairs.set(key, (pairs.get(key) ?? 0) + e.dmg);
        }
      }
      if (e.cover) cover[other(side)] += 1;
      if (e.high) high += 1;
      if (e.wet) wet += 1;
      if (e.pieceDmg) soaked += e.pieceDmg;
      if (e.broken) breaches.push({ round: i + 1, kind: log.pieces[e.piece ?? -1]?.kind ?? 'wall' });
    }
  });

  const top = {} as Record<SimSideId, SquadDamage | null>;
  const counterPair = {} as Record<SimSideId, CounterPair | null>;
  for (const side of sides) {
    let best: SquadDamage | null = null;
    for (const [id, p] of per) {
      const sq = log.squads[id];
      if (!sq || sq.side !== side) continue;
      if (!best || p.dmg > best.dmg)
        best = { id, side, unit: sq.unit, dmg: Math.round(p.dmg), kills: p.kills };
    }
    top[side] = best;
    let pair: CounterPair | null = null;
    for (const [key, d] of pairs) {
      const [s, from, to] = key.split(':') as [SimSideId, SimUnit, SimUnit];
      if (s === side && (!pair || d > pair.dmg)) pair = { from, to, dmg: Math.round(d) };
    }
    counterPair[side] = pair;
  }

  const sign = winner === 'attacker' ? 1 : -1;
  const strip = frames.slice(1).map((f) => (f.strength.attacker - f.strength.defender) * sign);
  return {
    winner,
    me,
    won: me === winner,
    personal: viewer !== null,
    top,
    dmg: { attacker: Math.round(dmg.attacker), defender: Math.round(dmg.defender) },
    counter: { attacker: Math.round(counter.attacker), defender: Math.round(counter.defender) },
    counterPair,
    cover,
    high,
    wet,
    soaked: Math.round(soaked),
    wallHits,
    breaches,
    pieces: log.pieces.filter((p) => p.kind !== 'tower').length,
    breakEvent,
    earlyLoss,
    unguardedBacklineLoss,
    healedHp: { attacker: Math.round(healedHp.attacker), defender: Math.round(healedHp.defender) },
    healedBack,
    casts,
    synergies,
    chargeHits,
    turning: turningPoint(strip),
    strip,
  };
}

/**
 * The turning point, from the winner's side: the last round the lead crossed from behind (or level) into the
 * winner's favour; failing that, the round with the biggest swing toward the winner. Null when nothing moved.
 */
export function turningPoint(strip: readonly number[]): { round: number; swing: number } | null {
  let cross: { round: number; swing: number } | null = null;
  let best: { round: number; swing: number } | null = null;
  let prev = 0;
  for (let i = 0; i < strip.length; i++) {
    const l = strip[i] ?? 0;
    const swing = l - prev;
    if (prev <= 0 && l > 0 && i > 0) cross = { round: i + 1, swing };
    if (swing >= TURNING_MIN && (!best || swing > best.swing)) best = { round: i + 1, swing };
    prev = l;
  }
  return cross ?? best;
}

export interface WhyBullet {
  readonly kind: 'top' | 'counter' | 'ground' | 'turn';
  readonly text: string;
  /** Rank: the biggest reasons first. */
  readonly weight: number;
}

/** The card's title. */
export function whyTitle(i: BattleInsight, names: SideNames): string {
  if (!i.personal) return `ليه ${names[i.winner]} كسب؟`;
  return i.won ? 'ليه كسبت؟' : 'ليه خسرت؟';
}

/** Up to 3 bullets, the heaviest reasons first. */
export function whyBullets(i: BattleInsight, names: SideNames, max = 3): string[] {
  const them = other(i.me);
  // "رماة بتوعك" / "رماة بتوعهم" for a player, "رماة كريم" for a spectator.
  const of = (side: SimSideId): string => (i.personal ? (side === i.me ? 'بتوعك' : 'بتوعهم') : names[side]);
  const squad = (side: SimSideId, unit: SimUnit) => `${UNIT_AR[unit]} ${of(side)}`;
  const total = Math.max(1, i.dmg.attacker + i.dmg.defender);
  const out: WhyBullet[] = [];

  // Biggest damage dealer per side.
  const mine = i.top[i.me];
  const theirs = i.top[them];
  if (mine || theirs) {
    const parts: string[] = [];
    if (mine)
      parts.push(
        `أقوى ضرب: ${squad(i.me, mine.unit)} (${arDigits(mine.dmg)} ضرر، وقّعوا ${arDigits(mine.kills)})`,
      );
    if (theirs)
      parts.push(`${mine ? 'وقصادهم' : 'أقوى ضرب:'} ${squad(them, theirs.unit)} (${arDigits(theirs.dmg)})`);
    out.push({ kind: 'top', text: parts.join(' · '), weight: 0.3 });
  }

  // Which counters decided it.
  const net = i.counter[i.me] - i.counter[them];
  const share = Math.abs(net) / total;
  if (share >= 0.06) {
    const side = net > 0 ? i.me : them;
    const pair = i.counterPair[side];
    const dealt = arDigits(i.counter[i.me]);
    const taken = arDigits(i.counter[them]);
    const head = pair ? `${squad(side, pair.from)} كسروا ${squad(other(side), pair.to)}` : 'الضربات المضادة';
    const tail = i.personal
      ? `ضرر مضاد عملته ${dealt} وخدت ${taken}`
      : `ضرر مضاد: ${names[i.me]} ${dealt} و${names[them]} ${taken}`;
    out.push({ kind: 'counter', text: `${head}: ${tail}`, weight: share * 4 });
  }

  // The ground and the fort.
  const stepUnit = i.isV4 ? 'الثانية' : 'الجولة';
  const firstBreach = i.breaches[0];
  if (firstBreach) {
    const piece = PIECE_AR[firstBreach.kind];
    const at = `في ${stepUnit} ${arDigits(firstBreach.round)}`;
    out.push({
      kind: 'ground',
      text: !i.personal
        ? `${names.attacker} كسر ${piece} ${at} وفتح الطريق`
        : i.me === 'attacker'
          ? `كسرت ${piece} ${at} وفتحت الطريق`
          : `كسروا ${piece} بتاعك ${at} وفتحوا الطريق`,
      weight: 0.9,
    });
  } else if (i.soaked > 0 || i.wallHits > 0) {
    const absorbed = i.soaked + i.wallHits;
    out.push({
      kind: 'ground',
      text: `الحصن شال ${arDigits(i.soaked)} ضرر عن ${i.personal ? (i.me === 'defender' ? 'جنودك' : 'جنودهم') : 'المدافعين'} ومااتكسرش`,
      weight: Math.min(1.2, (absorbed / total) * 3 + 0.4),
    });
  } else if (i.high > 0 || i.cover.attacker + i.cover.defender > 0) {
    const lines: [number, string][] = [
      [i.high, `رماة ${of('defender')} ضربوا من فوق الجبل ${arDigits(i.high)} مرة أقوى`],
      [i.cover[i.me], `الشجر حمى ${i.personal ? 'جنودك' : names[i.me]} من ${arDigits(i.cover[i.me])} رمية`],
      [i.cover[them], `الشجر حمى ${i.personal ? 'جنودهم' : names[them]} من ${arDigits(i.cover[them])} رمية`],
    ];
    const [n, text] = lines.sort((a, b) => b[0] - a[0])[0] ?? [0, ''];
    if (n > 0) out.push({ kind: 'ground', text, weight: Math.min(1, n / 20 + 0.25) });
  }
  // River water hits are tracked independently so fort breaches/soak never hide them.
  if (i.wet > 0) {
    out.push({
      kind: 'ground',
      text: `النهر ضعّف ضرب ${of('attacker')} في ${arDigits(i.wet)} ضربة`,
      weight: Math.min(0.85, i.wet / 20 + 0.25),
    });
  }

  // The turning point.
  if (i.turning && i.strip.length > 2) {
    const r = arDigits(i.turning.round);
    const text = !i.personal
      ? `${stepUnit} ${r} قلبت المعركة لصالح ${names[i.winner]}`
      : i.won
        ? `${stepUnit} ${r} هي اللي قلبت الكفة لصالحك`
        : `من ${stepUnit} ${r} الكفة مالت عليك`;
    out.push({ kind: 'turn', text, weight: Math.min(1.5, i.turning.swing * 4) });
  }

  // Cohesion break (Combat V2) or early key-unit / unguarded backline loss.
  if (i.breakEvent) {
    const broke = i.breakEvent.side;
    const at = arDigits(i.breakEvent.round);
    const line = !i.personal
      ? `صفوف ${names[broke]} انهارت في ${stepUnit} ${at}`
      : broke === i.me
        ? `تماسك صفوفك انهار في ${stepUnit} ${at}`
        : `تماسك صفوف ${names[them]} انهار في ${stepUnit} ${at}`;
    out.push({ kind: 'turn', text: line, weight: 1.4 });
  }
  if (i.earlyLoss) {
    const unitAr = UNIT_AR[i.earlyLoss.unit];
    const who = i.personal ? (i.earlyLoss.side === i.me ? 'بتوعك' : 'بتوعهم') : names[i.earlyLoss.side];
    const unguarded =
      i.unguardedBacklineLoss &&
      i.unguardedBacklineLoss.side === i.earlyLoss.side &&
      i.unguardedBacklineLoss.unit === i.earlyLoss.unit &&
      i.unguardedBacklineLoss.round === i.earlyLoss.round;
    out.push({
      kind: 'top',
      text: `${unitAr} ${who} وقعوا بدري في ${stepUnit} ${arDigits(i.earlyLoss.round)}${unguarded ? ' من غير صف قدامهم' : ''}`,
      weight: 0.75,
    });
  } else if (i.unguardedBacklineLoss) {
    const u = i.unguardedBacklineLoss;
    const who = i.personal ? (u.side === i.me ? 'بتوعك' : 'بتوعهم') : names[u.side];
    out.push({
      kind: 'top',
      text: `${UNIT_AR[u.unit]} ${who} وقعوا بدري في ${stepUnit} ${arDigits(u.round)} من غير صف قدامهم`,
      weight: 0.74,
    });
  }

  // Healer recovery (observed HP/men restored and Mass Mend casts).
  const healSide: SimSideId = i.healedBack[i.me] >= i.healedBack[them] ? i.me : them;
  const restored = i.healedBack[healSide];
  const massMends = i.casts[healSide].massMend;
  if (restored >= 3 || massMends > 0) {
    const mendNote = massMends > 0 ? ` (${arDigits(massMends)} ${ABILITY_AR.massMend})` : '';
    out.push({
      kind: 'top',
      text: `حكما ${of(healSide)} رجّعوا ${arDigits(restored)} جندي للقتال بـ${arDigits(i.healedHp[healSide])} شفاء${mendNote}`,
      weight: Math.min(0.8, 0.35 + restored / 25 + massMends * 0.1),
    });
  }

  // Combat V3 active ability casts.
  const castSum = (s: SimSideId) => Object.values(i.casts[s]).reduce((a, b) => a + b, 0);
  const cMine = castSum(i.me);
  const cThem = castSum(them);
  if (cMine + cThem > 0) {
    const cSide: SimSideId = cMine >= cThem ? i.me : them;
    const cTotal = castSum(cSide);
    const topAb = (Object.entries(i.casts[cSide]) as [SimAbilityId, number][]).sort((a, b) => b[1] - a[1])[0];
    if (
      topAb &&
      topAb[1] > 0 &&
      !(topAb[0] === 'massMend' && cTotal === 1 && (restored >= 3 || massMends > 0))
    ) {
      out.push({
        kind: 'turn',
        text: `${ABILITY_AR[topAb[0]]} اتفعّل ${arDigits(topAb[1])} مرة لصالح ${of(cSide)} (إجمالي القدرات ${arDigits(cTotal)})`,
        weight: Math.min(0.72, 0.38 + cTotal * 0.08),
      });
    }
  }

  // Combat V3 spatial synergies & cavalry passive charge hits.
  let bestSyn: { side: SimSideId; syn: SimSynergyId; rounds: number } | null = null;
  for (const s of [i.me, them] as const) {
    for (const [syn, r] of Object.entries(i.synergies[s]) as [SimSynergyId, number][]) {
      if (r >= 2 && (!bestSyn || r > bestSyn.rounds)) bestSyn = { side: s, syn, rounds: r };
    }
  }
  if (bestSyn) {
    out.push({
      kind: 'top',
      text: `${SYNERGY_AR[bestSyn.syn]} ${of(bestSyn.side)} فضلت شغالة ${arDigits(bestSyn.rounds)} ${i.isV4 ? 'ثانية' : 'جولات'}`,
      weight: Math.min(0.65, 0.32 + bestSyn.rounds * 0.05),
    });
  }

  const chSide: SimSideId = i.chargeHits[i.me] >= i.chargeHits[them] ? i.me : them;
  if (i.chargeHits[chSide] > 0) {
    out.push({
      kind: 'top',
      text: `${UNIT_AR.cavalry} ${of(chSide)} نفّذوا ${arDigits(i.chargeHits[chSide])} هجمة اندفاع`,
      weight: Math.min(0.64, 0.35 + i.chargeHits[chSide] * 0.08),
    });
  }

  return out
    .sort((a, b) => b.weight - a.weight)
    .slice(0, max)
    .map((b) => b.text);
}
