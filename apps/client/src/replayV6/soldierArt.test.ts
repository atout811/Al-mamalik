import { describe, expect, it } from 'vitest';
import type { CombatRanksFrame } from '@mamalik/shared';
import { facingOf, fallenSoldiers, FALL_MS, soldierCell, soldierFrame } from './soldierArt.ts';

describe('soldier directions', () => {
  it('turns with the heading and mirrors the left side', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315].map((d) => facingOf(d))).toEqual([
      { dir: 'n', flip: false },
      { dir: 'ne', flip: false },
      { dir: 'e', flip: false },
      { dir: 'se', flip: false },
      { dir: 's', flip: false },
      { dir: 'se', flip: true },
      { dir: 'e', flip: true },
      { dir: 'ne', flip: true },
    ]);
  });
  it('accepts any angle', () => {
    expect(facingOf(-90)).toEqual(facingOf(270));
    expect(facingOf(725)).toEqual(facingOf(5));
    expect(facingOf(-10).dir).toBe('n');
  });
});

describe('soldier frames', () => {
  const at = { timeMs: 0, phase: 0, offset: 0, gallop: false };
  it('loops a walk through every drawing', () => {
    const seen = new Set(
      Array.from({ length: 72 }, (_, i) => soldierFrame('walk', 12, { ...at, timeMs: i * 10 })),
    );
    expect(seen.size).toBe(12);
    expect(soldierFrame('walk', 12, { ...at, timeMs: 720 })).toBe(0);
  });
  it('holds the last drawing of a blow', () => {
    expect(soldierFrame('attack', 10, { ...at, phase: 0 })).toBe(0);
    expect(soldierFrame('attack', 10, { ...at, phase: 1 })).toBe(9);
  });
});

describe('fallen soldiers', () => {
  const frame = (tick: number, n: number) =>
    ({ tick, squads: [[200, 300, n, 2, 0, 100, 0]] }) as unknown as CombatRanksFrame;
  const frames = [frame(0, 10), frame(1, 8), frame(2, 8)];
  it('shows each loss once, near its squad, and then clears it', () => {
    const now = fallenSoldiers(frames, 2, 2, 100);
    expect(now).toHaveLength(2);
    expect(new Set(now.map((f) => `${f.x},${f.y}`)).size).toBe(2);
    for (const f of now) expect(Math.hypot(f.x - 200, f.y - 300)).toBeLessThan(45);
    expect(fallenSoldiers(frames, 2, 1 + FALL_MS / 100, 100)).toHaveLength(0);
  });
  it('is the same for the same moment', () => {
    expect(fallenSoldiers(frames, 2, 2.4, 100)).toEqual(fallenSoldiers(frames, 2, 2.4, 100));
  });
});

it('finds each drawing in the sheet the builder writes', () => {
  expect(soldierCell('n', 'idle', 0)).toEqual({ col: 0, row: 0 });
  expect(soldierCell('ne', 'idle', 0)).toEqual({ col: 43 % 16, row: 2 });
  expect(soldierCell('s', 'fall', 7)).toEqual({ col: 214 % 16, row: 13 });
});
