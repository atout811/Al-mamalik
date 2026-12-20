/**
 * Combat V6 figure motion: pure maths that turns a battle log into calm, weighted movement. Built once per replay and
 * then read at any time `t`, so seeking, pausing and x2 all show the same thing. Nothing here touches Phaser and
 * nothing changes the result: positions are the log's own path with its 400 ms corners rounded off.
 *
 * Rules (docs/characters/art-style.md): a planted foot does not slide, a standing fighter keeps its feet still and only
 * breathes, and a blow lands on the log's hit moment (the wind-up is drawn BEFORE the event, not after it).
 */
import type { CombatV6Log } from '@mamalik/shared';
import { logDuration, sampleAt, type Track } from './logPlayback.ts';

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
}

interface UnitTrack {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly walk: Float64Array;
  readonly phase: Float64Array;
  readonly dirX: Float64Array;
  readonly dirY: Float64Array;
  readonly turn: Float64Array;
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
      sum += a[i + d]! * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

/** The whole battle's figure movement, on a 50 ms grid. */
export function buildMotion(log: CombatV6Log, track: Track): readonly UnitTrack[] {
  const end = logDuration(log);
  const n = Math.ceil(end / STEP) + 1;
  const deaths = new Map<number, { t: number; x: number; y: number }>();
  for (const e of log.events) if (e.kind === 'death') deaths.set(e.s, e);
  const grid = Array.from({ length: n }, (_, i) => sampleAt(log, track, Math.min(end, i * STEP)));
  return log.units.map((unit, u) => {
    const death = deaths.get(u);
    const last = death ? Math.min(n - 1, Math.max(0, Math.floor(death.t / STEP))) : n - 1;
    const at = (i: number) => grid[Math.min(i, last)]![u]!;
    const rawX = Float64Array.from({ length: n }, (_, i) => at(i).x);
    const rawY = Float64Array.from({ length: n }, (_, i) => at(i).y);
    const dash = new Float64Array(n);
    for (let i = 1; i <= last; i += 1) {
      if ((Math.hypot(rawX[i]! - rawX[i - 1]!, rawY[i]! - rawY[i - 1]!) / STEP) * 1000 > DASH) {
        for (let d = -3; d <= 3; d += 1) if (i + d >= 0 && i + d < n) dash[i + d] = 1;
      }
    }
    const keep = smooth(dash, 3);
    const softX = smooth(rawX, 5, last);
    const softY = smooth(rawY, 5, last);
    const x = softX.map((v, i) => v + (rawX[i]! - v) * keep[i]!);
    const y = softY.map((v, i) => v + (rawY[i]! - v) * keep[i]!);
    if (death) {
      // End the walk exactly where the log says the fighter fell.
      for (let i = 0; i < n; i += 1) {
        const k = ease(1 - (last - i) / 6);
        x[i] = x[i]! + (death.x - x[i]!) * k;
        y[i] = y[i]! + (death.y - y[i]!) * k;
      }
    }

    const speed = new Float64Array(n);
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);
    for (let i = 1; i < n; i += 1) {
      vx[i] = ((x[i]! - x[i - 1]!) / STEP) * 1000;
      vy[i] = ((y[i]! - y[i - 1]!) / STEP) * 1000;
      speed[i] = Math.hypot(vx[i]!, vy[i]!);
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
      phase[i] = phase[i - 1]! + (Math.min(MAX_CADENCE, speed[i]! / cycle) * STEP) / 1000;
    }
    // Direction holds its last value while standing.
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    const left0 = at(0).faceLeft;
    let hx = left0 ? -1 : 1;
    let hy = 0;
    for (let i = 0; i < n; i += 1) {
      if (speed[i]! > WALK_FROM) {
        hx = vx[i]! / speed[i]!;
        hy = vy[i]! / speed[i]!;
      }
      dx[i] = hx;
      dy[i] = hy;
    }
    // A look to the other side that does not last is ignored; a real turn takes about 150 ms.
    const side = Float64Array.from({ length: n }, (_, i) => (at(i).faceLeft ? -1 : 1));
    // A fighter looks at whoever it strikes, from the wind-up to the end of the blow.
    for (const e of log.events) {
      if (e.kind !== 'attack' || e.s !== u || Math.abs(e.tx - e.fx) < 3) continue;
      const to = Math.min(n - 1, Math.ceil((e.t + 400) / STEP));
      for (let i = Math.max(0, Math.floor((e.t - 450) / STEP)); i <= to; i += 1)
        side[i] = Math.sign(e.tx - e.fx);
    }
    const voted = smooth(side, 7, last).map((v, i) => (v === 0 ? side[i]! : Math.sign(v)));
    for (let i = last + 1; i < n; i += 1) voted[i] = voted[last]!;
    return { x, y, walk, phase, dirX: smooth(dx, 3), dirY: smooth(dy, 3), turn: smooth(voted, 1) };
  });
}

export function motionAt(track: UnitTrack, t: number): FigureState {
  const n = track.x.length;
  const f = Math.min(n - 1, Math.max(0, t / STEP));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const mix = (a: Float64Array) => a[i]! + (a[j]! - a[i]!) * (f - i);
  return {
    x: mix(track.x),
    y: mix(track.y),
    walk: mix(track.walk),
    phase: mix(track.phase),
    dirX: mix(track.dirX),
    dirY: mix(track.dirY),
    turn: mix(track.turn),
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
    out[e.s]!.push({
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
    if (p.at[0]! > t) break;
    if (t >= p.at[p.at.length - 1]!) continue;
    if (pose && t < pose.contactT + CONTACT_MS / 2) continue;
    pose = p;
  }
  if (!pose) return null;
  let frame = 0;
  while (frame + 2 < pose.at.length && pose.at[frame + 1]! <= t) frame += 1;
  const start = pose.at[0]!;
  const end = pose.at[pose.at.length - 1]!;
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
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    out[e.target]!.push({
      t,
      dirX: d > 0 ? (b.x - a.x) / d : 0,
      dirY: d > 0 ? (b.y - a.y) / d : 0,
      heavy: e.kind === 'hit',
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
