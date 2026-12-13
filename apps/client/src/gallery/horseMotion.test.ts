import { expect, it } from 'vitest';
import { moves, gallopFoot, horsePose } from './horseMotion.ts';
import { drawSoldier } from './soldiers.ts';
import { frames } from './atlas.ts';

it.each(moves.map(([name]) => name))('draws %s within the rider canvas', (move) => {
  const poses = new Set<string>();
  for (let i = 0; i < frames; i++) {
    const pixels = Array<string>(128 * 88).fill('');
    const c = {
      fillStyle: '',
      save() {},
      restore() {},
      fillRect(x: number, y: number, w: number, h: number) {
        if (x < -32 || x + w > 96 || y < -20 || y + h > 68)
          throw Error('Clipped ' + i + ' at ' + x + ',' + y);
        for (let j = y; j < y + h; j++)
          pixels.fill(this.fillStyle, (j + 20) * 128 + x + 32, (j + 20) * 128 + x + 32 + w);
      },
    };
    drawSoldier(
      c as unknown as CanvasRenderingContext2D,
      true,
      '#3d8aa6',
      i / frames,
      'swordsman',
      false,
      move,
    );
    poses.add(pixels.join('|'));
  }
  expect(poses.size).toBeGreaterThan(15);
});
it('holds a stationary contact, then suspends all four feet in a gallop', () => {
  const start = gallopFoot(0, false, false, 50);
  for (let i = 1; i <= 30; i++) expect(gallopFoot(i / 100, false, false, 50).x + i / 2).toBeCloseTo(start.x);
  for (const fore of [true, false])
    for (const near of [true, false]) expect(gallopFoot(0.9, fore, near, 50).lift).toBeGreaterThan(0);
});
it('recovers after a strike and settles after a fall', () => {
  expect(horsePose('strike', 0.5).strike).toBe(1);
  expect(horsePose('strike', 1).strike).toBe(0);
  expect(horsePose('fall', 0.98).fall).toBe(1);
});
