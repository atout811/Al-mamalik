/**
 * Pure layout & card data for the Bottom Thumb-Zone Wood Build Tray (Option A: Region Spotlight + Bottom Build
 * Tray). All coordinates are in unzoomed CSS px on the HUD layer, RTL-first, with >=44 px touch targets and
 * >=8 px gaps at 360/390/430 px mobile widths.
 */
import {
  SITE_BUILDINGS,
  SLOT_BUILDING_DEFS,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SlotBuilding,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { ringOptions, SLOT_EFFECT, type BuildTarget, type RingOption } from './buildRing.ts';
import { siteEntry, slotEntry } from './economyView.ts';

export const TRAY_H = 228;
export const TRAY_MAX_W = 430;
export const TRAY_HEADER_H = 48;
export const TRAY_PAD_X = 13;
export const TRAY_CARD_GAP = 8;
export const TRAY_CARDS_PER_PAGE = 3;

export interface TrayRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TrayGeometry {
  readonly w: number;
  readonly h: number;
  readonly x: number;
  readonly y: number;
  readonly headerH: number;
  readonly closeBtn: TrayRect;
  readonly backBtn: TrayRect;
  readonly trainBtn: TrayRect;
  readonly formBtn: TrayRect;
  readonly prevBtn: TrayRect;
  readonly nextBtn: TrayRect;
  readonly singleCard: TrayRect;
  cardRect(slotIndex: number, countOnPage: number): TrayRect;
}

/** Short 1-line summary for slot build picker cards at 360 px. */
export const SLOT_SHORT_ROLE: Record<SlotBuilding, string> = {
  barracks: 'تدريب جيش',
  fort: 'سور ودفاع',
  watchtower: 'كشف الجيوش',
  storehouse: 'سعة المخزن',
  farmland: 'إنتاج أكل',
  forest: 'إنتاج خشب',
  quarry: 'إنتاج حجر',
  iron_mine: 'إنتاج حديد',
};

export function trayGeometry(screenW: number, screenH: number): TrayGeometry {
  const w = Math.min(screenW, TRAY_MAX_W);
  const x = Math.round((screenW - w) / 2);
  const y = screenH - TRAY_H;
  // Header buttons (left/end side in RTL): [✕] [تشكيلة] [تدريب]
  const closeBtn: TrayRect = { x: x + 10, y: y + 6, w: 40, h: 40 };
  const formBtn: TrayRect = { x: x + 58, y: y + 7, w: 62, h: 38 };
  const trainBtn: TrayRect = { x: x + 128, y: y + 7, w: 58, h: 38 };
  const backBtn: TrayRect = { x: x + 58, y: y + 7, w: 68, h: 38 };

  const cardTop = y + TRAY_HEADER_H + 6;
  const cardH = 130;
  const avail = w - 2 * TRAY_PAD_X;
  const cardW = Math.floor((avail - TRAY_CARD_GAP * (TRAY_CARDS_PER_PAGE - 1)) / TRAY_CARDS_PER_PAGE);

  const pagerY = y + TRAY_H - 36;
  const nextBtn: TrayRect = { x: x + w / 2 - 76, y: pagerY, w: 48, h: 32 };
  const prevBtn: TrayRect = { x: x + w / 2 + 28, y: pagerY, w: 48, h: 32 };

  const singleCard: TrayRect = {
    x: x + TRAY_PAD_X,
    y: cardTop + 4,
    w: avail,
    h: 152,
  };

  return {
    w,
    h: TRAY_H,
    x,
    y,
    headerH: TRAY_HEADER_H,
    closeBtn,
    backBtn,
    trainBtn,
    formBtn,
    prevBtn,
    nextBtn,
    singleCard,
    cardRect(slotIndex: number, countOnPage: number): TrayRect {
      const n = Math.min(TRAY_CARDS_PER_PAGE, Math.max(1, countOnPage));
      const rowW = n * cardW + (n - 1) * TRAY_CARD_GAP;
      const rightEdge = x + w / 2 + rowW / 2;
      return {
        x: Math.round(rightEdge - cardW - slotIndex * (cardW + TRAY_CARD_GAP)),
        y: cardTop,
        w: cardW,
        h: cardH,
      };
    },
  };
}

export type TrayOverviewItem = {
  readonly target: BuildTarget;
  readonly kind: 'site' | 'slot_built' | 'slot_empty';
  readonly title: string;
  readonly badge: string;
  readonly tone: 'good' | 'muted' | 'gold' | 'warn';
  readonly stars?: number;
  readonly siteKind?: keyof typeof SITE_BUILDINGS;
  readonly slotBuilding?: SlotBuilding;
  readonly queued?: BuildQueueEntryView;
};

/** Ordered list of sites and slots inside an own region for Mode 1 (Region Overview). */
export function trayOverviewItems(r: MapViewRegion, e: KingdomEconomyView): TrayOverviewItem[] {
  const out: TrayOverviewItem[] = [];
  (r.sites ?? []).forEach((s, position) => {
    const def = SITE_BUILDINGS[s.kind];
    const q = siteEntry(e, r.id, position);
    const level = s.level ?? 0;
    out.push({
      target: { regionId: r.id, target: 'site', position },
      kind: 'site',
      title: def.nameAr,
      badge: q
        ? q.status === 'in_progress'
          ? 'بيتبني'
          : 'في الطابور'
        : level > 0
          ? `م ${arDigits(level)}`
          : 'ابني',
      tone: q ? 'gold' : level > 0 ? 'good' : 'warn',
      stars: s.stars,
      siteKind: s.kind,
      ...(q ? { queued: q } : {}),
    });
  });
  (r.slots ?? []).forEach((s, position) => {
    const q = slotEntry(e, r.id, position);
    if (s.building) {
      const b = s.building as SlotBuilding;
      out.push({
        target: { regionId: r.id, target: 'slot', position },
        kind: 'slot_built',
        title: SLOT_BUILDING_DEFS[b].nameAr,
        badge: q ? (q.status === 'in_progress' ? 'بيترقّى' : 'في الطابور') : `م ${arDigits(s.level)}`,
        tone: q ? 'gold' : 'good',
        slotBuilding: b,
        ...(q ? { queued: q } : {}),
      });
    } else if (q) {
      const b = q.building as SlotBuilding;
      out.push({
        target: { regionId: r.id, target: 'slot', position },
        kind: 'slot_built',
        title: SLOT_BUILDING_DEFS[b]?.nameAr ?? 'مبنى',
        badge: q.status === 'in_progress' ? 'بيتبني' : 'في الطابور',
        tone: 'gold',
        slotBuilding: b,
        queued: q,
      });
    } else {
      out.push({
        target: { regionId: r.id, target: 'slot', position },
        kind: 'slot_empty',
        title: 'خانة فاضية',
        badge: 'ابني',
        tone: 'muted',
      });
    }
  });
  return out;
}

export type TrayViewModel =
  | {
      readonly mode: 'overview';
      readonly title: string;
      readonly subtitle: string;
      readonly items: readonly TrayOverviewItem[];
    }
  | {
      readonly mode: 'slot_pick';
      readonly title: string;
      readonly subtitle: string;
      readonly target: BuildTarget;
      readonly options: readonly RingOption[];
    }
  | {
      readonly mode: 'inspect';
      readonly title: string;
      readonly subtitle: string;
      readonly target: BuildTarget;
      readonly effectLine: string;
      readonly siteKind?: keyof typeof SITE_BUILDINGS;
      readonly slotBuilding?: SlotBuilding;
      readonly primary: RingOption | null;
      readonly maxed: boolean;
    };

export function buildTrayModel(
  r: MapViewRegion,
  target: BuildTarget | null,
  e: KingdomEconomyView,
  now: number,
  durationMultiplier = 1,
): TrayViewModel {
  if (!target) {
    return {
      mode: 'overview',
      title: r.name ?? 'إقليمك',
      subtitle: 'اختار موقع أو خانة للبناء',
      items: trayOverviewItems(r, e),
    };
  }
  const opts = ringOptions(r, target, e, now, durationMultiplier);
  if (target.target === 'slot') {
    const slot = r.slots?.[target.position];
    const q = slotEntry(e, r.id, target.position);
    if (!slot?.building && !q) {
      return {
        mode: 'slot_pick',
        title: `${r.name ?? 'إقليم'} · خانة فاضية`,
        subtitle: 'اختار المبنى اللي عايز تبنيه',
        target,
        options: opts.filter((o) => o.kind === 'build'),
      };
    }
    const b = (slot?.building ?? q?.building) as SlotBuilding | undefined;
    const primary = opts.find((o) => o.kind !== 'info') ?? null;
    const level = slot?.level ?? 0;
    return {
      mode: 'inspect',
      title: b ? `${SLOT_BUILDING_DEFS[b].nameAr}${level > 0 ? ` · م ${arDigits(level)}` : ''}` : 'خانة',
      subtitle: r.name ?? 'إقليمك',
      target,
      effectLine: b
        ? q
          ? q.status === 'in_progress'
            ? 'بيتبني دلوقتي'
            : 'محجوز في الطابور'
          : SLOT_EFFECT[b](Math.max(1, level), slot?.ratePerHour)
        : '',
      ...(b ? { slotBuilding: b } : {}),
      primary,
      maxed: !primary && !q,
    };
  }
  const site = r.sites?.[target.position];
  const def = site ? SITE_BUILDINGS[site.kind] : undefined;
  const q = siteEntry(e, r.id, target.position);
  const level = site?.level ?? 0;
  const primary = opts.find((o) => o.kind !== 'info') ?? null;
  return {
    mode: 'inspect',
    title: def ? `${def.nameAr}${level > 0 ? ` · م ${arDigits(level)}` : ''}` : 'موقع',
    subtitle: r.name ?? 'إقليمك',
    target,
    effectLine: q
      ? q.status === 'in_progress'
        ? 'بيتبني دلوقتي'
        : 'محجوز في الطابور'
      : level > 0
        ? `+${arDigits(Math.round(site?.ratePerHour ?? 0))} في الساعة`
        : 'لسه متبناش — مابيطلعش إنتاج',
    ...(site ? { siteKind: site.kind } : {}),
    primary,
    maxed: !primary && !q,
  };
}
