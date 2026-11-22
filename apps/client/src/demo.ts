/**
 * Dev-only demo data, so the screens can be looked at (and screenshotted) without a magic-link login.
 * Open the dev server with `?demo` in the URL. Production builds never include this: `DEMO` is false
 * whenever `import.meta.env.DEV` is, and the bundler drops the code.
 */
import {
  generateSites,
  checkStaffing,
  raidEffect,
  SITE_DEFS,
  SITE_RAID,
  toolsCost,
  type SiteStaffing,
  recruitHeadroom,
  advancePeople,
  effectiveSettings,
  graceEndsAt,
  popularityView,
  type FestivalKind,
  type PeopleState,
  type PopularityInputs,
  type RationLevel,
  type TaxLevel,
  FESTIVALS,
  MS_PER_HOUR,
  abroadSurcharge,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyUpkeep,
  describeOwner,
  BUILD_SLOTS,
  applyReward,
  planDemolish,
  buildResult,
  battleResult,
  currentAmount,
  dayOneQuests,
  deriveEconomy,
  defenceEstimate,
  FORTS,
  repairQuote,
  fortRepairQuote,
  fieldBattleDefence,
  estimateBattle,
  marchLegHours,
  recallRoute,
  SCOUTING,
  troopRange,
  type AttackPlanV2,
  findRoute,
  generateMap,
  fortResult,
  kingdomUpkeep,
  marchArrival,
  snapshotFromLog,
  rankScores,
  routeToFirstFight,
  simulateBattleV2,
  planBuild,
  checkPlacement,
  defaultSpot,
  isPlacedType,
  outsideWallsFlag,
  resolveSpots,
  generateDeposits,
  planFortEdit,
  planTraining,
  populationUsed,
  RECENT_RESULTS_LIMIT,
  RESOURCE_IDS,
  resourceBreakdown,
  settle,
  startingKingdom,
  trainingResult,
  TRAINING_QUEUE_LENGTH,
  type Completion,
  type FortEdit,
  type FortPiece,
  type GarrisonCommand,
  type RegionFieldOrders,
  type ResourceAmounts,
  type ResourceId,
  type ResourceCost,
  type QuestId,
  type UnitCounts,
  resolveGarrison,
  shortfall,
  isUnitId,
  UNITS,
  buildCost,
  isBuildingId,
  validateGarrison,
  validateRegionFieldOrders,
  warGoals,
  liveTick,
  partialLog,
} from '@mamalik/shared';
import { defaultDefence, sampleBattle } from './replay/sample.ts';
import {
  ApiRequestError,
  type KingdomView,
  type MapView,
  type Me,
  type RepairTarget,
  type SeasonSummary,
} from './api.ts';
import { PLAYTEST_CLIENT } from './playtest.ts';

export const DEMO: boolean =
  import.meta.env.DEV &&
  !PLAYTEST_CLIENT &&
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('demo');

const HOUR = 3_600_000;

// ---- the people: popularity, taxes, rations and festivals, with the same shared rules as the server ----
const moodParam = () =>
  typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('mood');
let peopleState: PeopleState | null = null;
let peopleInputs: PopularityInputs | null = null;
function ensurePeople(population: number, cap: number, military: number, now: number) {
  if (!peopleState || !peopleInputs) {
    const mood = moodParam();
    const happy = mood === 'happy';
    const sad = mood === 'unhappy';
    peopleState = {
      popularity: happy ? 86 : sad ? 16 : 50,
      population: happy ? 74 : sad ? 52 : population,
      updatedAt: now,
    };
    peopleInputs = {
      tax: happy ? 'gifts' : sad ? 'harsh' : 'normal',
      ration: happy ? 'double' : sad ? 'none' : 'normal',
      settingsAt: sad ? now - 2 * HOUR : null,
      festival: happy ? { kind: 'feast', until: now + 6 * HOUR } : null,
      lastDefeatAt: null,
      foodEmptyAt: null,
      populationCap: cap,
      military,
    };
  }
  peopleInputs = { ...peopleInputs, populationCap: cap, military };
  peopleState = advancePeople(peopleState, peopleInputs, now);
  return { state: peopleState, inputs: peopleInputs };
}
function peopleOf(population: number, cap: number, military: number, now: number): KingdomView['people'] {
  const { state, inputs } = ensurePeople(population, cap, military, now);
  const eff = effectiveSettings(inputs, now);
  return {
    ...popularityView(state, inputs, now),
    tax: inputs.tax,
    ration: inputs.ration,
    effectiveTax: eff.tax,
    effectiveRation: eff.ration,
    graceEndsAt: graceEndsAt(inputs),
    festival: inputs.festival && inputs.festival.until > now ? inputs.festival : null,
    recruitHeadroom: recruitHeadroom(state.population, military),
  };
}
const setDemoSettings = (patch: {
  tax?: TaxLevel;
  ration?: RationLevel;
  festival?: { kind: FestivalKind; until: number };
}) => {
  const now = Date.now();
  const k = w().kingdom;
  ensurePeople(k.population, k.populationCap, k.militaryPopulation, now);
  peopleInputs = {
    ...(peopleInputs as PopularityInputs),
    ...patch,
    ...(patch.tax || patch.ration ? { settingsAt: now } : {}),
  };
};
const SEASON_ID = 'demo-season';
const NAMES = ['مملكة النيل', 'سلطنة الصعيد', 'إمارة الدلتا', 'بلاد الواحات', 'ثغر الإسكندرية'];
/** `?hurt` shows raid damage: a burned farm, a scorched quarry, damaged walls, a burned site, and two reports. */
const hurtDemo = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('hurt');
const showSample = () =>
  typeof location === 'undefined' || hurtDemo() || new URLSearchParams(location.search).has('visuals');

function demoWorld() {
  const now = Date.now();
  const gen = generateMap(NAMES.length, 'demo');
  const owner = new Map<number, number>();
  const capitals = new Set<number>();
  gen.startSlots.slice(0, NAMES.length).forEach((slot, k) => {
    capitals.add(slot.capital);
    for (const i of [slot.capital, ...slot.extras]) owner.set(i, k);
  });
  const starter = gen.startSlots[0];
  const fieldIndex = showSample() ? starter?.extras[0] : undefined;
  const farmIndex = showSample() ? undefined : starter?.extras[1];
  const rivalFort = gen.startSlots[2]?.extras[0];
  const demoOrders = { stance: 'ambush', placements: { north: { archer: 5 } } } as const;
  const regionId = (i: number) => `r${i}`;
  const map: MapView = {
    seasonId: SEASON_ID,
    myKingdomId: 'k0',
    regions: gen.regions.map((r) => {
      const k = owner.get(r.index);
      return {
        id: regionId(r.index),
        name: r.name,
        terrain: r.index === farmIndex ? 'plains' : r.index === fieldIndex ? 'forest' : r.terrain,
        x: r.mapX,
        y: r.mapY,
        ownerKingdomId: k === undefined ? null : `k${k}`,
        ownerName: k === undefined ? null : (NAMES[k] ?? null),
        isCapital: capitals.has(r.index),
        hasIron: r.hasIron,
        fortLevel: r.index === fieldIndex || r.index === rivalFort ? 1 : 0,
        banditTroops:
          k === undefined ? Object.values(r.neutralGarrison).reduce((s, n) => s + (n ?? 0), 0) : 0,
      };
    }),
    edges: gen.edges.map((e) => ({ a: regionId(e.a), b: regionId(e.b), crossesRiver: e.crossesRiver })),
    scores: [],
    season: { startsAt: now - 30 * HOUR, endsAt: now + 20 * 24 * HOUR },
  };
  const wins = [2, 1, 0, 0, 3];
  map.scores = rankScores(
    NAMES.map((name, k) => ({
      kingdomId: `k${k}`,
      name,
      isVassal: false,
      vassals: k === 1 ? 1 : 0,
      battlesWon: wins[k] ?? 0,
      regions: map.regions
        .filter((r) => r.ownerKingdomId === `k${k}`)
        .map((r) => ({ terrain: r.terrain, hasIron: r.hasIron, isCapital: r.isCapital })),
    })),
  );

  const slot = gen.startSlots[0];
  const mine = slot ? [slot.capital, ...slot.extras] : [];
  if (!showSample()) {
    const owned = new Set(mine.map(regionId));
    const camp = map.regions.find(
      (r) =>
        !r.ownerKingdomId &&
        !r.isCapital &&
        !r.fortLevel &&
        map.edges.some(({ a, b }) => (a === r.id && owned.has(b)) || (b === r.id && owned.has(a))),
    );
    if (camp) camp.banditTroops = 3;
  }
  const rates: Record<ResourceId, number> = { food: 60, wood: 45, stone: 30, iron: 12, gold: 8, horses: 2 };
  const stock: Record<ResourceId, number> = {
    food: 640,
    wood: 410,
    stone: 380,
    iron: 70,
    gold: 180,
    horses: 24,
  };
  const resources = Object.fromEntries(
    RESOURCE_IDS.map((id) => [
      id,
      { amount: stock[id], ratePerHour: rates[id], cap: id === 'food' ? 720 : 1000, updatedAt: now },
    ]),
  ) as KingdomView['resources'];
  const capital = regionId(mine[0] ?? 0);
  const outpost = map.regions.find((r) => r.id === regionId(fieldIndex ?? -1));
  const siegeReplay = sampleBattle().log;
  const fieldDef = fieldBattleDefence('forest', 1, { spearman: 14, archer: 6 }, demoOrders);
  const fieldReplay = simulateBattleV2(
    { spearman: 30 },
    { side: 'N' },
    fieldDef.layout,
    fieldDef.garrison,
    { terrain: 'forest', field: fieldDef.field },
    'demo:region-field',
  ).log;
  const kingdom: KingdomView = {
    id: 'k0',
    name: NAMES[0] ?? '',
    season: {
      id: SEASON_ID,
      name: 'موسم التجربة',
      status: 'active',
      startsAt: now - 30 * HOUR,
      endsAt: now + 20 * 24 * HOUR,
    },
    capitalRegionId: capital,
    resources,
    resourceBreakdown: resourceBreakdown({
      resources,
      regions: [],
      buildings: [],
      upkeep: kingdomUpkeep([], []),
    }),
    quests: { builtFarm: false, builtBarracks: false, capturedLand: false, settledLand: false, claimed: [] },
    results: [],
    militaryPopulation: 0,
    armies: [
      {
        id: 'a0',
        status: 'stationed',
        regionId: capital,
        units: { spearman: 24, archer: 12, swordsman: 8 },
        targetRegionId: null,
        departsAt: null,
        arrivesAt: null,
        path: null,
      },
      {
        id: 'a1',
        status: 'stationed',
        regionId: regionId(mine[1] ?? 0),
        units: { spearman: 14, archer: 6 },
        targetRegionId: null,
        departsAt: null,
        arrivesAt: null,
        path: null,
      },
    ],
    garrison: {
      wall: {},
      gate: {},
      reserve: { spearman: 24, archer: 12, swordsman: 8 },
      rule: 'reserve_to_breach',
    },
    pacts: [],
    vassalage: null,
    furyUntil: null,
    standingDefence: true,
    protectedUntil: null,
    vassals: [],
    sieges: [],
    training: [],
    incoming: [],
    liveBattles: [],
    battles: [
      ...(hurtDemo()
        ? [
            {
              id: 'demo-plunder',
              regionName:
                map.regions.find((r) => r.ownerKingdomId === 'k1' && r.isCapital)?.name ?? 'قلعة الصعيد',
              role: 'attacker' as const,
              opponentName: NAMES[1] ?? '',
              result: 'attacker_won' as const,
              captured: false,
              foughtAt: now - 30 * 60_000,
              log: {
                ...siegeReplay,
                outcome: 'attacker_won' as const,
                attackerAfter: { spearman: 22, archer: 8 },
              },
              goal: 'plunder' as const,
              effect: { goal: 'plunder' as const, taken: { wood: 62, stone: 38, food: 41 }, total: 141 },
            },
            {
              id: 'demo-burn',
              regionName:
                map.regions.find((r) => r.ownerKingdomId === 'k2' && r.isCapital)?.name ?? 'قلعة الدلتا',
              role: 'attacker' as const,
              opponentName: NAMES[2] ?? '',
              result: 'attacker_won' as const,
              captured: false,
              foughtAt: now - 50 * 60_000,
              log: {
                ...siegeReplay,
                outcome: 'attacker_won' as const,
                attackerAfter: { spearman: 14, archer: 5 },
              },
              goal: 'burn' as const,
              effect: { goal: 'burn' as const, kind: 'building' as const, target: 'woodcutter', level: 2 },
            },
          ]
        : []),
      ...(outpost
        ? [
            {
              id: 'demo-region-battle',
              regionName: outpost.name,
              role: 'defender' as const,
              opponentName: NAMES[1] ?? '',
              result: fieldReplay.outcome,
              captured: fieldReplay.outcome === 'attacker_won',
              foughtAt: now - HOUR,
              log: fieldReplay,
            },
          ]
        : []),
      {
        id: 'demo-battle',
        regionName: 'قلعة الشمال',
        role: 'defender' as const,
        opponentName: 'سلطنة الصعيد',
        result: siegeReplay.outcome,
        captured: false,
        foughtAt: now - 2 * HOUR,
        log: siegeReplay,
      },
    ],
    population: 46,
    populationCap: 80,
    people: peopleOf(46, 80, 0, Date.now()),
    regions: mine.map((i) => {
      const r = gen.regions[i];
      return {
        id: regionId(i),
        name: r?.name ?? '',
        terrain: i === farmIndex ? 'plains' : i === fieldIndex ? 'forest' : (r?.terrain ?? 'plains'),
        hasIron: r?.hasIron ?? false,
        fieldOrders: i === fieldIndex ? demoOrders : null,
      };
    }),
    buildings: [
      { regionId: capital, type: 'castle', level: 1 },
      { regionId: capital, type: 'houses', level: 2 },
      { regionId: capital, type: 'farm', level: 1, ...(hurtDemo() ? { damage: 2, outsideWalls: true } : {}) },
      ...(hurtDemo() ? [{ regionId: capital, type: 'quarry', level: 1, damage: 1, outsideWalls: true }] : []),
      { regionId: regionId(mine[1] ?? 0), type: 'woodcutter', level: 1 },
      ...(outpost ? [{ regionId: outpost.id, type: 'fort', level: 1 }] : []),
    ],
    roads: [],
    fort: {
      pieces: defaultDefence().pieces.map((p, i) => ({
        kind: p.kind,
        col: p.col,
        row: p.row,
        hp: hurtDemo() && i % 4 === 0 ? Math.round(FORTS[p.kind].hp * 0.4) : FORTS[p.kind].hp,
      })),
      order: null,
    },
    queue: [
      {
        id: 'q1',
        regionId: capital,
        type: 'storehouse',
        targetLevel: 1,
        status: 'in_progress',
        position: 1,
        startedAt: now - 0.4 * HOUR,
        completesAt: now + 0.6 * HOUR,
      },
      {
        id: 'q2',
        regionId: capital,
        type: 'farm',
        targetLevel: 2,
        status: 'queued',
        position: 2,
        startedAt: null,
        completesAt: null,
      },
    ],
  };
  // A little life for the map: one column on the road, one siege, one fresh fight.
  const foe = gen.startSlots[1];
  const roadTo = foe
    ? findRoute(map.regions, map.edges, capital, regionId(foe.extras[0] ?? foe.capital))
    : null;
  if (roadTo && roadTo.path.length > 1) {
    kingdom.armies.push({
      id: 'a2',
      status: 'marching',
      regionId: null,
      units: { spearman: 20 },
      targetRegionId: roadTo.path[roadTo.path.length - 1] ?? null,
      departsAt: now - 1 * HOUR,
      arrivesAt: now + 3 * HOUR,
      path: roadTo.path,
    });
  }
  const besiegedCapital = gen.startSlots[2] ? regionId(gen.startSlots[2].capital) : null;
  if (besiegedCapital) {
    kingdom.sieges.push({
      id: 's1',
      regionId: besiegedCapital,
      regionName: gen.regions[gen.startSlots[2]?.capital ?? 0]?.name ?? '',
      role: 'besieger',
      otherName: NAMES[2] ?? '',
      startedAt: now - 5 * HOUR,
      foodOutAt: now + 20 * HOUR,
      famineStartedAt: null,
      famineEndsAt: now + 68 * HOUR,
    });
  }
  if (!showSample()) {
    const starting = startingKingdom(now, kingdom.season.startsAt);
    kingdom.resources = starting.resources;
    kingdom.population = starting.population;
    kingdom.populationCap = starting.populationCap;
    kingdom.buildings = starting.capitalBuildings.map((b) => ({ ...b, regionId: capital }));
    kingdom.queue = [];
    kingdom.armies = [];
    kingdom.battles = [];
    kingdom.sieges = [];
    kingdom.fort = { pieces: [], order: null };
    kingdom.garrison = { wall: {}, gate: {}, reserve: {}, rule: 'reserve_to_breach' };
  }
  const query =
    typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  if (query.has('away') || query.has('live')) seedAway(kingdom, now, siegeReplay);
  if (query.has('live')) seedLive(kingdom, now);
  const season: SeasonSummary = {
    id: SEASON_ID,
    name: kingdom.season.name,
    status: 'active',
    startsAt: kingdom.season.startsAt,
    endsAt: kingdom.season.endsAt,
    maxPlayers: 15,
    joinOpen: false,
    myKingdomName: kingdom.name,
    playerCount: NAMES.length,
    myKingdomId: 'k0',
  };
  const me: Me = {
    player: { id: 'p0', displayName: 'سيف الدين' },
    email: 'demo@example.test',
    kingdoms: [{ id: 'k0', seasonId: SEASON_ID, name: kingdom.name }],
  };
  return { map, kingdom, season, me };
}

/**
 * `?demo&away`: pretend the player was gone for 10 hours, so the return card, the collect crates and the
 * incoming-attack alarm have something to show. Dev only (this whole file is).
 */
function seedAway(kingdom: KingdomView, now: number, replay: ReturnType<typeof sampleBattle>['log']) {
  const region = kingdom.capitalRegionId ?? '';
  const outpost = kingdom.regions.find((r) => r.id !== region)?.id ?? region;
  kingdom.results = [
    {
      id: 'away:battle',
      at: now - 1 * HOUR,
      kind: 'battle',
      regionId: region,
      battleId: 'demo-away-battle',
      won: true,
      tookRegion: false,
      line: 'دفاعك صمد في قلعة الشمال',
    },
    { id: 'away:train', at: now - 2 * HOUR, kind: 'train', line: 'التدريب خلص · 10 حاملي رمح جاهزين' },
    {
      id: 'away:farm',
      at: now - 3 * HOUR,
      kind: 'build',
      regionId: region,
      building: 'farm',
      line: 'مزرعة · مستوى 2 · أكل +45/س',
    },
    {
      id: 'away:wood',
      at: now - 5 * HOUR,
      kind: 'build',
      regionId: outpost,
      building: 'woodcutter',
      line: 'حطّاب · مستوى 1 · خشب +30/س',
    },
  ];
  kingdom.battles = [
    {
      id: 'demo-away-battle',
      regionName: 'قلعة الشمال',
      role: 'defender',
      opponentName: 'سلطنة الصعيد',
      result: replay.outcome,
      captured: false,
      foughtAt: now - 1 * HOUR,
      log: replay,
    },
    ...kingdom.battles,
  ];
  kingdom.incoming = [
    { armyId: 'e1', fromKingdomName: 'سلطنة الصعيد', targetRegionId: region, arrivesAt: now + 2 * HOUR },
  ];
  if (!kingdom.buildings.some((b) => b.type === 'woodcutter'))
    kingdom.buildings.push({ regionId: outpost, type: 'woodcutter', level: 1 });
  const seen = {
    at: now - 10 * HOUR,
    amounts: Object.fromEntries(RESOURCE_IDS.map((id) => [id, 40])),
  };
  try {
    localStorage.setItem('mamalik.seen.k0', JSON.stringify(seen));
    localStorage.removeItem('mamalik.collected.k0');
  } catch {
    // The demo still works without the stamp; only the return card is missing.
  }
}

/** `?demo&live`: a siege on the capital that started 15 minutes ago and ends in 25 (`&live=over`: it has ended). */
const LIVE_ID = 'demo-live';
const liveTimes = (now: number) => ({ startedAt: now - 15 * 60_000, endsAt: now + 25 * 60_000 });
function seedLive(kingdom: KingdomView, now: number) {
  const { startedAt, endsAt } = liveTimes(now);
  kingdom.liveBattles = [
    {
      id: LIVE_ID,
      regionId: kingdom.capitalRegionId ?? '',
      regionName: kingdom.regions.find((r) => r.id === kingdom.capitalRegionId)?.name ?? 'العاصمة',
      role: 'defender',
      attackerName: 'سلطنة الصعيد',
      defenderName: kingdom.name,
      capital: true,
      startedAt,
      endsAt,
    },
  ];
}

let world: ReturnType<typeof demoWorld> | null = null;
const w = () => (world ??= demoWorld());
export const DEMO_BUILD_MS = 14_000;
const DEMO_TRAIN_MS = 8_000;
export const DEMO_MARCH_MS = 12_000;
let nextBuild = 3;

function promoteDemoBuild(kingdom: KingdomView, now: number) {
  let free = BUILD_SLOTS - kingdom.queue.filter((entry) => entry.status === 'in_progress').length;
  kingdom.queue = kingdom.queue.map((entry) => {
    if (entry.status !== 'queued' || free <= 0) return entry;
    free--;
    return { ...entry, status: 'in_progress', startedAt: now, completesAt: now + DEMO_BUILD_MS };
  });
}

function finishDemoBuilds(kingdom: KingdomView, now: number) {
  const completed = kingdom.queue.filter((entry) => entry.completesAt !== null && entry.completesAt <= now);
  if (!completed.length) return;
  for (const { id, type, regionId, targetLevel, completesAt } of completed) {
    const at = completesAt ?? now;
    const before = kingdom.resources;
    const entry = kingdom.queue.find((q) => q.id === id);
    const old = kingdom.buildings.find((b) => b.type === type && b.regionId === regionId);
    const col = old?.col ?? entry?.col ?? null;
    const row = old?.row ?? entry?.row ?? null;
    kingdom.buildings = [
      ...kingdom.buildings.filter((building) => building.type !== type || building.regionId !== regionId),
      {
        type,
        regionId,
        level: targetLevel,
        col,
        row,
        outsideWalls:
          regionId === kingdom.capitalRegionId &&
          outsideWallsFlag(type, col != null && row != null ? { col, row } : null),
      },
    ];
    refreshDemoEconomy(kingdom, at);
    const region = kingdom.regions.find((r) => r.id === regionId);
    addResult(kingdom, {
      id: `build:${id}`,
      at,
      kind: 'build',
      regionId,
      building: type,
      line: buildResult({
        type,
        level: targetLevel,
        before,
        after: kingdom.resources,
        at,
        ...(region ? { region } : {}),
      }),
    });
    if (type === 'farm') kingdom.quests = { ...kingdom.quests, builtFarm: true };
    if (type === 'barracks') kingdom.quests = { ...kingdom.quests, builtBarracks: true };
    if (type === 'fort') {
      const entry = w().map.regions.find((r) => r.id === regionId);
      if (entry) entry.fortLevel = targetLevel;
    }
  }
  kingdom.queue = kingdom.queue.filter((entry) => !completed.includes(entry));
  promoteDemoBuild(kingdom, now);
}

function addResult(kingdom: KingdomView, result: Completion) {
  kingdom.results = [result, ...kingdom.results].slice(0, RECENT_RESULTS_LIMIT);
}

function setStock(kingdom: KingdomView, cost: ResourceCost, now: number, sign: number) {
  kingdom.resources = Object.fromEntries(
    RESOURCE_IDS.map((r) => {
      const state = settle(kingdom.resources[r], now);
      return [r, { ...state, amount: state.amount + sign * (cost[r] ?? 0) }];
    }),
  ) as KingdomView['resources'];
}

function refreshDemoEconomy(k: KingdomView, at: number) {
  const upkeep = kingdomUpkeep(k.regions, k.armies);
  const economy = deriveEconomy(
    k.regions,
    k.buildings,
    upkeep,
    k.capitalRegionId ? { capitalRegionId: k.capitalRegionId, seed: k.id } : undefined,
    { staffing: crewList().filter((c) => k.regions.some((r) => r.id === c.regionId)), at },
  );
  k.resources = Object.fromEntries(
    RESOURCE_IDS.map((id) => [
      id,
      {
        ...settle(k.resources[id], at),
        ratePerHour: economy.rates[id],
        cap: economy.caps[id],
      },
    ]),
  ) as KingdomView['resources'];
  k.populationCap = economy.populationCap;
}

function station(kingdom: KingdomView, regionId: string, units: UnitCounts) {
  if (!Object.values(units).some((n) => n)) return;
  const here = kingdom.armies.find((a) => a.regionId === regionId && a.status === 'stationed');
  if (here) {
    for (const [u, n] of Object.entries(units)) here.units[u] = (here.units[u] ?? 0) + n;
  } else {
    kingdom.armies.push({
      id: `a${nextBuild++}`,
      status: 'stationed',
      regionId,
      units: { ...units },
      targetRegionId: null,
      departsAt: null,
      arrivesAt: null,
      path: null,
    });
  }
}

function promoteDemoTraining(kingdom: KingdomView, now: number) {
  const running = new Set(
    kingdom.training.filter((t) => t.status === 'in_progress').map((t) => t.buildingType),
  );
  kingdom.training = kingdom.training.map((t) => {
    if (t.status !== 'queued' || running.has(t.buildingType)) return t;
    running.add(t.buildingType);
    return { ...t, status: 'in_progress', startedAt: now, completesAt: now + DEMO_TRAIN_MS, position: null };
  });
}

function finishDemoTraining(kingdom: KingdomView, now: number) {
  const done = kingdom.training.filter((t) => t.completesAt !== null && t.completesAt <= now);
  if (!done.length || !kingdom.capitalRegionId) return;
  for (const t of done) {
    station(kingdom, kingdom.capitalRegionId, { [t.unit]: t.count });
    refreshDemoEconomy(kingdom, t.completesAt ?? now);
    addResult(kingdom, {
      id: `train:${t.id}`,
      at: t.completesAt ?? now,
      kind: 'train',
      line: trainingResult(t.unit, t.count),
    });
  }
  kingdom.training = kingdom.training.filter((t) => !done.includes(t));
  promoteDemoTraining(kingdom, now);
}

function finishDemoMarches(kingdom: KingdomView, map: MapView, now: number) {
  const done = kingdom.armies.filter(
    (a) => a.status === 'marching' && a.arrivesAt !== null && a.arrivesAt <= now,
  );
  if (!done.length) return;
  kingdom.armies = kingdom.armies.filter((a) => !done.includes(a));
  for (const a of done) {
    const target = map.regions.find((r) => r.id === a.targetRegionId);
    if (!target) continue;
    if (target.ownerKingdomId === kingdom.id) {
      station(kingdom, target.id, a.units);
      continue;
    }
    const defenders = { spearman: target.banditTroops };
    const def = fieldBattleDefence(target.terrain, target.fortLevel ?? 0, defenders);
    const { log } = simulateBattleV2(
      a.units,
      { side: 'N' },
      def.layout,
      def.garrison,
      { terrain: target.terrain, field: def.field },
      a.id,
    );
    const captured = log.outcome === 'attacker_won' && !target.ownerKingdomId;
    const at = a.arrivesAt ?? now;
    kingdom.battles = [
      {
        id: a.id,
        role: 'attacker',
        regionName: target.name,
        opponentName: target.ownerName,
        result: log.outcome,
        captured,
        foughtAt: at,
        log,
      },
      ...kingdom.battles,
    ];
    if (captured) {
      map.regions = map.regions.map((r) =>
        r === target
          ? {
              ...r,
              ownerKingdomId: kingdom.id,
              ownerName: kingdom.name,
              banditTroops: 0,
            }
          : r,
      );
      kingdom.regions = [
        ...kingdom.regions,
        {
          id: target.id,
          name: target.name,
          terrain: target.terrain,
          hasIron: target.hasIron,
          fieldOrders: null,
        },
      ];
      kingdom.quests = { ...kingdom.quests, capturedLand: true };
    }
    addResult(kingdom, {
      id: `battle:${a.id}`,
      at,
      kind: 'battle',
      regionId: target.id,
      battleId: a.id,
      won: log.outcome === 'attacker_won',
      tookRegion: captured,
      line: battleResult(target.name, true, log.outcome === 'attacker_won', captured, false),
    });
    const destination = captured ? target.id : a.path?.[0];
    if (destination) station(kingdom, destination, log.attackerAfter);
  }
  refreshDemoEconomy(kingdom, now);
}

const reply = () => {
  const { kingdom, map } = w();
  const serverNow = Date.now();
  finishDemoBuilds(kingdom, serverNow);
  finishDemoTraining(kingdom, serverNow);
  finishDemoMarches(kingdom, map, serverNow);
  seedCrews();
  if (!showSample()) {
    kingdom.militaryPopulation =
      crewWorkers() +
      kingdom.armies.reduce((n, a) => n + populationUsed(a.units), 0) +
      kingdom.training.reduce((n, t) => n + populationUsed({ [t.unit]: t.count }), 0);
    const orders = kingdom.garrison;
    const atCapital = kingdom.armies.find((a) => a.regionId === kingdom.capitalRegionId)?.units ?? {};
    const { wall, gate, reserve, rule, posts, reserveAt } = resolveGarrison(atCapital, {
      wall: orders.wall,
      gate: orders.gate,
      rule: orders.rule,
      ...(orders.posts ? { posts: orders.posts } : {}),
      ...(orders.reserveAt ? { reserveAt: orders.reserveAt } : {}),
    });
    kingdom.garrison = {
      wall,
      gate,
      reserve,
      rule,
      ...(posts ? { posts: [...posts] } : {}),
      ...(reserveAt ? { reserveAt } : {}),
    };
  }
  const now2 = serverNow;
  kingdom.people = peopleOf(kingdom.population, kingdom.populationCap, kingdom.militaryPopulation, now2);
  kingdom.population = Math.floor(peopleState?.population ?? kingdom.population);
  kingdom.resourceBreakdown = resourceBreakdown({
    ...kingdom,
    upkeep: kingdomUpkeep(kingdom.regions, kingdom.armies),
    worldSites: { staffing: crewList(), at: serverNow },
  });
  return Promise.resolve({ kingdom: structuredClone(kingdom), serverNow });
};

// ---- world resource sites: staffing lives in memory, rates come from the shared rules ----
const demoCrews = new Map<string, SiteStaffing>();
let crewsSeeded = false;
const crewKey = (regionId: string, siteKey: string) => `${regionId}:${siteKey}`;
const crewList = () => [...demoCrews.values()];
const crewWorkers = () => crewList().reduce((n, c) => n + c.workers, 0);
const siteRate = (kind: Parameters<typeof raidEffect>[0], crew: SiteStaffing, at: number) =>
  Math.round(((raidEffect(kind, { ...crew }, Infinity, at)?.stolen ?? 0) / SITE_RAID.stealHours) * 100) / 100;

/** A few staffed sites to look at: two of mine (one with tools), two of a rival, one rival site raided. */
function seedCrews() {
  if (crewsSeeded) return;
  crewsSeeded = true;
  const { kingdom, map } = w();
  const now = Date.now();
  const put = (owner: string, count: number, tools: boolean) => {
    let left = count;
    for (const r of map.regions.filter((x) => x.ownerKingdomId === owner && !x.isCapital)) {
      for (const site of generateSites(r.id, r.terrain, r.hasIron, false)) {
        if (left <= 0) return;
        demoCrews.set(crewKey(r.id, site.key), {
          regionId: r.id,
          siteKey: site.key,
          workers: Math.min(SITE_DEFS[site.kind].maxWorkers, 4 + left * 2),
          tools: tools && left === count,
          idleUntil: null,
        });
        left--;
      }
    }
  };
  if (!showSample() || hurtDemo()) put(kingdom.id, 2, true);
  if (hurtDemo()) {
    const mineCrew = crewList().find(
      (c) => map.regions.find((r) => r.id === c.regionId)?.ownerKingdomId === kingdom.id,
    );
    if (mineCrew) demoCrews.set(crewKey(mineCrew.regionId, mineCrew.siteKey), { ...mineCrew, damage: 2 });
  }
  put('k1', 2, false);
  const rival = map.regions.find((r) => r.ownerKingdomId === 'k2' && !r.isCapital);
  const first = rival ? generateSites(rival.id, rival.terrain, rival.hasIron, false)[0] : undefined;
  if (rival && first)
    demoCrews.set(crewKey(rival.id, first.key), {
      regionId: rival.id,
      siteKey: first.key,
      workers: 6,
      tools: false,
      idleUntil: now + 5 * HOUR,
    });
}

/** Same shape as `api`, with shortened local construction and in-memory defence edits. */
export const demoApi = {
  liveBattle: (id: string) => {
    const now = Date.now();
    const log = sampleBattle().log;
    const over = new URLSearchParams(location.search).get('live') === 'over';
    const { startedAt, endsAt } = liveTimes(now);
    const tick = over ? log.endTick : liveTick(log.endTick, startedAt, endsAt, now);
    const b = w().kingdom.liveBattles.find((x) => x.id === id) ?? w().kingdom.liveBattles[0];
    if (!b) return Promise.reject(new Error('not_found'));
    return Promise.resolve({
      battle: { ...b, done: over },
      tick,
      log: over ? log : partialLog(log, tick),
      ...(over ? { result: log.outcome } : {}),
      serverNow: now,
    });
  },
  politics: () =>
    Promise.resolve({
      serverNow: Date.now(),
      kingdoms: w().map.scores.map((k) => ({
        id: k.kingdomId,
        name: k.name,
        oathbreakerUntil: null,
        satisfaction: 100,
      })),
      treaties: [],
      offers: [],
      caravans: [],
    }),
  me: () => Promise.resolve(w().me),
  saveProfile: () => Promise.resolve({ player: w().me.player }),
  pushKey: () => Promise.resolve({ publicKey: null }),
  pushSubscribe: () => Promise.resolve({}),
  pushUnsubscribe: () => Promise.resolve({}),
  seasons: () => Promise.resolve({ seasons: [w().season], serverNow: Date.now(), seasonAdmin: false }),
  join: () => Promise.resolve({ kingdomId: 'k0', pending: false }),
  startSeason: () => Promise.resolve({ result: 'unchanged' }),
  map: () => {
    const { kingdom, map } = w();
    seedCrews();
    const now = Date.now();
    return Promise.resolve({
      map: {
        ...structuredClone(map),
        regions: map.regions.map((r) => ({
          ...r,
          sites: generateSites(r.id, r.terrain, r.hasIron, r.isCapital).map((site) => {
            const crew = demoCrews.get(crewKey(r.id, site.key));
            const idleUntil = crew?.idleUntil && crew.idleUntil > now ? crew.idleUntil : null;
            return {
              key: site.key,
              kind: site.kind,
              dx: site.dx,
              dy: site.dy,
              workers: crew?.workers ?? 0,
              tools: crew?.tools ?? false,
              idleUntil,
              ratePerHour: crew ? siteRate(site.kind, crew, now) : 0,
              damage: crew?.damage ?? 0,
              repairUntil: null,
            };
          }),
          defence: defenceEstimate({
            terrain: r.terrain,
            troops: r.banditTroops,
            fortLevel: r.fortLevel ?? 0,
            ...(r.isCapital && r.ownerKingdomId === kingdom.id ? { pieces: kingdom.fort.pieces } : {}),
          }),
        })),
      },
      serverNow: Date.now(),
    });
  },
  journals: () =>
    Promise.resolve({
      journals: [
        {
          id: 'j1',
          day: '2026-11-21',
          dayNumber: 2,
          publishedAt: Date.now(),
          groupText:
            '📰 جرنال الممالك — اليوم 2\n\n⚔️ مملكة الشمال ضربت قطاع الطرق في الوادي واخدت الإقليم.\n\n👑 الترتيب (بعدد الأقاليم):\n1- الشمال (4)\n2- النهر (3)\n\n🏅 بطل اليوم: مملكة الشمال (1 انتصار)',
          myText: '📜 ملخص مملكة الشمال — اليوم 2\n\n🗺️ الأقاليم: 4',
        },
      ],
      serverNow: Date.now(),
    }),
  shareBattle: () => Promise.resolve({ token: 'demo'.padEnd(32, 'x') }),
  unshareBattle: () => Promise.resolve({}),
  shared: () => {
    const log = sampleBattle().log;
    return Promise.resolve({
      battle: {
        regionName: 'قلعة الشمال',
        attackerName: 'سلطنة الصعيد',
        defenderName: 'مملكة النيل',
        result: log.outcome,
        captured: false,
        foughtAt: Date.now() - 2 * HOUR,
        log,
      },
    });
  },
  kingdom: reply,
  claimQuest: (_id: string, quest: QuestId) => {
    const { kingdom } = w();
    const step = dayOneQuests(kingdom.quests).find((s) => s.id === quest);
    if (!step?.complete || !step.unlocked)
      return Promise.reject(new ApiRequestError(409, 'quest_incomplete'));
    if (!step.claimed) {
      if (step.reward) kingdom.resources = applyReward(kingdom.resources, step.reward, Date.now());
      kingdom.quests = { ...kingdom.quests, claimed: [...kingdom.quests.claimed, quest] };
    }
    return reply();
  },
  build: (_id: string, regionId: string, type: string, spotIn?: { col: number; row: number }) => {
    const kingdom = w().kingdom;
    const now = Date.now();
    finishDemoBuilds(kingdom, now);
    const region = kingdom.regions.find((region) => region.id === regionId);
    if (!region) return Promise.reject(new ApiRequestError(404, 'not_found'));
    const plan = planBuild({
      type,
      region: { ...region, isCapital: regionId === kingdom.capitalRegionId },
      buildings: kingdom.buildings,
      queue: kingdom.queue,
    });
    if (!plan.ok) return Promise.reject(new ApiRequestError(409, plan.error));
    const resources = Object.fromEntries(
      RESOURCE_IDS.map((id) => [id, currentAmount(kingdom.resources[id], now)]),
    ) as ResourceAmounts;
    let spot: { col: number; row: number } | null = null;
    if (regionId === kingdom.capitalRegionId && isPlacedType(type)) {
      const here = kingdom.buildings.filter((b) => b.regionId === regionId);
      const spots = resolveSpots(kingdom.id, here, kingdom.queue);
      const ctx = {
        deposits: generateDeposits(kingdom.id),
        others: [...spots].filter(([t]) => t !== type).map(([t, s]) => ({ type: t, ...s })),
        builtTypes: new Set(here.map((b) => b.type)),
      };
      if (here.some((b) => b.type === type)) spot = spots.get(type) ?? null;
      else {
        spot = spotIn ?? defaultSpot(type, ctx);
        const check = spot ? checkPlacement(type, spot, ctx) : null;
        if (!spot || !check?.ok)
          return Promise.reject(
            new ApiRequestError(409, check && !check.ok ? check.error : 'no_deposit_near'),
          );
      }
    }
    if (shortfall(resources, plan.cost).length)
      return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
    setStock(kingdom, plan.cost, now, -1);
    const index = nextBuild++;
    kingdom.queue = [
      ...kingdom.queue,
      {
        id: `q${index}`,
        regionId,
        type,
        targetLevel: plan.targetLevel,
        status: plan.startsNow ? 'in_progress' : 'queued',
        position: index,
        startedAt: plan.startsNow ? now : null,
        completesAt: plan.startsNow ? now + DEMO_BUILD_MS : null,
        col: spot?.col ?? null,
        row: spot?.row ?? null,
      },
    ];
    return reply();
  },
  moveBuilding: (_id: string, type: string, spot: { col: number; row: number }) => {
    const k = w().kingdom;
    const b = k.buildings.find((x) => x.type === type && x.regionId === k.capitalRegionId);
    if (!b) return Promise.reject(new ApiRequestError(409, 'not_built'));
    b.col = spot.col;
    b.row = spot.row;
    return reply();
  },
  demolishBuilding: (_id: string, type: string) => {
    const k = w().kingdom;
    const buildings = k.buildings.filter((b) => b.regionId === k.capitalRegionId);
    const busyTypes = new Set([
      ...k.queue.map((q) => q.type),
      ...k.training.map((t) => t.buildingType),
      ...buildings.filter((b) => b.repairUntil).map((b) => b.type),
    ]);
    const plan = planDemolish({ type, buildings, busyTypes });
    if (!plan.ok) return Promise.reject(new ApiRequestError(409, plan.error));
    const now = Date.now();
    k.buildings = k.buildings.filter((b) => b.regionId !== k.capitalRegionId || b.type !== type);
    refreshDemoEconomy(k, now);
    k.resources = applyReward(k.resources, plan.refund, now);
    return reply();
  },
  setRoads: (
    _id: string,
    edit: { add: { col: number; row: number }[]; remove: { col: number; row: number }[] },
  ) => {
    const k = w().kingdom;
    const gone = new Set(edit.remove.map((c) => `${c.col},${c.row}`));
    const have = new Set(k.roads.map((c) => `${c.col},${c.row}`));
    k.roads = [
      ...k.roads.filter((c) => !gone.has(`${c.col},${c.row}`)),
      ...edit.add.filter((c) => !have.has(`${c.col},${c.row}`)),
    ];
    return reply();
  },
  /** Demo: the edit is validated with the real shared rules and applied at once (no cost, no timer). */
  fortify: (_id: string, edit: FortEdit) => {
    const k = w().kingdom;
    const plan = planFortEdit({
      current: k.fort.pieces,
      edit,
      castleLevel: k.buildings.find((b) => b.type === 'castle')?.level ?? 1,
    });
    if (!plan.ok) return Promise.reject(new ApiRequestError(409, plan.error));
    k.fort = {
      pieces: plan.layout.map((p: FortPiece) => ({ ...p, hp: FORTS[p.kind].hp })),
      order: null,
    };
    if (edit.place.length) {
      addResult(k, {
        id: `fort:${nextBuild++}`,
        at: Date.now(),
        kind: 'fort',
        line: fortResult(edit.place.length),
      });
    }
    return reply();
  },
  /** Demo: validated with the real shared rules, saved in memory. */
  setGarrison: (_id: string, orders: GarrisonCommand) => {
    const k = w().kingdom;
    const stationed = k.armies.find((a) => a.status === 'stationed')?.units ?? {};
    const check = validateGarrison({ ...orders, stationed, pieces: k.fort.pieces });
    if (!check.ok) return Promise.reject(new ApiRequestError(409, check.error));
    const { wall, gate, reserve, rule, posts, reserveAt } = resolveGarrison(stationed, check.orders);
    k.garrison = {
      wall,
      gate,
      reserve,
      rule,
      ...(posts ? { posts: [...posts] } : {}),
      ...(reserveAt ? { reserveAt } : {}),
    };
    return reply();
  },
  cancelFort: reply,
  setPopularity: (_id: string, patch: { tax?: TaxLevel; ration?: RationLevel }) => {
    setDemoSettings(patch);
    return reply();
  },
  holdFestival: (_id: string, kind: FestivalKind) => {
    const k = w().kingdom;
    const def = FESTIVALS[kind];
    const now = Date.now();
    if (k.people.festival) return Promise.reject(new ApiRequestError(409, 'festival_active'));
    const have = Object.fromEntries(
      RESOURCE_IDS.map((id) => [id, currentAmount(k.resources[id], now)]),
    ) as ResourceAmounts;
    if (shortfall(have, def.cost).length)
      return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
    setStock(k, def.cost, now, -1);
    setDemoSettings({ festival: { kind, until: now + def.hours * MS_PER_HOUR } });
    return reply();
  },
  cancelBuild: (_id: string, queueId: string) => {
    const kingdom = w().kingdom;
    const now = Date.now();
    finishDemoBuilds(kingdom, now);
    const order = kingdom.queue.find(({ id }) => id === queueId);
    if (!order) return Promise.reject(new ApiRequestError(404, 'not_found'));
    if (isBuildingId(order.type)) setStock(kingdom, buildCost(order.type, order.targetLevel), now, 1);
    kingdom.queue = kingdom.queue.filter(({ id }) => id !== queueId);
    promoteDemoBuild(kingdom, now);
    return reply();
  },
  train: (_id: string, unit: string, count: number) => {
    const { kingdom } = w();
    const now = Date.now();
    finishDemoTraining(kingdom, now);
    const trainingBuilding = isUnitId(unit) ? UNITS[unit].trainedAt : undefined;
    const level =
      kingdom.buildings.find((b) => b.type === trainingBuilding && b.regionId === kingdom.capitalRegionId)
        ?.level ?? 0;
    const plan = planTraining({
      unit,
      count,
      buildingLevel: level,
      populationHeadroom: recruitHeadroom(kingdom.population, kingdom.militaryPopulation),
    });
    if (!plan.ok) return Promise.reject(new ApiRequestError(409, plan.error));
    if (
      kingdom.training.filter((t) => t.buildingType === plan.building && t.status === 'queued').length >=
      TRAINING_QUEUE_LENGTH
    )
      return Promise.reject(new ApiRequestError(409, 'training_queue_full'));
    const have = Object.fromEntries(
      RESOURCE_IDS.map((r) => [r, currentAmount(kingdom.resources[r], now)]),
    ) as ResourceAmounts;
    if (shortfall(have, plan.cost).length)
      return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
    setStock(kingdom, plan.cost, now, -1);
    const index = nextBuild++;
    kingdom.training.push({
      id: `t${index}`,
      unit,
      count,
      buildingType: plan.building,
      status: 'queued',
      position: index,
      startedAt: null,
      completesAt: null,
    });
    promoteDemoTraining(kingdom, now);
    return reply();
  },
  cancelTraining: (_id: string, id: string) => {
    const { kingdom } = w();
    const now = Date.now();
    finishDemoTraining(kingdom, now);
    const order = kingdom.training.find((t) => t.id === id);
    if (!order) return Promise.reject(new ApiRequestError(404, 'not_found'));
    const plan = planTraining({
      unit: order.unit,
      count: order.count,
      buildingLevel: 1,
      populationHeadroom: Infinity,
    });
    if (plan.ok) setStock(kingdom, plan.cost, now, 1);
    kingdom.training = kingdom.training.filter((t) => t.id !== id);
    promoteDemoTraining(kingdom, now);
    return reply();
  },
  /** Demo: splits the units off a stationed army and sends them along the shortest road. */
  /** Demo: only the first rival capital has been seen before; the others are "unknown layout". */
  scout: (_id: string, regionId: string) => {
    const first = w().map.regions.find((r) => r.isCapital && r.ownerKingdomId === 'k1');
    return Promise.resolve({
      scout:
        first?.id === regionId ? snapshotFromLog(sampleBattle().log, regionId, Date.now() - 6 * HOUR) : null,
    });
  },
  marchPreview: async (
    _id: string,
    from: string,
    to: string,
    units: Record<string, number>,
    plan?: AttackPlanV2,
    _drops?: unknown,
    raidSite?: string,
    goalChoice?: { goal: string; burnTarget?: string },
  ) => {
    const { kingdom, map } = w();
    seedCrews();
    const route = routeToFirstFight(map.regions, map.edges, from, to, kingdom.id);
    const target = map.regions.find((r) => r.id === route?.path.at(-1));
    const { scout } = await demoApi.scout(kingdom.id, target?.id ?? '');
    const burnTargets = target?.isCapital
      ? ['farm', 'woodcutter']
      : (target?.sites ?? [])
          .filter((site) => site.workers > 0 && (site.damage ?? 0) < 2)
          .map((site) => site.key);
    const offered =
      target?.ownerKingdomId && target.ownerKingdomId !== kingdom.id && !route?.blockedAt
        ? warGoals({
            isCapital: target.isCapital,
            ownVassal: false,
            pactPartner: false,
            plunderStock: 141,
            burnTargets,
          }).goals
        : [];
    return {
      warGoals: offered,
      warBreaksPact: false,
      targetRegionId: target?.id ?? to,
      target: {
        regionId: target?.id ?? to,
        name: target?.name ?? '؟',
        isCapital: target?.isCapital ?? false,
        owner: target
          ? describeOwner(target, kingdom.id)
          : describeOwner({ ownerKingdomId: null, ownerName: null, banditTroops: 0 }, kingdom.id),
      },
      ...(raidSite && target
        ? {
            raid: (() => {
              const site = generateSites(target.id, target.terrain, target.hasIron, target.isCapital).find(
                (x) => x.key === raidSite,
              );
              const crew = demoCrews.get(crewKey(target.id, raidSite));
              const effect = site && crew ? raidEffect(site.kind, { ...crew }, Infinity, Date.now()) : null;
              return {
                siteKey: raidSite,
                kind: site?.kind ?? ('forest' as const),
                resource: SITE_DEFS[site?.kind ?? 'forest'].resource,
                workers: crew?.workers ?? 0,
                stolen: effect?.stolen ?? 0,
                idleHours: SITE_RAID.idleHours,
                blocked: effect ? null : ('empty' as const),
              };
            })(),
          }
        : {}),
      ...(goalChoice && (goalChoice.goal === 'plunder' || goalChoice.goal === 'burn')
        ? {
            goal:
              goalChoice.goal === 'plunder'
                ? {
                    goal: 'plunder' as const,
                    plunder: { taken: { wood: 62, stone: 38, food: 41 }, total: 141 },
                    blocked: null,
                  }
                : (() => {
                    return {
                      goal: 'burn' as const,
                      burn: {
                        target: goalChoice.burnTarget ?? burnTargets[0] ?? '',
                        kind: target?.isCapital ? ('building' as const) : ('site' as const),
                        targets: burnTargets,
                      },
                      blocked: burnTargets.length === 0 ? 'burn_no_target' : null,
                    };
                  })(),
          }
        : {}),
      arrivesAt: Date.now() + DEMO_MARCH_MS,
      travelHours: 3,
      capitalWarningDelayHours: 0,
      truceDelayHours: 0,
      upkeep: {
        atHome: armyUpkeep(units, false, ARMY_ABROAD_UPKEEP_MULTIPLIER),
        whileAway: armyUpkeep(units, true, ARMY_ABROAD_UPKEEP_MULTIPLIER),
        abroad: target?.ownerKingdomId !== kingdom.id,
        surcharge: abroadSurcharge(units, ARMY_ABROAD_UPKEEP_MULTIPLIER),
        delta: {},
        foodRunsOutAt: null,
        warnings: [],
      },
      leftBehind: { regionId: from, name: '', units: {}, count: 0, exposed: false, enemyBorder: false },
      drops: [],
      estimate: estimateBattle(
        units,
        plan ?? {},
        !target
          ? { kind: 'unknown' }
          : target.ownerKingdomId === kingdom.id
            ? { kind: 'friendly' }
            : scout
              ? { kind: 'last_seen', scout, isCapital: target.isCapital, fortLevel: target.fortLevel ?? 0 }
              : target.ownerKingdomId
                ? { kind: 'unknown' }
                : {
                    kind: 'bandits',
                    terrain: target.terrain,
                    fortLevel: 0,
                    troops: troopRange(target.banditTroops, SCOUTING.banditRangeStep),
                  },
      ),
    };
  },
  // The demo has no real armies to dismiss and no partners to renew pacts with.
  dismiss: () => reply(),
  renewPact: () => reply(),
  recall: (_id: string, armyId: string) => {
    const { kingdom, map } = w();
    const army = kingdom.armies.find((a) => a.id === armyId);
    if (army?.returning) return reply();
    const [from] = army?.path ?? [];
    if (!army?.path || !from || army.departsAt === null || army.arrivesAt === null)
      return Promise.reject(new ApiRequestError(409, 'army_not_marching'));
    const now = Date.now();
    const legs = army.path.slice(1).map((to, i) => {
      const origin = army.path?.[i];
      const edge = map.edges.find((e) => (e.a === origin && e.b === to) || (e.a === to && e.b === origin));
      const terrain = (id: string | undefined) => map.regions.find((r) => r.id === id)?.terrain ?? 'plains';
      return {
        out: marchLegHours(terrain(to), edge?.crossesRiver ?? false),
        back: marchLegHours(terrain(origin), edge?.crossesRiver ?? false),
      };
    });
    const route = recallRoute(
      army.path,
      legs.map((l) => l.out),
      legs.map((l) => l.back),
      army.units,
      army.departsAt,
      army.arrivesAt,
      now,
    );
    Object.assign(army, {
      returning: true,
      returnStartFraction: route.startFraction,
      targetRegionId: from,
      path: route.path,
      departsAt: now,
      arrivesAt: showSample() ? route.arrivesAt : now + Math.min(DEMO_MARCH_MS, now - army.departsAt),
    });
    return reply();
  },
  march: (
    _id: string,
    fromRegionId: string,
    targetRegionId: string,
    units: Record<string, number>,
    _plan?: unknown,
  ) => {
    const { kingdom, map } = w();
    const now = Date.now();
    const army = kingdom.armies.find((a) => a.status === 'stationed' && a.regionId === fromRegionId);
    const route = routeToFirstFight(map.regions, map.edges, fromRegionId, targetRegionId, kingdom.id);
    if (!army || !route) return Promise.reject(new ApiRequestError(404, 'not_found'));
    if (
      !Object.values(units).some((n) => n > 0) ||
      Object.entries(units).some(([u, n]) => !Number.isInteger(n) || n < 0 || n > (army.units[u] ?? 0))
    )
      return Promise.reject(new ApiRequestError(409, 'not_enough_units'));
    for (const [id, n] of Object.entries(units)) army.units[id] = Math.max(0, (army.units[id] ?? 0) - n);
    kingdom.armies = kingdom.armies.filter(
      (a) => (a === army && Object.values(a.units).some((n) => n)) || a !== army,
    );
    kingdom.armies.push({
      id: `a${nextBuild++}`,
      status: 'marching',
      regionId: null,
      units,
      targetRegionId: route.blockedAt ?? targetRegionId,
      departsAt: now,
      arrivesAt: showSample() ? marchArrival(now, route.hours, units) : now + DEMO_MARCH_MS,
      path: route.path,
    });
    refreshDemoEconomy(kingdom, now);
    return reply();
  },
  repair: (_id: string, target: RepairTarget) => {
    const { kingdom } = w();
    const now = Date.now();
    const bottom = !!kingdom.bonuses?.catchUp;
    let quote: ReturnType<typeof repairQuote> | null = null;
    if (target.kind === 'building') {
      const b = kingdom.buildings.find(
        (x) => x.type === target.type && x.regionId === kingdom.capitalRegionId,
      );
      if (!b || !(b.damage ?? 0)) return Promise.reject(new ApiRequestError(409, 'nothing_to_repair'));
      quote = repairQuote(b.damage, bottom);
    } else if (target.kind === 'site') {
      const c = demoCrews.get(crewKey(target.regionId, target.siteKey));
      if (!c?.damage) return Promise.reject(new ApiRequestError(409, 'nothing_to_repair'));
      quote = repairQuote(c.damage, bottom);
    } else {
      const p = kingdom.fort.pieces.find((x) => x.col === target.col && x.row === target.row);
      if (!p || p.hp >= FORTS[p.kind].hp)
        return Promise.reject(new ApiRequestError(409, 'nothing_to_repair'));
      quote = fortRepairQuote(p.hp, FORTS[p.kind].hp, bottom);
    }
    const have = Object.fromEntries(RESOURCE_IDS.map((r) => [r, currentAmount(kingdom.resources[r], now)]));
    if (Object.entries(quote.cost).some(([r, n]) => (have[r] ?? 0) < (n ?? 0)))
      return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
    setStock(kingdom, quote.cost, now, -1);
    if (target.kind === 'building')
      kingdom.buildings = kingdom.buildings.map((b) =>
        b.type === target.type && b.regionId === kingdom.capitalRegionId ? { ...b, damage: 0 } : b,
      );
    else if (target.kind === 'site') {
      const c = demoCrews.get(crewKey(target.regionId, target.siteKey));
      if (c) demoCrews.set(crewKey(target.regionId, target.siteKey), { ...c, damage: 0 });
    } else
      kingdom.fort.pieces = kingdom.fort.pieces.map((p) =>
        p.col === target.col && p.row === target.row ? { ...p, hp: FORTS[p.kind].hp } : p,
      );
    refreshDemoEconomy(kingdom, now);
    return reply();
  },
  staffSite: (_id: string, regionId: string, siteKey: string, workers: number, tools?: boolean) => {
    const { kingdom, map } = w();
    seedCrews();
    const region = map.regions.find((r) => r.id === regionId);
    if (!region || region.ownerKingdomId !== kingdom.id)
      return Promise.reject(new ApiRequestError(403, 'site_not_yours'));
    const site = generateSites(region.id, region.terrain, region.hasIron, region.isCapital).find(
      (x) => x.key === siteKey,
    );
    const current = demoCrews.get(crewKey(regionId, siteKey));
    const refusal = checkStaffing(site?.kind, current?.workers ?? 0, workers, kingdom.people.recruitHeadroom);
    if (!site) return Promise.reject(new ApiRequestError(404, 'site_not_found'));
    if (refusal === 'too_many_workers') return Promise.reject(new ApiRequestError(409, 'site_crew_too_big'));
    if (refusal) return Promise.reject(new ApiRequestError(409, 'not_enough_population'));
    const now = Date.now();
    const buying = !!tools && !current?.tools;
    if (buying) {
      const cost = toolsCost(site.kind, !crewList().some((c) => c.tools));
      const have = Object.fromEntries(RESOURCE_IDS.map((r) => [r, currentAmount(kingdom.resources[r], now)]));
      if (Object.entries(cost).some(([r, n]) => (have[r] ?? 0) < (n ?? 0)))
        return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
      setStock(kingdom, cost, now, -1);
    }
    demoCrews.set(crewKey(regionId, siteKey), {
      regionId,
      siteKey,
      workers,
      tools: buying || (current?.tools ?? false),
      idleUntil: current?.idleUntil ?? null,
    });
    refreshDemoEconomy(kingdom, now);
    return reply();
  },
  setRegionField: (_id: string, regionId: string, orders: RegionFieldOrders) => {
    const { kingdom } = w();
    const region = kingdom.regions.find((r) => r.id === regionId);
    if (!region) return Promise.reject(new ApiRequestError(404, 'not_found'));
    if (regionId === kingdom.capitalRegionId)
      return Promise.reject(new ApiRequestError(409, 'wrong_location'));
    const army = kingdom.armies.find((a) => a.regionId === regionId && a.status === 'stationed');
    const error = validateRegionFieldOrders(region.terrain, army?.units ?? {}, orders);
    if (error) return Promise.reject(new ApiRequestError(409, error));
    region.fieldOrders = orders;
    return reply();
  },
};
