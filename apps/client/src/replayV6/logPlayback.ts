/**
 * Combat V6 replay: pure playback maths over a `sim_version` 10 compact log. The scene (`ReplaySceneV6.ts`) only
 * draws what these functions return. Frames come every 400 ms (`frameIntervalMs`); positions and HP are
 * interpolated between two frames, flags come from the earlier one. Nothing here touches Phaser.
 */
import { COMBAT_V6_FLAG, type CombatV6Event, type CombatV6Log } from '@mamalik/shared';

export interface UnitSample {
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  /** 0..100 */
  readonly mana: number;
  readonly flags: number;
  readonly alive: boolean;
  readonly faceLeft: boolean;
  /** Distance walked so far (field units): drives the walk bob, so a unit that stands still does not bob. */
  readonly travel: number;
  /** True while the unit is changing position (more than a hair per second). */
  readonly moving: boolean;
}

export interface Track {
  /** `travel[frame][unit]`: cumulative distance walked at that frame. */
  readonly travel: readonly (readonly number[])[];
}

/** Total length of the log in ms (the last frame; the sim stores the final state as a frame). */
export const logDuration = (log: CombatV6Log): number => log.frames[log.frames.length - 1]?.[0] ?? 0;

/** Cumulative walked distance per unit and frame. A jump bigger than `maxStep` (a dash, a retreat) is not walking. */
export function buildTrack(log: CombatV6Log, maxStep = 6): Track {
  const travel: number[][] = [];
  log.frames.forEach(([, rows], i) => {
    const prev = travel[i - 1];
    const before = log.frames[i - 1]?.[1];
    travel.push(
      rows.map((r, u) => {
        if (!prev || !before) return 0;
        const d = Math.hypot(r[0] - before[u]![0], r[1] - before[u]![1]);
        return (prev[u] ?? 0) + (d <= maxStep ? d : 0);
      }),
    );
  });
  return { travel };
}

/** Index of the last frame with `t <= at` (0 when `at` is before the first frame). */
export function frameIndexAt(log: CombatV6Log, at: number): number {
  const f = log.frames;
  let lo = 0;
  let hi = f.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (f[mid]![0] <= at) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Every unit's state at time `at` ms, clamped to the log. */
export function sampleAt(log: CombatV6Log, track: Track, at: number): UnitSample[] {
  const i = frameIndexAt(log, Math.max(0, at));
  const [t0, a] = log.frames[i]!;
  const next = log.frames[i + 1];
  const [t1, b] = next ?? [t0, a];
  const k = next && t1 > t0 ? Math.min(1, Math.max(0, (at - t0) / (t1 - t0))) : 0;
  const tr0 = track.travel[i]!;
  const tr1 = track.travel[next ? i + 1 : i]!;
  return a.map((r, u) => {
    const n = b[u]!;
    const flags = r[4];
    const alive = (flags & COMBAT_V6_FLAG.alive) !== 0;
    // A unit that dies or is placed far away between two frames does not glide across the field.
    const jump = Math.hypot(n[0] - r[0], n[1] - r[1]) > 6;
    const kk = jump || !alive ? 0 : k;
    const dx = n[0] - r[0];
    const dy = n[1] - r[1];
    return {
      x: lerp(r[0], n[0], kk),
      y: lerp(r[1], n[1], kk),
      hp: lerp(r[2], n[2], k),
      mana: lerp(r[3], n[3], k),
      flags,
      alive,
      faceLeft: (flags & COMBAT_V6_FLAG.faceLeft) !== 0,
      travel: lerp(tr0[u] ?? 0, tr1[u] ?? 0, kk),
      moving: alive && !jump && Math.hypot(dx, dy) > 0.15,
    };
  });
}

/** First index of an event with `t >= at` (events are stored in time order). */
export function firstEventAt(events: readonly CombatV6Event[], at: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface Projectile {
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  /** 0..1 along the path */
  readonly k: number;
  readonly side: number;
}
export interface SkillMoment {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** 0..1 through the skill's duration */
  readonly k: number;
  readonly caster: number;
}
export interface ZoneView {
  readonly zone: 'fire' | 'rain';
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly k: number;
}
export interface Remains {
  readonly unit: number;
  readonly x: number;
  readonly y: number;
  /** ms since the death */
  readonly age: number;
}
export interface HitFlash {
  readonly target: number;
  /** 0..1, 0 = just hit */
  readonly age: number;
}
export interface Lunge {
  readonly unit: number;
  /** unit vector towards the target */
  readonly dx: number;
  readonly dy: number;
  /** 0..1 through the swing */
  readonly k: number;
}

export interface Moments {
  readonly projectiles: Projectile[];
  readonly skills: SkillMoment[];
  readonly zones: ZoneView[];
  readonly remains: Remains[];
  readonly hits: HitFlash[];
  readonly lunges: Lunge[];
}

export const REMAINS_MS = 2500;
export const HIT_FLASH_MS = 220;
export const SKILL_BANNER_MS = 1100;
const SWING_MS = 260;
/** Longest event lifetime we look back for (zones can last long, so they are scanned separately). */
const LOOKBACK_MS = 3000;

/** Everything that is mid-flight at time `at`: projectiles, skills, zones, remains, hit flashes, melee lunges. */
export function momentsAt(log: CombatV6Log, at: number): Moments {
  const out: Moments = { projectiles: [], skills: [], zones: [], remains: [], hits: [], lunges: [] };
  const ev = log.events;
  const start = firstEventAt(ev, at - Math.max(LOOKBACK_MS, REMAINS_MS));
  for (let i = start; i < ev.length; i += 1) {
    const e = ev[i]!;
    if (e.t > at) break;
    switch (e.kind) {
      case 'attack': {
        if (e.ranged && at >= e.t && at < e.hitT) {
          out.projectiles.push({
            from: { x: e.fx, y: e.fy },
            to: { x: e.tx, y: e.ty },
            k: e.hitT > e.t ? (at - e.t) / (e.hitT - e.t) : 1,
            side: e.s,
          });
        } else if (!e.ranged && at - e.t < SWING_MS) {
          const d = Math.hypot(e.tx - e.fx, e.ty - e.fy) || 1;
          out.lunges.push({ unit: e.s, dx: (e.tx - e.fx) / d, dy: (e.ty - e.fy) / d, k: (at - e.t) / SWING_MS });
        }
        if (at >= e.hitT && at - e.hitT < HIT_FLASH_MS)
          out.hits.push({ target: e.target, age: (at - e.hitT) / HIT_FLASH_MS });
        break;
      }
      case 'hit':
        if (at - e.t < HIT_FLASH_MS) out.hits.push({ target: e.target, age: (at - e.t) / HIT_FLASH_MS });
        break;
      case 'skill':
        if (at - e.t < Math.max(e.durMs, SKILL_BANNER_MS))
          out.skills.push({
            name: e.nameAr,
            x: e.tx,
            y: e.ty,
            radius: e.radius,
            k: Math.min(1, (at - e.t) / Math.max(1, e.durMs)),
            caster: e.s,
          });
        break;
      case 'death':
        if (at - e.t < REMAINS_MS) out.remains.push({ unit: e.s, x: e.x, y: e.y, age: at - e.t });
        break;
      default:
        break;
    }
  }
  // Zones last long (a burning field): scan them from the whole log, they are few.
  for (const e of ev) {
    if (e.t > at) break;
    if (e.kind === 'zone' && at - e.t < e.durMs)
      out.zones.push({ zone: e.zone, x: e.x, y: e.y, r: e.r, k: (at - e.t) / e.durMs });
  }
  return out;
}

/** Walk bob (field units, up/down) from the distance walked: one step per ~1.6 units. */
export const walkBob = (travel: number, moving: boolean): number =>
  moving ? Math.abs(Math.sin(travel * 1.9)) * 0.9 : 0;

/** Playback speeds (the buttons) and the clamp on one frame's time step (a stalled tab must not skip the fight). */
export const SPEEDS = [1, 2] as const;
export const MAX_STEP_MS = 100;

/** The new playback time after `deltaMs` of wall time at `speed`; stops at the end. */
export function advance(t: number, deltaMs: number, speed: number, end: number): number {
  return Math.min(end, t + Math.min(MAX_STEP_MS, Math.max(0, deltaMs)) * speed);
}

export type ActionKind = 'attack' | 'skill' | 'hit' | 'death';
export interface UnitAction {
  readonly kind: ActionKind;
  /** ms since the action started */
  readonly ms: number;
}

/** Looks this far back for an action still being animated (the longest clip is under a second). */
const ACTION_LOOKBACK_MS = Math.max(1200, REMAINS_MS);
const ACTION_HOLD_MS = 400;

/**
 * What each fighter is doing at `at` for the character animation: its latest swing / shot / skill cast, a hit taken,
 * or its death. Later actions replace earlier ones; a death always wins. The scene picks the clip and decides when
 * an action's clip is over.
 */
export function actionsAt(log: CombatV6Log, at: number): Map<number, UnitAction> {
  const out = new Map<number, UnitAction>();
  const ev = log.events;
  const set = (unit: number, kind: ActionKind, t: number) => {
    const cur = out.get(unit);
    if (cur?.kind === 'death') return;
    // A hit does not cut a swing or a cast that is still young.
    if (kind === 'hit' && cur && cur.kind !== 'hit' && cur.ms < ACTION_HOLD_MS) return;
    out.set(unit, { kind, ms: at - t });
  };
  for (let i = firstEventAt(ev, at - ACTION_LOOKBACK_MS); i < ev.length; i += 1) {
    const e = ev[i]!;
    if (e.t > at) break;
    switch (e.kind) {
      case 'attack':
        set(e.s, 'attack', e.t);
        if (at >= e.hitT) set(e.target, 'hit', e.hitT);
        break;
      case 'hit':
        set(e.target, 'hit', e.t);
        break;
      case 'skill':
        set(e.s, 'skill', e.t);
        break;
      case 'death':
        out.set(e.s, { kind: 'death', ms: at - e.t });
        break;
      default:
        break;
    }
  }
  return out;
}
