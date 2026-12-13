import { describe, expect, it } from 'vitest';
import { guardMoves, guardPose, runningStep } from './guardMotion.ts';
import { drawGuard } from './guard.ts';
import { frames } from './atlas.ts';

describe('swordsman gallery', () => {
  it.each(guardMoves.map(([name]) => name))('keeps %s on the canvas', (move) => {
    const poses = new Set<string>();
    for (let i = 0; i < frames; i++) {
      const pixels = Array<string>(128 * 88).fill('');
      const ctx = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
          if (x < -32 || x + w > 96 || y < -20 || y + h > 68 || w < 1 || h < 1)
            throw Error('Clipped ' + i + ' at ' + x + ',' + y);
          for (let j = y; j < y + h; j++)
            pixels.fill(this.fillStyle, (j + 20) * 128 + x + 32, (j + 20) * 128 + x + 32 + w);
        },
      };
      drawGuard(ctx as unknown as CanvasRenderingContext2D, '#2255aa', i / frames, move);
      poses.add(pixels.join('|'));
    }
    expect(poses.size).toBeGreaterThan(12);
  });
  it('pins each planted foot and has an airborne phase', () => {
    for (const length of [38, 42]) {
      const start = runningStep(0, length);
      for (let i = 1; i <= 38; i++) {
        const { x, lift } = runningStep(i / 100, length);
        expect(x + (i * length) / 100).toBeCloseTo(start.x);
        expect(lift).toBe(0);
      }
      expect(runningStep(0.44, length).lift).toBeGreaterThan(0);
      expect(runningStep(0.94, length).lift).toBeGreaterThan(0);
    }
  });
  it('braces before recoil and holds the final fall', () => {
    expect(guardPose('block', 0.28).block).toBe(1);
    expect(guardPose('block', 0.38).recoil).toBe(1);
    expect(guardPose('strike', 0.46).strike).toBe(1);
    expect(guardPose('strike', 1).strike).toBe(0);
    expect(guardPose('fall', 0.98).fall).toBe(1);
  });
});
