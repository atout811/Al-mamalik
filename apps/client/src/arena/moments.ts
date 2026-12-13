/**
 * Key moments and pacing of a replay (batch 2). Pure functions of the v2 sim log: they only read flags the log
 * already has (kills, counters, crits, broken pieces, routs, deaths), so the sim and its log never change.
 */
import {
  BATTLE_SIM_V4,
  isSimV4Log,
  type AnySimLog,
  type SimEvent,
  type SimSideId,
  type SimV4Event,
  type SimV4Log,
} from '@mamalik/shared';
import { buildFrames } from './timeline.ts';
import { sampleV4 } from './timelineV4.ts';
import { asLegacy } from './v5Adapter.ts';

export type KeyMomentKind =
  | 'firstBlood'
  | 'counterKill'
  | 'critKill'
  | 'abilityTurn'
  | 'breach'
  | 'healerDown'
  | 'routCascade'
  | 'lastStand'
  | 'comeback'
  | 'collapse';

export interface KeyMoment {
  readonly round: number;
  /** Combat V4 (`sim_version` 7): exact event timestamp in ms. */
  readonly tMs?: number;
  readonly kind: KeyMomentKind;
  /** The squad the camera leans to (the fallen, the breaker, the last one); null = the whole field. */
  readonly squad: number | null;
  /** The side the moment is about (whose squad fell, who broke the wall, who came back). */
  readonly side: SimSideId;
  /** For a breach: the piece that fell. */
  readonly piece?: number;
}

/** Importance when two moments compete for the same round or a crowded stretch. */
export const MOMENT_WEIGHT: Readonly<Record<KeyMomentKind, number>> = {
  collapse: 6,
  comeback: 5,
  breach: 4.5,
  lastStand: 4,
  routCascade: 3.5,
  abilityTurn: 3.2,
  healerDown: 3,
  counterKill: 2.8,
  critKill: 2.5,
  firstBlood: 2,
};

/** Staged moments (banner, hit-stop, zoom) per battle, and the fewest rounds between two of them. */
export const KEY_MOMENT_MAX = 4;
export const KEY_MOMENT_GAP = 2;

const other = (s: SimSideId): SimSideId => (s === 'attacker' ? 'defender' : 'attacker');

function detectMomentsV4(log: SimV4Log): KeyMoment[] {
  const out: KeyMoment[] = [];
  const roundMs = BATTLE_SIM_V4.roundMs;
  const roundOf = (tMs: number) => Math.floor(tMs / roundMs) + 1;
  const sideOf = (id: number): SimSideId => log.squads[id]?.side ?? 'attacker';
  const standing: Record<SimSideId, Set<number>> = { attacker: new Set(), defender: new Set() };
  for (const s of log.squads) standing[s.side].add(s.id);
  const startedCount: Record<SimSideId, number> = {
    attacker: standing.attacker.size,
    defender: standing.defender.size,
  };
  let blood = false;
  const lastStood: Record<SimSideId, boolean> = { attacker: false, defender: false };
  const routTimes: Record<SimSideId, number[]> = { attacker: [], defender: [] };

  const hitsOn = (id: number, atT: number) => {
    const exact = log.events.filter(
      (h): h is Extract<SimV4Event, { kind: 'hit' }> => h.kind === 'hit' && h.target === id && h.t === atT,
    );
    if (exact.length > 0) return exact;
    return log.events.filter(
      (h): h is Extract<SimV4Event, { kind: 'hit' }> =>
        h.kind === 'hit' && h.target === id && h.t <= atT && atT - h.t <= roundMs && h.killed > 0,
    );
  };

  for (const e of log.events) {
    const round = roundOf(e.t);
    if (e.kind === 'break') {
      out.push({ round, tMs: e.t, kind: 'collapse', squad: null, side: e.side });
      continue;
    }
    if ((e.kind === 'hit' || e.kind === 'wall') && e.broken) {
      out.push({
        round,
        tMs: e.t,
        kind: 'breach',
        squad: e.s,
        side: sideOf(e.s),
        ...(e.piece !== undefined ? { piece: e.piece } : {}),
      });
    } else if (e.kind === 'cast') {
      out.push({ round, tMs: e.t, kind: 'abilityTurn', squad: e.s, side: sideOf(e.s) });
    }

    if (e.kind !== 'death' && e.kind !== 'rout') continue;
    const sq = log.squads[e.s];
    if (!sq) continue;

    if (!blood) {
      blood = true;
      out.push({ round, tMs: e.t, kind: 'firstBlood', squad: e.s, side: sq.side });
    }
    if (sq.unit === 'healer') {
      out.push({ round, tMs: e.t, kind: 'healerDown', squad: e.s, side: sq.side });
    }
    if (e.kind === 'death') {
      const hits = hitsOn(e.s, e.t);
      if (hits.some((h) => h.counter)) {
        out.push({ round, tMs: e.t, kind: 'counterKill', squad: e.s, side: sq.side });
      } else if (hits.some((h) => h.crit)) {
        out.push({ round, tMs: e.t, kind: 'critKill', squad: e.s, side: sq.side });
      }
    }
    standing[sq.side].delete(e.s);

    if (e.kind === 'rout') {
      const recent = routTimes[sq.side].filter((rt) => e.t - rt <= roundMs * 2).length;
      if (recent >= 1 && !out.some((m) => m.kind === 'routCascade' && m.side === sq.side)) {
        out.push({ round, tMs: e.t, kind: 'routCascade', squad: e.s, side: sq.side });
      }
      routTimes[sq.side].push(e.t);
    }

    const left = standing[sq.side];
    if (
      !lastStood[sq.side] &&
      startedCount[sq.side] > 1 &&
      left.size === 1 &&
      standing[other(sq.side)].size > 0
    ) {
      lastStood[sq.side] = true;
      out.push({ round, tMs: e.t, kind: 'lastStand', squad: [...left][0] ?? null, side: sq.side });
    }
  }

  const turn = comebackRound(log);
  if (turn) {
    out.push({
      round: turn.round,
      tMs: Math.min(log.durationMs, turn.round * roundMs),
      kind: 'comeback',
      squad: null,
      side: turn.side,
    });
  }
  out.sort((a, b) => (a.tMs ?? a.round * roundMs) - (b.tMs ?? b.round * roundMs));
  return out;
}

/** Every key moment in the log, in round/time order (several per round possible). */
export function detectMoments(any: AnySimLog): KeyMoment[] {
  const log = asLegacy(any);
  if (isSimV4Log(log)) return detectMomentsV4(log);
  const out: KeyMoment[] = [];
  const sideOf = (id: number): SimSideId => log.squads[id]?.side ?? 'attacker';
  const standing: Record<SimSideId, Set<number>> = { attacker: new Set(), defender: new Set() };
  for (const s of log.squads) standing[s.side].add(s.id);
  let blood = false;
  const lastStood: Record<SimSideId, boolean> = { attacker: false, defender: false };
  const routs: Record<SimSideId, number[]> = { attacker: [], defender: [] };

  log.rounds.forEach((events, i) => {
    const round = i + 1;
    const fallen = events.filter(
      (e): e is Extract<SimEvent, { t: 'die' | 'rout' }> => e.t === 'die' || e.t === 'rout',
    );
    const died = new Set(events.flatMap((e) => (e.t === 'die' ? [e.s] : [])));
    const hitsOn = (id: number) =>
      events.filter((e): e is Extract<SimEvent, { t: 'hit' }> => e.t === 'hit' && e.to === id);

    for (const e of events)
      if (e.t === 'break') out.push({ round, kind: 'collapse', squad: null, side: e.side });
      else if ((e.t === 'hit' || e.t === 'wall') && e.broken)
        out.push({
          round,
          kind: 'breach',
          squad: e.s,
          side: sideOf(e.s),
          ...(e.piece !== undefined ? { piece: e.piece } : {}),
        });
      else if (e.t === 'cast')
        out.push({
          round,
          kind: 'abilityTurn',
          squad: e.s,
          side: sideOf(e.s),
        });

    for (const e of fallen) {
      const sq = log.squads[e.s];
      if (!sq) continue;
      if (!blood) {
        blood = true;
        out.push({ round, kind: 'firstBlood', squad: e.s, side: sq.side });
      }
      if (sq.unit === 'healer') out.push({ round, kind: 'healerDown', squad: e.s, side: sq.side });
      if (died.has(e.s)) {
        const hits = hitsOn(e.s);
        if (hits.some((h) => h.counter)) out.push({ round, kind: 'counterKill', squad: e.s, side: sq.side });
        else if (hits.some((h) => h.crit)) out.push({ round, kind: 'critKill', squad: e.s, side: sq.side });
      }
      standing[sq.side].delete(e.s);
    }

    // Rout cascade: a side's second rout within two rounds.
    for (const side of ['attacker', 'defender'] as const) {
      const now = fallen.filter((e) => e.t === 'rout' && sideOf(e.s) === side).map((e) => e.s);
      if (!now.length) continue;
      const recent = routs[side].filter((r) => round - r <= 1).length;
      if (recent + now.length >= 2 && !out.some((m) => m.kind === 'routCascade' && m.side === side))
        out.push({ round, kind: 'routCascade', squad: now[0] ?? null, side });
      routs[side].push(...now.map(() => round));
    }

    // Last squad standing: a side that started with several squads is down to one (and the battle goes on).
    for (const side of ['attacker', 'defender'] as const) {
      const left = standing[side];
      const started = log.squads.filter((s) => s.side === side).length;
      if (!lastStood[side] && started > 1 && left.size === 1 && standing[other(side)].size > 0) {
        lastStood[side] = true;
        out.push({ round, kind: 'lastStand', squad: [...left][0] ?? null, side });
      }
    }
  });

  const turn = comebackRound(log);
  if (turn) out.push({ round: turn.round, kind: 'comeback', squad: null, side: turn.side });
  out.sort((a, b) => a.round - b.round);
  return out;
}

/** The lead in strength after each round (or 1s bucket in V4): attacker share minus defender share (−1..1). */
export function strengthLead(any: AnySimLog): number[] {
  const log = asLegacy(any);
  if (isSimV4Log(log)) {
    const roundMs = BATTLE_SIM_V4.roundMs;
    const count = Math.max(0, Math.ceil(log.durationMs / roundMs));
    const lead: number[] = [];
    for (let r = 1; r <= count; r++) {
      const f = sampleV4(log, Math.min(log.durationMs, r * roundMs));
      lead.push(f.strength.attacker - f.strength.defender);
    }
    return lead;
  }
  return buildFrames(log)
    .slice(1)
    .map((f) => f.strength.attacker - f.strength.defender);
}

/**
 * A comeback: the winner was clearly behind (by `COMEBACK_DEPTH` or more) at some point and took the lead
 * back. Returns the round its lead came back, or null.
 */
export const COMEBACK_DEPTH = 0.15;
export function comebackRound(any: AnySimLog): { round: number; side: SimSideId } | null {
  const log = asLegacy(any);
  const winner = log.summary.winner;
  const sign = winner === 'attacker' ? 1 : -1;
  const lead = strengthLead(log).map((l) => l * sign);
  let deepest = 0;
  for (let i = 0; i < lead.length; i++) {
    const l = lead[i] ?? 0;
    deepest = Math.min(deepest, l);
    if (deepest <= -COMEBACK_DEPTH && l > 0) return { round: i + 1, side: winner };
  }
  return null;
}

/**
 * The moments the replay stages: the heaviest one per round, at most `max`, never two within `gap` rounds.
 * Ties go to the earlier round. Returns round → moment.
 */
export function pickKeyMoments(
  moments: readonly KeyMoment[],
  max = KEY_MOMENT_MAX,
  gap = KEY_MOMENT_GAP,
): Map<number, KeyMoment> {
  const ranked = [...moments].sort(
    (a, b) => MOMENT_WEIGHT[b.kind] - MOMENT_WEIGHT[a.kind] || a.round - b.round,
  );
  const picked = new Map<number, KeyMoment>();
  for (const m of ranked) {
    if (picked.size >= max) break;
    if ([...picked.keys()].some((r) => Math.abs(r - m.round) < gap)) continue;
    picked.set(m.round, m);
  }
  return new Map([...picked].sort((a, b) => a[0] - b[0]));
}

export type RoundPace = 'fast' | 'normal' | 'dwell';

/**
 * How a round plays: pure movement (or nothing) fast-forwards, a round where a squad falls or a piece breaks
 * dwells, the rest play normally.
 */
export function roundPace(events: readonly SimEvent[]): RoundPace {
  if (
    events.some(
      (e) =>
        e.t === 'die' ||
        e.t === 'rout' ||
        e.t === 'break' ||
        ((e.t === 'hit' || e.t === 'wall') && e.broken === true),
    )
  )
    return 'dwell';
  if (events.some((e) => e.t === 'hit' || e.t === 'wall' || e.t === 'heal' || e.t === 'cast'))
    return 'normal';
  return 'fast';
}

/** Time multiplier per pace (applied on top of the player's 1× / 2×). */
export const PACE_TEMPO: Readonly<Record<RoundPace, number>> = { fast: 1.55, normal: 0.82, dwell: 0.7 };

/** A blow heavy enough to shake the camera: a crit, or this many soldiers down at once. */
export const HEAVY_KILL = 5;
export const isHeavyHit = (e: {
  readonly crit?: true;
  readonly kill?: number;
  readonly killed?: number;
}): boolean => e.crit === true || (e.kill ?? e.killed ?? 0) >= HEAVY_KILL;
