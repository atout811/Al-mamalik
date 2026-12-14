import { describe, expect, it, vi } from 'vitest';
import { AID, type AidView, type MapViewRegion, type SeasonMapView } from '@mamalik/shared';
import { aidMarchGroup } from './marchView.ts';
import { aidPreviewSheet, aidSheet, defensivePartners } from './aidCard.ts';
import { pactSheet } from './politicsCard.ts';

describe('diplomacy sheets', () => {
  it('sends an upgrade request and keeps the current tier visible', () => {
    const propose = vi.fn();
    const model = pactSheet(
      'الحليف',
      { id: 'pact', kingdoms: ['me', 'ally'], endsAt: 60_000, cancelling: false },
      0,
      false,
      'nonAggression',
      vi.fn(),
      propose,
      vi.fn(),
      vi.fn(),
    );
    const choices = model.blocks.find((block) => block.k === 'chips');
    expect(choices?.items.map((item) => item.label)).toEqual(['تحالف دفاعي', 'تحالف كامل']);
    const offer = model.blocks.find((block) => block.k === 'button' && block.color !== 'red');
    if (offer?.k === 'button') offer.onTap?.();
    expect(propose).toHaveBeenCalledWith(expect.any(Number), 'defensive');
  });

  it('requires explicit confirmation for an arrival that can only defend a later clash', () => {
    const now = Date.UTC(2026, 11, 15, 12);
    const map = {
      season: { id: 's', number: 1, startsAt: now, endsAt: now + 259_200_000 },
      regions: [{ id: 'home', name: 'المصدر', garrison: { cavalry: 12 } }],
    } as unknown as SeasonMapView;
    const confirm = vi.fn();
    const model = aidPreviewSheet(
      { fromRegionId: 'home', targetRegionId: 'ally', unit: 'cavalry', count: 5, slot: 0 },
      {
        path: ['home', 'ally'],
        arrivesAt: now + 86_400_000,
        clashAt: now + 100_000_000,
        returnsAt: now + 110_000_000,
      },
      map,
      now,
      false,
      confirm,
      vi.fn(),
      vi.fn(),
    );
    expect(model.blocks.some((block) => block.k === 'text' && block.tone === 'bad')).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    const send = model.blocks.find((block) => block.k === 'button' && block.color !== 'grey');
    if (send?.k === 'button') send.onTap?.();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('only makes a travelling aid marker from a disclosed route', () => {
    const start = Date.UTC(2026, 11, 15, 12);
    const aid: AidView = {
      id: 'aid',
      senderId: 'sender',
      recipientId: 'ally',
      targetRegionId: 'end',
      unit: 'cavalry',
      count: 5,
      status: 'marching',
      path: ['start', 'middle', 'end'],
      departsAt: start,
      arrivesAt: start + 7_200_000,
      clashAt: start + 15_000_000,
    };
    const marker = aidMarchGroup(aid, 3, start + 3_600_000);
    expect(marker?.group).toMatchObject({
      aid: true,
      lead: { color: 3, progress: 0.5, units: { cavalry: 5 } },
    });
    expect(marker?.path).toEqual(['start', 'middle', 'end']);
    expect(aidMarchGroup({ ...aid, status: 'returning' }, 3, start)).toBeNull();
  });

  it('identifies active defence partners and bounds a dispatch to the source garrison', () => {
    const target = { id: 'target', name: 'الهدف', ownerId: 'ally' } as MapViewRegion;
    const map = {
      myKingdomId: 'me',
      pacts: [
        { id: 'active', kind: 'defensive', kingdoms: ['me', 'ally'], endsAt: 100, cancelling: false },
        { id: 'expired', kind: 'full', kingdoms: ['me', 'expired'], endsAt: 1, cancelling: false },
        { id: 'neutral', kingdoms: ['me', 'neutral'], endsAt: 100 },
      ],
      kingdoms: [],
      regions: [{ id: 'source', ownerId: 'me', name: 'المصدر', garrison: { cavalry: 5 } }, target],
    } as unknown as SeasonMapView;
    expect(defensivePartners(map, 5)).toEqual(['ally']);
    const submit = vi.fn();
    const model = aidSheet(
      { targetRegionId: target.id, mode: 'dispatch', unit: 'swordsman', count: AID.maxTroops, slot: 14 },
      map,
      target,
      5,
      false,
      vi.fn(),
      submit,
      vi.fn(),
    );
    model.blocks.find((block) => block.k === 'button')?.onTap?.();
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        targetRegionId: 'target',
        partyId: 'source',
        unit: 'cavalry',
        count: 5,
        slot: 14,
      }),
    );
  });
});
