import type { BuildingId } from '../config/buildings.ts';
import {
  CAPITAL_BASE_POPULATION_CAP,
  CAPITAL_BASE_RATE_PER_HOUR,
  MIN_STORAGE_CAP,
  RESOURCE_IDS,
  STARTING_POPULATION,
  STARTING_RESOURCES,
  type ResourceId,
} from '../config/resources.ts';
import { FOOD_PER_PERSON_PER_HOUR, TAXES } from '../config/popularity.ts';
import { capForRate, type ResourceState, type UtcMillis } from '../resources/currentAmount.ts';

export type KingdomResources = Readonly<Record<ResourceId, ResourceState>>;

export interface StartingKingdom {
  readonly resources: KingdomResources;
  readonly population: number;
  readonly populationCap: number;
  /** Buildings placed in the capital on day one. */
  readonly capitalBuildings: readonly { readonly type: BuildingId; readonly level: number }[];
}

/**
 * State of a freshly founded kingdom. Production is clocked from whichever is later, joining or the
 * season start, so joining early never earns a head start.
 */
export function startingKingdom(now: UtcMillis, seasonStartsAt: UtcMillis): StartingKingdom {
  const updatedAt = Math.max(now, seasonStartsAt);
  const resources = {} as Record<ResourceId, ResourceState>;
  for (const id of RESOURCE_IDS) {
    // The starting people already eat their ration and pay normal tax (popularity.ts).
    const people =
      id === 'food'
        ? -STARTING_POPULATION * FOOD_PER_PERSON_PER_HOUR
        : id === 'gold'
          ? STARTING_POPULATION * TAXES.normal.goldPerPerson
          : 0;
    const ratePerHour = CAPITAL_BASE_RATE_PER_HOUR[id] + people;
    resources[id] = {
      amount: STARTING_RESOURCES[id],
      ratePerHour,
      cap: capForRate(ratePerHour, MIN_STORAGE_CAP),
      updatedAt,
    };
  }
  return {
    resources,
    population: STARTING_POPULATION,
    populationCap: CAPITAL_BASE_POPULATION_CAP,
    capitalBuildings: [{ type: 'castle', level: 1 }],
  };
}
