/**
 * Walking that reads as walking (arena, step 6 follow-up). Pure, so it is tested with a fake clock:
 * - while a figure moves, only its run animation plays; any other request (strike, idle) waits for the move to end;
 * - the run sheet is sped up so the feet take at least 2 full cycles per move, and the bob follows the steps;
 * - a round's strikes start only after its longest move (stagger included) has finished.
 */

export type AnimKind = 'run' | 'idle' | 'strike';

export interface AnimRequest {
  readonly kind: AnimKind;
  /** Frames per second for this play (run only: tied to the distance walked). */
  readonly frameRate?: number;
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
  startMove(frameRate: number): void {
    this.movingNow = true;
    this.play({ kind: 'run', frameRate });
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
export const WALK_MS_PER_CELL = 720;
/** Ms to come in from the back edge (a reserve entering). */
export const ENTER_MS = 980;
/** Start stagger between the 3 figures of a squad. */
export const STAGGER_MIN = 40;
export const STAGGER_MAX = 80;
/** Full run cycles per cell walked (each cycle = 2 steps). */
export const CYCLES_PER_CELL = 2;
export const MIN_CYCLES = 2;

/** Run cycles for a walk of `cells` cells: never fewer than 2 (a short in-cell shuffle may ask for 1). */
export function runCycles(cells: number, min: number = MIN_CYCLES): number {
  return Math.max(min, Math.round(CYCLES_PER_CELL * cells));
}

/** Frame rate that plays `runCycles(cells)` cycles of a `frames`-frame run sheet in `durationMs`. */
export function runFrameRate(
  frames: number,
  cells: number,
  durationMs: number,
  minCycles: number = MIN_CYCLES,
): number {
  return (runCycles(cells, minCycles) * frames * 1000) / Math.max(1, durationMs);
}

/** Bob height (0–1) at move progress t: two lifts per cycle, in step with the feet. */
export function bobAt(t: number, cells: number, minCycles: number = MIN_CYCLES): number {
  return Math.abs(Math.sin(t * Math.PI * 2 * runCycles(cells, minCycles)));
}

/** Stagger of figure `i` of squad `id` in a round, 40–80 ms, from a seed hash (never Math.random). */
export function stagger(
  hash01: (a: number, b: number) => number,
  id: number,
  i: number,
  round: number,
): number {
  return STAGGER_MIN + Math.round(hash01(id * 5 + i, round) * (STAGGER_MAX - STAGGER_MIN));
}

/** When the round's strikes may start: after every move (its duration + the largest stagger) and a short gap. */
export function attackStart(moveDurations: readonly number[], gap = 80): number {
  if (moveDurations.length === 0) return 120;
  return Math.max(...moveDurations) + STAGGER_MAX + gap;
}

/** A short in-cell shuffle (closing up, stepping back from the line): one run cycle. */
export const SHUFFLE_MS = 460;
