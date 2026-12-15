import { describe, expect, it } from 'vitest';
import { dyeBuilding } from './capitalArt.ts';
import { PLAYER_COLORS } from '../ui/kit/theme.ts';

describe('season building palette', () => {
  it('keeps masonry, outline, wood, and translucent shadows unchanged for all teams', () => {
    const fixed = [225, 220, 163, 255, 22, 28, 46, 255, 189, 138, 89, 255, 42, 37, 49, 155];
    const variants = new Set<string>();
    for (const color of PLAYER_COLORS) {
      const data = new Uint8ClampedArray([71, 158, 174, 255, ...fixed]);
      dyeBuilding(data, color);
      expect([...data.slice(4)]).toEqual(fixed);
      variants.add(data.slice(0, 3).join(','));
    }
    expect(variants.size).toBe(PLAYER_COLORS.length);
  });
});
