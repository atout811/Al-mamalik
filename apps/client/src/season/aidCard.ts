import {
  AID,
  ALL_SIM_UNITS,
  daySpeed,
  timedActive,
  nextClashAt,
  type DispatchAidCommand,
  type AidView,
  type MapViewRegion,
  type SeasonMapView,
  type SimUnit,
} from '@mamalik/shared';
import type { AidPreview } from '../api.ts';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { arrivalText } from './marchView.ts';
import { UNIT_NAME } from './trainView.ts';

export function defensivePartners(map: SeasonMapView, now: number): string[] {
  const me = map.myKingdomId;
  if (!me) return [];
  return (map.pacts ?? []).flatMap((pact) =>
    (pact.kind === 'defensive' || pact.kind === 'full') &&
    pact.kingdoms.includes(me) &&
    timedActive(pact.endsAt, now)
      ? pact.kingdoms.filter((id) => id !== me)
      : [],
  );
}

const STATUS: Record<AidView['status'], string> = {
  requested: 'في انتظار الحليف',
  marching: 'في الطريق',
  defending: 'موجودة للدفاع',
  returning: 'راجعة لأرض الحليف',
};

export function aidStatus(aid: AidView, map: SeasonMapView, now: number): string {
  const otherId = aid.senderId === map.myKingdomId ? aid.recipientId : aid.senderId;
  const other = map.kingdoms.find((kingdom) => kingdom.id === otherId)?.name ?? 'الحليف';
  const time =
    aid.arrivesAt !== null && aid.arrivesAt > now ? ' · الوصول ' + arrivalText(aid.arrivesAt, now) : '';
  return (
    other + ' · ' + UNIT_NAME[aid.unit] + ' × ' + arDigits(aid.count) + ' · ' + STATUS[aid.status] + time
  );
}

export interface AidDraft {
  targetRegionId: string;
  mode: 'request' | 'dispatch';
  partyId?: string;
  unit: SimUnit;
  count: number;
  slot: number;
}

export function aidSheet(
  draft: AidDraft,
  map: SeasonMapView,
  target: MapViewRegion,
  now: number,
  busy: boolean,
  change: (draft: AidDraft) => void,
  submit: (draft: AidDraft & { partyId: string }) => void,
  close: () => void,
): PanelModel {
  const request = draft.mode === 'request';
  const sources = map.regions.filter(
    (region) =>
      region.ownerId === map.myKingdomId && ALL_SIM_UNITS.some((unit) => (region.garrison?.[unit] ?? 0) > 0),
  );
  const parties = request
    ? map.kingdoms.filter((kingdom) => defensivePartners(map, now).includes(kingdom.id))
    : sources;
  const partyId = parties.find((party) => party.id === draft.partyId)?.id ?? parties[0]?.id;
  const source = sources.find((region) => region.id === partyId);
  const units = request ? ALL_SIM_UNITS : ALL_SIM_UNITS.filter((unit) => (source?.garrison?.[unit] ?? 0) > 0);
  const unit = units.includes(draft.unit) ? draft.unit : units[0];
  const max = request ? AID.maxTroops : Math.min(AID.maxTroops, unit ? (source?.garrison?.[unit] ?? 0) : 0);
  const count = Math.max(1, Math.min(max, draft.count));
  const title = request ? 'اطلب نجدة' : 'ابعت نجدة';
  const blocks: Block[] = [{ k: 'text', text: target.name ?? 'الإقليم', size: 16 }];
  if (!partyId || !unit) {
    blocks.push({
      k: 'text',
      text: request ? 'مفيش حليف دفاعي متاح.' : 'مفيش جنود جاهزين في الأقاليم.',
      size: 14,
    });
    return { title, maxHeight: 0.8, onClose: close, blocks };
  }

  blocks.push(
    { k: 'heading', text: request ? 'الحليف' : 'الإقليم اللي هتتحرك منه الفرقة' },
    {
      k: 'chips',
      items: parties.map((party) => ({
        label: party.name ?? 'الإقليم',
        on: partyId === party.id,
        disabled: busy,
        onTap: () => change({ ...draft, partyId: party.id }),
      })),
    },
    { k: 'heading', text: 'الفرقة' },
    {
      k: 'chips',
      items: units.map((choice) => ({
        label: UNIT_NAME[choice],
        on: unit === choice,
        disabled: busy,
        onTap: () => change({ ...draft, unit: choice }),
      })),
    },
    {
      k: 'stepper',
      label: 'عدد الجنود',
      min: 1,
      max,
      value: count,
      onChange: (value) => change({ ...draft, count: value }),
    },
  );
  if (!request) {
    blocks.push(
      {
        k: 'stepper',
        label: 'مكان الفرقة في تشكيل الدفاع',
        min: 1,
        max: AID.slots,
        value: draft.slot + 1,
        onChange: (slot) => change({ ...draft, slot: slot - 1 }),
      },
      { k: 'text', text: 'الفرقة بتدافع في الحسم، والناجين بيرجعوا بعدها. خسائرها عليك.', size: 14 },
    );
  }
  blocks.push({
    k: 'button',
    label: request ? title : 'راجع طريق النجدة',
    disabled: busy,
    onTap: () => submit({ ...draft, unit, count, partyId }),
  });
  return { title, maxHeight: 0.8, onClose: close, blocks };
}

export function aidPreviewSheet(
  order: DispatchAidCommand,
  preview: AidPreview,
  map: SeasonMapView,
  now: number,
  busy: boolean,
  confirm: () => void,
  edit: () => void,
  close: () => void,
): PanelModel {
  const source = map.regions.find((region) => region.id === order.fromRegionId);
  const left = (source?.garrison?.[order.unit] ?? 0) - order.count;
  const names = preview.path.map((id) => map.regions.find((region) => region.id === id)?.name ?? 'إقليم');
  const next = nextClashAt(now, {
    startsAt: map.season.startsAt,
    speed: daySpeed(map.season.clock ?? { speed: 1 }),
  });
  const later = preview.clashAt > next;
  const blocks: Block[] = [
    { k: 'heading', text: 'الطريق' },
    { k: 'text', text: names.join(' ← '), size: 14 },
    {
      k: 'text',
      text:
        UNIT_NAME[order.unit] + ' × ' + arDigits(order.count) + ' · مكان الدفاع ' + arDigits(order.slot + 1),
      size: 14,
    },
    {
      k: 'text',
      text: 'هيفضل ' + arDigits(Math.max(0, left)) + ' من نفس النوع في إقليم الانطلاق.',
      size: 14,
    },
    { k: 'text', text: 'الوصول ' + arrivalText(preview.arrivesAt, now), size: 14 },
    { k: 'text', text: 'الدفاع في الحسم ' + arrivalText(preview.clashAt, now), size: 14 },
    { k: 'text', text: 'الرجوع المتوقع ' + arrivalText(preview.returnsAt, now), size: 14 },
  ];
  if (later)
    blocks.push({
      k: 'text',
      text: 'النجدة هتلحق حسم لاحق. الحسم الجاي هيتلعب من غير الفرقة دي.',
      size: 14,
      tone: 'bad',
    });
  blocks.push(
    {
      k: 'button',
      label: later ? 'أكّد الإرسال للحسم اللاحق' : 'أكّد إرسال النجدة',
      disabled: busy || left < 0,
      onTap: confirm,
    },
    { k: 'button', label: 'عدّل الفرقة', color: 'grey', disabled: busy, onTap: edit },
  );
  return { title: 'راجع النجدة', maxHeight: 0.8, onClose: close, blocks };
}
