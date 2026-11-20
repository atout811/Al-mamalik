import { describe, expect, it } from 'vitest';
import { tick } from './tick.ts';

describe('tick', () => {
  it('exports a function (full behaviour is covered by the server tests, which own the DB fixture)', () => {
    expect(typeof tick).toBe('function');
  });
});
