import { describe, expect, it } from 'vitest';
import { ARENA_TERRAIN, DUMMY_ARMIES, DUMMY_IDS, SIM_TERRAINS } from '../config/arena.ts';
import { checkFortPieces, simulateBattle } from './sim.ts';
import { publicEffect, SAMPLE_FORMATION, TrainingCommand } from './replay.ts';

describe('training dummies', () => {
  it.each(DUMMY_IDS)('%s is a legal defence that fights on every terrain', (id) => {
    const d = DUMMY_ARMIES[id];
    expect(checkFortPieces(d.fortLevel, d.side.fortPieces)).toBeNull();
    for (const terrain of SIM_TERRAINS) {
      const { log } = simulateBattle(SAMPLE_FORMATION, d.side, { terrain, fortLevel: d.fortLevel }, id);
      expect(log.rounds.length).toBeGreaterThan(0);
    }
  });

  it('maps every map terrain to an arena', () => {
    for (const t of Object.values(ARENA_TERRAIN)) expect(SIM_TERRAINS).toContain(t);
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

describe('TrainingCommand', () => {
  it('defaults the terrain and accepts reserves', () => {
    const cmd = TrainingCommand.parse({
      dummy: 'horde',
      squads: [
        { unit: 'levy', size: 5, col: 0, row: 0 },
        { unit: 'archer', size: 5, col: null, row: null },
      ],
    });
    expect(cmd.terrain).toBe('plain');
  });

  it('refuses half-placed squads, shared cells and extra fields', () => {
    const bad = [
      { dummy: 'horde', squads: [{ unit: 'levy', size: 5, col: 0, row: null }] },
      {
        dummy: 'horde',
        squads: [
          { unit: 'levy', size: 5, col: 1, row: 1 },
          { unit: 'levy', size: 5, col: 1, row: 1 },
        ],
      },
      { dummy: 'horde', seed: 'mine' },
      { dummy: 'horde', terrain: 'swamp' },
    ];
    for (const b of bad) expect(TrainingCommand.safeParse(b).success).toBe(false);
  });
});
