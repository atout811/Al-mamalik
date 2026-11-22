import { armyUpkeep, planTraining } from '../army/training.ts';
import { recruitHeadroom } from './popularity.ts';
import { type UnitCounts } from '../army/march.ts';
import { planBuild, shortfall, type PlanInput } from '../buildings/plan.ts';
import { ARMY_ABROAD_UPKEEP_MULTIPLIER, UNITS } from '../config/units.ts';
import { TRAINING_QUEUE_LENGTH } from '../config/army.ts';
import type { BuildingId } from '../config/buildings.ts';
import { FORTS, type FortKind } from '../config/fortify.ts';
import {
  DEFENCE_ESTIMATE,
  FIRST_TRAINING,
  QUEST_IDS,
  QUEST_REWARDS,
  type QuestId,
} from '../config/guidance.ts';
import { RESOURCE_IDS, type ResourceAmounts, type ResourceCost } from '../config/resources.ts';
import { TERRAINS, type TerrainId } from '../config/terrain.ts';
import { currentAmount, settle } from '../resources/currentAmount.ts';
import { fieldFort } from '../siege/regionField.ts';
import type { EconomyRegion } from './economy.ts';
import type { KingdomResources } from './startingKingdom.ts';

export interface QuestEvidence {
  builtFarm: boolean;
  trainedSpearmen: number;
  capturedLand: boolean;
  settledLand?: boolean;
  claimed: readonly QuestId[];
}

export function dayOneQuests(evidence: QuestEvidence) {
  const progress: Record<QuestId, number> = {
    farm: Number(evidence.builtFarm),
    spearmen: Math.min(FIRST_TRAINING.count, evidence.trainedSpearmen),
    land: Number(evidence.capturedLand),
  };
  const goals: Record<QuestId, number> = { farm: 1, spearmen: FIRST_TRAINING.count, land: 1 };
  let unlocked = true;
  return QUEST_IDS.map((id) => {
    const claimed = evidence.claimed.includes(id);
    const complete = claimed || progress[id] >= goals[id];
    const quest = {
      id,
      unlocked,
      complete,
      claimed,
      progress: claimed ? goals[id] : progress[id],
      goal: goals[id],
      reward: QUEST_REWARDS[id],
    };
    unlocked &&= complete;
    return quest;
  });
}

export function applyReward(resources: KingdomResources, reward: ResourceCost, at: number): KingdomResources {
  return Object.fromEntries(
    RESOURCE_IDS.map((id) => {
      const state = settle(resources[id], at);
      return [id, { ...state, amount: state.amount + (reward[id] ?? 0) }];
    }),
  ) as KingdomResources;
}

/** True when an army costs the home price: standing in, or marching toward, a region the kingdom owns. */
export function armyAtHome(
  owned: ReadonlySet<string>,
  army: { status: string; regionId: string | null; targetRegionId?: string | null },
): boolean {
  if (army.status === 'stationed') return army.regionId !== null && owned.has(army.regionId);
  return army.targetRegionId != null && owned.has(army.targetRegionId);
}

export function kingdomUpkeep(
  regions: readonly Pick<EconomyRegion, 'id'>[],
  armies: readonly {
    status: string;
    regionId: string | null;
    targetRegionId?: string | null;
    units: UnitCounts;
  }[],
): ResourceAmounts {
  const owned = new Set(regions.map((r) => r.id));
  const upkeep = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 };
  for (const a of armies) {
    const bill = armyUpkeep(a.units, !armyAtHome(owned, a), ARMY_ABROAD_UPKEEP_MULTIPLIER);
    for (const r of RESOURCE_IDS) upkeep[r] += bill[r];
  }
  return upkeep;
}

export function defenceEstimate(input: {
  terrain: TerrainId;
  troops: number;
  fortLevel?: number;
  pieces?: readonly { kind: FortKind; hp?: number }[];
}): number {
  const { terrain, troops, fortLevel = 0 } = input;
  const pieces: readonly { kind: FortKind; hp?: number }[] =
    input.pieces ?? (fortLevel > 0 ? fieldFort(terrain, fortLevel) : []);
  const works = pieces.reduce((total, piece) => {
    const max = FORTS[piece.kind].hp;
    const health = max > 0 ? Math.max(0, Math.min(1, (piece.hp ?? max) / max)) : 1;
    return total + DEFENCE_ESTIMATE[piece.kind] * health;
  }, 0);
  return Math.ceil((troops * TERRAINS[terrain].defenceMultiplier + works) * DEFENCE_ESTIMATE.attackMargin);
}

type BuildOptions = Pick<PlanInput, 'buildings' | 'queue'> & {
  capitalRegionId: string | null;
  regions: readonly EconomyRegion[];
  resources: KingdomResources;
  season: { status: string; startsAt: number; endsAt: number };
};

const stockAt = (resources: KingdomResources, now: number) =>
  Object.fromEntries(RESOURCE_IDS.map((id) => [id, currentAmount(resources[id], now)])) as ResourceAmounts;

export function suggestedBuild(state: BuildOptions, now: number, type?: BuildingId) {
  if (state.season.status === 'ended' || now < state.season.startsAt || now >= state.season.endsAt)
    return null;
  const have = stockAt(state.resources, now);
  const candidates = type ? state.regions.map((region) => ({ regionId: region.id, type })) : state.buildings;
  const choices = candidates.flatMap((b) => {
    const region = state.regions.find((r) => r.id === b.regionId);
    if (!region) return [];
    const plan = planBuild({
      ...state,
      type: b.type,
      region: { ...region, isCapital: region.id === state.capitalRegionId },
    });
    if (!plan.ok || shortfall(have, plan.cost).length) return [];
    return [{ regionId: region.id, type: plan.type, level: plan.targetLevel, seconds: plan.seconds }];
  });
  return choices.sort((a, b) => a.seconds - b.seconds || a.regionId.localeCompare(b.regionId))[0] ?? null;
}

export function weakestNeighbour<
  R extends { id: string; ownerKingdomId: string | null; banditTroops: number },
>(
  owned: readonly { id: string }[],
  regions: readonly R[],
  edges: readonly { a: string; b: string }[],
): R | null {
  const mine = new Set(owned.map((r) => r.id));
  const adjacent = new Set<string>();
  for (const e of edges) {
    if (mine.has(e.a)) adjacent.add(e.b);
    if (mine.has(e.b)) adjacent.add(e.a);
  }
  return (
    regions
      .filter((r) => !mine.has(r.id) && r.ownerKingdomId === null && r.banditTroops > 0 && adjacent.has(r.id))
      .sort((a, b) => a.banditTroops - b.banditTroops || a.id.localeCompare(b.id))[0] ?? null
  );
}

export function todaysMoves<
  R extends { id: string; ownerKingdomId: string | null; banditTroops: number },
  I extends { arrivesAt: number },
>(
  state: BuildOptions & { incoming: readonly I[] },
  map: { regions: readonly R[]; edges: readonly { a: string; b: string }[] },
  now: number,
) {
  const incoming = [...state.incoming].sort((a, b) => a.arrivesAt - b.arrivesAt)[0] ?? null;
  const bandits = weakestNeighbour(state.regions, map.regions, map.edges);
  const upgrade = suggestedBuild(state, now);
  return { incoming, bandits, upgrade };
}

export function firstTrainingStep(
  state: Pick<BuildOptions, 'buildings' | 'capitalRegionId' | 'resources'> & {
    population: number;
    populationCap: number;
    militaryPopulation: number;
    training: readonly {
      unit: string;
      buildingType: string;
      count: number;
      status: 'queued' | 'in_progress';
    }[];
    quests: QuestEvidence;
  },
  now: number,
) {
  const { unit, count } = FIRST_TRAINING;
  const building = UNITS[unit].trainedAt;
  const buildingLevel =
    state.buildings.find((b) => b.regionId === state.capitalRegionId && b.type === building)?.level ?? 0;
  if (!buildingLevel) return { kind: 'build', building } as const;
  const booked = state.training.filter((t) => t.unit === unit).reduce((sum, t) => sum + t.count, 0);
  const needed = count - state.quests.trainedSpearmen - booked;
  if (needed <= 0) return { kind: 'waiting' } as const;
  const plan = planTraining({
    unit,
    count: needed,
    buildingLevel,
    populationHeadroom: recruitHeadroom(state.population, state.militaryPopulation),
  });
  if (!plan.ok) return { kind: 'blocked', error: plan.error } as const;
  if (
    state.training.filter((t) => t.buildingType === building && t.status === 'queued').length >=
    TRAINING_QUEUE_LENGTH
  )
    return { kind: 'blocked', error: 'training_queue_full' } as const;
  if (shortfall(stockAt(state.resources, now), plan.cost).length)
    return { kind: 'blocked', error: 'not_enough_resources' } as const;
  return { kind: 'order', unit, count: needed, cost: plan.cost } as const;
}
