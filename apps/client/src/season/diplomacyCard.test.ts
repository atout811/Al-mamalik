import { describe, expect, it, vi } from 'vitest';
import type { AgreementView, CampaignView, SeasonMapView } from '@mamalik/shared';
import { agreementDetail, agreementSheet, type AgreementEditor } from './agreementCard.ts';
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
    expect(card?.children).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('هيشوف أرضك') }),
    );
    card?.children.find((block) => block.k === 'buttons')?.items[0]?.onTap?.();
    card?.children.find((block) => block.k === 'button')?.onTap?.();
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ id: 'offer', revision: 2 }), 'accept');
    expect(edit).toHaveBeenCalledWith({ terms: offer.terms, counter: offer });
  });

  it('builds a trade from several resources, each with its own amount', () => {
    let editor: AgreementEditor | null = {
      terms: { kind: 'trade', send: { food: 100 }, intervalHours: 24, installments: 1 },
    };
    const submit = vi.fn();
    const sheet = () =>
      agreementSheet({
        map,
        now: 10,
        peerId: 'ally',
        agreements: [],
        editor,
        busy: false,
        edit: (next) => (editor = next),
        respond: vi.fn(),
        submit,
        close: vi.fn(),
      }).blocks;
    // First row of resource chips is what I send, second is what I ask for.
    const tap = (row: number, label: string) =>
      sheet()
        .flatMap((b) => (b.k === 'chips' && b.items.some((i) => i.label === 'أكل') ? [b] : []))
        [row]?.items.find((i) => i.label === label)
        ?.onTap?.();
    const set = (label: string, n: number) =>
      sheet()
        .flatMap((b) => (b.k === 'stepper' && b.label === label ? [b] : []))[0]
        ?.onChange(n);
    const send = () => sheet().flatMap((b) => (b.k === 'button' && b.label === 'ابعت العرض' ? [b] : []))[0];

    tap(0, 'خشب');
    tap(0, 'حديد');
    set('كمية الأكل', 300);
    set('كمية الحديد', 40);
    tap(1, 'دهب');
    const terms = { send: { food: 300, wood: 100, iron: 40 }, want: { gold: 100 } };
    expect(editor.terms).toMatchObject(terms);
    expect(agreementDetail(editor.terms, map, 10)).toContain('٣٠٠ أكل + ١٠٠ خشب + ٤٠ حديد مقابل ١٠٠ دهب');
    send()?.onTap?.();
    expect(submit).toHaveBeenCalledWith({ terms: expect.objectContaining(terms) });

    tap(1, 'دهب');
    expect(editor.terms).not.toHaveProperty('want');
    for (const label of ['أكل', 'خشب', 'حديد']) tap(0, label);
    expect(send()?.disabled).toBe(true);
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
