import { describe, expect, it } from 'vitest';
import {
  attackStart,
  bobAt,
  ENTER_MS,
  FigureAnimator,
  footOffset,
  gait,
  leanAt,
  RUN_FPS_MAX,
  RUN_FPS_MIN,
  STAGGER_MAX,
  STAGGER_MIN,
  stagger,
  stepAt,
  walkEase,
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
    clock.at(delay, () => fig.startMove(gait(6, 1, WALK_MS_PER_CELL).frameRate));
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
  it('takes 650–800 ms per cell, ~3 steps per cell, the full sheet at 10–12 fps', () => {
    expect(WALK_MS_PER_CELL).toBeGreaterThanOrEqual(650);
    expect(WALK_MS_PER_CELL).toBeLessThanOrEqual(800);
    // 6-frame sheets (levy, swordsman, spearman): 3 steps per cell.
    const six = gait(6, 1, WALK_MS_PER_CELL);
    expect(six.steps).toBe(3);
    expect(six.frameRate).toBeGreaterThanOrEqual(RUN_FPS_MIN);
    expect(six.frameRate).toBeLessThanOrEqual(12);
    // 4-frame sheets (archer, monk): shorter steps, same 10–12 fps.
    const four = gait(4, 1, WALK_MS_PER_CELL);
    expect(four.steps).toBeGreaterThanOrEqual(3);
    expect(four.frameRate).toBeGreaterThanOrEqual(RUN_FPS_MIN);
    expect(four.frameRate).toBeLessThanOrEqual(12);
    // A long entry takes longer strides instead of racing the sheet.
    expect(gait(6, 4, ENTER_MS).frameRate).toBeLessThanOrEqual(RUN_FPS_MAX);
    // Never fewer than 2 steps, even for a short shuffle.
    expect(gait(6, 0.3, 460).steps).toBeGreaterThanOrEqual(2);
  });

  it('bobs once per step and lands on every footfall', () => {
    const steps = 3;
    const lifts = Array.from({ length: 601 }, (_, k) => bobAt(k / 600, steps));
    const peaks = lifts.filter(
      (v, k) => v > 0.9 && v > (lifts[k - 1] ?? 1) && v >= (lifts[k + 1] ?? 0),
    ).length;
    expect(peaks).toBe(steps);
    for (let k = 0; k <= steps; k++) expect(bobAt(k / steps, steps)).toBeCloseTo(0);
    expect(stepAt(0.5, 3)).toBe(1);
    expect(stepAt(1, 3)).toBe(3);
  });

  it('accelerates out of idle and settles in with a small overshoot', () => {
    expect(walkEase(0).p).toBe(0);
    expect(walkEase(1).p).toBe(1);
    expect(walkEase(1).over).toBeCloseTo(0);
    // Slow start: the first tenth covers far less than a tenth of the way.
    expect(walkEase(0.1).p).toBeLessThan(0.05);
    const overs = Array.from({ length: 101 }, (_, k) => walkEase(k / 100).over);
    expect(Math.max(...overs)).toBeCloseTo(1, 1);
    expect(overs.slice(0, 70).every((o) => o === 0)).toBe(true);
    // Leans in while moving, upright at both ends.
    expect(leanAt(0)).toBe(0);
    expect(leanAt(1)).toBe(0);
    expect(leanAt(0.5)).toBe(1);
  });

  it('starts the middle figure on the other foot, and staggers the 3 figures by 40–80 ms', () => {
    expect(footOffset(0, 6)).toBe(0);
    expect(footOffset(1, 6)).toBe(3);
    expect(footOffset(2, 6)).toBe(0);
    expect(footOffset(1, 4)).toBe(2);
    for (let i = 0; i < 3; i++) {
      const s = stagger((a, b) => ((a * 31 + b * 17) % 100) / 100, 4, i, 2);
      expect(s).toBeGreaterThanOrEqual(STAGGER_MIN);
      expect(s).toBeLessThanOrEqual(STAGGER_MAX);
    }
  });

  it('keeps the experimental squad walk mostly at a steady stride and settles at its logged destination', () => {
    const sample = (t: number) => walkEase(t, true);
    expect(sample(-1).p).toBe(0);
    expect(sample(0).p).toBe(0);
    expect(sample(1).p).toBe(1);
    expect(sample(2).p).toBe(1);
    expect(sample(1).over).toBeCloseTo(0);
    expect(sample(0.1).p).toBeLessThan(0.05);
    expect(sample(0.3).p - sample(0.2).p).toBeCloseTo(sample(0.7).p - sample(0.6).p);
    expect(sample(0.92).over).toBeCloseTo(0.5);
    expect(sample(0.8).over).toBe(0);
    for (let i = 1; i <= 100; i++) {
      const before = sample((i - 1) / 100).p;
      const after = sample(i / 100).p;
      expect(after).toBeGreaterThanOrEqual(before);
      expect(after - before).toBeLessThan(0.013); // below legacy peak movement speed (0.02 per 1%).
    }
    expect(walkEase(0.25).p).toBe(0.125); // baseline remains the old easing.
  });

  it('orders experimental squad starts for every seed without changing the attack timing bound', () => {
    const hash = (a: number, b: number) => ((a * 31 + b * 17) % 100) / 100;
    for (let round = 1; round <= 30; round++) {
      for (let id = 0; id < 20; id++) {
        const lead = stagger(hash, id, 0, round, true);
        const middle = stagger(hash, id, 1, round, true);
        const tail = stagger(hash, id, 2, round, true);
        expect(lead).toBeGreaterThanOrEqual(STAGGER_MIN);
        expect(middle - lead).toBeGreaterThanOrEqual(8);
        expect(tail - middle).toBeGreaterThanOrEqual(8);
        expect(tail).toBeLessThanOrEqual(STAGGER_MAX);
        expect(tail + WALK_MS_PER_CELL).toBeLessThan(attackStart([WALK_MS_PER_CELL]));
      }
    }
    expect(stagger(() => 1, 3, 0, 7)).toBe(STAGGER_MAX); // legacy starts remain unchanged.
  });
});
