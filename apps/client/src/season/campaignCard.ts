import { type CampaignView, type ProposeCampaignCommand, type SeasonMapView } from '@mamalik/shared';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { arrivalText, goalsFor } from './marchView.ts';

const ROLE = { raid: 'غارة', occupy: 'احتلال' } as const;
const STATUS: Record<CampaignView['status'], string> = {
  proposed: 'في انتظار الرد',
  active: 'الحملة اتقبلت',
  declined: 'الحملة اترفضت',
  withdrawn: 'الحملة اتلغت',
  completed: 'الحملة خلصت',
};

export function campaignSide(campaign: CampaignView, kingdomId: string | null) {
  return campaign.proposerId === kingdomId
    ? {
        target: campaign.ownTargetRegionId,
        role: campaign.ownRole,
        army: campaign.proposerArmyId,
        peer: campaign.recipientId,
      }
    : {
        target: campaign.allyTargetRegionId,
        role: campaign.allyRole,
        army: campaign.recipientArmyId,
        peer: campaign.proposerId,
      };
}

export function marchCampaigns(map: SeasonMapView, target: string | null, now: number) {
  return (map.campaigns ?? []).filter((campaign) => {
    const side = campaignSide(campaign, map.myKingdomId);
    return campaign.status === 'active' && campaign.clashAt > now && side.target === target && !side.army;
  });
}

export function campaignDetail(campaign: CampaignView, map: SeasonMapView, now: number): string {
  const side = campaignSide(campaign, map.myKingdomId);
  const target = map.regions.find((region) => region.id === side.target)?.name ?? 'الإقليم';
  const peer = map.kingdoms.find((kingdom) => kingdom.id === side.peer)?.name ?? 'الحليف';
  return (
    peer + ' · دورك ' + ROLE[side.role] + ' في ' + target + ' · الحسم ' + arrivalText(campaign.clashAt, now)
  );
}

export function campaignSheet(opts: {
  map: SeasonMapView;
  now: number;
  allyId: string;
  canPropose: boolean;
  draft: ProposeCampaignCommand | null;
  busy: boolean;
  edit: (draft: ProposeCampaignCommand | null) => void;
  propose: (draft: ProposeCampaignCommand) => void;
  respond: (id: string, action: 'accept' | 'decline' | 'withdraw') => void;
  plan: (campaign: CampaignView) => void;
  close: () => void;
}): PanelModel {
  const { map, now, allyId, draft, busy, edit, propose, respond, plan, close } = opts;
  const me = map.myKingdomId;
  const ally = map.kingdoms.find((kingdom) => kingdom.id === allyId)?.name ?? 'الحليف';
  const title = 'حملات مع ' + ally;
  const targets = map.regions.filter(
    (region) =>
      region.fog !== 'unseen' &&
      region.ownerId !== null &&
      region.ownerId !== me &&
      region.ownerId !== allyId,
  );
  const blocks: Block[] = [];
  if (draft) {
    for (const own of [true, false]) {
      const id = own ? draft.ownTargetRegionId : draft.allyTargetRegionId;
      const role = own ? draft.ownRole : draft.allyRole;
      blocks.push(
        { k: 'heading', text: own ? 'هدف جيشك' : 'هدف جيش الحليف' },
        {
          k: 'chips',
          items: targets.map((region) => ({
            label: region.name ?? 'إقليم',
            on: id === region.id,
            disabled: busy,
            onTap: () => {
              const goal = region.isCapital ? 'raid' : 'occupy';
              edit(
                own
                  ? { ...draft, ownTargetRegionId: region.id, ownRole: goal }
                  : { ...draft, allyTargetRegionId: region.id, allyRole: goal },
              );
            },
          })),
        },
        {
          k: 'chips',
          items: (['raid', 'occupy'] as const).map((choice) => ({
            label: ROLE[choice],
            on: role === choice,
            disabled: busy || !goalsFor(map, id)[choice],
            onTap: () => edit(own ? { ...draft, ownRole: choice } : { ...draft, allyRole: choice }),
          })),
        },
      );
    }
    blocks.push(
      { k: 'text', text: 'كل طرف لازم يؤكد جيشه في أمر المسير للحملة بعد قبولها.', size: 14 },
      { k: 'button', label: 'ابعت عرض الحملة', disabled: busy, onTap: () => propose(draft) },
      { k: 'button', label: 'ارجع للحملات', color: 'grey', onTap: () => edit(null) },
    );
  } else {
    for (const campaign of map.campaigns ?? []) {
      const side = campaignSide(campaign, me);
      if (side.peer !== allyId) continue;
      const other = campaignSide(campaign, allyId);
      const otherTarget = map.regions.find((region) => region.id === other.target)?.name ?? 'الإقليم';
      const children: Block[] = [
        { k: 'text', text: campaignDetail(campaign, map, now), size: 14 },
        { k: 'text', text: 'دور الحليف ' + ROLE[other.role] + ' في ' + otherTarget, size: 14 },
        {
          k: 'text',
          text:
            (side.army ? 'جيشك اتأكد' : 'جيشك لسه') +
            ' · ' +
            (other.army ? 'جيش الحليف اتأكد' : 'جيش الحليف لسه'),
          size: 14,
        },
      ];
      if (campaign.clashAt > now && campaign.status === 'proposed' && campaign.recipientId === me) {
        children.push({
          k: 'buttons',
          items: [
            { label: 'اقبل', disabled: busy, onTap: () => respond(campaign.id, 'accept') },
            { label: 'ارفض', color: 'grey', disabled: busy, onTap: () => respond(campaign.id, 'decline') },
          ],
        });
      }
      if (campaign.clashAt > now && campaign.status === 'active' && !side.army) {
        children.push({ k: 'button', label: 'جهّز جيشك', disabled: busy, onTap: () => plan(campaign) });
      }
      if (
        campaign.clashAt > now &&
        (campaign.status === 'active' || (campaign.status === 'proposed' && campaign.proposerId === me))
      ) {
        children.push({
          k: 'button',
          label: 'انسحب من الحملة',
          color: 'red',
          disabled: busy,
          onTap: () => respond(campaign.id, 'withdraw'),
        });
      }
      blocks.push({ k: 'card', title: STATUS[campaign.status], children });
    }
    const first = targets[0];
    if (opts.canPropose && first) {
      const role = first.isCapital ? 'raid' : 'occupy';
      blocks.push({
        k: 'button',
        label: 'اعرض حملة',
        disabled: busy,
        onTap: () =>
          edit({
            allyId,
            ownTargetRegionId: first.id,
            allyTargetRegionId: first.id,
            ownRole: role,
            allyRole: role,
          }),
      });
    }
  }
  return { title, blocks, maxHeight: 0.85, onClose: close };
}
