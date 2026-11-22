import { describe, expect, it } from 'vitest';
import { estimateBattle } from '../army/estimate.ts';
import { unitTotal } from '../army/march.ts';
import { planTraining } from '../army/training.ts';
import { planBuild } from '../buildings/plan.ts';
import { buildSeconds } from '../buildings/levels.ts';
import {
  BANDIT_GARRISON,
  BANDIT_REINFORCEMENTS,
  BANDIT_TERRAIN_MULTIPLIER,
  HOME_CAMP,
  RING_RADIUS,
} from '../config/map.ts';
import { CATCH_UP, CITADEL } from '../config/lateGame.ts';
import { blacksmithPermille } from '../kingdom/blacksmith.ts';
import { banditsAt, isHomeCamp, neutralGarrisonAt } from '../map/bandits.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import { fieldBattleDefence } from '../siege/regionField.ts';
import { simulateBattleV2 } from '../siege/sim.ts';
import {
  citadelGarrisonShare,
  citadelOpensAt,
  citadelPointsAt,
  firstCitadelTick,
  phaseAt,
  phaseStarts,
  seasonLengthDays,
} from './phases.ts';
import { battleWinPoints, bottomGroupSize, rankScores, scoreKingdom } from './score.ts';

const HOUR = MS_PER_HOUR;
const DAY = 24 * HOUR;
// A season that starts 15:17 UTC and ends on day 21 at 22:00 Cairo (20:00 UTC), as the playtest and the real game.
const startsAt = Date.UTC(2026, 10, 20, 15, 17);
const endsAt = Date.UTC(2026, 11, 10, 20, 0);

describe('season phases', () => {
  it('spans 21 days and opens the phases on day 8 and day 15', () => {
    expect(seasonLengthDays(startsAt, endsAt)).toBe(21);
    expect(phaseStarts(startsAt, endsAt)).toEqual([startsAt, startsAt + 7 * DAY, startsAt + 14 * DAY]);
    expect(phaseAt(startsAt, endsAt, startsAt + 6 * DAY)).toMatchObject({
      index: 1,
      day: 7,
      citadelOpen: false,
    });
    expect(phaseAt(startsAt, endsAt, startsAt + 7 * DAY)).toMatchObject({ index: 2, id: 'contest', day: 8 });
    expect(phaseAt(startsAt, endsAt, startsAt + 14 * DAY)).toMatchObject({ index: 3, nextAt: null });
    expect(phaseAt(startsAt, endsAt, startsAt + 10 * DAY).nextAt).toBe(startsAt + 14 * DAY);
  });

  it('scales to a short test season', () => {
    const shortEnd = Date.UTC(2026, 10, 26, 20, 0);
    expect(seasonLengthDays(startsAt, shortEnd)).toBe(7);
    expect(phaseStarts(startsAt, shortEnd).map((t) => (t - startsAt) / DAY)).toEqual([0, 2, 5]);
  });
});

describe('Great Citadel points', () => {
  it('pays nothing while sealed, 1 an hour from day 8, 2 in the last 3 days, nothing after the end', () => {
    const open = citadelOpensAt(startsAt, endsAt);
    expect(open).toBe(startsAt + 7 * DAY);
    expect(citadelPointsAt(startsAt, endsAt, open - HOUR)).toBe(0);
    expect(citadelPointsAt(startsAt, endsAt, open)).toBe(0);
    expect(citadelPointsAt(startsAt, endsAt, firstCitadelTick(startsAt, endsAt))).toBe(1);
    expect(citadelPointsAt(startsAt, endsAt, endsAt - 3 * DAY)).toBe(1);
    expect(citadelPointsAt(startsAt, endsAt, endsAt - 3 * DAY + HOUR)).toBe(2);
    expect(citadelPointsAt(startsAt, endsAt, endsAt)).toBe(2);
    expect(citadelPointsAt(startsAt, endsAt, endsAt + HOUR)).toBe(0);
  });

  it('adds up to about 400 points for holding it from day 8 to the end (GDD)', () => {
    let total = 0;
    for (let t = firstCitadelTick(startsAt, endsAt); t <= endsAt; t += HOUR)
      total += citadelPointsAt(startsAt, endsAt, t);
    expect(total).toBeGreaterThan(380);
    expect(total).toBeLessThan(440);
  });

  it('weakens an unclaimed garrison every day from day 8 down to a floor, so it can fall mid-season', () => {
    const open = citadelOpensAt(startsAt, endsAt);
    const base = BANDIT_GARRISON.citadel;
    const total = (t: number) =>
      unitTotal(neutralGarrisonAt('great_citadel', base, startsAt, t, { startsAt, endsAt }));
    expect(total(open - DAY)).toBe(unitTotal(base));
    expect(total(open + 3 * DAY)).toBeLessThan(total(open));
    expect(total(open + 20 * DAY)).toBeCloseTo(unitTotal(base) * CITADEL.garrisonFloorShare, -1);
    expect(citadelGarrisonShare(startsAt, endsAt, open + 30 * DAY)).toBe(CITADEL.garrisonFloorShare);
    // A joint army of about 250 beats the day-14 garrison but not the sealed one.
    const day14 = neutralGarrisonAt('great_citadel', base, startsAt, open + 7 * DAY, { startsAt, endsAt });
    const def = fieldBattleDefence('great_citadel', 0, day14);
    const army = { spearman: 88, swordsman: 75, archer: 87 };
    const fight = simulateBattleV2(
      army,
      {},
      def.layout,
      def.garrison,
      { terrain: 'great_citadel', field: def.field },
      'citadel',
    );
    expect(fight.result).toBe('attacker_won');
    const sealed = fieldBattleDefence('great_citadel', 0, BANDIT_GARRISON.citadel);
    expect(
      simulateBattleV2(
        army,
        {},
        sealed.layout,
        sealed.garrison,
        { terrain: 'great_citadel', field: sealed.field },
        'citadel',
      ).result,
    ).toBe('defender_won');
  });
});

describe('bandits level off', () => {
  it('delays the home river camp but keeps normal recruitment at other rivers', () => {
    const season = { startsAt, endsAt };
    const home = isHomeCamp({ terrain: 'river', x: 0.5 + RING_RADIUS.frontier / 2, y: 0.5 });
    const inner = isHomeCamp({ terrain: 'river', x: 0.5 + RING_RADIUS.inner / 2, y: 0.5 });
    const graceEnd = startsAt + BANDIT_REINFORCEMENTS.homeCampGraceHours * MS_PER_HOUR;
    expect(home).toBe(true);
    expect(inner).toBe(false);
    expect(neutralGarrisonAt('river', HOME_CAMP, startsAt, graceEnd - 1, season, home)).toEqual(HOME_CAMP);
    expect(unitTotal(neutralGarrisonAt('river', HOME_CAMP, startsAt, graceEnd - 1, season, inner))).toBe(10);
    expect(unitTotal(neutralGarrisonAt('river', HOME_CAMP, startsAt, graceEnd + DAY, season, home))).toBe(9);
  });
  it('stop growing after a few days, and never by more than a handful of men', () => {
    const base = { spearman: 28, archer: 13 };
    const cap = BANDIT_REINFORCEMENTS.spearmen * BANDIT_REINFORCEMENTS.maxIntervals;
    expect(unitTotal(banditsAt(base, 0, 30 * DAY))).toBe(unitTotal(base) + cap);
    expect(banditsAt(base, 0, 30 * DAY)).toEqual(banditsAt(base, 0, 300 * DAY));
    expect(cap).toBeLessThanOrEqual(4);
  });

  it('leave a middle-ring mountain beatable by about 50 troops on day 21', () => {
    const mountain = BANDIT_TERRAIN_MULTIPLIER.mountain ?? 1;
    const base = Object.fromEntries(
      Object.entries(BANDIT_GARRISON.middle).map(([u, n]) => [u, Math.round((n ?? 0) * mountain)]),
    );
    const late = neutralGarrisonAt('mountain', base, startsAt, startsAt + 21 * DAY, { startsAt, endsAt });
    const total = unitTotal(late);
    expect(total).toBeLessThanOrEqual(46);
    const estimate = estimateBattle(
      { spearman: 25, archer: 15, swordsman: 10 },
      {},
      { kind: 'bandits', troops: { min: total, max: total }, terrain: 'mountain', fortLevel: 0 },
    );
    expect(estimate.outlook).toBe('favorable');
  });
});

describe('catch-up and bounty in the ranking', () => {
  const k = (id: string, regions: number, extra: object = {}) => ({
    kingdomId: id,
    name: id,
    isVassal: false,
    vassals: 0,
    battlesWon: 0,
    regions: Array.from({ length: regions }, () => ({
      terrain: 'plains' as const,
      hasIron: false,
      isCapital: false,
    })),
    ...extra,
  });

  it('uses a third of the roster rounded down, with a minimum of one and a maximum of six', () => {
    expect([2, 3, 5, 8, 9, 12, 15, 20, 24].map(bottomGroupSize)).toEqual([1, 1, 1, 2, 3, 4, 5, 6, 6]);
  });

  it('marks the bottom two and the leader once scores differ', () => {
    const rows = rankScores([k('a', 9), k('b', 7), k('c', 5), k('d', 4), k('e', 3), k('f', 2), k('g', 1)]);
    expect(rows.filter((r) => r.catchUp).map((r) => r.kingdomId)).toEqual(['f', 'g']);
    expect(rows.filter((r) => r.leader).map((r) => r.kingdomId)).toEqual(['a']);
  });

  it('marks nobody while everyone is level, and a tie for last shares the help', () => {
    expect(rankScores([k('a', 2), k('b', 2), k('c', 2)]).some((r) => r.catchUp || r.leader)).toBe(false);
    const tied = rankScores([k('a', 9), k('b', 8), k('c', 7), k('d', 1), k('e', 1), k('f', 1)]);
    expect(tied.filter((r) => r.catchUp).map((r) => r.kingdomId)).toEqual(['d', 'e', 'f']);
  });

  it('counts a win against the leader 1.5 times and adds citadel hours', () => {
    expect(battleWinPoints(false)).toBe(5);
    expect(battleWinPoints(true)).toBe(8);
    const s = scoreKingdom(k('a', 0, { battlesWon: 3, bountyWins: 1, citadelPoints: 40 }));
    expect(s.breakdown.battles).toBe(18);
    expect(s.breakdown.citadel).toBe(40);
    expect(s.points).toBe(100 + 18 + 40);
  });

  it('does not score the citadel as ordinary land', () => {
    const s = scoreKingdom({
      ...k('a', 0),
      regions: [{ terrain: 'great_citadel', hasIron: false, isCapital: false }],
    });
    expect(s.breakdown.ordinary).toBe(0);
  });
});

describe('catch-up factors', () => {
  const region = { id: 'c', terrain: 'plains', hasIron: false, isCapital: true } as const;
  const input = {
    type: 'blacksmith',
    region,
    buildings: [{ regionId: 'c', type: 'castle', level: 3 }],
    queue: [],
  };

  it('shortens a build by 25% for the bottom group', () => {
    const normal = planBuild(input);
    const help = planBuild({ ...input, timeFactor: CATCH_UP.buildTimeFactor });
    expect(normal.ok && normal.seconds).toBe(buildSeconds('blacksmith', 1));
    expect(help.ok && help.seconds).toBe(Math.round(buildSeconds('blacksmith', 1) * 0.75));
  });

  it('cuts a training bill by 15% for the bottom group', () => {
    const order = { unit: 'spearman', count: 10, buildingLevel: 1, populationHeadroom: 100 };
    const normal = planTraining(order);
    const help = planTraining({ ...order, costFactor: CATCH_UP.trainCostFactor });
    expect(normal.ok && normal.cost).toEqual({ wood: 200, food: 300 });
    expect(help.ok && help.cost).toEqual({ wood: 170, food: 255 });
  });
});

describe('blacksmith', () => {
  it('is a real iron and stone sink that can be built, and adds strength per level', () => {
    const region = { id: 'c', terrain: 'plains', hasIron: false, isCapital: true } as const;
    const plan = planBuild({
      type: 'blacksmith',
      region,
      buildings: [{ regionId: 'c', type: 'castle', level: 1 }],
      queue: [],
    });
    expect(plan.ok && plan.cost.iron).toBeGreaterThan(0);
    expect(blacksmithPermille(0)).toBe(1000);
    expect(blacksmithPermille(5)).toBe(1100);
  });

  it('makes an army win a fight it would lose, and changes nothing when absent', () => {
    const def = fieldBattleDefence('plains', 0, { spearman: 26, archer: 12 });
    const rules = { terrain: 'plains' as const, field: def.field };
    const army = { spearman: 50 };
    const plain = simulateBattleV2(army, {}, def.layout, def.garrison, rules, 's');
    const same = simulateBattleV2(
      army,
      {},
      def.layout,
      def.garrison,
      { ...rules, attackerStrengthPermille: 1000 },
      's',
    );
    const smith = simulateBattleV2(
      army,
      {},
      def.layout,
      def.garrison,
      { ...rules, attackerStrengthPermille: 1200 },
      's',
    );
    expect(same.log).toEqual(plain.log);
    expect(plain.result).toBe('defender_won');
    expect(smith.result).toBe('attacker_won');
    const strongDefence = simulateBattleV2(
      army,
      {},
      def.layout,
      def.garrison,
      { ...rules, defenderStrengthPermille: 1400 },
      's',
    );
    expect(unitTotal(strongDefence.log.attackerAfter)).toBeLessThanOrEqual(
      unitTotal(plain.log.attackerAfter),
    );
  });
});
