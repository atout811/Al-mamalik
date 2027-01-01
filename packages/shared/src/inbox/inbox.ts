/**
 * The results inbox (step 10): what happened to me while I was away and I have not yet acknowledged.
 * The server stores one row per event (`inbox_items`); these are the shapes it sends and the Arabic text
 * the client draws on each card.
 */
import { z } from 'zod';
import { ACTIVE_ECONOMY } from '../config/activeEconomy.ts';
import type { BeastKind } from '../config/beast.ts';
import { CASTLE_POWER_AR, LANDMARKS, type CastlePower, type LandmarkKind } from '../config/landmarks.ts';
import { BEAST_WORDS } from '../season/beastWords.ts';
import { landmarkLabel } from '../season/landmarks.ts';
import type { PactKind } from '../season/politics.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';

export type InboxKind = InboxItemView['kind'];

export interface InboxBattleData {
  /** Null in Combat V6 when the region was empty: a walkover has no battle and no replay. */
  readonly battleId: string | null;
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
  /** Combat V6 effect flags (see `battle/effectV6.ts`). */
  readonly core?: boolean;
  readonly lootShielded?: boolean;
  /** Half the loot: its owner was away for a day, or nobody stood there (`activeEconomy`). */
  readonly lootHalf?: LootHalf;
  /** The kingdom has now lost all that raiders may take in a day. */
  readonly lootMax?: boolean;
  readonly retreated?: number;
  readonly lostInRetreat?: number;
  /** Defender only: the fallen who came back (seasons with `config.warRules`). */
  readonly wounded?: number;
}

/** Losing `regionName` cut these regions off from the capital. */
export interface InboxSiegeData {
  readonly regionName: string;
  readonly cut: readonly string[];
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

/** Public news for every other kingdom: a landmark was taken, or the castle's holder announced a power. */
export type InboxLandmarkData = {
  readonly regionId: string;
  readonly regionName: string;
  readonly landmark: LandmarkKind;
  readonly byName: string;
} & (
  | { readonly event: 'taken'; /** Null = bandits. */ readonly fromName: string | null }
  | { readonly event: 'power'; readonly power: CastlePower }
);

/** News about soldiers sent to or by an ally. */
export interface InboxAidData {
  readonly event: 'withdrawn' | 'declined' | 'sent_home' | 'battle';
  readonly allyName: string;
  readonly regionName: string;
  readonly side: 'defence' | 'attack';
  readonly count: number;
  readonly left?: number;
  readonly won?: boolean;
  readonly battleId?: string | null;
  readonly loot?: Readonly<Record<string, number>>;
}

/** A monster: its storm, which does not say who comes; its arrival, and how it ended for me. */
export type InboxBeastData =
  | { readonly event: 'omen' }
  | ({ /** Left out in cards from before the rukh: the scorpion. */ readonly beast?: BeastKind } & (
      | { readonly event: 'here'; readonly closesAt: UtcMillis; readonly health: number }
      | { readonly event: 'slain'; readonly reward: Readonly<Record<string, number>> | null }
      | { readonly event: 'survived'; /** Names of my lands. */ readonly lost: readonly string[] }
    ));

export type InboxItemView =
  | { id: string; kind: 'beast'; createdAt: UtcMillis; data: InboxBeastData }
  | { id: string; kind: 'siege'; createdAt: UtcMillis; data: InboxSiegeData }
  | { id: string; kind: 'aid'; createdAt: UtcMillis; data: InboxAidData }
  | { id: string; kind: 'battle'; createdAt: UtcMillis; data: InboxBattleData }
  | { id: string; kind: 'returned'; createdAt: UtcMillis; data: InboxReturnedData }
  | { id: string; kind: 'warning'; createdAt: UtcMillis; data: InboxWarningData }
  | { id: string; kind: 'wages'; createdAt: UtcMillis; data: InboxWagesData }
  | { id: string; kind: 'shield'; createdAt: UtcMillis; data: { stage: 'active' | 'ended'; endsAt?: number } }
  | { id: string; kind: 'scout'; createdAt: UtcMillis; data: { regionName: string } }
  | {
      id: string;
      kind: 'pact_offer';
      createdAt: UtcMillis;
      data: {
        treatyId: string;
        proposerName: string;
        hours: number;
        expiresAt: number;
        marked?: boolean;
        kind?: PactKind;
        upgradeOf?: string | null;
      };
    }
  | {
      id: string;
      kind: 'pact_notice';
      createdAt: UtcMillis;
      data: { partnerName: string; endsAt: number; upgradedTo?: PactKind };
    }
  | { id: string; kind: 'betrayal'; createdAt: UtcMillis; data: { attackerName: string } }
  | { id: string; kind: 'agreement'; createdAt: UtcMillis; data: { message: string } }
  | { id: string; kind: 'landmark'; createdAt: UtcMillis; data: InboxLandmarkData }
  | { id: string; kind: 'season_end'; createdAt: UtcMillis; data: { winner: string | null } };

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
  farmland: 'المزرعة',
  forest: 'الحطّاب',
  quarry: 'المحجر',
  iron_mine: 'منجم الحديد',
};

const digits = (n: number | string) =>
  String(n).replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));

export type LootHalf = 'away' | 'empty';
/** Why a raid took less than it could carry, in seasons where resources come from playing. */
export function lootNotes(
  role: 'attacker' | 'defender' | null,
  e: {
    readonly loot?: Readonly<Record<string, number>>;
    readonly lootHalf?: LootHalf;
    readonly lootMax?: boolean;
  },
): string[] {
  // A replay anyone may open says nothing about who is away.
  if (!role) return [];
  const { victimMax, victimHours } = ACTIVE_ECONOMY.loot;
  const mine = role === 'defender';
  const out: string[] = [];
  const some = !!inboxLootText(e.loot);
  if (some && e.lootHalf === 'away')
    out.push(mine ? 'خدوا النص بس عشان كنت غايب' : 'نص الغنيمة بس: صاحبها غايب من يوم');
  if (some && e.lootHalf === 'empty')
    out.push(mine ? 'خدوا النص بس عشان الأرض كانت فاضية' : 'نص الغنيمة بس: الأرض كانت فاضية');
  if (e.lootMax)
    out.push(
      mine
        ? `وصلت لأقصى نهب: ${digits(victimMax)} كل ${digits(victimHours)} ساعة`
        : `المملكة دي اتنهب منها الحد الأقصى: ${digits(victimMax)} كل ${digits(victimHours)} ساعة`,
    );
  return out;
}

/** "120 أكل، 30 دهب" in Arabic-Indic digits, or empty when there is nothing. */
export function inboxLootText(loot: Readonly<Record<string, number>> | undefined): string {
  if (!loot) return '';
  return Object.entries(loot)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${digits(Math.floor(n))} ${RESOURCE_AR[k] ?? k}`)
    .join('، ');
}

/** One headline and one detail line for a card. */
const pactLabels: Record<PactKind, string> = {
  nonAggression: 'عهد عدم اعتداء',
  defensive: 'تحالف دفاعي',
  full: 'تحالف كامل',
};

const powerEffect: Record<CastlePower, string> = {
  lighthouse: 'هتشوف كل هجوم ماشي ورايح فين، لحد الحساب الجاي',
  market: 'هتكسب دهب من مشتريات الباقي، وسعرك مش هيتغير',
  post: `هجومها أسرع ${digits(Math.round((LANDMARKS.postSpeed - 1) * 100))}%، لحد الحساب الجاي`,
};

/** "الطريق اتقطع، 3 أقاليم محاصرين": the same words on the card and in the notification. */
export const siegeTitle = (n: number): string =>
  `الطريق اتقطع، ${n === 1 ? 'إقليم محاصر' : n === 2 ? 'إقليمين محاصرين' : n <= 10 ? `${digits(n)} أقاليم محاصرين` : `${digits(n)} إقليم محاصرين`}`;

export function inboxText(item: InboxItemView): { title: string; detail: string } {
  if (item.kind === 'beast') {
    const d = item.data;
    if (d.event === 'omen') return { title: 'دوامة رمل عند القلعة', detail: 'الظاهر إن في حاجة هتحصل هناك' };
    const words = BEAST_WORDS[d.beast ?? 'scorpion'];
    switch (d.event) {
      case 'here':
        return {
          title: words.here,
          detail: `${words.blood} ${digits(d.health)} علينا كلنا. ${words.together}`,
        };
      case 'slain':
        return {
          title: words.slain,
          detail: d.reward ? `نصيبك من الغنيمة: ${inboxLootText(d.reward)}` : words.away,
        };
      case 'survived':
        return {
          title: words.survived,
          detail: d.lost.length ? `خسرت ${d.lost.join('، ')}` : 'أقاليمك سليمة المرة دي',
        };
    }
  }
  if (item.kind === 'landmark') {
    const d = item.data;
    return d.event === 'taken'
      ? {
          title: `مملكة ${d.byName} خدت ${landmarkLabel(d.landmark, d.regionName)}`,
          detail: `${digits(LANDMARKS.points[d.landmark])} ${LANDMARKS.points[d.landmark] > 10 ? 'نقطة' : 'نقط'} كل ليلة، من ${d.fromName ? `مملكة ${d.fromName}` : 'قطاع الطرق'}`,
        }
      : {
          title: `مملكة ${d.byName} اختارت قوة ${CASTLE_POWER_AR[d.power]}`,
          detail: powerEffect[d.power],
        };
  }
  if (item.kind === 'aid') {
    const d = item.data;
    const place = `${d.side === 'attack' ? 'الهجوم على' : 'الدفاع عن'} ${d.regionName}`;
    if (d.event === 'withdrawn')
      return { title: `${d.allyName} سحب جنوده منك`, detail: `${digits(d.count)} جندي سابوا ${place}` };
    if (d.event === 'declined') return { title: `${d.allyName} رفض يبعت جنود`, detail: place };
    if (d.event === 'sent_home')
      return { title: `${d.allyName} رجّعلك جنودك`, detail: `${digits(d.count)} جندي راجعين من ${place}` };
    const left = d.left ?? 0;
    const loot = inboxLootText(d.loot);
    return {
      title: `جنودك ${d.won ? 'كسبوا' : 'خسروا'} مع ${d.allyName}`,
      detail: [
        place,
        left ? `فضل ${digits(left)} من ${digits(d.count)}` : `ماتوا كلهم (${digits(d.count)})`,
        ...(loot ? [`نصيبك: ${loot}`] : []),
      ].join(' · '),
    };
  }
  if (item.kind === 'siege') {
    const { cut } = item.data;
    const more = cut.length > 2 ? ` و${digits(cut.length - 2)} كمان` : '';
    return {
      title: siegeTitle(cut.length),
      detail: `${cut.slice(0, 2).join('، ')}${more} · التدريب أبطأ مرتين`,
    };
  }
  if (item.kind === 'agreement') return { title: item.data.message, detail: '' };
  if (item.kind === 'season_end')
    return { title: 'الموسم خلص', detail: item.data.winner ? `ملك الموسم · ${item.data.winner}` : '' };
  if (item.kind === 'shield')
    return item.data.stage === 'active'
      ? { title: 'درع الغياب اشتغل', detail: 'أرضك محمية طول ما الدرع شغّال' }
      : { title: 'درع الغياب خلص', detail: 'تقدر تبعت جيوشك تاني' };
  if (item.kind === 'scout') return { title: `فيه كشّاف اتشاف عند حدود ${item.data.regionName}`, detail: '' };
  if (item.kind === 'pact_offer')
    return {
      title: `${item.data.upgradeOf ? 'ترقية العهد إلى ' : ''}${pactLabels[item.data.kind ?? 'nonAggression']} من ${item.data.proposerName}`,
      detail: `${digits(item.data.hours)} ساعة${item.data.marked ? ' · ناقض العهد' : ''}`,
    };
  if (item.kind === 'pact_notice' && item.data.upgradedTo)
    return { title: `العهد مع ${item.data.partnerName} اتطوّر`, detail: pactLabels[item.data.upgradedTo] };
  if (item.kind === 'pact_notice')
    return { title: `فسخ العهد مع ${item.data.partnerName}`, detail: 'العهد لسه شغّال لحد ميعاد الفسخ' };
  if (item.kind === 'betrayal')
    return { title: `${item.data.attackerName} نقض العهد`, detail: 'بعت جيش على أرضك' };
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
  if (d.battleId === null) bits.push('اتاخدت من غير معركة');
  else {
    if (d.regionChange === 'gained') bits.push(`واخدت ${d.regionName}`);
    if (d.regionChange === 'lost') bits.push(`${d.regionName} راحت منك`);
  }
  if (d.core) bits.push('قلب المملكة: غنيمة بس');
  if (d.lootShielded) bits.push('الغنيمة محمية، مفيش غنيمة');
  if (d.regionChange === 'lost' && d.retreated) bits.push(`${digits(d.retreated)} انسحبوا لأرضك`);
  if (d.lostInRetreat) bits.push(`ضاع ${digits(d.lostInRetreat)} في الانسحاب`);
  if (d.wounded) bits.push(`رجع ${digits(d.wounded)} من جرحاك`);
  const loot = inboxLootText(d.loot);
  if (loot) bits.push(d.role === 'attacker' ? `غنيمة: ${loot}` : `اتسرق منك: ${loot}`);
  bits.push(...lootNotes(d.role, d));
  if (d.burned) bits.push(`ولّعوا ${BUILDING_AR[d.burned] ?? d.burned}`);
  return { title, detail: bits.join(' · ') || `ضد ${against}` };
}

/** `POST /rooms/:id/inbox/seen`: some cards, or all of them when `ids` is missing. */
export const InboxSeenCommand = z.object({ ids: z.array(z.string().uuid()).max(100).optional() });
export type InboxSeenCommand = z.infer<typeof InboxSeenCommand>;
