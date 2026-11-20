import { describe, expect, it } from 'vitest';
import { createRng, hashSeed } from './random.ts';

describe('createRng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng('season-1');
    const b = createRng('season-1');
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('differs between seeds', () => {
    const a = Array.from({ length: 5 }, createRng('a').next);
    const b = Array.from({ length: 5 }, createRng('b').next);
    expect(a).not.toEqual(b);
  });

  it('accepts numeric seeds', () => {
    expect(createRng(42).next()).toBe(createRng(42).next());
  });

  it('next() stays in [0, 1)', () => {
    const rng = createRng('range');
    for (let i = 0; i < 10_000; i++) {
      const x = rng.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('int() covers the whole inclusive range and nothing outside it', () => {
    const rng = createRng('dice');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(rng.int(1, 6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('int() rejects bad ranges', () => {
    const rng = createRng(1);
    expect(() => rng.int(5, 1)).toThrow(RangeError);
    expect(() => rng.int(0.5, 2)).toThrow(RangeError);
  });

  it('chance() respects the extremes', () => {
    const rng = createRng('c');
    for (let i = 0; i < 100; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('pick() returns an element and rejects empty arrays', () => {
    const rng = createRng('p');
    expect(['x', 'y', 'z']).toContain(rng.pick(['x', 'y', 'z']));
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('shuffle() keeps every element and does not touch the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = createRng('s').shuffle(input);
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('hashSeed is stable', () => {
    expect(hashSeed('al-mamalik')).toBe(hashSeed('al-mamalik'));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
  });
});
