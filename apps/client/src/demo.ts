/**
 * Dev-only demo data, so the screens can be looked at (and screenshotted) without a magic-link login.
 * Open the dev server with `?demo` in the URL. Production builds never include this: `DEMO` is false
 * whenever `import.meta.env.DEV` is, and the bundler drops the code.
 */
import {
  BUILD_SLOTS,
  currentAmount,
  FORTS,
  fieldBattleDefence,
  findRoute,
  generateMap,
  marchArrival,
  snapshotFromLog,
  rankScores,
  routeToFirstFight,
  simulateBattleV2,
  planBuild,
  planFortEdit,
  RESOURCE_IDS,
  type FortEdit,
  type FortPiece,
  type GarrisonCommand,
  type RegionFieldOrders,
  type ResourceAmounts,
  type ResourceId,
  resolveGarrison,
  shortfall,
  validateGarrison,
  validateRegionFieldOrders,
} from '@mamalik/shared';
import { defaultDefence, sampleBattle } from './replay/sample.ts';
import { ApiRequestError, type KingdomView, type MapView, type Me, type SeasonSummary } from './api.ts';
import { PLAYTEST_CLIENT } from './playtest.ts';

export const DEMO: boolean =
  import.meta.env.DEV &&
  !PLAYTEST_CLIENT &&
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('demo');

const HOUR = 3_600_000;
const SEASON_ID = 'demo-season';
const NAMES = ['مملكة النيل', 'سلطنة الصعيد', 'إمارة الدلتا', 'بلاد الواحات', 'ثغر الإسكندرية'];

function demoWorld() {
  const now = Date.now();
  const gen = generateMap(NAMES.length, 'demo');
  const owner = new Map<number, number>();
  const capitals = new Set<number>();
  gen.startSlots.slice(0, NAMES.length).forEach((slot, k) => {
    capitals.add(slot.capital);
    for (const i of [slot.capital, ...slot.extras]) owner.set(i, k);
  });
  const fieldIndex = gen.startSlots[0]?.extras[0];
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
        terrain: r.index === fieldIndex ? 'forest' : r.terrain,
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
    vassalage: null,
    furyUntil: null,
    protectedUntil: null,
    vassals: [],
    sieges: [],
    training: [],
    incoming: [],
    battles: [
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
        result: 'defender_won' as const,
        captured: false,
        foughtAt: now - 2 * HOUR,
        log: sampleBattle().log,
      },
    ],
    population: 46,
    populationCap: 80,
    regions: mine.map((i) => {
      const r = gen.regions[i];
      return {
        id: regionId(i),
        name: r?.name ?? '',
        terrain: i === fieldIndex ? 'forest' : (r?.terrain ?? 'plains'),
        hasIron: r?.hasIron ?? false,
        fieldOrders: i === fieldIndex ? demoOrders : null,
      };
    }),
    buildings: [
      { regionId: capital, type: 'castle', level: 1 },
      { regionId: capital, type: 'houses', level: 2 },
      { regionId: capital, type: 'farm', level: 1 },
      { regionId: regionId(mine[1] ?? 0), type: 'woodcutter', level: 1 },
      ...(outpost ? [{ regionId: outpost.id, type: 'fort', level: 1 }] : []),
    ],
    fort: {
      pieces: defaultDefence().pieces.map((p) => ({ kind: p.kind, col: p.col, row: p.row, hp: 100 })),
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
  const season: SeasonSummary = {
    id: SEASON_ID,
    name: kingdom.season.name,
    status: 'active',
    startsAt: kingdom.season.startsAt,
    endsAt: kingdom.season.endsAt,
    maxPlayers: 15,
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

let world: ReturnType<typeof demoWorld> | null = null;
const w = () => (world ??= demoWorld());
const DEMO_BUILD_MS = 14_000;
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
  for (const { type, regionId, targetLevel } of completed) {
    kingdom.buildings = [
      ...kingdom.buildings.filter((building) => building.type !== type || building.regionId !== regionId),
      { type, regionId, level: targetLevel },
    ];
  }
  kingdom.queue = kingdom.queue.filter((entry) => !completed.includes(entry));
  promoteDemoBuild(kingdom, now);
}

const reply = () => {
  const kingdom = w().kingdom;
  const serverNow = Date.now();
  finishDemoBuilds(kingdom, serverNow);
  return Promise.resolve({ kingdom: { ...kingdom }, serverNow });
};

/** Same shape as `api`, with shortened local construction and in-memory defence edits. */
export const demoApi = {
  me: () => Promise.resolve(w().me),
  saveProfile: () => Promise.resolve({ player: w().me.player }),
  pushKey: () => Promise.resolve({ publicKey: null }),
  pushSubscribe: () => Promise.resolve({}),
  pushUnsubscribe: () => Promise.resolve({}),
  seasons: () => Promise.resolve({ seasons: [w().season], serverNow: Date.now() }),
  join: () => Promise.resolve({ kingdomId: 'k0' }),
  map: () => Promise.resolve({ map: w().map, serverNow: Date.now() }),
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
  shared: () =>
    Promise.resolve({
      battle: {
        regionName: 'قلعة الشمال',
        attackerName: 'سلطنة الصعيد',
        defenderName: 'مملكة النيل',
        result: 'defender_won' as const,
        captured: false,
        foughtAt: Date.now() - 2 * HOUR,
        log: sampleBattle().log,
      },
    }),
  kingdom: reply,
  build: (_id: string, regionId: string, type: string) => {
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
    if (shortfall(resources, plan.cost).length)
      return Promise.reject(new ApiRequestError(409, 'not_enough_resources'));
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
      },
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
    return reply();
  },
  /** Demo: validated with the real shared rules, saved in memory. */
  setGarrison: (_id: string, orders: GarrisonCommand) => {
    const k = w().kingdom;
    const stationed = k.armies.find((a) => a.status === 'stationed')?.units ?? {};
    const check = validateGarrison({ ...orders, stationed, pieces: k.fort.pieces });
    if (!check.ok) return Promise.reject(new ApiRequestError(409, check.error));
    const { wall, gate, reserve, rule } = resolveGarrison(stationed, check.orders);
    k.garrison = { wall, gate, reserve, rule };
    return reply();
  },
  cancelFort: reply,
  cancelBuild: (_id: string, queueId: string) => {
    const kingdom = w().kingdom;
    const now = Date.now();
    finishDemoBuilds(kingdom, now);
    if (!kingdom.queue.some(({ id }) => id === queueId))
      return Promise.reject(new ApiRequestError(404, 'not_found'));
    kingdom.queue = kingdom.queue.filter(({ id }) => id !== queueId);
    promoteDemoBuild(kingdom, now);
    return reply();
  },
  train: reply,
  cancelTraining: reply,
  /** Demo: splits the units off a stationed army and sends them along the shortest road. */
  /** Demo: only the first rival capital has been seen before; the others are "unknown layout". */
  scout: (_id: string, regionId: string) => {
    const first = w().map.regions.find((r) => r.isCapital && r.ownerKingdomId === 'k1');
    return Promise.resolve({
      scout:
        first?.id === regionId ? snapshotFromLog(sampleBattle().log, regionId, Date.now() - 6 * HOUR) : null,
    });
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
      arrivesAt: marchArrival(now, route.hours, units),
      path: route.path,
    });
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
