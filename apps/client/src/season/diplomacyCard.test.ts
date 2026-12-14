import { describe, expect, it, vi } from 'vitest';
import type { AgreementView, CampaignView, SeasonMapView } from '@mamalik/shared';
import { agreementSheet } from './agreementCard.ts';
import { campaignSide, marchCampaigns } from './campaignCard.ts';

const map: SeasonMapView = {
  myKingdomId: 'me',
  season: { id: 'season', number: 1, startsAt: 0, endsAt: 86_400_000, dailyClash: true },
  kingdoms: [],
  regions: [],
  roads: [],
  economy: null,
  armies: [],
  warnings: [],
};

describe('agreement and campaign choices', () => {
  it('accepts the exact agreement revision shown and lets the recipient edit the offered terms', () => {
    const offer: AgreementView = {
      id: 'offer',
      proposerId: 'ally',
      recipientId: 'me',
      awaitingId: 'me',
      revision: 2,
      status: 'offered',
      expiresAt: 20,
      endsAt: null,
      terms: { kind: 'passage', purpose: 'offensive', hours: 2, price: 12 },
      shipments: [],
    };
    const edit = vi.fn();
    const respond = vi.fn();
    const sheet = agreementSheet({
      map,
      now: 10,
      peerId: 'ally',
      agreements: [offer],
      editor: null,
      busy: false,
      edit,
      respond,
      submit: vi.fn(),
      close: vi.fn(),
    });
    const card = sheet.blocks.find((block) => block.k === 'card');
    card?.children.find((block) => block.k === 'buttons')?.items[0]?.onTap?.();
    card?.children.find((block) => block.k === 'button')?.onTap?.();
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ id: 'offer', revision: 2 }), 'accept');
    expect(edit).toHaveBeenCalledWith({ terms: offer.terms, counter: offer });
  });

  it('only offers the current player an active and unfilled campaign role for the draft target', () => {
    const accepted: CampaignView = {
      id: 'active',
      proposerId: 'ally',
      recipientId: 'me',
      ownTargetRegionId: 'first',
      allyTargetRegionId: 'second',
      ownRole: 'raid',
      allyRole: 'occupy',
      clashAt: 50,
      status: 'active',
      proposerArmyId: 'allied-army',
      recipientArmyId: null,
    };
    const withCampaigns = {
      ...map,
      campaigns: [
        accepted,
        { ...accepted, id: 'matched', recipientArmyId: 'my-army' },
        { ...accepted, id: 'pending', status: 'proposed' as const },
        { ...accepted, id: 'expired', clashAt: 20 },
      ],
    };
    expect(campaignSide(accepted, 'me')).toEqual({
      target: 'second',
      role: 'occupy',
      army: null,
      peer: 'ally',
    });
    expect(marchCampaigns(withCampaigns, 'second', 30)).toEqual([accepted]);
    expect(marchCampaigns(withCampaigns, 'first', 30)).toEqual([]);
  });
});
