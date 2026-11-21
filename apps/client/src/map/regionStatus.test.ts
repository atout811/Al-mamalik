import { describe, expect, it } from 'vitest';
import { labelShown, nearMine, reportPins, statusPins } from './regionStatus.ts';

const region = (id: string, owner: string | null, isCapital = false) => ({
  id,
  name: `n-${id}`,
  ownerKingdomId: owner,
  isCapital,
});
const kingdom = {
  armies: [
    { status: 'stationed', regionId: 'a', units: { spearman: 5 } },
    { status: 'stationed', regionId: 'b', units: {} },
    { status: 'marching', regionId: null, units: { spearman: 5 } },
  ],
  incoming: [{ armyId: 'x', fromKingdomName: 'x', targetRegionId: 'a', arrivesAt: 1 }],
  sieges: [{ regionId: 'c' }],
} as never;

describe('status pins', () => {
  it('marks attack first, then treaty, then idle; empty armies do not count', () => {
    const pins = statusPins({
      kingdom,
      map: { myKingdomId: 'me', regions: [region('a', 'me'), region('r', 'rival', true)] } as never,
      pendingFrom: new Set(['rival']),
    });
    expect(pins.get('a')).toEqual(['attack', 'idle']);
    expect(pins.get('c')).toEqual(['attack']);
    expect(pins.get('r')).toEqual(['treaty']);
    expect(pins.has('b')).toBe(false);
  });
});

describe('report pins', () => {
  const battle = (id: string, at: number, role: 'attacker' | 'defender', result: string) =>
    ({ id, regionName: 'n-a', foughtAt: at, role, result }) as never;
  const regions = [region('a', 'me')];
  it('keeps the newest unseen fight per region, with who won', () => {
    const pins = reportPins(
      [battle('old', 1, 'attacker', 'defender_won'), battle('new', 5, 'defender', 'attacker_won')],
      regions,
      new Set(),
      10,
      () => true,
    );
    expect(pins).toEqual([{ battleId: 'new', regionId: 'a', won: false, replay: true }]);
  });
  it('skips seen and old fights', () => {
    const one = [battle('s', 5, 'attacker', 'attacker_won')];
    expect(reportPins(one, regions, new Set(['s']), 10, () => true)).toEqual([]);
    expect(reportPins(one, regions, new Set(), 5 + 25 * 3_600_000, () => true)).toEqual([]);
  });
});

describe('label hierarchy', () => {
  it('shows mine always, enemies when near or close, neutrals only close', () => {
    const o = { selected: false, near: false };
    expect(labelShown({ ...o, kind: 'mine', tier: 'region' })).toBe(true);
    expect(labelShown({ ...o, kind: 'enemy', tier: 'region' })).toBe(false);
    expect(labelShown({ ...o, kind: 'enemy', tier: 'region', near: true })).toBe(true);
    expect(labelShown({ ...o, kind: 'enemy', tier: 'detail' })).toBe(true);
    expect(labelShown({ ...o, kind: 'neutral', tier: 'region', near: true })).toBe(false);
    expect(labelShown({ ...o, kind: 'neutral', tier: 'detail' })).toBe(true);
    expect(labelShown({ ...o, kind: 'mine', tier: 'kingdom' })).toBe(false);
    expect(labelShown({ ...o, kind: 'neutral', tier: 'kingdom', selected: true })).toBe(true);
  });
  it('near = shares a road with my land', () => {
    const near = nearMine(
      [region('a', 'me'), region('b', 'x'), region('c', null)],
      [
        { a: 'a', b: 'b' },
        { a: 'b', b: 'c' },
      ],
      'me',
    );
    expect([...near]).toEqual(['b']);
  });
});
