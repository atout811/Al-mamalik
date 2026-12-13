import { describe, expect, it } from 'vitest';
import { porterAt, WALK_POSES } from './motion.ts';
import { field, gate, yard } from './terrain.ts';

describe('diorama motion', () => {
  it('keeps arrivals separate and turns at the same gate', () => {
    for (const lane of [0, 1] as const) {
      const [x, y] = lane === 0 ? field : yard;
      expect(porterAt(lane * 10, lane)).toMatchObject({ x, y });
      expect(porterAt((1 - lane) * 10, lane)).toMatchObject({ x: gate[0], y: gate[1] });
      expect(porterAt(20, lane)).toEqual(porterAt(0, lane));
    }
  });
  it('moves less than half a world pixel per 60 Hz sample and visits every pose', () => {
    for (const lane of [0, 1] as const) {
      const frames = new Set<number>();
      let max = 0;
      let last = porterAt(0, lane);
      for (let tick = 1; tick <= 1200; tick++) {
        const next = porterAt(tick / 60, lane);
        frames.add(next.frame);
        max = Math.max(max, Math.hypot(next.x - last.x, next.y - last.y));
        last = next;
      }
      expect(max).toBeLessThan(0.5);
      expect(frames.size).toBe(WALK_POSES);
    }
  });
});
