import {
  ABSENCE_SHIELD,
  fixedHoursMs,
  NON_AGGRESSION,
  paceRules,
  SCOUT,
  timedActive,
  type MapViewKingdom,
  type PublicPact,
  type ScoutReport,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { durationText } from './economyView.ts';
import { arrivalText } from './marchView.ts';
import { seasonClock } from './seasonClock.ts';
import { UNIT_PLURAL } from './trainView.ts';

/** A rule's hours as the player lives them: a fast test season runs them quicker, a normal one does not. */
const shownHours = (hours: number): string => durationText(fixedHoursMs(seasonClock(), hours));

export function shieldSheet(
  until: number | null | undefined,
  remaining: number,
  now: number,
  busy: boolean,
  change: (action: 'activate' | 'end') => void,
  close: () => void,
): PanelModel {
  const active = timedActive(until ?? null, now);
  return {
    title: 'درع الغياب',
    maxHeight: 0.6,
    onClose: close,
    blocks: [
      { k: 'text', text: `فاضلك ${shownHours(remaining)} من درع الغياب في الموسم`, size: 16 },
      active && until
        ? {
            k: 'text',
            text: `في درع غياب لحد ${arrivalText(until, now)}. لو قفلته دلوقتي، باقي الساعات دي هتضيع.`,
            size: 14,
          }
        : {
            k: 'text',
            text: `الدرع بيقعد ${shownHours(ABSENCE_SHIELD.blockHours)}. طول ما هو شغال، محدش يقدر يبعت جيش عليك، وانت كمان ماتقدرش تبعت جيش.`,
            size: 14,
          },
      {
        k: 'button',
        label: active ? 'أكّد إيقاف الدرع' : 'أكّد تشغيل الدرع',
        color: active ? 'red' : 'blue',
        disabled: busy || (!active && remaining < ABSENCE_SHIELD.blockHours),
        onTap: () => change(active ? 'end' : 'activate'),
      },
    ],
  };
}

export function scoutBlocks(
  report: ScoutReport | null | undefined,
  adjacent: boolean,
  now: number,
  busy: boolean,
  send: () => void,
  title = 'تقرير الكشّاف',
): Block[] {
  const blocks: Block[] = [];
  if (report) {
    const hours = Math.floor(Math.max(0, now - report.scoutedAt) / 3_600_000);
    const age =
      hours === 0
        ? 'من أقل من ساعة'
        : hours === 1
          ? 'من ساعة'
          : hours === 2
            ? 'من ساعتين'
            : `من ${arDigits(hours)} ساعات`;
    const majority = report.majority ? `، أغلبهم ${UNIT_PLURAL[report.majority]}` : '';
    blocks.push({
      k: 'card',
      title,
      children: [
        {
          k: 'text',
          text: `حوالي ${arDigits(report.approxTotal)} جندي${majority} · الحصن مستوى ${arDigits(report.fortLevel)}`,
          size: 14,
        },
        { k: 'text', text: age, tone: 'muted', size: 14 },
      ],
    });
  }
  if (adjacent) {
    const cooling = timedActive(report?.nextScoutAt ?? null, now);
    blocks.push({
      k: 'button',
      label: `ابعت كشّاف · ${arDigits(SCOUT.cost)} دهب`,
      disabled: busy || cooling,
      onTap: send,
    });
    if (cooling && report)
      blocks.push({
        k: 'text',
        text: `تقدر تبعت كشّاف تاني ${arrivalText(report.nextScoutAt, now)}`,
        size: 14,
        tone: 'muted',
      });
  }
  return blocks;
}

export type PactKind = NonNullable<PublicPact['kind']>;
export const PACT_LABEL: Record<PactKind, string> = {
  nonAggression: 'عهد عدم اعتداء',
  defensive: 'تحالف دفاعي',
  full: 'تحالف كامل',
};

export function kingdomPolitics(
  owner: MapViewKingdom | undefined,
  kingdoms: readonly MapViewKingdom[],
  pacts: readonly PublicPact[],
  now: number,
): Block[] {
  if (!owner) return [];
  const blocks: Block[] = [];
  if (owner.shieldUntil && timedActive(owner.shieldUntil, now))
    blocks.push({ k: 'text', text: `⛺ في درع غياب لحد ${arrivalText(owner.shieldUntil, now)}`, size: 14 });
  if (timedActive(owner.betrayalUntil ?? null, now))
    blocks.push({ k: 'text', text: 'ناقض العهد', size: 14, tone: 'bad' });
  for (const pact of pacts) {
    if (!pact.kingdoms.includes(owner.id) || !timedActive(pact.endsAt, now)) continue;
    const partner = kingdoms.find((k) => k.id === pact.kingdoms.find((id) => id !== owner.id));
    if (partner)
      blocks.push({
        k: 'text',
        size: 14,
        text: `${PACT_LABEL[pact.kind ?? 'nonAggression']} مع ${partner.name} لحد ${arrivalText(pact.endsAt, now)}${pact.cancelling ? ' · بيتفسخ' : ''}`,
      });
  }
  return blocks;
}

export function pactSheet(
  name: string,
  pact: PublicPact | undefined,
  now: number,
  busy: boolean,
  kind: PactKind,
  selectKind: (kind: PactKind) => void,
  propose: (hours: number, kind: PactKind) => void,
  cancel: () => void,
  close: () => void,
): PanelModel {
  const kinds = Object.keys(PACT_LABEL) as PactKind[];
  const current = pact ? kinds.indexOf(pact.kind ?? 'nonAggression') : -1;
  const choices = pact?.cancelling ? [] : kinds.slice(current + 1);
  const selected = choices.includes(kind) ? kind : choices[0];
  const blocks: Block[] = [];
  if (pact) {
    blocks.push({
      k: 'text',
      text:
        PACT_LABEL[pact.kind ?? 'nonAggression'] + ' مع ' + name + ' لحد ' + arrivalText(pact.endsAt, now),
      size: 16,
    });
  }
  if (selected) {
    blocks.push(
      { k: 'heading', text: pact ? 'ترقية العهد' : 'عهد مع ' + name },
      {
        k: 'chips',
        items: choices.map((choice) => ({
          label: PACT_LABEL[choice],
          on: selected === choice,
          disabled: busy,
          onTap: () => selectKind(choice),
        })),
      },
      {
        k: 'text',
        text: 'لازم الطرف التاني يوافق. الطلب بينتهي بعد ' + shownHours(NON_AGGRESSION.proposalHours) + '.',
        size: 14,
      },
      ...paceRules(seasonClock()).pactHours.map((hours): Block => ({
        k: 'button',
        label: 'ابعت طلب لمدة ' + shownHours(hours),
        disabled: busy,
        onTap: () => propose(hours, selected),
      })),
    );
  }
  if (pact) {
    blocks.push(
      {
        k: 'text',
        text: 'العهد بيفضل شغّال لحد ما إخطار الفسخ يخلص أو ميعاد العهد ييجي.',
        size: 14,
      },
      {
        k: 'button',
        label: 'أكّد طلب فسخ العهد',
        color: 'red',
        disabled: busy || pact.cancelling,
        onTap: cancel,
      },
    );
  }
  return { title: 'العهود', maxHeight: 0.8, onClose: close, blocks };
}
