import { describe, expect, it } from 'vitest';
import type { SiegeEvent } from '@mamalik/shared';
import { CAPITAL_ORIGIN, capitalDepth, isoQuad, projectIso } from '../kingdom/capitalIso.ts';
import {
  battleHeading,
  battlePoint,
  effectForEvent,
  replayField,
  replayTerrain,
  squadDepth,
} from './isoReplay.ts';
import { sampleBattle } from './sample.ts';

describe('isometric battle coordinates', () => {
  it('shares the capital origin and centres cells, including negative and fractional cells', () => {
    expect(replayField(0).origin).toEqual(CAPITAL_ORIGIN);
    const { origin, width, height } = replayField(8);
    const [x, y] = battlePoint(0, 0, origin);
    expect(battlePoint(1, 0, origin)).toEqual([x + 32, y + 16]);
    expect(battlePoint(0, 1, origin)).toEqual([x - 32, y + 16]);
    expect(battlePoint(0.5, -0.5, origin)).toEqual([x + 32, y]);
    expect(battlePoint(0, 0, origin, 48)).toEqual([x, y - 48]);
    const [, east, front, west] = isoQuad(-8, -8, 36, 36, 0, origin);
    expect(west[0]).toBeGreaterThan(0);
    expect(east[0]).toBeLessThan(width);
    expect(front[1]).toBeLessThan(height);
    expect(battlePoint(9, 9, origin)).toEqual(projectIso(9.5, 9.5, 0, origin));
  });

  it('interleaves feet, structure front edges and parapet squads in a stable order', () => {
    const tower = capitalDepth(5, 5, 200);
    const far = squadDepth(4, 4, 0);
    const near = squadDepth(4, 5, 0);
    const mounted = squadDepth(4, 4, 7, tower);
    expect([near, mounted, far, tower].sort((a, b) => a - b)).toEqual([far, tower, mounted, near]);
    expect(squadDepth(5, 4, 1)).toBeGreaterThan(near);
    expect(squadDepth(4.5, 4, 0)).toBeLessThan(tower);
  });

  it('faces arrivals in and retreat out along the logged approach side', () => {
    expect(battleHeading('N', true)).toEqual([0, 1]);
    expect(battleHeading('E', true)[0]).toBe(-1);
    expect(battleHeading('W', false)[0]).toBe(-1);
    expect(battleHeading('S', false)[1]).toBe(1);
  });
});

describe('battle event effects', () => {
  const cell = { col: 3, row: 5 };
  const hit = { t: 9, target: 'A2', damage: 2, left: 1 };
  const cases: [SiegeEvent, ReturnType<typeof effectForEvent>][] = [
    [
      { ...hit, type: 'shoot', tower: cell },
      { kind: 'arrow', from: cell, to: 'A2' },
    ],
    [
      { ...hit, type: 'shoot', squad: 'D3' },
      { kind: 'arrow', from: 'D3', to: 'A2' },
    ],
    [
      { ...hit, type: 'melee', squad: 'D3' },
      { kind: 'melee', squad: 'A2' },
    ],
    [
      { t: 9, type: 'wall_hit', ...cell, kind: 'wall_stone', squad: 'A2', hp: 12, damage: 4 },
      { kind: 'wall_hit', cell },
    ],
    [
      { t: 9, type: 'breach', ...cell, kind: 'wall_stone' },
      { kind: 'breach', cell },
    ],
    [
      { t: 9, type: 'gate_open', ...cell, squad: 'D3' },
      { kind: 'gate_open', cell },
    ],
    [
      { t: 9, type: 'trap', ...cell, kind: 'oil', squad: 'A2', damage: 6, left: 1 },
      { kind: 'oil', cell },
    ],
    [
      { t: 9, type: 'trap', ...cell, kind: 'spikes', squad: 'A2', damage: 6, left: 0 },
      { kind: 'spikes', cell },
    ],
    [
      { t: 9, type: 'squad_lost', squad: 'A2', side: 'attacker' },
      { kind: 'squad_lost', squad: 'A2' },
    ],
    [{ t: 9, type: 'retreat', lostShare: 0.5 }, { kind: 'retreat' }],
    [{ t: 9, type: 'move', ...cell, squad: 'A2' }, undefined],
    [{ ...hit, type: 'shoot' }, undefined],
  ];
  it.each(cases)('maps %j to %j', (event, effect) => {
    expect(effectForEvent(event)).toEqual(effect);
  });

  it('keeps available practice terrain and falls back to recorded cells for old replays', () => {
    const events: SiegeEvent[] = [
      { t: 7, type: 'moat_filled', ...cell, squad: 'A2' },
      { t: 8, type: 'trap', col: 2, row: 4, kind: 'spikes', squad: 'A2', damage: 2, left: 2 },
    ];
    const log = { ...sampleBattle().log, events };
    const { pieces, filledAt } = replayTerrain(log);
    expect(pieces).toEqual([
      { ...cell, kind: 'moat' },
      { col: 2, row: 4, kind: 'spikes' },
    ]);
    expect([...filledAt.values()]).toEqual([7]);
    const oil = { col: 3, row: 8, kind: 'oil' } as const;
    expect(replayTerrain({ ...log, fieldPieces: [oil] }).pieces).toEqual([oil, ...pieces]);
  });
});
