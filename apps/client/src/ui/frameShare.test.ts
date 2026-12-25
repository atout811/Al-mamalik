import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrameShare } from './frameShare.ts';

afterEach(() => vi.restoreAllMocks());

/** Steps of 4 ms done in one frame that comes `gap` ms after the last one ended. */
function stepsAfter(gap: number) {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const share = new FrameShare(12, 200, 2);
  share.run(() => false);
  now += gap;
  let n = 0;
  share.run(() => {
    n += 1;
    now += 4;
    return true;
  });
  return n;
}

describe('FrameShare', () => {
  it('works longer in each frame when the frames are slow', () => {
    expect(stepsAfter(4)).toBe(3);
    expect(stepsAfter(50)).toBe(25);
    expect(stepsAfter(1000)).toBe(50);
  });

  it('stops when nothing is left', () => {
    const step = vi.fn(() => false);
    expect(new FrameShare(12, 200, 2).run(step)).toBe(false);
    expect(step).toHaveBeenCalledTimes(1);
  });
});
