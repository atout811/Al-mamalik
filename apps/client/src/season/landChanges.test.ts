import { describe, expect, it } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';
import { heldBack, landChanges, ownersOf, readOwners, writeOwners } from './landChanges.ts';

const map = (...owners: (string | null)[]) =>
  ({
    myKingdomId: 'me',
    kingdoms: [{ id: 'me' }, { id: 'him' }],
    regions: owners.map((ownerId, i) => ({ id: `r${i}`, ownerId, stabilizingUntil: 5 })),
  }) as unknown as SeasonMapView;

describe('lands that changed hands', () => {
  it('finds my lost lands first, then the won ones, and ignores what does not touch me', () => {
    const seen = ownersOf(map('him', 'me', null, 'him', 'me'));
    expect(landChanges(seen, map('me', 'him', 'me', null, 'me'))).toEqual([
      { index: 1, from: 'me', to: 'him' },
      { index: 0, from: 'him', to: 'me' },
      { index: 2, from: null, to: 'me' },
    ]);
    expect(landChanges(ownersOf(map(null, 'him')), map('him', 'him'))).toEqual([]);
  });

  it('says nothing about lands this device never saw, or an unknown new owner', () => {
    expect(landChanges({}, map('me', 'him'))).toEqual([]);
    expect(landChanges(ownersOf(map('me', 'me')), map('gone', null))).toEqual([]);
  });

  it('holds a land in its old hands without touching the new map', () => {
    const next = map('me', 'me');
    const [change] = landChanges(ownersOf(map('him', 'me')), next);
    const held = heldBack(next, change ? [change] : []);
    expect(ownersOf(held)).toEqual({ r0: 'him', r1: 'me' });
    expect(next.regions[0]?.ownerId).toBe('me');
    expect(landChanges(ownersOf(held), next)).toHaveLength(1);
    expect(heldBack(next, [])).toBe(next);
  });

  it('remembers owners, and survives a damaged or blocked store', () => {
    const kept = new Map<string, string>();
    const store = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    };
    expect(readOwners(store, 'me')).toBeNull();
    writeOwners(store, 'me', { r0: 'him', r1: null });
    expect(readOwners(store, 'me')).toEqual({ r0: 'him', r1: null });
    for (const bad of ['{', '[]', '{"r0":3}']) {
      expect(readOwners({ getItem: () => bad }, 'me')).toBeNull();
    }
    expect(readOwners(null, 'me')).toBeNull();
  });
});
