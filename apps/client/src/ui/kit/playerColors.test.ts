import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS, WORLD } from './theme.ts';

/** OKLab, where equal distances look about equally different. */
function oklab(hex: number): [number, number, number] {
  const [r, g, b] = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
/** Lightness counts a little less: it is the first thing lost on a small flag. */
const apart = (a: number, b: number) => {
  const [p, q] = [oklab(a), oklab(b)];
  return Math.hypot(0.8 * (p[0] - q[0]), p[1] - q[1], p[2] - q[2]);
};

describe('player colours', () => {
  it('no two kingdoms look alike, and none looks like the bandits', () => {
    PLAYER_COLORS.forEach((a, i) => {
      expect(apart(a, WORLD.neutral), `${i + 1} and bandits`).toBeGreaterThan(0.11);
      PLAYER_COLORS.slice(0, i).forEach((b, j) =>
        // The palette before 2026-12-22 had pairs at 0.076.
        expect(apart(a, b), `${j + 1} and ${i + 1}`).toBeGreaterThan(0.14),
      );
    });
  });
});
