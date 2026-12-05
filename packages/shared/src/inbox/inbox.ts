/**
 * The results inbox (step 10): what happened to me while I was away and I have not yet acknowledged.
 * The server stores one row per event (`inbox_items`); these are the shapes it sends and the Arabic text
 * the client draws on each card.
 */
import { z } from 'zod';
import type { UtcMillis } from '../resources/currentAmount.ts';

export type InboxKind = 'battle' | 'returned' | 'warning' | 'wages';

export interface InboxBattleData {
  readonly battleId: string;
  /** Missing on cards created before region navigation was added. */
  readonly regionId?: string;
  readonly regionName: string;
  readonly role: 'attacker' | 'defender';
  readonly opponentName: string | null;
  readonly won: boolean;
  /** I took the region, or lost it. */
  readonly regionChange: 'gained' | 'lost' | null;
  readonly loot?: Readonly<Record<string, number>>;
  readonly burned?: string;
}

export interface InboxReturnedData {
  readonly regionName: string;
  readonly loot: Readonly<Record<string, number>>;
}

export interface InboxWarningData {
  readonly armyId: string;
  readonly regionName: string;
  readonly attackerName: string;
  readonly arrivesAt: UtcMillis;
  /** Intel disclosed at dispatch; respects the watchtower level at that time. */
  readonly intel?: string;
}

export interface InboxWagesData {
  /** 'low': gold is about to run out. 'desertion': gold is 0 and soldiers are leaving. */
  readonly stage: 'low' | 'desertion';
  readonly lost?: number;
}

export type InboxItemView =
  | { id: string; kind: 'battle'; createdAt: UtcMillis; data: InboxBattleData }
  | { id: string; kind: 'returned'; createdAt: UtcMillis; data: InboxReturnedData }
  | { id: string; kind: 'warning'; createdAt: UtcMillis; data: InboxWarningData }
  | { id: string; kind: 'wages'; createdAt: UtcMillis; data: InboxWagesData };

export interface InboxView {
  readonly items: readonly InboxItemView[];
  readonly unseen: number;
}

const RESOURCE_AR: Readonly<Record<string, string>> = {
  food: 'أكل',
  wood: 'خشب',
  stone: 'حجر',
  iron: 'حديد',
  gold: 'دهب',
};

const BUILDING_AR: Readonly<Record<string, string>> = {
  barracks: 'الثكنة',
  fort: 'الحصن',
  storehouse: 'المخزن',
  watchtower: 'برج المراقبة',
};

const digits = (n: number | string) =>
  String(n).replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));

/** "120 أكل، 30 دهب" in Arabic-Indic digits, or empty when there is nothing. */
export function inboxLootText(loot: Readonly<Record<string, number>> | undefined): string {
  if (!loot) return '';
  return Object.entries(loot)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${digits(Math.floor(n))} ${RESOURCE_AR[k] ?? k}`)
    .join('، ');
}

/** One headline and one detail line for a card. */
export function inboxText(item: InboxItemView): { title: string; detail: string } {
  if (item.kind === 'warning') {
    const d = item.data;
    return {
      title: `⚠️ جيش ${d.attackerName} جاي على ${d.regionName}`,
      detail: d.intel ? digits(d.intel) : 'جهّز التشكيلة قبل ما يوصل',
    };
  }
  if (item.kind === 'wages') {
    const d = item.data;
    return d.stage === 'low'
      ? { title: '💰 الدهب هيخلص', detail: 'المرتبات هتقف. اكسب دهب أو قلّل الجيش' }
      : {
          title: '💰 الدهب خلص، العساكر بتهرب',
          detail: d.lost ? `هرب ${digits(d.lost)} جندي لحد دلوقتي` : 'كل ساعة بيهرب جزء من الجيش',
        };
  }
  if (item.kind === 'returned') {
    const d = item.data;
    const loot = inboxLootText(d.loot);
    return {
      title: `الجيش رجع ${d.regionName}`,
      detail: loot ? `ومعاه غنيمة: ${loot}` : 'من غير غنيمة',
    };
  }
  const d = item.data;
  const against = d.opponentName ?? 'قطاع الطرق';
  const title =
    d.role === 'attacker'
      ? d.won
        ? `كسبت في ${d.regionName}`
        : `خسرت في ${d.regionName}`
      : d.won
        ? `صدّيت ${against} عن ${d.regionName}`
        : `${against} هاجمك في ${d.regionName} وكسب`;
  const bits: string[] = [];
  if (d.regionChange === 'gained') bits.push(`واخدت ${d.regionName}`);
  if (d.regionChange === 'lost') bits.push(`${d.regionName} راحت منك`);
  const loot = inboxLootText(d.loot);
  if (loot) bits.push(d.role === 'attacker' ? `غنيمة: ${loot}` : `اتسرق منك: ${loot}`);
  if (d.burned) bits.push(`ولّعوا ${BUILDING_AR[d.burned] ?? d.burned}`);
  return { title, detail: bits.join(' · ') || `ضد ${against}` };
}

/** `POST /rooms/:id/inbox/seen`: some cards, or all of them when `ids` is missing. */
export const InboxSeenCommand = z.object({ ids: z.array(z.string().uuid()).max(100).optional() });
export type InboxSeenCommand = z.infer<typeof InboxSeenCommand>;
