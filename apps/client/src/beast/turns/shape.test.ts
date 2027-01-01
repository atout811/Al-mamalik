import { expect, it } from 'vitest';
import { onHer, placeOn, tailPoints } from './shape.ts';

const up = { x: 195, y: 234, size: 1.45, roll: 0 };

it('knows her chest and her body, on her legs, fallen to a side and on her back', () => {
  for (const roll of [0, 17, -17, 180, 184]) {
    const her = { ...up, roll };
    for (const [x, y] of [
      [0, 22],
      [52, 56],
      [-52, 56],
      [70, 0],
    ] as const)
      expect(onHer(her, placeOn(her, x, y)), `${roll}: ${x} ${y}`).toBe(true);
  }
  // On her back the chest is above her middle.
  expect(placeOn({ ...up, roll: 180 }, 0, 22).y).toBeLessThan(up.y);
});

it('is missed by what lands in the sand', () => {
  for (const roll of [0, 180]) {
    expect(onHer({ ...up, roll }, { x: 195, y: 470 })).toBe(false);
    expect(onHer({ ...up, roll }, { x: 10, y: 60 })).toBe(false);
  }
});

it('spaces the plates of her tail evenly, at rest and in the ground', () => {
  for (const her of [
    { x: 200, y: 118, tip: { x: 150, y: 20 }, strike: 0 },
    { x: 200, y: 118, tip: { x: 210, y: 230 }, strike: 1 },
  ]) {
    const pts = tailPoints(her, 14);
    const gaps = pts.slice(1).map((p, i) => Math.hypot(p.x - (pts[i]?.x ?? 0), p.y - (pts[i]?.y ?? 0)));
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.4);
  }
});
