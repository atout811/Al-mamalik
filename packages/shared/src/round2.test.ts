import { describe, expect, it } from 'vitest';
import {
  abroadReason,
  abroadSurcharge,
  addAwakeTime,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  armyAtHome,
  armyUpkeep,
  CAPITAL_BASE_POPULATION_CAP,
  deriveEconomy,
  describeOwner,
  formatGroupJournal,
  formatKingdomJournal,
  incomeWarnings,
  kingdomUpkeep,
  locationRule,
  marchTimeline,
  parseUnitList,
  pathHours,
  populationUsed,
  previewTraining,
  RESOURCE_IDS,
  splitMarch,
  STARTING_POPULATION,
  truceHoursBetween,
  unitsAfterLeaving,
  type JournalData,
  type ResourceId,
  type UnitCounts,
} from './index.ts';

const rates = (over: Partial<Record<ResourceId, number>> = {}) =>
  ({ food: 100, wood: 30, stone: 15, iron: 5, gold: 20, horses: 0, ...over }) as Record<ResourceId, number>;
const zero = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, horses: 0 };

describe('army upkeep (round 2 retune)', () => {
  it('adds the campaign surcharge only to food; salaries stay the same', () => {
    const units = { spearman: 10, archer: 4, swordsman: 2 };
    const home = armyUpkeep(units, false, ARMY_ABROAD_UPKEEP_MULTIPLIER);
    const away = armyUpkeep(units, true, ARMY_ABROAD_UPKEEP_MULTIPLIER);
    expect(home).toMatchObject({ food: 16, gold: 2 });
    expect(away).toMatchObject({ food: expect.closeTo(21.6), gold: 2 });
    expect(abroadSurcharge(units, ARMY_ABROAD_UPKEEP_MULTIPLIER)).toMatchObject({
      food: expect.closeTo(5.6),
      gold: 0,
    });
    expect(abroadReason()).toContain('eat 1.35x food');
  });

  it('keeps a full army affordable at home without selling anything', () => {
    const regions = [
      { id: 'cap', terrain: 'plains', hasIron: false },
      { id: 'r1', terrain: 'river', hasIron: false },
      { id: 'r2', terrain: 'river', hasIron: false },
    ] as const;
    const buildings = [
      { regionId: 'cap', type: 'houses', level: 3 },
      { regionId: 'r1', type: 'farm', level: 2 },
      { regionId: 'r2', type: 'farm', level: 2 },
    ];
    const populationCap = deriveEconomy(regions, buildings).populationCap;
    expect(populationCap).toBe(CAPITAL_BASE_POPULATION_CAP + 150);
    // Every free place filled with a typical mix: the biggest army this kingdom can field.
    const places = populationCap - STARTING_POPULATION;
    const army: UnitCounts = {
      spearman: Math.floor(places * 0.45),
      archer: Math.floor(places * 0.3),
      swordsman: places - Math.floor(places * 0.45) - Math.floor(places * 0.3),
    };
    expect(populationUsed(army)).toBe(places);
    const net = deriveEconomy(regions, buildings, armyUpkeep(army, false, ARMY_ABROAD_UPKEEP_MULTIPLIER));
    for (const r of RESOURCE_IDS) expect(net.rates[r]).toBeGreaterThanOrEqual(0);
    // Even on campaign the salaries do not double, so gold stays positive; only the food bill does.
    const abroad = deriveEconomy(regions, buildings, armyUpkeep(army, true, ARMY_ABROAD_UPKEEP_MULTIPLIER));
    expect(abroad.rates.gold).toBeGreaterThan(0);
  });

  it('charges troops marching toward own land the home price', () => {
    const owned = new Set(['a', 'b']);
    expect(armyAtHome(owned, { status: 'stationed', regionId: 'a' })).toBe(true);
    expect(armyAtHome(owned, { status: 'marching', regionId: null, targetRegionId: 'b' })).toBe(true);
    expect(armyAtHome(owned, { status: 'marching', regionId: null, targetRegionId: 'x' })).toBe(false);
    expect(armyAtHome(owned, { status: 'marching', regionId: null })).toBe(false);
    const bill = kingdomUpkeep(
      [{ id: 'a' }, { id: 'b' }],
      [
        { status: 'stationed', regionId: 'a', units: { spearman: 6 } },
        { status: 'marching', regionId: null, targetRegionId: 'x', units: { spearman: 4 } },
      ],
    );
    expect(bill.food).toBe(6 + 4 * 1.35);
  });
});

describe('income warnings and the train preview', () => {
  it('lists only incomes that end below zero and flags the ones this order turns negative', () => {
    const warned = incomeWarnings(rates({ gold: 2, food: -5 }), { ...zero, gold: 4, food: 3, wood: 1 });
    expect(warned).toEqual([
      { resource: 'food', before: -5, after: -8, newlyNegative: false },
      { resource: 'gold', before: 2, after: -2, newlyNegative: true },
    ]);
    expect(incomeWarnings(rates(), zero)).toEqual([]);
  });

  it('shows the price, upkeep, population shortfall and warnings before any order', () => {
    const preview = previewTraining({
      unit: 'swordsman',
      count: 10,
      buildingLevel: 1,
      populationHeadroom: 6,
      stock: rates({ iron: 100, gold: 500 }),
      ratesPerHour: rates({ gold: 3 }),
    });
    expect(preview.plan).toEqual({ ok: false, error: 'not_enough_population' });
    expect(preview.populationNeeded).toBe(10);
    expect(preview.populationShortfall).toBe(4);
    expect(preview.upkeepPerHour).toMatchObject({ food: 10, gold: 5 });
    expect(preview.warnings).toEqual([{ resource: 'gold', before: 3, after: -2, newlyNegative: true }]);
    const fine = previewTraining({
      unit: 'spearman',
      count: 3,
      buildingLevel: 1,
      populationHeadroom: 10,
      stock: rates({ wood: 10 }),
      ratesPerHour: rates(),
    });
    expect(fine.plan.ok).toBe(true);
    expect(fine.missing).toEqual(['wood']);
    expect(fine.populationShortfall).toBe(0);
  });
});

describe('splitting a march', () => {
  const owned = new Set(['via1', 'via2']);
  const road = ['via1', 'via2']; // the road without its first and last region
  it('carves garrisons off the column and keeps at least one soldier marching', () => {
    const split = splitMarch(
      { spearman: 10, archer: 5 },
      [
        { regionId: 'via1', units: { spearman: 3 } },
        { regionId: 'via2', units: { archer: 5 } },
      ],
      road,
      owned,
    );
    expect(split).toEqual({ ok: true, main: { spearman: 7 }, dropped: 8 });
  });

  it('names the problem', () => {
    const go = (drops: { regionId: string; units: UnitCounts }[]) =>
      splitMarch({ spearman: 4 }, drops, road, owned);
    expect(go([{ regionId: 'far', units: { spearman: 1 } }])).toMatchObject({ error: 'drop_not_on_route' });
    expect(go([{ regionId: 'enemy', units: { spearman: 1 } }])).toMatchObject({ error: 'drop_not_on_route' });
    expect(
      splitMarch({ spearman: 4 }, [{ regionId: 'via1', units: { spearman: 1 } }], road, new Set()),
    ).toMatchObject({
      error: 'drop_not_yours',
    });
    expect(go([{ regionId: 'via1', units: { spearman: 5 } }])).toMatchObject({
      error: 'not_enough_units',
      need: { spearman: 5 },
      have: { spearman: 4 },
    });
    expect(go([{ regionId: 'via1', units: { spearman: 4 } }])).toMatchObject({ error: 'no_army' });
    expect(
      go([
        { regionId: 'via1', units: { spearman: 1 } },
        { regionId: 'via1', units: { spearman: 1 } },
      ]),
    ).toMatchObject({ error: 'bad_request' });
  });

  it('parses and applies --leave lists', () => {
    expect(parseUnitList('spearman:10,archer:5')).toEqual({ spearman: 10, archer: 5 });
    expect(parseUnitList('spearman:0')).toBeNull();
    expect(parseUnitList('dragon:1')).toBeNull();
    expect(parseUnitList('spearman')).toBeNull();
    expect(unitsAfterLeaving({ spearman: 10, archer: 5 }, { spearman: 10 })).toEqual({ archer: 5 });
    expect(unitsAfterLeaving({ spearman: 10 }, { spearman: 10 })).toBeNull();
    expect(unitsAfterLeaving({ spearman: 10 }, { archer: 1 })).toBeNull();
  });

  it('works out when each region on the road is reached', () => {
    const regions = ['a', 'b', 'c'].map((id) => ({ id, terrain: 'plains' as const }));
    const edges = [
      { a: 'a', b: 'b', crossesRiver: false },
      { a: 'b', b: 'c', crossesRiver: false },
    ];
    const hours = pathHours(regions, edges, ['a', 'b', 'c']);
    expect(hours[0]).toBe(0);
    expect(hours[2]).toBeCloseTo((hours[1] ?? 0) * 2);
  });
});

describe('ETA and the night truce', () => {
  const cairo = (hour: number) => Date.UTC(2026, 10, 23, hour - 2); // Cairo is UTC+2 in November
  it('splits the arrival into travel hours and truce hours', () => {
    const units = { spearman: 5 };
    const day = marchTimeline(cairo(10), 4, units);
    const night = marchTimeline(cairo(22), 4, units);
    expect(day.truceDelayHours).toBe(0);
    expect(night.travelHours).toBe(day.travelHours);
    expect(night.truceDelayHours).toBeCloseTo(8);
    expect(night.arrivesAt - cairo(22)).toBeCloseTo((night.travelHours + 8) * 3_600_000);
    expect(night.arrivesAt).toBe(addAwakeTime(cairo(22), night.travelHours * 3_600_000));
  });

  it('counts truce hours between two instants', () => {
    expect(truceHoursBetween(cairo(22), cairo(33))).toBeCloseTo(8); // 22:00 to 09:00 next day
    expect(truceHoursBetween(cairo(10), cairo(20))).toBe(0);
    expect(truceHoursBetween(cairo(20), cairo(10))).toBe(0);
  });
});

describe('plain-language rules', () => {
  it('says where a building may stand', () => {
    expect(locationRule('farm')).toBe(
      'Farm: build in any region you own, on plains (makes food) or riverbank (makes food). In the capital, place it on or within two cells of a fertile deposit; closer to the deposit and the stockpile, inside the walls, makes more.',
    );
    expect(locationRule('houses')).toBe('Houses: build in the capital only.');
    expect(locationRule('mine')).toContain('mountains that has iron');
    expect(locationRule('mine')).toContain('gold mine');
  });

  it('names the holder of a region', () => {
    const land = { ownerKingdomId: null, ownerName: null, banditTroops: 12 };
    expect(describeOwner(land, 'me')).toEqual({ kind: 'bandits', kingdomId: null, name: null });
    expect(describeOwner({ ...land, banditTroops: 0 }, 'me').kind).toBe('empty');
    expect(describeOwner({ ...land, ownerKingdomId: 'k1', ownerName: 'Bot1' }, 'me')).toEqual({
      kind: 'player',
      kingdomId: 'k1',
      name: 'Bot1',
    });
    expect(describeOwner({ ...land, ownerKingdomId: 'me', ownerName: 'Mine' }, 'me').kind).toBe('own');
  });
});

describe('pacts in the journal', () => {
  const pact = { aName: 'A', bName: 'B', endsAt: Date.UTC(2026, 10, 24, 12), today: false };
  const data: JournalData = {
    dayNumber: 3,
    battles: [],
    kingdoms: [
      {
        id: 'a',
        name: 'A',
        regions: 3,
        resources: {},
        built: [],
        trained: [],
        incoming: [],
        battlesWon: 0,
        battlesLost: 0,
        pactsEnding: [pact],
      },
    ],
    pactsEnding: [pact],
  };
  it('tells the group and the kingdom when a pact ends', () => {
    expect(formatGroupJournal(data)).toContain('عهد مملكة A ومملكة B بينتهي بكرة 14:00 بتوقيت القاهرة');
    const own = formatKingdomJournal(data, data.kingdoms[0] as (typeof data.kingdoms)[number]);
    expect(own).toContain('بكرة 14:00');
    expect(own).toContain('جدّده');
    expect(formatGroupJournal({ ...data, pactsEnding: [] })).not.toContain('بتنتهي خلال 24 ساعة');
  });
});
