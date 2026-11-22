/**
 * Capital builder 2.0, the parts that are plain data: the tray's cards, the words on them, and the
 * first-time coach steps. No Phaser, so it is tested.
 */
import {
  ACTIVE_MILESTONE,
  BUILDING_IDS,
  BUILDINGS,
  CITY,
  isPlacedType,
  planBuild,
  RESOURCES,
  shortfall,
  type BuildingId,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
} from '@mamalik/shared';
import { ERROR_MESSAGES, formatDuration } from '../format.ts';

/** One line each: what the building gives you. */
export const BLURBS: Readonly<Record<BuildingId, string>> = {
  castle: 'قلب مملكتك. كل ما يعلى بتفتح مباني وأسوار أكتر',
  houses: 'بيوت الناس: سكان أكتر وضرايب أكتر',
  storehouse: 'بيخزّن الخشب والحجر والحديد',
  granary: 'بيخزّن الأكل ويحميه من النهب',
  farm: 'بتزرع أكل. على الأرض الخصبة بتطلّع كامل',
  woodcutter: 'بيقطع خشب من الغابة',
  quarry: 'بيطلّع حجر من الجبل',
  mine: 'بيطلّع حديد',
  stud_farm: 'بتربّي الخيل للفرسان',
  barracks: 'بتدرّب مشاة',
  archery_range: 'بتدرّب رماة',
  stable: 'بتدرّب فرسان',
  siege_workshop: 'بتصنع معدات الحصار',
  blacksmith: 'بيقوّي سلاح جيشك',
  healer: 'بتعالج الجرحى',
  watchtower: 'بتشوف الجيوش من بعيد',
  fort: 'نقطة دفاع قدام السور',
  market: 'بتبدّل الموارد. جنبها البيوت مبسوطة',
  embassy: 'للعهود مع اللاعبين',
  spy_den: 'بتبعت جواسيس',
  hero_hall: 'بيتدرّب فيها البطل',
};

export type CardKind = 'building' | 'road' | 'wall';

export interface CostChip {
  readonly resource: ResourceId;
  readonly amount: number;
  /** Not enough of it right now. */
  readonly short: boolean;
}

export interface TrayCard {
  readonly id: string;
  readonly kind: CardKind;
  readonly title: string;
  readonly blurb: string;
  readonly chips: readonly CostChip[];
  /** "12 دقيقة" or "لكل خانة". */
  readonly time: string;
  /** Why this card cannot be used right now, in plain words, or null. */
  readonly why: string | null;
}

const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';

export function chipsFor(cost: ResourceCost, have: ResourceAmounts): CostChip[] {
  const lack = new Set(shortfall(have, cost));
  return RESOURCES.filter((r) => (cost[r.id] ?? 0) > 0).map((r) => ({
    resource: r.id,
    amount: cost[r.id] ?? 0,
    short: lack.has(r.id),
  }));
}

/** The cards in the tray: every capital building not built yet, then the road and the wall. */
export function trayCards(input: {
  capital: { id: string; terrain: string; hasIron: boolean };
  buildings: readonly { regionId: string; type: string; level: number }[];
  queue: readonly { regionId: string; type: string; status: 'queued' | 'in_progress' }[];
  resources: ResourceAmounts;
  seasonActive: boolean;
  timeFactor: number;
  wallsAllowed: boolean;
}): TrayCard[] {
  const { capital } = input;
  const cards: TrayCard[] = [];
  const have = (type: string) =>
    input.buildings.some((b) => b.regionId === capital.id && b.type === type && b.level > 0);
  const ordered = (type: string) => input.queue.some((q) => q.regionId === capital.id && q.type === type);
  for (const id of BUILDING_IDS) {
    const def = BUILDINGS[id];
    if (id === 'castle' || def.location === 'region' || def.milestone > ACTIVE_MILESTONE) continue;
    if (have(id) || ordered(id)) continue;
    const plan = planBuild({
      type: id,
      region: {
        id: capital.id,
        terrain: capital.terrain as never,
        hasIron: capital.hasIron,
        isCapital: true,
      },
      buildings: input.buildings as never,
      queue: input.queue as never,
      timeFactor: input.timeFactor,
    });
    const lack = plan.ok ? shortfall(input.resources, plan.cost) : [];
    cards.push({
      id,
      kind: 'building',
      title: def.nameAr,
      blurb: BLURBS[id],
      chips: plan.ok ? chipsFor(plan.cost, input.resources) : [],
      time: plan.ok ? formatDuration(plan.seconds * 1000) : '',
      why: !plan.ok
        ? plan.error === 'castle_level_too_low'
          ? 'ارفع القلعة الأول'
          : ERROR_MESSAGES[plan.error]
        : !input.seasonActive
          ? ERROR_MESSAGES.season_closed
          : lack.length
            ? `ناقص ${lack.map(resName).join('، ')}`
            : null,
    });
  }
  // Production buildings first (what the player came to build), then the rest in config order.
  cards.sort((a, b) => Number(isPlacedType(b.id)) - Number(isPlacedType(a.id)));
  const stone = CITY.roads.costPerTile;
  cards.push({
    id: 'road',
    kind: 'road',
    title: 'طريق',
    blurb: 'الشغالين بيمشوا أسرع. طريق للمخزن يزوّد الإنتاج',
    chips: chipsFor(stone, input.resources).map((c) => ({ ...c, short: false })),
    time: 'لكل خانة',
    why: input.seasonActive ? null : ERROR_MESSAGES.season_closed,
  });
  cards.push({
    id: 'wall',
    kind: 'wall',
    title: 'سور',
    blurb: 'ارسم سور مقفول: اللي جواه بيبقى آمن من الحرق والنهب',
    chips: [{ resource: 'wood', amount: 8, short: false }],
    time: 'لكل قطعة',
    why: !input.seasonActive ? ERROR_MESSAGES.season_closed : input.wallsAllowed ? null : 'ارفع القلعة الأول',
  });
  return cards;
}

// ---------------------------------------------------------------------------------------------- coach

export type CoachStep = 'build' | 'pick' | 'place' | 'confirm';

export const COACH_LINES: Readonly<Record<CoachStep, string>> = {
  build: 'دوس ابني',
  pick: 'اختار مزرعة',
  place: 'حطها على الأرض الخصبة',
  confirm: 'دوس ✓',
};

/** Which coach line to show now, or null when the lesson is over (done, skipped or not a new player). */
export function coachStep(input: {
  active: boolean;
  trayOpen: boolean;
  ghost: { type: string; onDeposit: boolean } | null;
}): CoachStep | null {
  if (!input.active) return null;
  if (input.ghost) {
    if (input.ghost.type !== 'farm') return null;
    return input.ghost.onDeposit ? 'confirm' : 'place';
  }
  return input.trayOpen ? 'pick' : 'build';
}

const COACH_KEY = 'mamalik.coach.capital';
export function coachDone(): boolean {
  try {
    return localStorage.getItem(COACH_KEY) === '1';
  } catch {
    return false;
  }
}
export function markCoachDone(): void {
  try {
    localStorage.setItem(COACH_KEY, '1');
  } catch {
    // The lesson may show again next visit; that is harmless.
  }
}
