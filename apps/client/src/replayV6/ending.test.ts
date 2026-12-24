import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({
  default: { Math: { Clamp: (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)) } },
}));
vi.mock('../ui/kit/index.ts', () => ({ COLORS: {}, WORLD: {} }));
vi.mock('./ranksCanvas.ts', () => ({}));
vi.mock('./soldierArt.ts', () => ({}));
import { cheer, ENDING, flagSpot, flight } from './ending.ts';

describe('the end of a battle', () => {
  it('puts the flag beside the winners who still stand, inside the field', () => {
    const squads = [
      { side: 'attacker', n: 10, x: 100, y: 200 },
      { side: 'attacker', n: 0, x: 390, y: 200 },
      { side: 'defender', n: 5, x: 300, y: 100 },
    ] as const;
    expect(flagSpot(squads, 'attacker')).toEqual({ x: 144, y: 200, midX: 122 });
    expect(flagSpot(squads, 'defender').x).toBe(256);
    expect(flagSpot([], 'attacker')).toEqual({ x: 200, y: 270, midX: 200 });
    const corner = flagSpot([{ side: 'attacker', n: 1, x: 390, y: 495 }], 'attacker');
    expect(corner.x).toBeLessThanOrEqual(360);
    expect(corner.y).toBeLessThanOrEqual(440);
  });

  it('runs the beaten away and has them gone before the card opens', () => {
    for (const seed of [0, 0.5, 1]) {
      expect(flight(0, seed)).toEqual({ far: 0, alpha: 1 });
      expect(flight(1500, seed).far).toBeGreaterThan(flight(800, seed).far);
      expect(flight(ENDING.cardAt, seed).alpha).toBe(0);
    }
  });

  it('keeps the winners on the ground until they cheer', () => {
    expect(cheer(ENDING.cheerAt - 1, 0)).toEqual({ up: 0, armed: false, facing: false });
    const ups = Array.from({ length: 60 }, (_, i) => cheer(ENDING.cheerAt + i * 20, 0).up);
    expect(Math.min(...ups)).toBe(0);
    expect(Math.max(...ups)).toBeLessThanOrEqual(6);
    expect(Math.max(...ups)).toBeGreaterThan(5);
  });
});
