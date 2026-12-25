import { describe, expect, it } from 'vitest';
import { cullOutside } from './mapCull.ts';

const view = { x: 0, y: 0, right: 100, bottom: 200 };
const at = (x: number, y: number, size = 10, more = {}) => ({
  cameraFilter: 0,
  type: 'Image',
  x,
  y,
  displayWidth: size,
  displayHeight: size,
  ...more,
});

describe('cullOutside', () => {
  it('leaves out only what cannot reach the view, and takes it back when the view moves', () => {
    const inside = at(50, 50);
    const edge = at(-15, 50);
    const outside = at(-25, 50);
    expect(cullOutside([inside, edge, outside], 1, view)).toBe(1);
    expect([inside, edge, outside].map((o) => o.cameraFilter)).toEqual([0, 0, 1]);
    cullOutside([outside], 1, { ...view, x: -30 });
    expect(outside.cameraFilter).toBe(0);
  });

  it('keeps big pieces whose anchor is far away and other cameras’ filters', () => {
    const ground = at(-1000, -1000, 3000);
    const flipped = at(-15, 50, 10, { displayWidth: -10, cameraFilter: 2 });
    const gone = at(500, 50, 10, { cameraFilter: 2 });
    cullOutside([ground, flipped, gone], 1, view);
    expect([ground, flipped, gone].map((o) => o.cameraFilter)).toEqual([0, 2, 3]);
  });

  it('always draws graphics and gives containers room for what they hold', () => {
    const lines = at(900, 900, 0, { type: 'Graphics' });
    const army = at(-100, 50, 0, { type: 'Container' });
    const far = at(-130, 50, 0, { type: 'Container' });
    const guide = at(0, 0, 0, { type: 'Container' });
    cullOutside([lines, army, far], 1, view);
    expect([lines, army, far].map((o) => o.cameraFilter)).toEqual([0, 0, 1]);
    cullOutside([guide], 1, { x: 900, y: 900, right: 1300, bottom: 1700 });
    expect(guide.cameraFilter).toBe(0);
  });
});
