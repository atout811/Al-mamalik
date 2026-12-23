import { describe, expect, it, vi } from 'vitest';
import { AID, type AidView, type MapViewRegion, type SeasonMapView } from '@mamalik/shared';
import { aidMarchGroup } from './marchView.ts';
import {
  aidBrief,
  aidCallText,
  aidCalls,
  aidRow,
  aidSheet,
  attackPartners,
  defensivePartners,
} from './aidCard.ts';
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

  it('only makes a travelling aid marker from a disclosed route', () => {
    const start = Date.UTC(2026, 11, 15, 12);
    const aid: AidView = {
      id: 'aid',
      side: 'defence',
      armyId: null,
      regionName: 'الوادي',
      againstId: null,
      expiresAt: null,
      battleAt: null,
      senderId: 'sender',
      recipientId: 'ally',
      targetRegionId: 'end',
      unit: 'cavalry',
      count: 5,
      status: 'marching',
      path: ['start', 'middle', 'end'],
      departsAt: start,
      arrivesAt: start + 7_200_000,
    };
    const marker = aidMarchGroup(aid, 3, start + 3_600_000);
    expect(marker?.group).toMatchObject({
      aid: true,
      lead: { color: 3, progress: 0.5, units: { cavalry: 5 } },
    });
    expect(marker?.path).toEqual(['start', 'middle', 'end']);
    expect(aidMarchGroup({ ...aid, status: 'returning' }, 3, start)).toBeNull();
  });

  it('announces only open requests waiting for my answer, and sums up soldiers with an ally in one line', () => {
    const now = 1_000;
    const ask: AidView = {
      id: 'ask',
      side: 'attack',
      armyId: 'army',
      regionName: 'الوادي',
      againstId: 'foe',
      expiresAt: now + 60_000,
      battleAt: null,
      senderId: 'me',
      recipientId: 'ally',
      targetRegionId: 'end',
      unit: 'swordsman',
      count: 30,
      status: 'requested',
      arrivesAt: null,
    };
    const map = {
      myKingdomId: 'me',
      kingdoms: [{ id: 'ally', name: 'سلمى' }],
      aid: [
        ask,
        { ...ask, id: 'mine', senderId: 'ally', recipientId: 'me' },
        { ...ask, id: 'old', expiresAt: now },
      ],
    } as unknown as SeasonMapView;
    expect(aidCalls(map, now).map((aid) => aid.id)).toEqual(['ask']);
    expect(aidCallText(map, now)).toBe('سلمى بيطلب جنودك');
    expect(aidCallText({ ...map, aid: [] }, now)).toBeNull();
    expect(aidBrief({ ...ask, status: 'defending' }, map, now)).toBe('مع سلمى · في الهجوم');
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
      { regionId: target.id, regionName: 'الهدف', mode: 'dispatch', unit: 'swordsman', count: AID.maxTroops },
      map,
      5,
      false,
      vi.fn(),
      submit,
      vi.fn(),
    );
    model.blocks.find((block) => block.k === 'button')?.onTap?.();
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        regionId: 'target',
        partyId: 'source',
        unit: 'cavalry',
        count: 5,
      }),
    );
  });

  it('asks for a second tap before soldiers leave, and never offers an ally of the target for an attack', () => {
    const map = {
      myKingdomId: 'me',
      kingdoms: [{ id: 'ally', name: 'ليلى' }],
      regions: [{ id: 'enemy-land', name: 'الوادي', ownerId: 'enemy' }],
      pacts: [
        { kind: 'full', kingdoms: ['me', 'ally'], endsAt: 100 },
        { kind: 'defensive', kingdoms: ['me', 'torn'], endsAt: 100 },
        { kind: 'nonAggression', kingdoms: ['torn', 'enemy'], endsAt: 100 },
      ],
    } as unknown as SeasonMapView;
    expect(attackPartners(map, 'enemy-land', 5)).toEqual(['ally']);
    const aid = {
      id: 'aid',
      side: 'defence',
      status: 'defending',
      senderId: 'me',
      recipientId: 'ally',
      targetRegionId: 'enemy-land',
      unit: 'archer',
      count: 9,
      arrivesAt: 1,
    } as unknown as AidView;
    const label = (confirmId: string | null) => {
      const b = aidRow(aid, map, 5, { busy: false, confirmId, send: vi.fn(), withdraw: vi.fn() }).at(-1);
      return b?.k === 'button' ? b.label : '';
    };
    expect(label(null)).toBe('اسحب جنودك');
    expect(label('aid')).toContain('أكيد؟');
  });
});
