import { describe, expect, it } from 'vitest';
import { SIM_TERRAINS, V6_BATTLE_TERRAIN } from '../config/arena.ts';
import { publicEffect } from './replay.ts';

describe('battle terrain mapping', () => {
  it('maps every map terrain to a Hex battle terrain', () => {
    for (const t of Object.values(V6_BATTLE_TERRAIN)) expect(SIM_TERRAINS).toContain(t);
  });
});

describe('publicEffect', () => {
  it('keeps only outcome fields', () => {
    expect(
      publicEffect({
        occupied: true,
        loot: { food: 12.7, gold: -3, x: 'a' },
        burned: 'farmland',
        stock: { food: 9 },
      }),
    ).toEqual({ occupied: true, loot: { food: 12 }, burned: 'farmland' });
    expect(publicEffect({ dummy: 'walled' })).toEqual({ dummy: 'walled' });
    expect(publicEffect({ dummy: 'nope' })).toEqual({});
    expect(publicEffect(null)).toEqual({});
  });
});
