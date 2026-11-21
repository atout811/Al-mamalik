import { describe, expect, it } from 'vitest';
import {
  applyReward,
  buildResult,
  banditEstimate,
  currentAmount,
  dayOneQuests,
  defenceEstimate,
  deriveEconomy,
  FIRST_TRAINING,
  firstTrainingStep,
  kingdomUpkeep,
  MS_PER_HOUR,
  QUEST_REWARDS,
  resourceBreakdown,
  startingKingdom,
  suggestedBuild,
  todaysMoves,
  trainingResult,
  captureResult,
} from '../index.ts';

const capital = { id: 'capital', terrain: 'plains', hasIron: false } as const;
const farm = { id: 'farm', terrain: 'river', hasIron: false } as const;
const regions = [capital, farm];
const starting = startingKingdom(0, 0).resources;
const basic = {
  resources: starting,
  capitalRegionId: capital.id,
  regions,
  queue: [],
  buildings: [{ regionId: capital.id, type: 'castle', level: 1 }],
  season: { status: 'active', startsAt: 0, endsAt: MS_PER_HOUR },
};

describe('feedback', () => {
  it('explains production, army capacity and the new time until full', () => {
    expect(buildResult({ type: 'farm', level: 3, region: farm, at: 0 })).toContain('+169/س (كان 130)');
    expect(buildResult({ type: 'houses', level: 2, at: 0 })).toContain('50 جندي');
    const after = { ...starting, wood: { amount: 800, cap: 1500, ratePerHour: 50, updatedAt: 0 } };
    expect(buildResult({ type: 'storehouse', level: 1, before: starting, after, at: 0 })).toContain('14 س');
    expect(trainingResult('spearman', 10)).toContain('10');
    expect(captureResult('الواحة', false)).toContain('احتليت الواحة');
    expect(captureResult('العاصمة', true)).toContain('تابعة ليك');
  });

  it('bills travelling units at the away rate and explains the persisted net resource rate', () => {
    const home = { units: { spearman: 10 }, status: 'stationed', regionId: capital.id };
    const homeUpkeep = kingdomUpkeep(regions, [home]);
    const upkeep = kingdomUpkeep(regions, [home, { ...home, status: 'marching' }]);
    expect(upkeep.food).toBe(homeUpkeep.food * 2.35);
    const buildings = [
      ...basic.buildings,
      { regionId: farm.id, type: 'farm', level: 1 },
      { regionId: 'lost', type: 'farm', level: 3 },
    ];
    const economy = deriveEconomy(regions, buildings, upkeep);
    const resources = {
      ...starting,
      food: { ...starting.food, ratePerHour: economy.rates.food - 100 + 5 - 2 },
      gold: { ...starting.gold, ratePerHour: economy.rates.gold },
    };
    const breakdown = resourceBreakdown({
      resources,
      regions,
      buildings,
      upkeep,
      sieged: [farm.id],
      tributeOut: { food: 2 },
      tributeIn: { food: 5 },
    });
    expect(breakdown.food).toEqual([
      { kind: 'capital', rate: 30 },
      { kind: 'building', building: 'farm', regionId: farm.id, rate: 100 },
      { kind: 'siege', rate: -100 },
      { kind: 'upkeep', rate: -upkeep.food },
      { kind: 'tributeOut', rate: -2 },
      { kind: 'tributeIn', rate: 5 },
    ]);
    expect(breakdown.food.reduce((sum, source) => sum + source.rate, 0)).toBeCloseTo(
      resources.food.ratePerHour,
    );
  });

  it('accounts for standing walls, terrain, damage and outpost fort upgrades', () => {
    const open = { terrain: 'plains', troops: 30 } as const;
    const bare = defenceEstimate(open);
    const wood = defenceEstimate({ ...open, pieces: [{ kind: 'wall_wood' }] });
    expect(wood).toBeGreaterThan(bare);
    expect(defenceEstimate({ ...open, pieces: [{ kind: 'wall_wood', hp: 0 }] })).toBe(bare);
    expect(defenceEstimate({ ...open, pieces: [{ kind: 'wall_stone' }] })).toBeGreaterThan(wood);
    expect(defenceEstimate({ ...open, fortLevel: 2 })).toBeGreaterThan(
      defenceEstimate({ ...open, fortLevel: 1 }),
    );
    expect(defenceEstimate({ ...open, terrain: 'mountain' })).toBeGreaterThan(bare);
  });
});

describe('guidance', () => {
  it('uses real graph neighbours, the earliest threat and a valid affordable upgrade', () => {
    const adjacent = { id: 'near', ownerKingdomId: null, banditTroops: 12 };
    const moves = todaysMoves(
      { ...basic, incoming: [{ arrivesAt: 200 }, { arrivesAt: 100 }] },
      {
        regions: [
          adjacent,
          { id: 'remote', ownerKingdomId: null, banditTroops: 1 },
          { id: 'ally', ownerKingdomId: 'other', banditTroops: 2 },
        ],
        edges: [
          { a: 'near', b: 'farm' },
          { a: 'capital', b: 'ally' },
        ],
      },
      0,
    );
    expect(moves.incoming?.arrivesAt).toBe(100);
    expect(moves.bandits).toEqual(adjacent);
    expect(banditEstimate(3)).toBe('1–4');
    expect(moves.upgrade).toMatchObject({ type: 'castle', level: 2 });
    expect(suggestedBuild(basic, 0, 'farm')).toMatchObject({ regionId: 'capital', type: 'farm' });
    expect(suggestedBuild(basic, MS_PER_HOUR)).toBeNull();
    expect(
      suggestedBuild(
        { ...basic, queue: [{ regionId: capital.id, type: 'castle', status: 'in_progress' }] },
        0,
      ),
    ).toBeNull();
  });

  it('guides the player to a barracks, counts queued spearmen and checks headroom', () => {
    const state = {
      ...basic,
      population: 40,
      populationCap: 60,
      militaryPopulation: 0,
      training: [],
      quests: { builtFarm: true, trainedSpearmen: 0, capturedLand: false, claimed: [] },
    };
    expect(firstTrainingStep(state, 0)).toEqual({ kind: 'build', building: 'barracks' });
    const withBarracks = {
      ...state,
      buildings: [...state.buildings, { regionId: capital.id, type: 'barracks', level: 1 }],
    };
    const queued = { unit: 'spearman', buildingType: 'barracks', status: 'queued' } as const;
    expect(firstTrainingStep({ ...withBarracks, training: [{ ...queued, count: 6 }] }, 0)).toMatchObject({
      kind: 'order',
      count: 4,
    });
    expect(firstTrainingStep({ ...withBarracks, training: [{ ...queued, count: 10 }] }, 0)).toEqual({
      kind: 'waiting',
    });
    expect(firstTrainingStep({ ...withBarracks, militaryPopulation: 15 }, 0)).toEqual({
      kind: 'blocked',
      error: 'not_enough_population',
    });
  });

  it('unlocks quest steps from historical evidence and keeps the reward separate', () => {
    const evidence = {
      builtFarm: false,
      trainedSpearmen: FIRST_TRAINING.count,
      capturedLand: false,
      claimed: [],
    };
    expect(dayOneQuests(evidence)[1]).toMatchObject({ complete: true, unlocked: false, claimed: false });
    expect(dayOneQuests({ ...evidence, builtFarm: true })[2]).toMatchObject({
      complete: false,
      unlocked: true,
      progress: 0,
    });
    const before = currentAmount(starting.wood, MS_PER_HOUR);
    const after = applyReward(starting, QUEST_REWARDS.farm, MS_PER_HOUR);
    expect(after.wood).toMatchObject({
      amount: before + (QUEST_REWARDS.farm.wood ?? 0),
      updatedAt: MS_PER_HOUR,
    });
    expect(starting.wood.updatedAt).toBe(0);
    expect(dayOneQuests({ ...evidence, claimed: ['farm'] })[0]).toMatchObject({
      complete: true,
      claimed: true,
    });
  });
});
