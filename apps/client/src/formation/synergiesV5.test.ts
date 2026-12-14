import { describe, expect, it } from 'vitest';
import { computeSynergyTethersV5 } from './synergiesV5.ts';

describe('computeSynergyTethersV5', () => {
  const plainArena = { terrain: 'plain' as const };

  it('detects phalanx between adjacent spearman and swordsman', () => {
    const tethers = computeSynergyTethersV5({
      cells: [
        { unit: 'spearman', size: 10, x: 12, y: 38 },
        { unit: 'swordsman', size: 10, x: 16, y: 39 },
      ],
      fortPieces: [],
      side: 'attacker',
      arena: plainArena,
    });
    expect(tethers).toHaveLength(1);
    expect(tethers[0]?.synergy).toBe('phalanx');
    expect(tethers[0]?.label).toBe('تلاحم');
  });

  it('detects guardedBackline for attacker (guard at smaller y) and defender (guard at larger y)', () => {
    const atk = computeSynergyTethersV5({
      cells: [
        { unit: 'archer', size: 10, x: 14, y: 40 },
        { unit: 'spearman', size: 10, x: 15, y: 37 },
      ],
      fortPieces: [],
      side: 'attacker',
      arena: plainArena,
    });
    expect(atk.map((t) => t.synergy)).toEqual(['guardedBackline']);
    expect(atk[0]?.label).toBe('حماية');

    const def = computeSynergyTethersV5({
      cells: [
        { unit: 'catapult', size: 3, x: 14, y: 6 },
        { unit: 'levy', size: 10, x: 14, y: 10 },
      ],
      fortPieces: [],
      side: 'defender',
      arena: plainArena,
    });
    expect(def.map((t) => t.synergy)).toEqual(['guardedBackline']);
  });

  it('suppresses guardedBackline on a tower or mountain high ground', () => {
    const onTower = computeSynergyTethersV5({
      cells: [
        { unit: 'archer', size: 10, x: 14, y: 8 },
        { unit: 'spearman', size: 10, x: 14, y: 11 },
      ],
      fortPieces: [{ piece: 'tower', x: 14, y: 8 }],
      side: 'defender',
      arena: plainArena,
    });
    expect(onTower).toEqual([]);

    const onMountain = computeSynergyTethersV5({
      cells: [
        { unit: 'archer', size: 10, x: 14, y: 3 },
        { unit: 'spearman', size: 10, x: 14, y: 6 },
      ],
      fortPieces: [],
      side: 'defender',
      arena: { terrain: 'mountain' },
    });
    expect(onMountain).toEqual([]);
  });

  it('detects healerSanctuary when at least 2 allies are within radius', () => {
    const oneAlly = computeSynergyTethersV5({
      cells: [
        { unit: 'healer', size: 5, x: 15, y: 40 },
        { unit: 'swordsman', size: 10, x: 18, y: 40 },
      ],
      fortPieces: [],
      side: 'attacker',
      arena: plainArena,
    });
    expect(oneAlly).toEqual([]);

    const twoAllies = computeSynergyTethersV5({
      cells: [
        { unit: 'healer', size: 5, x: 15, y: 40 },
        { unit: 'swordsman', size: 10, x: 18, y: 40 },
        { unit: 'levy', size: 10, x: 12, y: 42 },
      ],
      fortPieces: [],
      side: 'attacker',
      arena: plainArena,
    });
    expect(twoAllies).toHaveLength(2);
    expect(twoAllies.every((t) => t.synergy === 'healerSanctuary' && t.label === 'حرم الحكيم')).toBe(true);
  });

  it('filters tethers to selectedIndex when provided', () => {
    const tethers = computeSynergyTethersV5({
      cells: [
        { unit: 'spearman', size: 10, x: 10, y: 38 },
        { unit: 'swordsman', size: 10, x: 13, y: 38 },
        { unit: 'archer', size: 10, x: 24, y: 42 },
        { unit: 'levy', size: 10, x: 24, y: 39 },
      ],
      fortPieces: [],
      side: 'attacker',
      arena: plainArena,
      selectedIndex: 2,
    });
    expect(tethers).toHaveLength(1);
    expect(tethers[0]?.synergy).toBe('guardedBackline');
  });
});
