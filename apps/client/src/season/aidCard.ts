/**
 * Allied soldiers (owner decision 2026-12-23): ask an ally for up to 30 soldiers in a defence or an attack, send them,
 * and take them back. One sheet, one status row; everything else reuses the region, army and inbox cards.
 */
import {
  AID,
  V6_UNITS,
  V6_UNIT_NAMES,
  fixedHoursMs,
  timedActive,
  type AidView,
  type MapArmyView,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { arrivalText, chipTime } from './marchView.ts';
import { seasonClock } from './seasonClock.ts';

const kingdomName = (map: SeasonMapView, id: string) =>
  map.kingdoms.find((k) => k.id === id)?.name ?? 'الحليف';
const men = (garrison: unknown, unit: V6Unit) =>
  (garrison as Partial<Record<V6Unit, number>> | null | undefined)?.[unit] ?? 0;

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

/** Allies who may join this attack: none that has a pact with the kingdom under attack. */
export function attackPartners(map: SeasonMapView, targetRegionId: string, now: number): string[] {
  const defender = map.regions.find((r) => r.id === targetRegionId)?.ownerId;
  if (!defender || defender === map.myKingdomId) return [];
  const friends = new Set(
    (map.pacts ?? [])
      .filter((p) => p.kingdoms.includes(defender) && timedActive(p.endsAt, now))
      .flatMap((p) => p.kingdoms),
  );
  return defensivePartners(map, now).filter((id) => id !== defender && !friends.has(id));
}

const present = (aid: AidView) => aid.status === 'marching' || aid.status === 'defending';

/** Can this march of mine still call an ally? Nobody is with it yet, and there is time to catch up. */
export function canAskForArmy(map: SeasonMapView, army: MapArmyView, now: number): boolean {
  return (
    army.mine &&
    army.status === 'marching' &&
    !!army.targetRegionId &&
    !!army.arrivesAt &&
    army.arrivesAt - now > fixedHoursMs(seasonClock(), AID.joinBeforeHours) &&
    !(map.aid ?? []).some((aid) => aid.armyId === army.id && aid.side === 'attack' && present(aid)) &&
    attackPartners(map, army.targetRegionId, now).length > 0
  );
}

/** The battle these soldiers are for: "attack on <land> (<kingdom>)" or "defence of <land>". */
export const aidJob = (aid: AidView, map: SeasonMapView): string =>
  aid.side === 'attack'
    ? `الهجوم على ${aid.regionName}${aid.againstId ? ` (${kingdomName(map, aid.againstId)})` : ''}`
    : `الدفاع عن ${aid.regionName}`;

/** Open requests waiting for my answer. */
export const aidCalls = (map: SeasonMapView, now: number): AidView[] =>
  (map.aid ?? []).filter(
    (aid) => aid.status === 'requested' && aid.senderId === map.myKingdomId && (aid.expiresAt ?? 0) > now,
  );

/** The short line on the map for them. */
export const aidCallText = (map: SeasonMapView, now: number): string | null => {
  const [first, ...more] = aidCalls(map, now);
  if (!first) return null;
  return `${kingdomName(map, first.recipientId)} بيطلب جنودك${more.length ? ` (+${arDigits(more.length)})` : ''}`;
};

/** "20 swordsmen from X · on the road · arrives at …", from the viewer's side. */
export function aidStatus(aid: AidView, map: SeasonMapView, now: number): string {
  const mine = aid.senderId === map.myKingdomId;
  const troops = `${arDigits(aid.count)} جندي (${V6_UNIT_NAMES[aid.unit].nameAr})`;
  const other = kingdomName(map, mine ? aid.recipientId : aid.senderId);
  const job = aidJob(aid, map);
  if (aid.status === 'requested') {
    const until = aid.expiresAt ? ` · لحد ${arrivalText(aid.expiresAt, now)}` : '';
    return mine ? `${other} عايز ${troops} في ${job}${until}` : `مستنيين رد ${other} على ${troops}${until}`;
  }
  const who = mine ? `جنودك: ${troops} مع ${other}` : `${troops} من ${other}`;
  const eta = aid.arrivesAt && aid.arrivesAt > now ? ` · ${arrivalText(aid.arrivesAt, now)}` : '';
  if (aid.status === 'marching') return `${who} · في الطريق${eta}`;
  if (aid.status === 'returning') return `${who} · راجعين${eta}`;
  return `${who} · ${aid.side === 'attack' ? 'مع الجيش' : 'واقفين يدافعوا'}`;
}

/** One short line for the armies list: who has them, and where they are now. */
export function aidBrief(aid: AidView, map: SeasonMapView, now: number): string {
  const with_ = `مع ${kingdomName(map, aid.recipientId)}`;
  const left = aid.arrivesAt && aid.arrivesAt > now ? ` ${chipTime(aid.arrivesAt - now)}` : '';
  if (aid.status === 'marching') return `${with_} · يوصلوا بعد${left}`;
  if (aid.status === 'returning') return `راجعين · يوصلوا بعد${left}`;
  return `${with_} · ${aid.side === 'attack' ? 'في الهجوم' : 'واقفين يدافعوا'}`;
}

export interface AidUi {
  readonly busy: boolean;
  /** The aid whose "take back" button was tapped once and waits for a second tap. */
  readonly confirmId: string | null;
  readonly send: (aid: AidView) => void;
  readonly withdraw: (aid: AidView) => void;
}

/** One line and its buttons for a request or a group of allied soldiers. */
export function aidRow(aid: AidView, map: SeasonMapView, now: number, ui: AidUi): Block[] {
  const mine = aid.senderId === map.myKingdomId;
  const blocks: Block[] = [{ k: 'text', text: aidStatus(aid, map, now), size: 15 }];
  if (aid.status === 'returning') return blocks;
  if (aid.status === 'requested') {
    blocks.push({
      k: 'buttons',
      items: mine
        ? [
            { label: 'ابعت جنود', disabled: ui.busy, onTap: () => ui.send(aid) },
            { label: 'ارفض', color: 'grey', disabled: ui.busy, onTap: () => ui.withdraw(aid) },
          ]
        : [{ label: 'الغي الطلب', color: 'grey', disabled: ui.busy, onTap: () => ui.withdraw(aid) }],
    });
    return blocks;
  }
  const sure = ui.confirmId === aid.id;
  blocks.push({
    k: 'button',
    label: mine
      ? sure
        ? 'أكيد؟ حليفك هيوصله إشعار'
        : 'اسحب جنودك'
      : sure
        ? 'أكيد؟ هيمشوا دلوقتي'
        : 'رجّعهم لصاحبهم',
    color: mine ? 'red' : 'grey',
    disabled: ui.busy,
    onTap: () => ui.withdraw(aid),
  });
  return blocks;
}

export interface AidDraft {
  mode: 'request' | 'dispatch';
  /** Attack: the army to join. Missing in defence. */
  armyId?: string;
  regionId: string;
  regionName: string;
  /** Request: the ally. Dispatch: my region the soldiers leave from. */
  partyId?: string;
  unit: V6Unit;
  count: number;
}

export function aidSheet(
  draft: AidDraft,
  map: SeasonMapView,
  now: number,
  busy: boolean,
  change: (draft: AidDraft) => void,
  submit: (draft: AidDraft & { partyId: string }) => void,
  close: () => void,
): PanelModel {
  const request = draft.mode === 'request';
  const place = draft.regionName;
  const allies = draft.armyId ? attackPartners(map, draft.regionId, now) : defensivePartners(map, now);
  const parties: { id: string; name: string | null }[] = request
    ? map.kingdoms.filter((k) => allies.includes(k.id))
    : map.regions.filter(
        (r) =>
          r.ownerId === map.myKingdomId && V6_UNITS.some((unit) => men(r.garrison, unit) >= AID.minTroops),
      );
  const partyId = parties.find((p) => p.id === draft.partyId)?.id ?? parties[0]?.id;
  const source = map.regions.find((r) => r.id === partyId);
  const units = request
    ? [...V6_UNITS]
    : V6_UNITS.filter((unit) => men(source?.garrison, unit) >= AID.minTroops);
  const unit = units.includes(draft.unit) ? draft.unit : units[0];
  const max = request ? AID.maxTroops : Math.min(AID.maxTroops, unit ? men(source?.garrison, unit) : 0);
  const count = Math.max(AID.minTroops, Math.min(max, draft.count));
  const title = request ? 'اطلب جنود من حليف' : 'ابعت جنود لحليفك';
  const blocks: Block[] = [
    { k: 'text', text: draft.armyId ? `الهجوم على ${place}` : `الدفاع عن ${place}`, size: 16 },
  ];
  if (!partyId || !unit) {
    blocks.push({
      k: 'text',
      text: request
        ? 'مفيش حليف ينفع يبعت جنود هنا.'
        : `محتاج إقليم فيه ${arDigits(AID.minTroops)} جنود على الأقل من نوع واحد.`,
      size: 15,
    });
    return { title, maxHeight: 0.8, onClose: close, blocks };
  }
  blocks.push(
    { k: 'heading', text: request ? 'من مين' : 'يطلعوا منين' },
    {
      k: 'chips',
      items: parties.map((p) => ({
        label: p.name ?? 'إقليم',
        on: partyId === p.id,
        disabled: busy,
        onTap: () => change({ ...draft, partyId: p.id }),
      })),
    },
    { k: 'heading', text: 'نوع الجنود' },
    {
      k: 'chips',
      items: units.map((choice) => ({
        label: V6_UNIT_NAMES[choice].nameAr,
        on: unit === choice,
        disabled: busy,
        onTap: () => change({ ...draft, unit: choice }),
      })),
    },
    {
      k: 'stepper',
      label: 'العدد',
      min: AID.minTroops,
      max,
      value: count,
      onChange: (value) => change({ ...draft, count: value }),
    },
    {
      k: 'text',
      size: 14,
      text: draft.armyId
        ? request
          ? 'بيزيدوا على جيشك. الأرض ليك، والغنيمة بتتقسم على عدد اللي فضل عايش.'
          : 'بيوصلوا خلال نص ساعة. الأرض لحليفك، وليك نصيب من الغنيمة على عدد جنودك. اللي يموت خسارته عليك.'
        : request
          ? 'بيوصلوا خلال نص ساعة من ساعة ما يوافق، وبيزيدوا على جنودك.'
          : 'بيوصلوا خلال نص ساعة، وبيفضلوا هناك لحد ما تسحبهم أو التحالف ينتهي. اللي يموت خسارته عليك.',
    },
    {
      k: 'button',
      label: request ? 'ابعت الطلب' : `ابعت ${arDigits(count)} جندي`,
      disabled: busy,
      onTap: () => submit({ ...draft, unit, count, partyId }),
    },
  );
  return { title, maxHeight: 0.8, onClose: close, blocks };
}
