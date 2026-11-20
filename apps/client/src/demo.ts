/**
 * Dev-only demo data, so the screens can be looked at (and screenshotted) without a magic-link login.
 * Open the dev server with `?demo` in the URL. Production builds never include this: `DEMO` is false
 * whenever `import.meta.env.DEV` is, and the bundler drops the code.
 */
import {
  BUILD_SLOTS,
  currentAmount,
  FORTS,
  generateMap,
  planBuild,
  planFortEdit,
  RESOURCE_IDS,
  type FortEdit,
  type FortPiece,
  type GarrisonCommand,
  type ResourceAmounts,
  type ResourceId,
  resolveGarrison,
  shortfall,
  validateGarrison,
} from '@mamalik/shared';
import { sampleBattle } from './replay/sample.ts';
import { ApiRequestError, type KingdomView, type MapView, type Me, type SeasonSummary } from './api.ts';

export const DEMO: boolean =
  import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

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
  const regionId = (i: number) => `r${i}`;
  const map: MapView = {
    seasonId: SEASON_ID,
    myKingdomId: 'k0',
    regions: gen.regions.map((r) => {
      const k = owner.get(r.index);
      return {
        id: regionId(r.index),
        name: r.name,
        terrain: r.terrain,
        x: r.mapX,
        y: r.mapY,
        ownerKingdomId: k === undefined ? null : `k${k}`,
        ownerName: k === undefined ? null : (NAMES[k] ?? null),
        isCapital: capitals.has(r.index),
        banditTroops:
          k === undefined ? Object.values(r.neutralGarrison).reduce((s, n) => s + (n ?? 0), 0) : 0,
      };
    }),
    edges: gen.edges.map((e) => ({ a: regionId(e.a), b: regionId(e.b), crossesRiver: e.crossesRiver })),
  };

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
        terrain: r?.terrain ?? 'plains',
        hasIron: r?.hasIron ?? false,
      };
    }),
    buildings: [
      { regionId: capital, type: 'castle', level: 1 },
      { regionId: capital, type: 'houses', level: 2 },
      { regionId: capital, type: 'farm', level: 1 },
      { regionId: regionId(mine[1] ?? 0), type: 'woodcutter', level: 1 },
    ],
    fort: { pieces: [], order: null },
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
  march: reply,
};
