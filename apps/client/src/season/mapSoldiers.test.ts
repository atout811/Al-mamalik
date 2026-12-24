import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('./factionArt.ts', () => ({ resolveKingdomHex: (c: number) => c }));

import { dyeTeal, mapSoldierFrame, mapSoldierUnit, roadFacing } from './mapSoldiers.ts';

describe('map soldiers', () => {
  it('shows the biggest group of an own army and never the make-up of an enemy one', () => {
    expect(mapSoldierUnit({ mine: true, units: { archer: 10, cavalry: 30 } })).toBe('cavalry');
    expect(mapSoldierUnit({ mine: true, units: {} })).toBe('shieldbearer');
    expect(mapSoldierUnit({ mine: false, units: { cavalry: 30 } })).toBe('shieldbearer');
  });

  it('faces the way the road goes', () => {
    expect(roadFacing(0)).toEqual({ dir: 'e', flip: false });
    expect(roadFacing(Math.PI)).toEqual({ dir: 'e', flip: true });
    expect(roadFacing(-Math.PI / 2)).toEqual({ dir: 'n', flip: false });
    expect(roadFacing(Math.PI / 2)).toEqual({ dir: 's', flip: false });
    expect(roadFacing((Math.PI * 3) / 4)).toEqual({ dir: 'se', flip: true });
  });

  it('gives every drawing its own frame', () => {
    const ids = new Set<number>();
    for (const dir of ['n', 'ne', 'e', 'se', 's'] as const) {
      for (let n = 0; n < 8; n++) ids.add(mapSoldierFrame(dir, 'idle', n));
      for (let n = 0; n < 12; n++) ids.add(mapSoldierFrame(dir, 'walk', n));
    }
    expect(ids.size).toBe(100);
    expect(Math.max(...ids)).toBe(99);
  });

  it('dyes only the teal cloth', () => {
    const px = new Uint8ClampedArray([30, 150, 160, 255, 180, 120, 70, 255]);
    dyeTeal(px, 0xd8362e);
    expect([...px]).toEqual([0xd8, 0x36, 0x2e, 255, 180, 120, 70, 255]);
  });
});
