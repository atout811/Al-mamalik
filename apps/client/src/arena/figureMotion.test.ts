import { describe, expect, it } from 'vitest';
import {
  attackStart,
  bobAt,
  ENTER_MS,
  FigureAnimator,
  runCycles,
  runFrameRate,
  STAGGER_MAX,
  STAGGER_MIN,
  stagger,
  WALK_MS_PER_CELL,
  type AnimRequest,
} from './figureMotion.ts';

/** A tiny fake clock: callbacks run in time order as it advances. */
class FakeClock {
  now = 0;
  private due: { at: number; fn: () => void }[] = [];
  at(ms: number, fn: () => void) {
    this.due.push({ at: ms, fn });
    this.due.sort((a, b) => a.at - b.at);
  }
  advanceTo(ms: number) {
    while (this.due[0] && this.due[0].at <= ms) {
      const next = this.due.shift();
      if (!next) break;
      this.now = next.at;
      next.fn();
    }
    this.now = ms;
  }
}

describe('a moving figure only runs', () => {
  it('keeps the run anim mid-move and plays the same round strike only after the move ends', () => {
    const clock = new FakeClock();
    const played: { at: number; req: AnimRequest }[] = [];
    const fig = new FigureAnimator((req) => played.push({ at: clock.now, req }));
    const delay = stagger(() => 1, 3, 2, 7); // the slowest figure of its squad
    const moveEnd = delay + WALK_MS_PER_CELL;
    clock.at(delay, () => fig.startMove(runFrameRate(6, 1, WALK_MS_PER_CELL)));
    clock.at(moveEnd, () => fig.endMove());
    // A strike ordered too early (even during the move) must wait; so must an idle.
    clock.at(delay + 100, () => fig.request({ kind: 'idle' }));
    clock.at(delay + 200, () => fig.request({ kind: 'strike' }));
    clock.at(attackStart([WALK_MS_PER_CELL]), () => fig.request({ kind: 'strike' }));

    clock.advanceTo(delay + WALK_MS_PER_CELL / 2);
    expect(fig.moving).toBe(true);
    expect(fig.current).toBe('run');
    expect(played.map((p) => p.req.kind)).toEqual(['run']);

    clock.advanceTo(10_000);
    const strikes = played.filter((p) => p.req.kind === 'strike');
    expect(strikes.length).toBeGreaterThan(0);
    for (const s of strikes) expect(s.at).toBeGreaterThanOrEqual(moveEnd);
    // Nothing but run between the start and the end of the move.
    expect(played.filter((p) => p.at > delay && p.at < moveEnd)).toEqual([]);
  });

  it('starts the round attack phase after the longest move and its stagger', () => {
    expect(attackStart([WALK_MS_PER_CELL, ENTER_MS])).toBeGreaterThan(ENTER_MS + STAGGER_MAX);
    expect(attackStart([])).toBeLessThan(WALK_MS_PER_CELL);
  });
});

describe('walking reads as walking', () => {
  it('takes 650–800 ms per cell and at least 2 run cycles per move', () => {
    expect(WALK_MS_PER_CELL).toBeGreaterThanOrEqual(650);
    expect(WALK_MS_PER_CELL).toBeLessThanOrEqual(800);
    for (const cells of [0.3, 1, 1.5, 4]) expect(runCycles(cells)).toBeGreaterThanOrEqual(2);
    // A 6-frame run over one cell plays 2 full loops: 12 frames in 720 ms.
    expect((runFrameRate(6, 1, WALK_MS_PER_CELL) * WALK_MS_PER_CELL) / 1000).toBeCloseTo(12);
  });

  it('bobs once per step and staggers the 3 figures by 40–80 ms', () => {
    const lifts = Array.from({ length: 401 }, (_, k) => bobAt(k / 400, 1));
    const peaks = lifts.filter(
      (v, k) => v > 0.9 && v > (lifts[k - 1] ?? 1) && v >= (lifts[k + 1] ?? 0),
    ).length;
    expect(peaks).toBe(4); // 2 cycles × 2 steps
    for (let i = 0; i < 3; i++) {
      const s = stagger((a, b) => ((a * 31 + b * 17) % 100) / 100, 4, i, 2);
      expect(s).toBeGreaterThanOrEqual(STAGGER_MIN);
      expect(s).toBeLessThanOrEqual(STAGGER_MAX);
    }
  });
});
