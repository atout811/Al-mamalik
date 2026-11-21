import { describe, expect, it } from 'vitest';
import { MS_PER_HOUR } from '@mamalik/shared';
import { createClock } from './clock.ts';
import { isIdle, planJump, pollDelay } from './skip.ts';

const H = MS_PER_HOUR;

describe('planJump', () => {
  it('jumps to the nearest of event, wake and stop', () => {
    expect(planJump({ gameNow: 0, nextEventAt: 5 * H, wakes: [3 * H, 9 * H], stops: [7 * H] })).toBe(3 * H);
    expect(planJump({ gameNow: 0, nextEventAt: 2 * H, wakes: [3 * H], stops: [] })).toBe(2 * H);
    expect(planJump({ gameNow: 0, nextEventAt: null, wakes: [], stops: [4 * H] })).toBe(4 * H);
  });
  it('does not jump when something is already due', () => {
    expect(planJump({ gameNow: 5 * H, nextEventAt: 5 * H, wakes: [], stops: [] })).toBeNull();
    expect(planJump({ gameNow: 5 * H, nextEventAt: 9 * H, wakes: [4 * H], stops: [] })).toBeNull();
  });
  it('caps one step so chained events are processed in order', () => {
    expect(planJump({ gameNow: 0, nextEventAt: 100 * H, wakes: [], stops: [], maxStepMs: 10 * H })).toBe(
      10 * H,
    );
    expect(planJump({ gameNow: 0, nextEventAt: null, wakes: [], stops: [], maxStepMs: 10 * H })).toBe(10 * H);
  });
});

describe('isIdle', () => {
  it('needs the full quiet period', () => {
    expect(isIdle(10_000, 1_000, 9_000)).toBe(true);
    expect(isIdle(10_000, 1_001, 9_000)).toBe(false);
  });
});

describe('pollDelay', () => {
  it('wakes the worker when the next event is due, not a fixed second later', () => {
    expect(pollDelay(null, 0, 1800, false)).toBe(1000);
    expect(pollDelay(3_600_000, 0, 1800, false)).toBe(1000);
    expect(pollDelay(360_000, 0, 1800, false)).toBe(200);
    expect(pollDelay(1, 0, 1800, false)).toBe(20);
    expect(pollDelay(360_000, 0, 1800, true)).toBe(1000);
  });
});

describe('clock jump', () => {
  it('moves game time forward exactly, paused or running', () => {
    let real = 1_000;
    const clock = createClock({ gameOrigin: 0, realOrigin: 1_000, speed: 1800, paused: true }, () => real);
    clock.apply(clock.next({ advanceHours: 3 }));
    expect(clock.now()).toBe(3 * H);
    real += 10_000; // paused: real time does not move the game
    expect(clock.now()).toBe(3 * H);
    clock.apply(clock.next({ paused: false }));
    real += 2_000;
    expect(clock.now()).toBe(3 * H + 2_000 * 1800);
    clock.apply(clock.next({ advanceHours: 5 }));
    expect(clock.now()).toBe(8 * H + 2_000 * 1800);
  });
});
