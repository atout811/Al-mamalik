import { describe, expect, it, vi } from 'vitest';
import type { AssaultView, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({ default: { GameObjects: { Container: vi.fn() } } }));

import { SLOT_EFFECT } from '../season/buildRing.ts';
import { computeNextAction } from '../season/nextAction.ts';
import { setSeasonClock } from '../season/seasonClock.ts';
import { assaultSheet } from './assaultSheet.ts';
import { dropUnsent, keepUnsent, unsent } from './left.ts';
import { asMany } from './useAssault.ts';

const NOW = Date.UTC(2026, 11, 31, 12);
const view = (o: Partial<AssaultView> = {}): AssaultView => ({
  id: 'a1',
  armyId: 'army',
  regionId: 'r1',
  role: 'attacker',
  otherKingdomId: 'k2',
  dueAt: NOW + 40 * 60_000,
  ...o,
});
const map = (assaults: AssaultView[]): SeasonMapView =>
  ({
    season: { assault: true },
    myKingdomId: 'k1',
    kingdoms: [
      { id: 'k1', name: 'أنا' },
      { id: 'k2', name: 'سامي' },
    ],
    regions: [{ id: 'r1', name: 'بر المها', terrain: 'plains', slots: [], sites: [] }],
    armies: [{ id: 'army', units: { archer: 30, shieldbearer: 20, cavalry: 0 } }],
    warnings: [],
    assaults,
    economy: { stock: {}, queue: [], training: [], moves: [], lanes: {} },
  }) as unknown as SeasonMapView;

describe('an army at the border', () => {
  it('is the first thing the map says, to both sides, until it is put away', () => {
    const mine = computeNextAction(map([view()]), NOW);
    expect(mine?.text).toBe('جيشك على باب بر المها: ادخل اهجم');
    expect(mine?.target).toEqual({ kind: 'assault', regionId: 'r1', assaultId: 'a1' });
    const his = computeNextAction(map([view({ role: 'defender', armyId: null as never })]), NOW);
    expect(his?.text).toBe('جيش سامي على باب بر المها: راجع دفاعك');
    expect(his?.target).toEqual({ kind: 'defend', regionId: 'r1' });
  });

  it('says on its sheet who stands there, what happens alone, and that there is one try', () => {
    const sheet = (v: AssaultView) =>
      assaultSheet({
        map: map([v]),
        view: v,
        now: NOW,
        busy: false,
        power: null,
        onPower: () => undefined,
        onStart: () => undefined,
        onPractise: () => undefined,
        onClose: () => undefined,
      });
    const words = JSON.stringify(sheet(view()));
    for (const part of [
      'سامي',
      'هيهجم لوحده',
      'محدش هيدوس على كروته',
      '٣٠ وتر',
      '٢٠ سند',
      'مرة واحدة',
      'اتدرّب',
    ])
      expect(words).toContain(part);
    // None of a kind that is not there.
    expect(words).not.toContain('برق، ');
    // Opened already: he can only go on with it.
    const open = JSON.stringify(sheet(view({ open: true })));
    expect(open).toContain('كمّل المعركة');
    expect(open).not.toContain('اتدرّب');
  });
});

describe('a battle that could not be sent', () => {
  it('is kept for its own room only, and survives a full or broken storage', () => {
    const box = new Map<string, string>();
    const store = {
      getItem: (k: string) => box.get(k) ?? null,
      setItem: (k: string, v: string) => void box.set(k, v),
      removeItem: (k: string) => void box.delete(k),
    } as unknown as Storage;
    keepUnsent(store, { roomId: 'one', assaultId: 'a1', orders: [{ do: 'skill', t: 100, card: 1 }] });
    expect(unsent(store, 'two')).toBeNull();
    expect(unsent(store, 'one')?.orders).toHaveLength(1);
    dropUnsent(store);
    expect(unsent(store, 'one')).toBeNull();
    expect(() => keepUnsent(null, { roomId: 'one', assaultId: 'a1', orders: [] })).not.toThrow();
  });
});

it('a fort is told as wall pieces only where the owner builds his defence', () => {
  setSeasonClock({ season: { assault: true } } as unknown as SeasonMapView);
  expect(SLOT_EFFECT.fort(1)).toBe('قطعة سور زيادة في دفاع الأرض دي');
  expect(SLOT_EFFECT.fort(3)).toBe('٣ قطع سور زيادة في دفاع الأرض دي');
  setSeasonClock({ season: {} } as unknown as SeasonMapView);
  expect(SLOT_EFFECT.fort(1)).toContain('معنويات');
});

it('training sends about as many guards as the army that trains', () => {
  const men = (a: object) => Object.values(a).reduce((n: number, v: number) => n + v, 0);
  for (const n of [6, 15, 30]) {
    const army = { archer: n, halberdier: n, shieldbearer: n };
    expect(Math.abs(men(asMany(army)) - 3 * n)).toBeLessThanOrEqual(6);
  }
});
