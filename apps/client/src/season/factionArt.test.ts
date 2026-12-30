import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS } from '../ui/kit/theme.ts';
import { baseFaction, factionsFor, hslToRgb, isTeamBlue, rgbToHsl, swapPixels } from './factionArt.ts';

describe('faction art (player colours on the blue sheets)', () => {
  it('swaps the blue sheet for every player and keeps black for bandits', () => {
    PLAYER_COLORS.forEach((_, c) => expect(baseFaction(c)).toBe('blue'));
    expect(baseFaction(null)).toBe('black');
    expect(factionsFor([1, 5, null])).toEqual(['blue', 'black']);
    expect(factionsFor([])).toEqual(['blue']);
  });

  it('round-trips colours through HSL', () => {
    for (const c of PLAYER_COLORS) {
      const rgb: [number, number, number] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
      const back = hslToRgb(...rgbToHsl(...rgb));
      back.forEach((v, i) => expect(Math.abs(v - (rgb[i] ?? 0))).toBeLessThanOrEqual(1));
    }
  });

  it('recolours only the team blue, keeping stone, wood, skin and outlines', () => {
    const px = new Uint8ClampedArray([
      0x3d,
      0x8a,
      0xa6,
      255, // sheet blue → becomes the player's colour
      0x8a,
      0x5a,
      0x3a,
      255, // wood
      0x9a,
      0x9a,
      0x9a,
      255, // stone grey
      0x3d,
      0x8a,
      0xa6,
      0, // transparent: untouched
    ]);
    const before = [...px];
    swapPixels(px, 0x5a9a4a);
    expect(Math.abs((px[0] ?? 0) - 0x5a)).toBeLessThanOrEqual(2);
    expect(Math.abs((px[1] ?? 0) - 0x9a)).toBeLessThanOrEqual(2);
    expect(Math.abs((px[2] ?? 0) - 0x4a)).toBeLessThanOrEqual(2);
    expect([...px.slice(4)]).toEqual(before.slice(4));
  });

  it('treats only saturated blues as team colour', () => {
    expect(isTeamBlue(...(rgbToHsl(0x3d, 0x8a, 0xa6).slice(0, 2) as [number, number]))).toBe(true);
    expect(isTeamBlue(...(rgbToHsl(0x8a, 0x5a, 0x3a).slice(0, 2) as [number, number]))).toBe(false);
    expect(isTeamBlue(...(rgbToHsl(0x80, 0x84, 0x88).slice(0, 2) as [number, number]))).toBe(false);
  });
});
