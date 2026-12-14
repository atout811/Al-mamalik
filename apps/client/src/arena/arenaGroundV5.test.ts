import { describe, expect, it, vi } from 'vitest';
import type { SimV5Arena } from '@mamalik/shared';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('../ui/kit/index.ts', () => ({ WORLD: { grass: 0x8fb54a, foam: 0xdcf8f0 } }));

import { resolveArenaTerrain } from './arenaGroundV5.ts';

function arenaWith(rows: string[]): SimV5Arena {
  return {
    width: rows[0]?.length ?? 0,
    height: rows.length,
    rows,
    zones: { defender: { y0: 0, y1: 1 }, attacker: { y0: 2, y1: 3 } },
  } as unknown as SimV5Arena;
}

describe('resolveArenaTerrain', () => {
  it('honors explicit terrain tags including plains alias', () => {
    const a = arenaWith(['....', '....', '....', '....']);
    expect(resolveArenaTerrain(a, 'river')).toBe('river');
    expect(resolveArenaTerrain(a, 'mountain')).toBe('mountain');
    expect(resolveArenaTerrain(a, 'forest')).toBe('forest');
    expect(resolveArenaTerrain(a, 'plains')).toBe('plain');
  });

  it('infers river, mountain, forest, and plain from arena rows when no tag is passed', () => {
    expect(resolveArenaTerrain(arenaWith(['~~~~~~~~', '~~~~~~~~', '========', '........']))).toBe('river');
    expect(resolveArenaTerrain(arenaWith(['^^^^^^^^', '^^^^^^^^', '........', '........']))).toBe('mountain');
    expect(resolveArenaTerrain(arenaWith(['TTTTTTTT', 'TTTTTTTT', '........', '........']))).toBe('forest');
    expect(resolveArenaTerrain(arenaWith(['........', '........', '........', '........']))).toBe('plain');
  });
});
