import { describe, expect, it, vi } from 'vitest';
import type { LandmarkView, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { landmarkCard } from './landmarkCard.ts';

const HOUR = 3_600_000;
const NOW = 1_000 * HOUR;
const castle = (o: Partial<LandmarkView> = {}): LandmarkView => ({
  regionId: 'c',
  kind: 'castle',
  name: 'النص',
  ownerId: 'me',
  heldSince: NOW - 5 * HOUR,
  opensAt: null,
  powerHolderId: null,
  powerUntil: null,
  power: null,
  ...o,
});

function setup(place: LandmarkView, scores: [number, number] = [163, 123], extra: object = {}) {
  const onPick = vi.fn();
  const onAnnounce = vi.fn();
  const rank = (i: 0 | 1) => (scores[i] < Math.max(...scores) ? 2 : 1);
  const map = {
    myKingdomId: 'me',
    kingdoms: [
      { id: 'me', name: 'هشام', color: 0 },
      { id: 'kim', name: 'كريم', color: 1 },
    ],
    regions: [{ id: 'x', name: 'سهل المها', ownerId: 'me' }],
    scoreV6: {
      board: [
        { rank: rank(0), name: 'هشام', points: scores[0], mine: true },
        { rank: rank(1), name: 'كريم', points: scores[1], mine: false },
      ],
    },
    landmarks: {
      reading: { at: NOW + 2 * HOUR, minHeldMs: 3 * HOUR, final: false },
      places: [place],
      ...extra,
    },
  } as unknown as SeasonMapView;
  const card = (picked: 'market' | null = null) =>
    landmarkCard({ map, regionId: 'c', now: NOW, picked, busy: false, onPick, onAnnounce });
  const text = (picked: 'market' | null = null) => JSON.stringify(card(picked)?.blocks);
  return { card, text, onPick, onAnnounce };
}

describe('landmark card', () => {
  it('tells a runaway leader they get half and why', () => {
    const { text } = setup(castle());
    expect(text()).toContain('هتاخد ٦ نقط');
    expect(text()).toContain('سابق التاني بـ ٤٠ نقطة أو أكتر');
  });

  it('gives a close leader full points and says when that ends', () => {
    const { text } = setup(castle(), [129, 123]);
    expect(text()).toContain('هتاخد ١٢ نقطة');
    expect(text()).toContain('إنت الأول وبتاخد النقط كاملة');
  });

  it('gives full points on a shared first place', () => {
    const { text } = setup(castle(), [123, 123]);
    expect(text()).toContain('هتاخد ١٢ نقطة');
    expect(text()).not.toContain('إنت الأول');
  });

  it('says a late hold does not count, and marks a sealed castle', () => {
    expect(setup(castle({ heldSince: NOW })).text()).toContain('مش هتتحسب');
    const sealed = setup(castle({ ownerId: null, heldSince: null, opensAt: NOW + 26 * HOUR })).card();
    expect(sealed?.sealed).toBe(true);
    expect(JSON.stringify(sealed?.blocks)).toContain('بتفتح بعد يوم و٢ س');
  });

  it('needs a pick, then an announcement', () => {
    const { card, onPick, onAnnounce } = setup(castle({ powerHolderId: 'me', powerUntil: NOW + 20 * HOUR }));
    const blocks = card()?.blocks ?? [];
    const row = blocks.find((b) => b.k === 'row' && b.title === 'السوق');
    if (row?.k === 'row') row.onTap?.();
    expect(onPick).toHaveBeenCalledWith('market');
    expect(blocks.at(-1)).toMatchObject({ k: 'button', disabled: true });
    const button = card('market')?.blocks.at(-1);
    if (button?.k === 'button') button.onTap?.();
    expect(onAnnounce).toHaveBeenCalledWith('market');
  });

  it("shows another holder's power without controls", () => {
    const { card } = setup(castle({ ownerId: 'kim', powerHolderId: 'kim', powerUntil: NOW + HOUR }));
    expect(card()?.blocks.some((b) => b.k === 'button' || (b.k === 'row' && b.onTap))).toBe(false);
  });

  it('lists what the lighthouse sees', () => {
    const { text } = setup(
      castle({ powerHolderId: 'me', powerUntil: NOW + HOUR, power: 'lighthouse' }),
      [1, 2],
      { sightings: [{ attackerKingdomId: 'kim', targetRegionId: 'x' }] },
    );
    expect(text()).toContain('رايح على سهل المها');
  });
});
