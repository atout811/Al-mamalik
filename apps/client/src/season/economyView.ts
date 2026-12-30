/**
 * Pure helpers behind the build UI (step 4): the lazy stockpile at "now", what each site or slot can do next
 * (build / upgrade, cost, time, what is short) and Arabic time strings. The server re-checks every command;
 * this only previews it with the same shared rules (`planRegionBuild`).
 */
import {
  SITE_BUILDINGS,
  SLOT_BUILDINGS,
  SLOT_BUILDING_DEFS,
  STOCK_RESOURCES,
  STOCK_RESOURCE_NAMES,
  currentAmount,
  planRegionBuild,
  realMs,
  type BuildCommandKind,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SlotBuilding,
  type StockCost,
  type StockResource,
} from '@mamalik/shared';
import { seasonClock } from './seasonClock.ts';
import { arDigits } from '../digits.ts';

export type StockLine = {
  id: StockResource;
  amount: number;
  cap: number;
  rate: number;
  near: boolean;
  full: boolean;
};

/** Share of the cap at which the HUD warns that production will soon stop. */
export const NEAR_CAP = 0.9;

export function stockNow(e: KingdomEconomyView, now: number): StockLine[] {
  return STOCK_RESOURCES.map((id) => {
    const s = e.stock[id];
    const amount = currentAmount({ ...s, updatedAt: e.updatedAt }, Math.min(now, e.productionEndsAt ?? now));
    const full = s.cap > 0 && amount >= s.cap - 1e-6;
    return { id, amount, cap: s.cap, rate: s.ratePerHour, full, near: full || amount >= s.cap * NEAR_CAP };
  });
}

export type StockTrend = { dir: 'up' | 'down' | 'flat'; text: string };

/**
 * The HUD's quiet mark under a stock: growing is an arrow alone, shrinking adds the net loss per hour (after the
 * army's food and pay), and a still or full stock shows nothing. The arrow carries the direction, so the text has
 * no sign to flip in RTL.
 */
export function stockTrend(line: StockLine, stopped = false): StockTrend {
  const r = Math.round(Math.abs(line.rate) * 10) / 10;
  if (stopped || r === 0 || (line.full && line.rate > 0)) return { dir: 'flat', text: '' };
  if (line.rate > 0) return { dir: 'up', text: '' };
  const shown = r >= 10 ? Math.round(r) : r;
  return { dir: 'down', text: `${arDigits(shown).replace('.', '٫')}/س` };
}

export type Short = { id: StockResource; need: number };

/** What the stock at `now` cannot cover, and by how much. */
export function shortOf(e: KingdomEconomyView, cost: StockCost, now: number): Short[] {
  const have = Object.fromEntries(stockNow(e, now).map((s) => [s.id, s.amount])) as Record<
    StockResource,
    number
  >;
  return STOCK_RESOURCES.filter((k) => (cost[k] ?? 0) > have[k] + 1e-9).map((k) => ({
    id: k,
    need: Math.ceil((cost[k] ?? 0) - have[k]),
  }));
}

/** "ناقصك 30 حجر و12 حديد" */
export function shortText(short: readonly Short[]): string {
  return `ناقصك ${short.map((s) => `${arDigits(s.need)} ${STOCK_RESOURCE_NAMES[s.id]}`).join(' و')}`;
}

export type Action =
  | {
      ok: true;
      command: BuildCommandKind;
      building: SlotBuilding | null;
      targetLevel: number;
      cost: StockCost;
      durationMs: number;
      startsNow: boolean;
      short: Short[];
    }
  | { ok: false; reason: 'busy' | 'max' | 'queue_full' | 'taken' | 'other' };

function lanesOf(e: KingdomEconomyView) {
  return { main: e.lanes.main, capital: e.lanes.capital };
}

const busy = (e: KingdomEconomyView, regionId: string, target: 'site' | 'slot', position: number) =>
  e.queue.find((q) => q.regionId === regionId && q.target === target && q.position === position) ?? null;

function toAction(
  plan: ReturnType<typeof planRegionBuild>,
  command: BuildCommandKind,
  e: KingdomEconomyView,
  now: number,
): Action {
  if (!plan.ok) {
    const reason =
      plan.error === 'already_building'
        ? 'busy'
        : plan.error === 'max_level'
          ? 'max'
          : plan.error === 'queue_full'
            ? 'queue_full'
            : plan.error === 'building_once_per_region' || plan.error === 'slot_taken'
              ? 'taken'
              : 'other';
    return { ok: false, reason };
  }
  return {
    ok: true,
    command,
    building: plan.building,
    targetLevel: plan.targetLevel,
    cost: plan.cost,
    durationMs: realMs(seasonClock(), plan.durationMs),
    startsNow: plan.startsNow,
    short: shortOf(e, plan.cost, now),
  };
}

/** Slot buildings standing or ordered in the region's other slots (one of each per region). */
function otherSlots(r: MapViewRegion, e: KingdomEconomyView, except: number): string[] {
  const out: string[] = [];
  (r.slots ?? []).forEach((s, i) => {
    if (i !== except && s.building) out.push(s.building);
  });
  for (const q of e.queue)
    if (q.regionId === r.id && q.target === 'slot' && q.position !== except) out.push(q.building);
  return out;
}

export function siteAction(r: MapViewRegion, position: number, e: KingdomEconomyView, now: number): Action {
  const site = r.sites?.[position];
  const level = site?.level ?? 0;
  const command: BuildCommandKind = level > 0 ? 'upgrade' : 'build_site';
  const plan = planRegionBuild({
    command,
    regionOwned: true,
    isCapital: r.isCapital,
    target: site ? { kind: 'site', siteKind: site.kind, level } : null,
    otherSlotBuildings: [],
    targetBusy: !!busy(e, r.id, 'site', position),
    lanes: lanesOf(e),
  });
  return toAction(plan, command, e, now);
}

/** Upgrade of a built slot, or `building` put into an empty one. */
export function slotAction(
  r: MapViewRegion,
  position: number,
  e: KingdomEconomyView,
  now: number,
  building?: SlotBuilding,
): Action {
  const slot = r.slots?.[position];
  const command: BuildCommandKind = slot?.building ? 'upgrade' : 'build_slot';
  const plan = planRegionBuild({
    command,
    regionOwned: true,
    isCapital: r.isCapital,
    target: slot ? { kind: 'slot', building: slot.building, level: slot.level } : null,
    ...(building ? { building } : {}),
    otherSlotBuildings: otherSlots(r, e, position),
    targetBusy: !!busy(e, r.id, 'slot', position),
    lanes: lanesOf(e),
  });
  return toAction(plan, command, e, now);
}

export const siteEntry = (e: KingdomEconomyView, regionId: string, position: number) =>
  busy(e, regionId, 'site', position);
export const slotEntry = (e: KingdomEconomyView, regionId: string, position: number) =>
  busy(e, regionId, 'slot', position);

export const SLOT_CHOICES: readonly SlotBuilding[] = SLOT_BUILDINGS;

/** What the building in a queue entry is called. */
export function entryName(q: Pick<BuildQueueEntryView, 'target' | 'building'>): string {
  if (q.target === 'slot') return SLOT_BUILDING_DEFS[q.building as SlotBuilding]?.nameAr ?? 'مبنى';
  return SITE_BUILDINGS[q.building as keyof typeof SITE_BUILDINGS]?.nameAr ?? 'مبنى';
}

/** "3 دقايق", "ساعة و20 دقيقة", "5 ساعات" — build times on a card. */
export function durationText(ms: number): string {
  if (ms > 0 && ms < 3_600_000 && ms % 60_000) return countdown(ms);
  const min = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  const mins = (n: number) => (n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتين' : `${arDigits(n)} د`);
  const hours = (n: number) => (n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : `${arDigits(n)} س`);
  if (h === 0) return mins(m);
  if (m === 0) return hours(h);
  return `${hours(h)} و${mins(m)}`;
}

/** Live countdown with its units: "4 د 7 ث", or "1 س 2 د" from an hour up. */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return arDigits(m ? `${h} س ${m} د` : `${h} س`);
  if (m > 0) return arDigits(sec ? `${m} د ${sec} ث` : `${m} د`);
  return arDigits(`${sec} ث`);
}

/** Countdown for the narrow pill under a map work icon: only its biggest unit under an hour. */
export function dockTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 && s < 3600 ? arDigits(`${Math.ceil(s / 60)} د`) : countdown(ms);
}

/** Whole numbers for display, Arabic-Indic digits, no separators (narrow HUD cells). */
export const num = (n: number): string => arDigits(Math.floor(n));

/** "+36" per hour, one decimal at most. */
export const rateText = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return `${r > 0 ? '+' : ''}${arDigits(r)}`.replace('.', '٫');
};
