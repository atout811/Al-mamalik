/**
 * Pure logic behind the ring menu and the build markers (docs/visual-language.md: Ring menu, Build marker,
 * Level look): which buttons a site or slot gets in each state, the info lines, and how big a building looks
 * per level. Rules and numbers come from `economyView.ts` (the shared build plan); nothing here decides outcomes.
 */
import {
  BATTLE_SIM_RANKS,
  SITE_BUILDINGS,
  SITE_MAX_LEVEL,
  SLOT_BUILDING_DEFS,
  STOCKPILE,
  STOCK_RESOURCE_NAMES,
  V6_UNITS,
  barracksDef,
  fixedHoursMs,
  isSlotProducer,
  maxBatch,
  realMs,
  realRate,
  siteOutputPerHour,
  slotMaxLevel,
  slotOutputPerHour,
  trainMs,
  warTrainFactor,
  type SlotProducer,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SlotBuilding,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { seasonClock, seasonWarRules } from './seasonClock.ts';
import {
  countdown,
  durationText,
  num,
  shortText,
  shortOf,
  siteAction,
  siteEntry,
  slotAction,
  slotEntry,
  SLOT_CHOICES,
  type Action,
  type Short,
} from './economyView.ts';
import { PCT } from './trainV6.ts';

export type BuildTarget = { regionId: string; target: 'site' | 'slot'; position: number };

export type RingOption = {
  /** Stable id: 'upgrade', 'build', 'build:barracks', 'cancel', 'info'. */
  id: string;
  kind: 'build' | 'upgrade' | 'cancel' | 'info';
  /** 12 px label under the button. */
  label: string;
  /** Slot building shown as its sprite (a build choice in an empty slot). */
  building?: SlotBuilding;
  cost?: StockCost;
  short?: Short[];
  /** Real build time in ms (decree applied), for the label under the cost pips. */
  durationMs?: number;
  /** Set when the order can be sent. */
  action?: Extract<Action, { ok: true }>;
  entry?: BuildQueueEntryView;
  /** Why the button is off; a tap says it as a toast. */
  blocked?: string;
};

/**
 * The watchtower does nothing in this loop (see `SLOT_EFFECT`); the ring only offers it once it does.
 * Flip this when a rule gives it an effect.
 */
export const WATCHTOWER_ACTIVE = true;

export const SLOT_RING_CHOICES: readonly SlotBuilding[] = SLOT_CHOICES.filter(
  (b) => b !== 'watchtower' || WATCHTOWER_ACTIVE,
);

/** "+14 أكل في الساعة": the server's current rate when it is known, else the plain rate of the level. */
const producerEffect =
  (b: SlotProducer) =>
  (level: number, rate = realRate(seasonClock(), slotOutputPerHour(b, level))): string =>
    `+${num(rate)} ${STOCK_RESOURCE_NAMES[SITE_BUILDINGS[b].resource]} في الساعة`;

/** About how long 100 soldiers take in a barracks of this level, to the half hour (the middle of the types). */
const hundredMs = (level: number): number => {
  const all = V6_UNITS.map((u) => trainMs(u, 100, level, true)).sort((a, b) => a - b);
  const ms = realMs(seasonClock(), (all[Math.floor(all.length / 2)] ?? 0) * warTrainFactor(true));
  return Math.max(1, Math.round(ms / 1_800_000)) * 1_800_000;
};

/** What each slot building does in this loop, in a few words. */
export const SLOT_EFFECT: Record<SlotBuilding, (level: number, rate?: number) => string> = {
  barracks: (l) =>
    seasonWarRules()
      ? `بتدرّب جنود: ${arDigits(100)} في حوالي ${durationText(hundredMs(l))}`
      : `بتدرّب جنود: دفعة لحد ${arDigits(maxBatch(l, true))}`,
  fort: (l) =>
    `المدافعين بيخسروا معنويات أقل ${arDigits(Math.round((BATTLE_SIM_RANKS.fortMoraleResilience[l] ?? 0) * 100))}${PCT}`,
  watchtower: (l) =>
    l >= 2
      ? 'يكشف أعداد كل نوع في الجيش اللي جاي عليك'
      : `رقّيه مستوى ${arDigits(2)} عشان يكشف أنواع الجيش اللي جاي`,
  storehouse: (l) =>
    `المخزن يشيل إنتاج ${durationText(fixedHoursMs(seasonClock(), STOCKPILE.storehouseHoursPerLevel * l))} زيادة`,
  farmland: producerEffect('farmland'),
  forest: producerEffect('forest'),
  quarry: producerEffect('quarry'),
  iron_mine: producerEffect('iron_mine'),
};

/** Whole numbers, and a gain that is always the difference of the two rates the player reads. */
const rateGain = (now: number, next: number): string => {
  const to = Math.round(next);
  const gain = to - Math.round(now);
  return now > 0
    ? `بعد الترقية: +${arDigits(to)} في الساعة (زيادة ${arDigits(gain)})`
    : `لما تبنيه: +${arDigits(to)} في الساعة`;
};

/** What each other slot building gives at `level`, for the line about the next level. */
const NEXT_EFFECT: Record<Exclude<SlotBuilding, SlotProducer>, (level: number) => string> = {
  barracks: (l) => {
    const factor = (level: number) => barracksDef(level, true)?.speedFactor ?? 1;
    const cut = Math.round((1 - factor(l) / factor(l - 1)) * 100);
    if (seasonWarRules()) return `وقت التدريب أقل ${arDigits(cut)}${PCT}`;
    return `دفعة لحد ${arDigits(maxBatch(l, true))}، ووقت التدريب أقل ${arDigits(cut)}${PCT}`;
  },
  fort: (l) => SLOT_EFFECT.fort(l),
  watchtower: () => 'يكشف أنواع الجيش اللي جاي',
  storehouse: (l) => SLOT_EFFECT.storehouse(l),
};

/**
 * What the next level gives: the rate and the gain for a resource building, the effect for the rest.
 * Null at the top level, on an empty slot, or on land that is not the player's.
 */
export function nextLevelLine(r: MapViewRegion, t: Pick<BuildTarget, 'target' | 'position'>): string | null {
  if (t.target === 'site') {
    const s = r.sites?.[t.position];
    if (!s || s.level === undefined || s.level >= SITE_MAX_LEVEL) return null;
    // An older server does not send the next rate: use the plain rate of the level.
    const next =
      s.nextRatePerHour ?? realRate(seasonClock(), siteOutputPerHour(s.kind, s.stars, s.level + 1));
    return rateGain(s.ratePerHour ?? 0, next);
  }
  const s = r.slots?.[t.position];
  if (!s?.building) return null;
  const b = s.building as SlotBuilding;
  if (s.level >= slotMaxLevel(b)) return null;
  if (isSlotProducer(b)) {
    const plain = (l: number) => realRate(seasonClock(), slotOutputPerHour(b, l));
    return rateGain(s.ratePerHour ?? plain(s.level), s.nextRatePerHour ?? plain(s.level + 1));
  }
  return `بعد الترقية: ${NEXT_EFFECT[b as Exclude<SlotBuilding, SlotProducer>](s.level + 1)}`;
}

const blockedText = (a: Extract<Action, { ok: false }>): string =>
  a.reason === 'max'
    ? 'وصل لأعلى مستوى'
    : a.reason === 'queue_full'
      ? 'الطابور مليان: استنى لما حاجة تخلص'
      : a.reason === 'taken'
        ? 'فيه واحد منه في الإقليم ده'
        : a.reason === 'busy'
          ? 'بيتبني دلوقتي'
          : 'مش متاح دلوقتي';

function fromAction(
  id: string,
  kind: 'build' | 'upgrade',
  label: string,
  a: Action,
  durationMultiplier: number,
  building?: SlotBuilding,
): RingOption {
  if (!a.ok) return { id, kind, label, ...(building ? { building } : {}), blocked: blockedText(a) };
  return {
    id,
    kind,
    label,
    ...(building ? { building } : {}),
    cost: a.cost,
    short: a.short,
    durationMs: a.durationMs * durationMultiplier,
    action: a,
  };
}

const cancelOption = (entry: BuildQueueEntryView): RingOption => ({
  id: 'cancel',
  kind: 'cancel',
  label: 'إلغاء',
  entry,
});
const infoOption: RingOption = { id: 'info', kind: 'info', label: 'معلومات' };

/**
 * Buttons for one site or slot of an own region:
 * a queued or running order → cancel + info; a built site or slot → upgrade + info (info alone at the top
 * level); an empty slot → one button per slot building that can still go there (no info: nothing to tell).
 */
export function ringOptions(
  r: MapViewRegion,
  t: Pick<BuildTarget, 'target' | 'position'>,
  e: KingdomEconomyView,
  now: number,
  durationMultiplier = 1,
): RingOption[] {
  if (t.target === 'site') {
    const site = r.sites?.[t.position];
    if (!site) return [];
    const entry = siteEntry(e, r.id, t.position);
    if (entry) return [cancelOption(entry), infoOption];
    const a = siteAction(r, t.position, e, now);
    if (!a.ok && a.reason === 'max') return [infoOption];
    const built = (site.level ?? 0) > 0;
    return [
      fromAction(
        built ? 'upgrade' : 'build',
        built ? 'upgrade' : 'build',
        built ? 'رقّي' : 'ابني',
        a,
        durationMultiplier,
      ),
      infoOption,
    ];
  }
  const slot = r.slots?.[t.position];
  if (!slot) return [];
  const entry = slotEntry(e, r.id, t.position);
  if (entry) return [cancelOption(entry), infoOption];
  if (slot.building) {
    const a = slotAction(r, t.position, e, now);
    if (!a.ok && a.reason === 'max') return [infoOption];
    return [fromAction('upgrade', 'upgrade', 'رقّي', a, durationMultiplier), infoOption];
  }
  const out: RingOption[] = [];
  for (const b of SLOT_RING_CHOICES) {
    const a = slotAction(r, t.position, e, now, b);
    // One of each per region: a building that already stands (or is ordered) is simply not offered.
    if (!a.ok && a.reason === 'taken') continue;
    out.push(fromAction(`build:${b}`, 'build', SLOT_BUILDING_DEFS[b].nameAr, a, durationMultiplier, b));
  }
  return out;
}

/** True for an empty slot with no order that would offer at least one building: only then it shows a build marker. */
export const slotCanBuild = (
  r: MapViewRegion,
  position: number,
  e: KingdomEconomyView,
  now: number,
): boolean =>
  !r.slots?.[position]?.building &&
  !slotEntry(e, r.id, position) &&
  ringOptions(r, { target: 'slot', position }, e, now).length > 0;

/** The toast for a button that is off: a missing resource ("ناقصك …") or the blocked reason. */
export function offText(o: RingOption, economy?: KingdomEconomyView, now?: number): string | null {
  if (o.blocked) return o.blocked;
  const short = economy && now !== undefined && o.cost ? shortOf(economy, o.cost, now) : o.short;
  if (short?.length) return shortText(short);
  return null;
}

/** Lines of the info chip over the ring (first = title). Own regions only. */
export function infoLines(r: MapViewRegion, t: Pick<BuildTarget, 'target' | 'position'>): string[] {
  if (t.target === 'site') {
    const s = r.sites?.[t.position];
    if (!s) return [];
    const def = SITE_BUILDINGS[s.kind];
    const level = s.level ?? 0;
    const res = STOCK_RESOURCE_NAMES[def.resource];
    return [
      `${def.nameAr}${level > 0 ? `، مستوى ${arDigits(level)}` : ''}`,
      level > 0 ? `+${num(s.ratePerHour ?? 0)} ${res} في الساعة` : `لسه متبناش: مبيطلعش ${res}`,
    ];
  }
  const s = r.slots?.[t.position];
  if (!s?.building) return ['خانة فاضية'];
  const b = s.building as SlotBuilding;
  return [
    `${SLOT_BUILDING_DEFS[b].nameAr}، مستوى ${arDigits(s.level)}`,
    SLOT_EFFECT[b](s.level, s.ratePerHour),
  ];
}

/** Short time for a button: "3 د", "1 س", "2 س 30 د". */
export function shortTime(ms: number): string {
  if (ms > 0 && ms < 3_600_000 && ms % 60_000) return countdown(ms);
  const min = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${arDigits(m)} د`;
  return m ? `${arDigits(h)} س ${arDigits(m)} د` : `${arDigits(h)} س`;
}

/**
 * Level look: how big a building is drawn per level (relative to its base size), and whether it flies a
 * flag. 0 = nothing built yet (faded), 1 small, 2 bigger, 3 and up biggest with a flag.
 */
export function levelLook(level: number): { scale: number; flag: boolean } {
  if (level <= 0) return { scale: 0.85, flag: false };
  if (level === 1) return { scale: 0.9, flag: false };
  if (level === 2) return { scale: 1.1, flag: false };
  return { scale: 1.3, flag: true };
}
