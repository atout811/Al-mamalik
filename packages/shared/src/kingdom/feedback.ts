import { capitalProductionRates, isPlacedType, type CityInput } from './capitalSite.ts';
import { productionPerHour } from '../buildings/levels.ts';
import { isBuildingId, type PlanInput } from '../buildings/plan.ts';
import { BUILDINGS } from '../config/buildings.ts';
import {
  CAPITAL_BASE_RATE_PER_HOUR,
  RESOURCES,
  type ResourceAmounts,
  type ResourceId,
} from '../config/resources.ts';
import { UNITS } from '../config/units.ts';
import { isUnitId } from '../army/training.ts';
import { currentAmount } from '../resources/currentAmount.ts';
import type { EconomyRegion } from './economy.ts';
import { sitesRates, type SiteStaffing } from '../sites/sites.ts';
import type { KingdomResources } from './startingKingdom.ts';

export type Completion = {
  id: string;
  at: number;
  line: string;
} & (
  | { kind: 'build'; regionId: string; building: string }
  | { kind: 'settle'; regionId: string }
  | { kind: 'train' | 'fort' }
  | {
      kind: 'battle';
      regionId: string;
      battleId: string;
      won: boolean;
      tookRegion: boolean;
      banditCapture?: boolean;
    }
);

const number = (n: number) => String(Number(n.toFixed(2)));
const resourceName = (id: ResourceId) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;

export function buildResult(input: {
  type: string;
  level: number;
  region?: EconomyRegion;
  before?: KingdomResources;
  after?: KingdomResources;
  at: number;
}): string {
  const { type, level, region, before, after, at } = input;
  if (!isBuildingId(type)) return `خلص البناء · مستوى ${level}`;
  const def = BUILDINGS[type];
  const title = `${def.nameAr} · مستوى ${level}`;
  const made = region && productionPerHour(type, level, region);
  if (made) {
    const previous = level > 1 ? (productionPerHour(type, level - 1, region)?.ratePerHour ?? 0) : 0;
    return `${title} · ${resourceName(made.resource)} +${number(made.ratePerHour)}/س (كان ${number(previous)})`;
  }
  const capacity = def.effects?.populationCapPerLevel;
  if (capacity) return `${title} · السعة زادت ${capacity} جندي`;
  const stores = def.effects?.storesResources;
  if (stores && before && after) {
    const id = stores.find((r) => after[r].cap > before[r].cap && after[r].ratePerHour > 0);
    if (id) {
      const state = after[id];
      const hours = Math.max(0, state.cap - currentAmount(state, at)) / state.ratePerHour;
      return hours > 0
        ? `${title} · ${resourceName(id)} هيملا في حوالي ${Math.ceil(hours)} س`
        : `${title} · ${resourceName(id)} وصل للسعة الجديدة`;
    }
    const expanded = stores.find((r) => after[r].cap > before[r].cap);
    if (expanded) return `${title} · سعة ${resourceName(expanded)} بقت ${number(after[expanded].cap)}`;
  }
  if (type === 'castle') return `${title} · تقدر تطوّر مباني أكتر`;
  if (type === 'fort') return `${title} · دفاع الإقليم بقى أقوى`;
  if (Object.values(UNITS).some((unit) => unit.trainedAt === type))
    return `${title} · ${level === 1 ? 'التدريب متاح' : 'التدريب بقى أسرع'}`;
  return `${title} · البناء خلص`;
}

export const trainingResult = (unit: string, count: number): string =>
  `التدريب خلص · ${count} ${isUnitId(unit) ? UNITS[unit].nameAr : 'جندي'} جاهزين`;
export const captureResult = (name: string, capital: boolean): string =>
  capital ? `انتصرت في ${name} · بقت تابعة ليك` : `احتليت ${name} · إقليم جديد`;
export function battleResult(
  name: string,
  asAttacker: boolean,
  attackerWon: boolean,
  captured: boolean,
  capital: boolean,
): string {
  if (asAttacker) {
    if (captured && attackerWon) return captureResult(name, capital);
    return attackerWon ? `انتصرت في معركة ${name}` : `هجومك على ${name} ما نجحش`;
  }
  if (!attackerWon) return `دفاعك صمد في ${name}`;
  return captured ? `دفاعك سقط في ${name}` : `خسرت المعركة في ${name}`;
}
export const fortResult = (count: number): string => `التحصينات خلصت · اتبنى ${count} قطعة`;
export const marchResult = (count: number, destination: string): string =>
  `${count} جندي اتحركوا ناحية ${destination}`;

export type ResourceSource =
  | {
      kind: 'capital' | 'sites' | 'upkeep' | 'people' | 'siege' | 'tributeOut' | 'tributeIn' | 'other';
      rate: number;
    }
  | { kind: 'building'; regionId: string; building: string; rate: number };
export type ResourceBreakdown = Readonly<Record<ResourceId, readonly ResourceSource[]>>;

/** Account for the authoritative rate, including modifiers already settled by the server. */
export function resourceBreakdown(input: {
  resources: KingdomResources;
  regions: readonly EconomyRegion[];
  buildings: PlanInput['buildings'];
  upkeep: ResourceAmounts;
  sieged?: readonly string[];
  tributeOut?: Partial<ResourceAmounts>;
  tributeIn?: Partial<ResourceAmounts>;
  /** Capital deposits: placed production buildings there make rate × placement factor. */
  site?: { readonly capitalRegionId: string; readonly seed: string; readonly city?: CityInput };
  /** Staffed world sites (M5 step 5). */
  worldSites?: { readonly staffing: readonly SiteStaffing[]; readonly at: number };
  /** What the people pay in taxes (gold) and eat (food) per hour; the food is also part of `upkeep`. */
  folk?: { readonly gold: number; readonly food: number };
}): ResourceBreakdown {
  const out = {} as Record<ResourceId, ResourceSource[]>;
  const regionById = new Map(input.regions.map((r) => [r.id, r]));
  let blockedFood = 0;
  for (const id of RESOURCES.map((r) => r.id)) {
    out[id] = [{ kind: 'capital', rate: CAPITAL_BASE_RATE_PER_HOUR[id] }];
  }
  for (const b of input.buildings) {
    const region = regionById.get(b.regionId);
    const placed =
      input.site && b.regionId === input.site.capitalRegionId && isPlacedType(b.type)
        ? capitalProductionRates(
            input.site.seed,
            input.buildings.filter((x) => x.regionId === b.regionId),
            input.site.city,
          ).find((p) => p.type === b.type)
        : undefined;
    const made =
      placed ??
      (region &&
        isBuildingId(b.type) &&
        !(input.site && b.regionId === input.site.capitalRegionId && isPlacedType(b.type)) &&
        productionPerHour(b.type, b.level, region));
    if (!made) continue;
    out[made.resource].push({
      kind: 'building',
      building: b.type,
      regionId: b.regionId,
      rate: made.ratePerHour,
    });
    if (made.resource === 'food' && input.sieged?.includes(b.regionId)) blockedFood += made.ratePerHour;
  }
  for (const b of input.buildings) {
    const tax =
      isBuildingId(b.type) && regionById.has(b.regionId) ? BUILDINGS[b.type].effects?.goldPerLevel : 0;
    if (tax) out.gold.push({ kind: 'building', building: b.type, regionId: b.regionId, rate: tax * b.level });
  }
  if (input.worldSites) {
    const owned = input.regions.map((r) => ({ ...r, isCapital: r.id === input.site?.capitalRegionId }));
    for (const [resource, rate] of Object.entries(
      sitesRates(owned, input.worldSites.staffing, input.worldSites.at),
    )) {
      out[resource as ResourceId].push({ kind: 'sites', rate });
    }
  }
  if (blockedFood) out.food.push({ kind: 'siege', rate: -blockedFood });
  for (const { id } of RESOURCES) {
    const lines = out[id];
    const eaten = id === 'food' ? (input.folk?.food ?? 0) : 0;
    if (id === 'gold' && input.folk?.gold) lines.push({ kind: 'people', rate: input.folk.gold });
    if (eaten) lines.push({ kind: 'people', rate: -eaten });
    if (id === 'food' || id === 'gold' || input.upkeep[id])
      lines.push({ kind: 'upkeep', rate: -(input.upkeep[id] - eaten) });
    const tributeOut = input.tributeOut?.[id] ?? 0;
    const tributeIn = input.tributeIn?.[id] ?? 0;
    if (tributeOut) lines.push({ kind: 'tributeOut', rate: -tributeOut });
    if (tributeIn) lines.push({ kind: 'tributeIn', rate: tributeIn });
    const other = input.resources[id].ratePerHour - lines.reduce((sum, source) => sum + source.rate, 0);
    if (Number(number(other))) lines.push({ kind: 'other', rate: other });
  }
  return out;
}
