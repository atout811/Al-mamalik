import { describe, expect, it } from 'vitest';
import { footAt, stride } from './soldiers.ts';

describe.each([true, false])('march (mounted=%s)', (mounted) => {
  it('pins the foot to the ground during contact and eases through swing', () => {
    const start = footAt(mounted, 0);
    for (let tick = 0; tick <= 36; tick++) {
      const phase = tick / 36;
      const { x, lift } = footAt(mounted, phase);
      if (phase <= 0.5) {
        expect(x + phase * stride(mounted)).toBeCloseTo(start.x);
        expect(lift).toBe(0);
      } else if (phase < 1) {
        expect(lift).toBeGreaterThan(0);
      }
      if (tick > 0) {
        const previous = footAt(mounted, (tick - 1) / 36);
        expect(Math.abs(previous.x - x)).toBeLessThan(1.6);
        expect(Math.abs(previous.lift - lift)).toBeLessThan(1);
      }
    }
    expect(footAt(mounted, 1)).toEqual(start);
  });
});
