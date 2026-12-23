import { describe, expect, it } from 'vitest';
import { createRng } from '../random.ts';
import {
  RANKS_QUICK_PLANS,
  autoFormationRanks,
  countsOfRanks,
  validateFormationRanks,
} from './formationRanks.ts';

const UNITS = ['shieldbearer', 'halberdier', 'archer', 'cavalry', 'swordsman', 'sapper', 'hakim'] as const;
const TERRAINS = ['plain', 'forest', 'mountain', 'river'] as const;

const roster = (seed: string, total: number) => {
  const rng = createRng(seed);
  const types = rng.shuffle(UNITS).slice(0, 1 + rng.int(0, 6));
  const counts: Partial<Record<(typeof UNITS)[number], number>> = {};
  for (let left = total; left > 0; left--) {
    const unit = types[rng.int(0, types.length - 1)] ?? 'swordsman';
    counts[unit] = (counts[unit] ?? 0) + 1;
  }
  return counts;
};

describe('quick plans', () => {
  it('place a legal team with the same soldiers for any roster', () => {
    for (let i = 0; i < 150; i++) {
      const counts = roster(`plan-${i}`, 1 + ((i * 17) % 100));
      for (const terrain of TERRAINS) {
        for (const plan of RANKS_QUICK_PLANS) {
          const squads = autoFormationRanks(counts, terrain, plan.id);
          expect(countsOfRanks(squads)).toMatchObject(counts);
          expect(
            validateFormationRanks({ squads, kind: 'attack', terrain, available: counts }),
            `${plan.id} ${terrain} ${JSON.stringify(counts)}`,
          ).toBeNull();
        }
      }
    }
  }, 120_000);

  it('keeps what each plan promises', () => {
    const counts = { shieldbearer: 30, halberdier: 15, cavalry: 25, archer: 30 };
    const plan = (id: 'balanced' | 'shield_wall' | 'flank' | 'guard_bows') =>
      autoFormationRanks(counts, 'plain', id);
    const cav = (id: 'balanced' | 'flank') => plan(id).filter((s) => s.unit === 'cavalry');
    expect(cav('balanced').map((s) => s.x < 200)).toEqual([true, false]);
    expect(cav('flank')[0]).toMatchObject({ order: 'left' });
    expect(plan('shield_wall').find((s) => s.unit === 'shieldbearer')?.order).toBe('hold');
    const guard = plan('guard_bows');
    const spears = guard.find((s) => s.unit === 'halberdier');
    const ward = typeof spears?.order === 'object' ? guard[spears.order.protect] : undefined;
    expect(ward?.unit).toBe('archer');
  });
});
