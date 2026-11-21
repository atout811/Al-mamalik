import { describe, expect, it } from 'vitest';
import { cellKey, type SiegeEvent } from '@mamalik/shared';
import { CELL } from '../kingdom/townLayout.ts';
import { battleField, replayTerrain, squadSlots } from './presentation.ts';
import { sampleBattle } from './sample.ts';
import { replayAt } from './state.ts';

const sample = sampleBattle().log;

describe('Tiny Swords replay layout', () => {
  it('places capital cells and approach cells on the same 64px tile grid', () => {
    const field = battleField(sample);
    expect(field.origin(-sample.margin, -sample.margin)).toEqual([2 * CELL, 2 * CELL]);
    expect(field.centre(0, 0)).toEqual([(field.margin + 0.5) * CELL, (field.margin + 0.5) * CELL]);
    const move = sample.events.find((e) => e.type === 'move');
    if (!move) throw new Error('Sample has no approach');
    expect(field.centre(move.col, move.row).every((v) => v >= 0 && v < field.size)).toBe(true);
  });

  it('gives visible and falling squads distinct slots when the log puts them on one cell', () => {
    const [source] = replayAt(sample, 0).squads;
    if (!source) throw new Error('Sample has no squads');
    const squads = [
      { ...source, id: 'A', visible: true },
      { ...source, id: 'B', visible: false, lost: true },
      { ...source, id: 'C', visible: true },
      { ...source, id: 'D', visible: false },
    ];
    expect([...squadSlots(squads, new Set(['B']))]).toEqual([
      ['A', [-29, 0]],
      ['B', [0, 0]],
      ['C', [29, 0]],
    ]);
    expect(squadSlots(squads, new Set()).has('B')).toBe(false);
  });

  it('reveals a trap at its recorded tick unless the local practice layout already shows it', () => {
    const moat = { col: 6, row: 3 };
    const trap = { col: 2, row: 4, kind: 'spikes' } as const;
    const events: SiegeEvent[] = [
      { t: 7, type: 'moat_filled', ...moat, squad: 'A2' },
      { t: 8, type: 'trap', ...trap, squad: 'A2', damage: 2, left: 2 },
    ];
    const log = { ...sample, events };
    const terrain = replayTerrain(log);
    expect(terrain.pieces).toEqual([{ ...moat, kind: 'moat' }, trap]);
    expect(terrain.filledAt.get(cellKey(moat.col, moat.row))).toBe(7);
    expect(terrain.revealedAt.get(cellKey(trap.col, trap.row))).toBe(8);
    expect(replayTerrain({ ...log, fieldPieces: [trap] }).revealedAt.size).toBe(0);
  });
});
