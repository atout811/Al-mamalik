import { expect, it } from 'vitest';
import { flight, travel } from './flight.ts';
import { facing } from './vertical.ts';
import type { Frame, Pose } from './model.ts';
it.each(['archer', 'catapult', 'healer'] as const)('lands %s at the logged position and time', (unit) => {
  const actor: Pose = { unit, id: 1, size: 2, side: 0, x: 10, y: 300, action: 'idle' };
  const log: Frame[] = Array.from({ length: 8 }, (_, i) => ({
    ms: i * 100,
    units: [
      i === 7 ? { ...actor, action: 'strike', target: 2 } : actor,
      { ...actor, id: 2, x: 80 + i * 10, y: 80 },
    ],
  }));
  const start = 700 - travel(unit);
  expect(flight(log, 0, start - 1, unit)).toBeUndefined();
  expect(flight(log, 0, start, unit)).toMatchObject({ x: 10, y: 288, t: 0 });
  const mid = flight(log, 0, (start + 700) / 2, unit);
  expect(mid?.x).toBe(80);
  expect(mid?.y).toBeLessThan(184);
  expect(flight(log, 0, 699, unit)?.x).toBeGreaterThan(149);
  expect(flight(log, 0, 700, unit)).toBeUndefined();
});
it('turns toward the opposite rank without flickering on diagonal drift', () => {
  expect(facing(2, -25, 'right')).toBe('up');
  expect(facing(2, 25, 'left')).toBe('down');
  expect(facing(10, 10, 'down')).toBe('down');
  expect(facing(-25, 5, 'down')).toBe('left');
  expect(facing(0, 0, 'up')).toBe('up');
});
