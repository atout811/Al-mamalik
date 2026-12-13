import { it, expect } from 'vitest';
import { motion } from './motion.ts';
import type { Pose } from './model.ts';
const idle: Pose = { id: 1, side: 0, unit: 'swordsman', size: 5, x: 0, y: 0, action: 'idle' };
const log = [idle, idle, { ...idle, action: 'strike' as const, target: 2 }, idle, idle, idle].map((s, i) => ({
  ms: i * 100,
  units: [s],
}));
it('prepares without firing and samples recovery even after skipping contact', () => {
  expect(motion(idle, 100, log, 0)).toMatchObject({ action: 'strike', elapsed: -100, target: 2 });
  expect(motion(idle, 200, log, 0).phase).toBe(0.45);
  expect(motion(idle, 375, log, 0)).toMatchObject({ action: 'strike', elapsed: 175 });
  expect(motion(idle, 500, log, 0).action).toBe('idle');
});
it('reacts to losses and finishes falls after the last tick', () => {
  const hurt = { ...idle, size: 4 },
    dead = { ...idle, size: 0 };
  const history = [idle, hurt, dead].map((s, i) => ({ ms: i * 100, units: [s] }));
  expect(motion(hurt, 150, history, 0).action).toBe('hit');
  expect(motion(dead, 1100, history, 0)).toMatchObject({ action: 'fall', elapsed: 900 });
});
it('releases the arrow at contact at every replay speed', () => {
  const archer = { ...idle, unit: 'archer' as const };
  const shots = [idle, idle, idle, ...log.map((f) => f.units[0] ?? idle)].map((s, i) => ({
    ms: i * 100,
    units: [{ ...s, unit: archer.unit }],
  }));
  for (const speed of [1, 2, 4]) {
    const step = 16 * speed;
    const first = Math.ceil(200 / step) * step;
    expect(motion(archer, first - step, shots, 0).phase).toBeLessThan(0.56);
    expect(motion(archer, first, shots, 0).phase).toBeGreaterThan(0.56);
  }
});
