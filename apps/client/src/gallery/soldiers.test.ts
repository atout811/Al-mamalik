import { describe, expect, it } from 'vitest';
import { footAt, stride } from './soldiers.ts';

import { type Role, roles, drawUnit, gait, stepDistance, loopDistance, travel } from './atlas.ts';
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
describe.each(roles)('%s', (role) => {
  it('steps through every frame and wraps in both directions without jumping the road', () => {
    let d = 0;
    expect(loopDistance % travel(role)).toBe(0);
    expect(loopDistance % 240).toBe(0);
    for (let i = 0; i < 36; i++) {
      expect(gait(d, role)).toBe(i);
      d = stepDistance(d, role, 1);
    }
    expect(gait(d, role)).toBe(0);
    expect(gait(stepDistance(0, role, -1), role)).toBe(35);
  });
  it('keeps 36 distinct poses inside a 64px texture in contact with the ground', () => {
    const frames = new Set<string>();
    for (let frame = 0; frame < 36; frame++) {
      const pixels = raster(role, frame / 36);
      expect(pixels.slice(57 * 64, 58 * 64).some(Boolean)).toBe(true);
      expect(pixels).toContain('#2255aa');
      frames.add(pixels.join('|'));
    }
    expect(frames.size).toBe(36);
  });
});
function raster(role: Role, phase: number) {
  const pixels = Array<string>(64 * 64).fill('');
  const ctx = {
    fillStyle: '',
    save() {},
    restore() {},
    fillRect(x: number, y: number, w: number, h: number) {
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + w > 64 || y + h > 58)
        throw Error('Out of bounds at ' + x + ',' + y);
      for (let i = y; i < y + h; i++) pixels.fill(this.fillStyle, i * 64 + x, i * 64 + x + w);
    },
  };
  drawUnit(ctx as unknown as CanvasRenderingContext2D, role, '#2255aa', phase);
  return pixels;
}
it('keeps all seven silhouettes distinct independently of kingdom colour', () => {
  const outlines = roles.map((role) =>
    raster(role, 0)
      .map((pixel) => (pixel ? 'x' : '.'))
      .join(''),
  );
  expect(new Set(outlines).size).toBe(roles.length);
});
