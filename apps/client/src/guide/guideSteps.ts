/**
 * The map part of the new-player guide: one step at a time, read from the kingdom's real state, so closing the
 * game and coming back continues from the same place. Steps teach real orders; nothing is given for free.
 */
import {
  ERA_RULES,
  SITE_BUILDINGS,
  stockpileOf,
  V6_TRAIN_BATCH_PRESETS,
  V6_UNIT_NAMES,
  type MapViewRegion,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { siteAction, slotEntry } from '../season/economyView.ts';
import { marchTargets } from '../season/marchView.ts';
import type { GuideState } from './guideState.ts';

export type Army = Partial<Record<V6Unit, number>>;

export const GUIDE_STEPS = 6;
/** One order at barracks level 1. */
export const GUIDE_BATCH = 25;
/** Soldiers left at home before the defence step. */
export const GUIDE_GUARD: Army = { shieldbearer: GUIDE_BATCH };

/**
 * The first army that beats bandits of each land with the automatic formation (checked in `guide.test.ts` against
 * the real simulator). Only soldiers of the first era: the others cannot be trained on day one.
 */
export const FIRST_ARMY: Record<'poor' | 'normal' | 'rich', Army> = {
  poor: { shieldbearer: 25, halberdier: 25 },
  normal: { shieldbearer: 50, halberdier: 25 },
  rich: { shieldbearer: 50, halberdier: 25, cavalry: 25 },
};

export type GuideStep = {
  id:
    | 'barracks'
    | 'barracks_wait'
    | 'site'
    | 'train'
    | 'train_wait'
    | 'attack'
    | 'guard'
    | 'guard_wait'
    | 'defence'
    | 'march_wait'
    | 'result';
  /** 1..GUIDE_STEPS, for the progress dots. */
  n: number;
  text: string;
  regionId: string;
  slot?: number;
  /** Which resource site to upgrade. */
  site?: number;
  /** Next order in a training step. */
  order?: { unit: V6Unit; count: number };
  /** How many soldiers the attack should take. */
  send?: number;
  /** A countdown is running: nothing to press for this step until then. */
  until?: number;
};

const size = (a: Partial<Record<string, number>>): number =>
  Object.values(a).reduce<number>((n, v) => n + (v ?? 0), 0);

const RICHNESS_RANK = { poor: 0, normal: 1, rich: 2 } as const;

/** The first land to take from `fromId`: one kept for me, then never a rich one if there is another, then the shortest walk. */
export function firstTarget(map: SeasonMapView, fromId: string, now: number): MapViewRegion | null {
  const reach = new Set(marchTargets(map, fromId, now));
  const next = new Set(map.roads.flatMap(([a, b]) => (a === fromId ? [b] : b === fromId ? [a] : [])));
  const cost = (r: MapViewRegion) =>
    (r.reservedFor ? 0 : 1000) +
    (r.richness === 'rich' ? 100 : 0) +
    (next.has(r.id) ? 0 : 10) +
    RICHNESS_RANK[r.richness ?? 'normal'];
  return (
    map.regions
      .filter((r) => reach.has(r.id) && r.ownerId === null && r.fog !== 'unseen')
      .sort((a, b) => cost(a) - cost(b))[0] ?? null
  );
}

/** The next batch still missing from `goal`, or null when enough of a mixed army stands or is in training. */
export function nextOrder(have: Army, goal: Army): { unit: V6Unit; count: number } | null {
  // Extra archers never replace the front line: shields and archers alone lose to the bandits.
  const front = (Object.keys(goal) as V6Unit[]).every((u) => u === 'archer' || (have[u] ?? 0) >= 10);
  if (size(have) >= size(goal) && front) return null;
  for (const [unit, want] of Object.entries(goal) as [V6Unit, number][]) {
    const missing = want - (have[unit] ?? 0);
    // Always a one-tap amount of the training card (5, 10 or 25).
    if (missing > 0)
      return {
        unit,
        count: V6_TRAIN_BATCH_PRESETS.find((n) => n >= Math.min(GUIDE_BATCH, missing)) ?? GUIDE_BATCH,
      };
  }
  return null;
}

/** Why this kind of soldier, in one short line. */
export const unitWhy = (unit: V6Unit): string =>
  unit === 'archer'
    ? 'بيضرب من ورا التروس.'
    : unit === 'halberdier'
      ? 'رمحه طويل، وبيقف جنب التروس.'
      : unit === 'cavalry'
        ? 'سريع، وبيكسر الرماة.'
        : 'بيقف قدام ويستحمل.';

/** Lands a kingdom starts with: one big capital on the kingdoms and islands maps, a capital and two regions before. */
export const startLands = (map: SeasonMapView): number => (map.season.kingdomsMap ? 1 : 3);

/** The first upgrade, while the barracks is being built: food first, because soldiers eat. Null when nothing fits. */
export function siteToUpgrade(
  map: SeasonMapView,
  own: readonly MapViewRegion[],
  now: number,
): { region: MapViewRegion; position: number } | null {
  const { economy } = map;
  if (!economy || economy.queue.some((q) => q.target === 'site')) return null;
  if (own.some((r) => (r.sites ?? []).some((x) => (x.level ?? 0) > 1))) return null;
  const ready = own.flatMap((region) =>
    (region.sites ?? []).flatMap((x, position) => {
      const a = siteAction(region, position, economy, now);
      return a.ok && !a.short.length ? [{ region, position, food: x.kind === 'farmland' }] : [];
    }),
  );
  return ready.find((x) => x.food) ?? ready[0] ?? null;
}

/** Attacks between kingdoms are still closed (the first era). */
export const beforeWar = (map: SeasonMapView, now: number): boolean => (map.season.eraPlan?.warAt ?? 0) > now;

/** What taking a neutral land is worth right now, in the player's words. */
export function landReward(map: SeasonMapView, now: number): string {
  const { points, lands } = ERA_RULES.landRace;
  return beforeWar(map, now)
    ? `أول ${arDigits(lands)} أراضي تاخدهم من قطاع الطرق، كل واحدة بـ ${arDigits(points)} نقط.`
    : 'كل أرض بتزوّد مواردك ونقطك في آخر الموسم.';
}

export function computeGuideStep(map: SeasonMapView, g: GuideState, now: number): GuideStep | null {
  const { economy, myKingdomId: me } = map;
  if (!economy || !me || map.finalStandings || g.intro !== 'yes' || g.done) return null;
  const own = map.regions.filter((r) => r.ownerId === me && r.fog !== 'unseen');
  const capital = own.find((r) => r.isCapital) ?? own[0];
  if (!capital) return null;

  // The first battle is over: its story comes before anything else.
  if (g.result)
    return {
      id: 'result',
      n: 6,
      text: g.result.won
        ? `كسبت ${g.result.name}! ${g.result.battleId ? 'دوس واتفرج على معركتك.' : 'دوس وشوف خدت إيه.'}`
        : `خسرنا في ${g.result.name}. ${g.result.battleId ? 'دوس وشوف ليه، وبعدها نجهّز جيش أقوى.' : 'نجهّز جيش أقوى ونرجع.'}`,
      regionId: map.regions.some((r) => r.id === g.result?.regionId)
        ? (g.result.regionId ?? capital.id)
        : capital.id,
    };

  const upgrade = siteToUpgrade(map, own, now);
  const siteStep = (text: string): GuideStep | null =>
    upgrade && {
      id: 'site',
      n: 2,
      text,
      regionId: upgrade.region.id,
      site: upgrade.position,
    };
  const siteName = SITE_BUILDINGS[upgrade?.region.sites?.[upgrade.position]?.kind ?? 'farmland'].nameAr;

  const withBarracks = own.find((r) =>
    (r.slots ?? []).some((s) => s.building === 'barracks' && s.level >= 1),
  );
  const queued = economy.queue.find((q) => q.target === 'slot' && q.building === 'barracks');
  // A kingdom that starts with soldiers goes out with them while its barracks is being built.
  const ready = size(capital.garrison ?? {}) > 0;
  const base = withBarracks ?? (queued && ready ? capital : undefined);
  if (queued && !withBarracks) {
    const site = siteStep(`الثكنة بتتبني، وعندك بنّا تاني فاضي. رقّي «${siteName}» عشان مواردك تزيد كل ساعة.`);
    if (site) return site;
    const next = base ? withArmy(base) : null;
    return next && next.id !== 'train' && next.id !== 'guard'
      ? next
      : {
          id: 'barracks_wait',
          n: 2,
          text: `الثكنة بتتبني حتى وانت قافل اللعبة. مواردك كمان بتزيد لوحدها، والمخزن بيشيل إنتاج ${arDigits(stockpileOf(map.season.activeEconomy === true).hours)} ساعة.`,
          regionId: queued.regionId,
          ...(queued.completesAt ? { until: queued.completesAt } : {}),
        };
  }
  if (!base) {
    const free = (r: MapViewRegion) =>
      (r.slots ?? []).findIndex((s, i) => !s.building && !slotEntry(economy, r.id, i));
    const site = [capital, ...own].find((r) => free(r) >= 0);
    if (!site) return null;
    return {
      id: 'barracks',
      n: 1,
      text: ready
        ? `معاك ${arDigits(size(capital.garrison ?? {}))} جندي. ابني ثكنة في ${site.name ?? 'عاصمتك'} عشان تزوّدهم.`
        : `ابني ثكنة في ${site.name ?? 'عاصمتك'}. من غيرها مفيش جيش.`,
      regionId: site.id,
      slot: free(site),
    };
  }

  return withArmy(base);

  /** From the first soldiers on. They stand in `base`. */
  function withArmy(base: MapViewRegion): GuideStep | null {
    const standing: Army = { ...(base.garrison ?? {}) };
    const coming: Army = { ...standing };
    const queue = (economy?.training ?? []).filter((t) => t.regionId === base.id);
    for (const t of queue) {
      const u = t.unit as V6Unit;
      coming[u] = (coming[u] ?? 0) + t.count;
    }
    const until = queue.find((t) => t.completesAt)?.completesAt ?? undefined;
    const out = map.armies.find((a) => a.mine && (a.status === 'marching' || a.status === 'fighting'));
    const grown = own.length > startLands(map);

    /** Soldiers, then the march: once for the first land, and once more after the first win. */
    const conquest = (again: boolean): GuideStep | null => {
      const target = firstTarget(map, base.id, now);
      if (!target) return null;
      const goal = FIRST_ARMY[target.richness ?? 'normal'];
      const order = nextOrder(coming, goal);
      const n = again ? 6 : 3;
      if (order)
        return {
          id: 'train',
          n,
          text: `${again ? `الأرض الجاية: ${target.name ?? 'أرض جنبك'}. ` : ''}درّب ${arDigits(order.count)} ${V6_UNIT_NAMES[order.unit].nameAr}. ${unitWhy(
            order.unit,
          )}`,
          regionId: base.id,
          order,
        };
      if (nextOrder(standing, goal))
        return {
          id: 'train_wait',
          n,
          text: `جيشك بيتدرّب. لما يكمل هنهاجم ${target.name ?? 'أرض جنبك'}.`,
          regionId: base.id,
          ...(until ? { until } : {}),
        };
      return {
        id: 'attack',
        n: again ? 6 : 4,
        text: again
          ? `جيشك جاهز لـ ${target.name ?? 'الأرض الجاية'}، أو اختار أي أرض محايدة تانية. ${landReward(map, now)}`
          : `جيشك جاهز. هاجم ${target.name ?? 'الأرض دي'} وخدها من قطاع الطرق.`,
        regionId: target.id,
        send: size(goal),
      };
    };

    if (!g.attacked && !out && !grown) {
      const site =
        size(coming) === 0 ? siteStep(`رقّي «${siteName}» الأول: مواردك بتزيد كل ساعة لوحدها.`) : null;
      const next = site ?? conquest(false);
      if (next) return next;
    }

    if (!g.defended) {
      const order = size(coming) >= 10 ? null : nextOrder(coming, GUIDE_GUARD);
      if (order)
        return {
          id: 'guard',
          n: 5,
          text: `أرضك من غير حراسة. درّب ${arDigits(order.count)} ${V6_UNIT_NAMES[order.unit].nameAr} يفضلوا في البيت.`,
          regionId: base.id,
          order,
        };
      if (size(standing) < 10)
        return {
          id: 'guard_wait',
          n: 5,
          text: 'الحراس بيتدرّبوا. بعدها هنرتّبهم للدفاع.',
          regionId: base.id,
          ...(until ? { until } : {}),
        };
      return {
        id: 'defence',
        n: 5,
        text: map.season.assault
          ? 'جهّز دفاعك: السور والفخاخ وأماكن الجنود. بيحارب لوحده لو حد هجم وانت مش موجود.'
          : 'رتّب تشكيلة الدفاع. بتحارب لوحدها لو حد هجم وانت مش موجود.',
        regionId: base.id,
      };
    }

    if (!g.won && !grown) {
      if (!out) return conquest(false);
      const goal = map.regions.find((r) => r.id === out.targetRegionId);
      return {
        id: 'march_wait',
        n: 6,
        text: `جيشك في الطريق لـ ${goal?.name ?? 'الأرض'}. تقدر تقفل اللعبة وترجع وقتها، وأنا هستناك.`,
        regionId: goal?.id ?? base.id,
        ...(out.arrivesAt ? { until: out.arrivesAt } : {}),
      };
    }
    // The second land closes the guide: its order is on the way, or it is already taken.
    if (out || own.length > startLands(map) + 1) return null;
    return conquest(true);
  }
}
