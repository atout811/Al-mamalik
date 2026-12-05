/**
 * Walking that reads as walking (arena, step 6 follow-up). Pure, so it is tested with a fake clock:
 * - while a figure moves, only its run animation plays; any other request (strike, idle) waits for the move to end;
 * - the run sheet plays at 10–12 fps, ~3 steps per cell; the bob lands on every footfall;
 * - a round's strikes start only after its longest move (stagger included) has finished.
 */

export type AnimKind = 'run' | 'idle' | 'strike';

export interface AnimRequest {
  readonly kind: AnimKind;
  /** Frames per second for this play (run only: tied to the distance walked). */
  readonly frameRate?: number;
  /** First frame (run only: the figures of a squad start on different feet). */
  readonly startFrame?: number;
}

/** One figure's animation gate. `apply` is the real `sprite.play`. */
export class FigureAnimator {
  private movingNow = false;
  private queued: AnimRequest | null = null;
  current: AnimKind = 'idle';

  constructor(private readonly apply: (req: AnimRequest) => void) {}

  get moving(): boolean {
    return this.movingNow;
  }

  /** The move begins: run frames at `frameRate`, and nothing else until `endMove`. */
  startMove(frameRate: number, startFrame = 0): void {
    this.movingNow = true;
    this.play({ kind: 'run', frameRate, startFrame });
  }

  /** The move is over: play what was asked meanwhile (a strike wins over idle), else idle. */
  endMove(): void {
    this.movingNow = false;
    const next = this.queued ?? { kind: 'idle' };
    this.queued = null;
    this.play(next);
  }

  /** Strike or idle now, or after the current move. */
  request(req: AnimRequest): void {
    if (!this.movingNow) {
      this.play(req);
      return;
    }
    if (req.kind === 'strike' || !this.queued) this.queued = req;
  }

  /** Clears any move (skip to result, replay). */
  reset(): void {
    this.movingNow = false;
    this.queued = null;
    this.current = 'idle';
  }

  private play(req: AnimRequest): void {
    this.current = req.kind;
    this.apply(req);
  }
}

/** Ms to walk one cell at 1×. */
export const WALK_MS_PER_CELL = 780;
/** Ms to come in from the back edge (a reserve entering). */
export const ENTER_MS = 980;
/** Start stagger between the 3 figures of a squad. */
export const STAGGER_MIN = 40;
export const STAGGER_MAX = 80;
/** The run sheet plays at about this rate (full frame set, never skipping frames). */
export const RUN_FPS = 11;
export const RUN_FPS_MIN = 10;
export const RUN_FPS_MAX = 13;
/** Steps for a one-cell walk on a 6-frame sheet (2 steps per sheet loop). */
export const STEPS_PER_CELL = 3;
/** Bob height on each footfall at a 56 px figure; scaled with the figure. */
export const BOB_PX = 3.5;
/** Forward lean while moving (degrees). */
export const WALK_LEAN_DEG = 6;
/** Overshoot past the slot before settling (px). */
export const SETTLE_PX = 2.5;

export interface Gait {
  /** Footfalls in the walk (whole steps, so it ends on a footfall). */
  readonly steps: number;
  /** Frames per second for the run sheet: `steps` steps = steps/2 loops of `frames` frames. */
  readonly frameRate: number;
}

/**
 * Steps and frame rate for a walk of `cells` cells in `durationMs`. A 6-frame sheet takes 3 steps per cell at
 * ~11.5 fps; a 4-frame sheet (archer, monk) takes shorter steps (4 per cell) to stay at 10–12 fps. Long walks
 * (a reserve entering) take longer strides rather than racing the sheet past RUN_FPS_MAX.
 */
export function gait(frames: number, cells: number, durationMs: number, minSteps = 2): Gait {
  const dur = Math.max(1, durationMs) / 1000;
  const perCell = Math.max(STEPS_PER_CELL, Math.round((RUN_FPS * (WALK_MS_PER_CELL / 1000) * 2) / frames));
  let steps = Math.max(minSteps, Math.round(perCell * cells));
  const fps = (s: number) => (s * frames) / 2 / dur;
  if (fps(steps) > RUN_FPS_MAX) steps = Math.max(minSteps, Math.floor((RUN_FPS_MAX * dur * 2) / frames));
  return { steps, frameRate: fps(steps) };
}

/** Bob height (0–1) at move progress t: one lift per step, landing (0) on every footfall. */
export function bobAt(t: number, steps: number): number {
  return Math.abs(Math.sin(t * Math.PI * steps));
}

/** Which step the figure is on at progress t (footfall k at t = k / steps). */
export const stepAt = (t: number, steps: number): number => Math.min(steps, Math.floor(t * steps + 1e-9));

/** Forward lean (0–1 of WALK_LEAN_DEG): leans in as it sets off, straightens up as it arrives. */
export const leanAt = (t: number): number => Math.max(0, Math.min(1, 5 * t, 5 * (1 - t)));

/**
 * Walk progress: accelerates out of idle (ease-in), then eases out a touch past the slot (`over` 0–1 of
 * SETTLE_PX, peaking near the end) and settles back on it.
 */
export function walkEase(t: number, coherent = false): { p: number; over: number } {
  const c = Math.max(0, Math.min(1, t));
  if (coherent) {
    // Short acceleration/braking ramps; most of the walk matches the constant cadence of the run sheet.
    // Integrate a trapezoidal velocity profile, normalised to one cell (no accumulated drift).
    const ramp = 0.16;
    const cruise = 1 / (1 - ramp);
    const p =
      c < ramp
        ? (cruise * c * c) / (2 * ramp)
        : c > 1 - ramp
          ? 1 - (cruise * (1 - c) ** 2) / (2 * ramp)
          : cruise * (c - ramp / 2);
    const u = Math.max(0, (c - (1 - ramp)) / ramp);
    return { p, over: Math.sin(Math.PI * u) ** 2 * 0.5 };
  }
  const p = c < 0.5 ? 2 * c * c : 1 - (-2 * c + 2) ** 2 / 2;
  const u = Math.max(0, (c - 0.72) / 0.28);
  return { p, over: u > 0 ? Math.sin(Math.PI * u) : 0 };
}

/** Starting frame of figure `i`'s run: the middle figure starts on the other foot. */
export const footOffset = (i: number, frames: number): number => (i % 2 === 1 ? Math.floor(frames / 2) : 0);

/** A short in-cell shuffle (closing up, stepping back from the line): two steps. */
export const SHUFFLE_MS = 460;

/** Stagger of figure `i` of squad `id` in a round, 40–80 ms, from a seed hash (never Math.random). */
export function stagger(
  hash01: (a: number, b: number) => number,
  id: number,
  i: number,
  round: number,
  coherent = false,
): number {
  if (coherent) {
    // Lead figure starts first; followers occupy distinct windows instead of arbitrary per-figure delays.
    // All figures remain inside the same battle timing budget and keep a little seeded variation.
    const slot = (i + 3) % 3;
    return STAGGER_MIN + slot * 16 + Math.round(hash01(id * 5 + i, round) * 8);
  }
  return STAGGER_MIN + Math.round(hash01(id * 5 + i, round) * (STAGGER_MAX - STAGGER_MIN));
}

/** When the round's strikes may start: after every move (its duration + the largest stagger) and a short gap. */
export function attackStart(moveDurations: readonly number[], gap = 80): number {
  if (moveDurations.length === 0) return 120;
  return Math.max(...moveDurations) + STAGGER_MAX + gap;
}
