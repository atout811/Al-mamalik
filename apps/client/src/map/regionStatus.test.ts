import { describe, expect, it } from 'vitest';
import { labelShown, nearMine, REPORT_PLATE, reportPins, reportPinText, statusPins } from './regionStatus.ts';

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
  it('gives each outcome an explicit action that matches what opens', () => {
    const base = { battleId: 'b', regionId: 'a', won: true, replay: true };
    expect(reportPinText(base)).toEqual({ outcome: 'نصر', action: 'شوف الإعادة' });
    expect(reportPinText({ ...base, won: false, replay: false })).toEqual({
      outcome: 'هزيمة',
      action: 'شوف التقرير',
    });
    expect(reportPinText({ ...base, live: true })).toEqual({
      outcome: 'المعركة شغالة',
      action: 'شوف المعركة',
    });
  });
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
  it('keeps only the capital plate at the capital and rejects a neighbouring plate moved onto it', () => {
    const plates = [
      { id: 'capital', ownsAnchor: true, selected: false },
      { id: 'neighbour', ownsAnchor: false, selected: true },
    ];
    expect(
      plates
        .filter((plate) => labelShown({ ...plate, kind: 'mine', tier: 'detail', near: true }))
        .map(({ id }) => id),
    ).toEqual(['capital']);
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

describe('pin slots', () => {
  const plate = { left: 100, right: 180, top: 140, bottom: 160 };
  it('puts badges at the two ends of the plate and the banner above it', async () => {
    const { pinSlots, rectsTouch } = await import('./regionStatus.ts');
    const s = pinSlots({
      centre: [140, 100],
      plate,
      badges: 2,
      banner: true,
      k: 1,
      radius: 13,
      bannerScale: 1,
    });
    expect(s.badges).toHaveLength(2);
    const r = 13;
    const box = (b: { x: number; y: number }) => ({
      left: b.x - r,
      right: b.x + r,
      top: b.y - r,
      bottom: b.y + r,
    });
    const [left, right] = s.badges;
    if (!left || !right || !s.banner) throw new Error('missing pin slots');
    expect(rectsTouch(box(left), plate)).toBe(false);
    expect(rectsTouch(box(right), plate)).toBe(false);
    expect(s.banner.y).toBeLessThan(plate.top);
    // The report plate clears the name plate at every zoom (drawn at 18 px, shown at 15 px: 15 / (18 * zoom)).
    for (const zoom of [0.5, 1, 2]) {
      const bannerScale = 15 / (18 * zoom);
      const scaled = pinSlots({
        centre: [140, 100],
        plate,
        badges: 0,
        banner: true,
        k: 15 / (13 * zoom),
        radius: 13,
        bannerScale,
      });
      expect((scaled.banner?.y ?? 0) + (REPORT_PLATE.height / 2) * bannerScale).toBeLessThanOrEqual(
        plate.top,
      );
    }
    expect(left.x).toBeLessThan(plate.left);
    expect(right.x).toBeGreaterThan(plate.right);
  });
  it('falls back to the old spots without a plate, and caps at two badges', async () => {
    const { pinSlots } = await import('./regionStatus.ts');
    const s = pinSlots({
      centre: [140, 100],
      plate: null,
      badges: 3,
      banner: false,
      k: 1,
      radius: 13,
      bannerScale: 1,
    });
    expect(s.badges).toHaveLength(2);
    expect(s.banner).toBeNull();
    expect(s.badges[0]?.x).toBeLessThan(140);
  });
});
