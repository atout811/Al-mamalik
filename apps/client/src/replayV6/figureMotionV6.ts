/**
 * Combat V6 figure motion: pure maths that turns a battle log into calm, weighted movement. Built once per replay and
 * then read at any time `t`, so seeking, pausing and x2 all show the same thing. Nothing here touches Phaser and
 * nothing changes the result: positions are the log's own path with its 400 ms corners rounded off.
 *
 * Rules (docs/characters/art-style.md): a planted foot does not slide, a standing fighter keeps its feet still and only
 * breathes, and a blow lands on the log's hit moment (the wind-up is drawn BEFORE the event, not after it).
 */
import type { CombatV6Log } from '@mamalik/shared';
import { required, logDuration, sampleAt, type Track } from './logPlayback.ts';

const STEP = 50;
/** Field units walked in one full cycle (two steps). Legs follow the distance, so they never race or slide. */
export const WALK_CYCLE = 8.5;
export const HORSE_CYCLE = 16;
/** Most cycles a second, however fast the fighter is thrown or charges. */
const MAX_CADENCE = 2.6;
/** Speed (field units a second) at which the legs start to move and at which the walk is full. */
const WALK_FROM = 1.5;
const WALK_FULL = 8;
/** Faster than this is a charge or a push: kept sharp, not smoothed. */
const DASH = 45;

export interface FigureState {
  readonly x: number;
  readonly y: number;
  /** 0 = standing, 1 = walking */
  readonly walk: number;
  /** Walk cycles so far. */
  readonly phase: number;
  /** Walking direction (unit vector on the field). */
  readonly dirX: number;
  readonly dirY: number;
  /** -1 = faces left, 1 = faces right; in between while it turns. */
  readonly turn: number;
  readonly back: boolean;
}

interface UnitTrack {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly walk: Float64Array;
  readonly phase: Float64Array;
  readonly dirX: Float64Array;
  readonly dirY: Float64Array;
  readonly turn: Float64Array;
  readonly depth: Float64Array;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};

/** Weighted mean over `±radius` grid steps (a soft bell), inside [0, last]. */
function smooth(a: Float64Array, radius: number, last = a.length - 1): Float64Array {
  const out = Float64Array.from(a);
  for (let i = 0; i <= last; i += 1) {
    // A shorter reach near the ends keeps the first and last values exact.
    const r = Math.min(radius, i, last - i);
    let sum = 0;
    let weight = 0;
    for (let d = -r; d <= r; d += 1) {
      const w = 1 + Math.cos((Math.PI * d) / (r + 1));
      sum += required(a[i + d]) * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

/** Separate crowded silhouettes before computing velocities and boot contacts. Work in arena
 * coordinates, with a slightly wider footprint for horses. Never move a fighter by a full radius. */
function stageFighters(log: CombatV6Log, grid: ReturnType<typeof sampleAt>[]) {
  const radii = log.units.map(u => u.type === 'cavalry' ? 6.5 : 5.5);
  return grid.map(row => {
    const points = row.map(({ x, y }) => ({ x, y }));
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < points.length; i++) {
        if (!required(row[i]).alive) continue;
        const a = required(points[i]);
        for (let j = 0; j < i; j++) {
          if (!required(row[j]).alive) continue;
          const b = required(points[j]);
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d = Math.hypot(dx, dy * 0.83);
          const gap = required(radii[i]) + required(radii[j]) - d;
          if (gap <= 0) continue;
          const shift = gap * 0.44;
          const sx = d ? dx * shift / d : shift;
          const sy = d ? dy * shift / d : 0;
          a.x += sx;
          a.y += sy;
          b.x -= sx;
          b.y -= sy;
        }
      }
    }
    return points.map(({ x, y }, i) => {
      const r = required(row[i]);
      const dx = x - r.x;
      const dy = y - r.y;
      const k = 3.2 / Math.max(3.2, Math.hypot(dx, dy));
      return {
        x: Math.max(0, Math.min(log.arena.width, r.x + k * dx)),
        y: Math.max(0, Math.min(log.arena.height, r.y + k * dy)),
      };
    });
  });
}

export interface HorseImpact {
  readonly t: number;
  readonly stopped: boolean;
  readonly dash: boolean;
}

export function horseImpacts(log: CombatV6Log): HorseImpact[][] {
  const impacts: HorseImpact[][] = log.units.map(() => []);
  for (const e of log.events) {
    if (e.kind === 'dash') {
      required(impacts[e.s]).push({ t: e.t, stopped: e.stoppedBy !== undefined, dash: true });
    } else if (e.kind === 'attack' && e.charge) {
      required(impacts[e.s]).push({ t: e.hitT, stopped: false, dash: false });
    }
  }
  return impacts;
}

/** A stop beats a nearby ordinary strike. Weight loads before contact and settles more slowly. */
export function horseBeat(impacts: readonly HorseImpact[], t: number) {
  let active: HorseImpact | undefined;
  for (const e of impacts) {
    if (e.t > t + 300) break;
    if (t - e.t >= 320 || (e.stopped && t < e.t)) continue;
    if (!active || e.t <= t || active.t < t - 160) active = e;
  }
  if (!active) return null;
  const age = t - active.t;
  const settle = age < 0 ? 0 : age < 70 ? ease(age / 70) : 1 - ease((age - 70) / 250);
  return { ...active, age, settle };
}

/** Only a charge skill actually displaces the horse. A brace can also emit a dash whose
 * destination is the defender, while the horse stays put. Never ride through that defender. */
function timeCharges(log: CombatV6Log, u: number, x: Float64Array, y: Float64Array, last: number) {
  if (required(log.units[u]).type !== 'cavalry') return;
  for (const e of log.events) {
    if (e.kind !== 'dash' || e.s !== u) continue;
    if (!log.events.some(a => a.kind === 'skill' && a.skill === 'charge' && a.s === u && a.t === e.t)) continue;
    const impact = Math.round(e.t / STEP);
    const start = Math.max(0, impact - 6);
    const finish = Math.min(last, impact + 5);
    if (impact > last || start === impact) continue;
    // Approach from the existing path, accelerate into contact and rejoin the next samples.
    const ax = required(x[start]);
    const ay = required(y[start]);
    for (let i = start + 1; i <= impact; i++) {
      const k = (i - start) / (impact - start);
      const progress = k * k * (1.7 - 0.7 * k);
      x[i] = ax + (e.tx - ax) * progress;
      y[i] = ay + (e.ty - ay) * progress;
    }
    for (let i = impact + 1; i < finish; i++) {
      const k = ease((i - impact) / (finish - impact));
      x[i] = e.tx + (required(x[i]) - e.tx) * k;
      y[i] = e.ty + (required(y[i]) - e.ty) * k;
    }
  }
}

/** The whole battle's figure movement, on a 50 ms grid. */
export function buildMotion(log: CombatV6Log, track: Track): readonly UnitTrack[] {
  const end = logDuration(log);
  const n = Math.ceil(end / STEP) + 1;
  const deaths = new Map<number, { t: number; x: number; y: number }>();
  for (const e of log.events) if (e.kind === 'death') deaths.set(e.s, e);
  const grid = Array.from({ length: n }, (_, i) => sampleAt(log, track, Math.min(end, i * STEP)));
  const staged = stageFighters(log, grid);
  return log.units.map((unit, u) => {
    const death = deaths.get(u);
    const last = death ? Math.min(n - 1, Math.max(0, Math.floor(death.t / STEP))) : n - 1;
    const at = (i: number) => required(grid[Math.min(i, last)]?.[u]);
    const rawX = Float64Array.from({ length: n }, (_, i) => required(staged[Math.min(i, last)]?.[u]).x);
    const rawY = Float64Array.from({ length: n }, (_, i) => required(staged[Math.min(i, last)]?.[u]).y);
    const dash = new Float64Array(n);
    for (let i = 1; i <= last; i += 1) {
      if ((Math.hypot(required(rawX[i]) - required(rawX[i - 1]), required(rawY[i]) - required(rawY[i - 1])) / STEP) * 1000 > DASH) {
        for (let d = -3; d <= 3; d += 1) if (i + d >= 0 && i + d < n) dash[i + d] = 1;
      }
    }
    const keep = smooth(dash, 3);
    const softX = smooth(rawX, 5, last);
    const softY = smooth(rawY, 5, last);
    const x = softX.map((v, i) => v + (required(rawX[i]) - v) * required(keep[i]));
    const y = softY.map((v, i) => v + (required(rawY[i]) - v) * required(keep[i]));
    timeCharges(log, u, x, y, last);
    if (death) {
      // End the walk exactly where the log says the fighter fell.
      for (let i = 0; i < n; i += 1) {
        const k = ease(1 - (last - i) / 6);
        x[i] = required(x[i]) + (death.x - required(x[i])) * k;
        y[i] = required(y[i]) + (death.y - required(y[i])) * k;
      }
    }

    const speed = new Float64Array(n);
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);
    for (let i = 1; i < n; i += 1) {
      vx[i] = ((required(x[i]) - required(x[i - 1])) / STEP) * 1000;
      vy[i] = ((required(y[i]) - required(y[i - 1])) / STEP) * 1000;
      speed[i] = Math.hypot(required(vx[i]), required(vy[i]));
    }
    const walk = smooth(
      speed.map((s) => ease((s - WALK_FROM) / (WALK_FULL - WALK_FROM))),
      4,
    );
    const cycle = unit.type === 'cavalry' ? HORSE_CYCLE : WALK_CYCLE;
    // Each fighter starts on its own foot, so a line never marches like one machine.
    const phase = new Float64Array(n);
    phase[0] = (u * 0.37) % 1;
    for (let i = 1; i < n; i += 1) {
      phase[i] = required(phase[i - 1]) + (Math.min(MAX_CADENCE, required(speed[i]) / cycle) * STEP) / 1000;
    }
    // Direction holds its last value while standing.
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    const left0 = at(0).faceLeft;
    let hx = left0 ? -1 : 1;
    let hy = 0;
    for (let i = 0; i < n; i += 1) {
      if (required(speed[i]) > WALK_FROM) {
        hx = required(vx[i]) / required(speed[i]);
        hy = required(vy[i]) / required(speed[i]);
      }
      dx[i] = hx;
      dy[i] = hy;
    }
    // A look to the other side that does not last is ignored; a real turn takes about 150 ms.
    const side = new Float64Array(n);
    const depth = new Float64Array(n);
    let horizontal = left0 ? -1 : 1;
    let vertical = unit.side === 'attacker' ? -1 : 1;
    for (let i = 0; i < n; i += 1) {
      // Keep the previous orientation on the ambiguous axis and during small collision nudges.
      if (required(speed[i]) > WALK_FULL) {
        if (Math.abs(required(dx[i])) > 0.25) horizontal = Math.sign(required(dx[i]));
        if (Math.abs(required(dy[i])) > 0.25) vertical = Math.sign(required(dy[i]));
      }
      side[i] = horizontal;
      depth[i] = vertical;
    }
    // A new wind-up must not turn the fighter away from a blow still landing.
    let previousContact = -Infinity;
    for (const e of log.events) {
      if ((e.kind !== 'attack' && e.kind !== 'skill') || e.s !== u) continue;
      const ax = e.tx - (e.kind === 'attack' ? e.fx : e.x);
      const ay = e.ty - (e.kind === 'attack' ? e.fy : e.y);
      const from = Math.max(0, previousContact + 1, Math.floor((e.t - 300) / STEP));
      previousContact = Math.ceil(e.t / STEP);
      for (let i = from; i <= last; i += 1) {
        if (i * STEP > e.t + 150 && required(speed[i]) > WALK_FULL) break;
        if (i * STEP < e.t - 100 && required(speed[i]) > WALK_FULL && !(e.kind === 'skill' && e.skill === 'charge')) continue;
        if (Math.abs(ax) > 2) side[i] = Math.sign(ax);
        if (Math.abs(ay) > 2) depth[i] = Math.sign(ay);
      }
    }
    const facing = smooth(depth, 3, last);
    for (let i = last + 1; i < n; i += 1) facing[i] = required(facing[last]);
    const voted = smooth(side, 3, last).map((v, i) => (v === 0 ? required(side[i]) : Math.sign(v)));
    for (let i = last + 1; i < n; i += 1) voted[i] = required(voted[last]);
    return { x, y, walk, phase, dirX: smooth(dx, 3), dirY: smooth(dy, 3), turn: smooth(voted, 1), depth: facing };
  });
}

export function motionAt(track: UnitTrack, t: number): FigureState {
  const n = track.x.length;
  const f = Math.min(n - 1, Math.max(0, t / STEP));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const mix = (a: Float64Array) => required(a[i]) + (required(a[j]) - required(a[i])) * (f - i);
  return {
    x: mix(track.x),
    y: mix(track.y),
    walk: mix(track.walk),
    phase: mix(track.phase),
    dirX: mix(track.dirX),
    dirY: mix(track.dirY),
    turn: mix(track.turn),
    back: mix(track.depth) < 0,
  };
}

// ------------------------------------------------------------------ legs and body

/** A foot's place in its step: `along` -1..1 (back to front) and `lift` 0..1. */
export interface Foot {
  readonly along: number;
  readonly lift: number;
}

/** First half of the cycle: on the ground, carried back at walking pace. Second half: lifted and swung forward. */
export function footAt(phase: number): Foot {
  const p = phase - Math.floor(phase);
  if (p < 0.5) return { along: 1 - 4 * p, lift: 0 };
  const q = (p - 0.5) * 2;
  return { along: -1 + 2 * ease(q), lift: Math.sin(Math.PI * q) };
}

/** How far a planted foot is carried each way (field units): half the ground covered in half a cycle. */
export const FOOT_REACH = WALK_CYCLE / 4;

/** A contact is fixed at the path position halfway through that stance. Invert the monotone
 * distance clock to find it even when the fighter turns, accelerates or brakes during the step. */
function contact(track: UnitTrack, phase: number) {
  const phases = track.phase;
  let lo = 0;
  let hi = phases.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (required(phases[mid]) < phase) lo = mid;
    else hi = mid;
  }
  const span = required(phases[hi]) - required(phases[lo]);
  const k = span > 0 ? clamp01((phase - required(phases[lo])) / span) : 0;
  const mix = (a: Float64Array) => required(a[lo]) + (required(a[hi]) - required(a[lo])) * k;
  return { x: mix(track.x), y: mix(track.y) };
}

/** Boot offset relative to the moving body, in field units. Swing between successive ground contacts. */
export function bootOffset(track: UnitTrack, m: FigureState, leg: number) {
  const shift = leg * 0.5;
  const start = Math.floor(m.phase + shift) - shift;
  const p = m.phase - start;
  const a = contact(track, start + 0.25);
  const b = p > 0.5 ? contact(track, start + 1.25) : a;
  const k = ease(2 * p - 1);
  const x = a.x + (b.x - a.x) * k - m.x;
  const y = a.y + (b.y - a.y) * k - m.y;
  // Bound the reach on knockbacks, where cadence is capped.
  const scale = FOOT_REACH / Math.max(FOOT_REACH, Math.hypot(x, y));
  return { x: x * scale, y: y * scale, lift: footAt(p).lift };
}

/** Breath -1..1: slow, and every fighter on its own beat. */
export const breathAt = (t: number, unit: number): number =>
  Math.sin((t / (2700 + (unit % 5) * 230)) * Math.PI * 2 + unit * 1.9);

// ------------------------------------------------------------------ poses (swing, skill) and hits

export type PoseClip = 'attack' | 'skill';

export interface ClipTiming {
  readonly frames: number;
  /** The drawing on which the blow lands or the shot leaves. */
  readonly contact: number;
}

export interface Pose {
  readonly unit: number;
  readonly clip: PoseClip;
  /** Start time of each drawing, then the end of the last one. */
  readonly at: readonly number[];
  /** When the blow lands. */
  readonly contactT: number;
  readonly contact: number;
  /** Unit vector towards the target (0, 0 for a skill cast on the spot). */
  readonly dirX: number;
  readonly dirY: number;
}

const WINDUP_MS = 100;
/** The last wind-up drawing is held a little longer: the weight goes back before the blow. */
const READY_MS = 140;
const CONTACT_MS = 160;
const RECOVER_MS = 130;
/** A blow whose contact is the last drawing holds it this long. */
const FINISH_MS = 280;

function poseTimes(t: number, c: ClipTiming): number[] {
  const lead = (k: number) => (k === 0 ? 0 : READY_MS + (k - 1) * WINDUP_MS);
  const at: number[] = [];
  for (let i = 0; i <= c.contact; i += 1) at.push(t - lead(c.contact - i));
  const after = c.frames - 1 - c.contact;
  let end = t + (after === 0 ? FINISH_MS : CONTACT_MS);
  for (let i = 0; i < after; i += 1) {
    at.push(end);
    end += RECOVER_MS;
  }
  at.push(end);
  return at;
}

/** Every swing, shot and cast per unit, in time order, with the drawings timed so that the contact meets the event. */
export function buildPoses(
  log: CombatV6Log,
  timing: (unit: number, clip: PoseClip) => ClipTiming | undefined,
): readonly (readonly Pose[])[] {
  const out: Pose[][] = log.units.map(() => []);
  for (const e of log.events) {
    if (e.kind !== 'attack' && e.kind !== 'skill') continue;
    const c = timing(e.s, e.kind);
    if (!c) continue;
    const fx = e.kind === 'attack' ? e.fx : e.x;
    const fy = e.kind === 'attack' ? e.fy : e.y;
    const d = Math.hypot(e.tx - fx, e.ty - fy);
    required(out[e.s]).push({
      unit: e.s,
      clip: e.kind,
      at: poseTimes(e.t, c),
      contactT: e.t,
      contact: c.contact,
      dirX: d > 0 ? (e.tx - fx) / d : 0,
      dirY: d > 0 ? (e.ty - fy) / d : 0,
    });
  }
  return out;
}

export interface PoseState {
  readonly clip: PoseClip;
  readonly frame: number;
  /** Body shift towards the target: below 0 while it winds up, up to 1 at the blow, then back to 0. */
  readonly push: number;
  readonly dirX: number;
  readonly dirY: number;
}

/** The pose a unit is in, or null when it is standing or walking. A later action never cuts a blow before it lands. */
export function poseAt(poses: readonly Pose[], t: number): PoseState | null {
  let pose: Pose | undefined;
  for (const p of poses) {
    if (required(p.at[0]) > t) break;
    if (t >= required(p.at[p.at.length - 1])) continue;
    if (pose && t < pose.contactT + CONTACT_MS / 2) continue;
    pose = p;
  }
  if (!pose) return null;
  let frame = 0;
  while (frame + 2 < pose.at.length && required(pose.at[frame + 1]) <= t) frame += 1;
  const start = required(pose.at[0]);
  const end = required(pose.at[pose.at.length - 1]);
  const before = pose.contactT - 50;
  const push =
    t < before
      ? -0.45 * ease((t - start) / Math.max(1, before - start))
      : t < pose.contactT
        ? -0.45 + 1.45 * ease((t - before) / 50)
        : 1 - ease((t - pose.contactT) / (end - pose.contactT));
  return { clip: pose.clip, frame, push, dirX: pose.dirX, dirY: pose.dirY };
}

export interface Hit {
  readonly t: number;
  readonly dirX: number;
  readonly dirY: number;
  /** Damage from a skill (a sweep, a charge): a bigger reaction. */
  readonly heavy: boolean;
}

/** Every hit taken per unit, in time order, pushing away from whoever dealt it. */
export function buildHits(log: CombatV6Log, motion: readonly UnitTrack[]): readonly (readonly Hit[])[] {
  const out: Hit[][] = log.units.map(() => []);
  for (const e of log.events) {
    if (e.kind !== 'attack' && e.kind !== 'hit') continue;
    const t = e.kind === 'attack' ? e.hitT : e.t;
    const from = motion[e.s];
    const to = motion[e.target];
    if (!from || !to) continue;
    const a = motionAt(from, t);
    const b = motionAt(to, t);
    // A pass-through hit pushes along the charge, even when the rider ends beyond the victim.
    const charge = e.kind === 'hit' && e.skill === 'charge'
      ? log.events.find(d => d.kind === 'dash' && d.t === e.t && d.s === e.s)
      : undefined;
    const dx = charge?.kind === 'dash' ? charge.tx - charge.fx : b.x - a.x;
    const dy = charge?.kind === 'dash' ? charge.ty - charge.fy : b.y - a.y;
    const d = Math.hypot(dx, dy);
    required(out[e.target]).push({
      t,
      dirX: d > 0 ? dx / d : 0,
      dirY: d > 0 ? dy / d : 0,
      heavy: e.kind === 'hit' || e.charge === true || log.units[e.s]?.type === 'swordsman',
    });
  }
  out.forEach((list) => list.sort((p, q) => p.t - q.t));
  return out;
}

export const FLASH_MS = 60;
const RECOIL_MS = 240;

export interface HitState {
  /** 0..1, quick out and slow back. */
  readonly push: number;
  readonly dirX: number;
  readonly dirY: number;
  readonly flash: boolean;
  readonly heavy: boolean;
}

/** The reaction to the latest hit, or null. */
export function hitAt(hits: readonly Hit[], t: number): HitState | null {
  let hit: Hit | undefined;
  for (const h of hits) {
    if (h.t > t) break;
    hit = h;
  }
  if (!hit || t - hit.t >= RECOIL_MS) return null;
  const age = t - hit.t;
  const push = age < 40 ? age / 40 : 1 - ease((age - 40) / (RECOIL_MS - 40));
  return { push, dirX: hit.dirX, dirY: hit.dirY, flash: age < FLASH_MS, heavy: hit.heavy };
}
