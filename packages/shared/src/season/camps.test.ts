import { describe, expect, it } from 'vitest';
import { den } from '../index.ts';
import { CAMP_GOALS, CAMPS } from '../config/camps.ts';
import { sumStock } from './activeEconomy.ts';
import {
  campResult,
  campSetup,
  campsFor,
  CampArmySchema,
  prizeAt,
  shareOf,
  triesNow,
  triesView,
} from './camps.ts';

const H = 3_600_000;
const army = (squads: readonly den.Squad[]) => den.share(squads, CAMPS.army);

describe('tries', () => {
  it('come back one every two hours, up to twelve, and keep the minutes', () => {
    const t = { amount: 6, at: 0 };
    expect(triesNow(t, 2 * H - 1, 2 * H)).toEqual({ amount: 6, at: 0 });
    expect(triesNow(t, 5 * H, 2 * H)).toEqual({ amount: 8, at: 4 * H });
    expect(triesNow(t, 40 * H, 2 * H)).toEqual({ amount: 12, at: 40 * H });
    expect(triesView(t, 5 * H, 2 * H)).toEqual({ amount: 8, most: 12, nextAt: 6 * H });
    expect(triesView({ amount: 12, at: 0 }, 5 * H, 2 * H).nextAt).toBeNull();
    // A full pool starts to count when something is taken from it.
    expect(triesNow({ amount: 12, at: 0 }, 9 * H, 2 * H).at).toBe(9 * H);
  });
});

describe('camps', () => {
  const offer = (won: number[], scarcest = 'iron' as const) =>
    campsFor({ kingdomId: 'k1', won, scarcest, prize: 500, strongBackAt: null });

  it('pay more for more tries, the first in what is missing and the strong one in everything', () => {
    const [first, second, medium, strong] = offer([]);
    expect(first).toMatchObject({ kind: 'small', tries: 1, pays: { iron: 500 } });
    expect(new Set([first?.resource, second?.resource, medium?.resource]).size).toBe(3);
    expect(sumStock(medium?.pays ?? {})).toBe(1300);
    expect(Object.values(strong?.pays ?? {})).toEqual([500, 500, 500, 500, 500]);
    expect(new Set(offer([]).map((c) => c.goal)).size).toBe(4);
  });

  it('a won camp makes room for another goal, a lost one waits as it was', () => {
    expect(offer([1])[0]?.goal).not.toBe(offer([])[0]?.goal);
    expect(offer([1])[2]).toEqual(offer([])[2]);
  });

  it('the prize grows through the season', () => {
    expect(prizeAt(0, 168 * H, 0)).toBe(500);
    expect(prizeAt(0, 168 * H, 84 * H)).toBe(700);
    expect(prizeAt(0, 168 * H, 168 * H)).toBe(900);
  });

  it('takes any army of a hundred, one squad of each kind', () => {
    const ok = (a: unknown) => CampArmySchema.safeParse(a).success;
    expect(ok([{ squad: 'barq', men: 100 }])).toBe(true);
    expect(ok(army(den.SQUADS))).toBe(true);
    expect(ok([{ squad: 'barq', men: 99 }])).toBe(false);
    expect(
      ok([
        { squad: 'barq', men: 50 },
        { squad: 'barq', men: 50 },
      ]),
    ).toBe(false);
  });

  it('asks for its own goal in each camp', () => {
    const play = (goal: (typeof CAMP_GOALS)[number], seed: number) => {
      const setup = campSetup(
        goal,
        'small',
        army(['sanad', 'sakhr', 'haddam', 'barq', 'watar']),
        {} as never,
      );
      const { orders } = den.lead(setup, seed, den.HANDS.average, den.reads);
      return { ...campResult(setup, seed, orders), setup };
    };
    for (const goal of CAMP_GOALS)
      for (let seed = 1; seed < 30; seed++) {
        const { raid, won, share, felled } = play(goal, seed);
        const up = (s: den.Spot) => den.stands(den.post(raid, s));
        if (goal === 'swarm') expect(won).toBe(raid.felled >= (raid.cull ?? 0));
        else if (goal === 'carts') expect(won).toBe(!up('left') && !up('right'));
        else expect(won).toBe(!up('mid'));
        expect(share).toBe(won ? 1 : felled >= CAMPS.lost.from ? CAMPS.lost.pays : 0);
      }
  });

  it('the leader is half as easy to reach while a shield stands', () => {
    const { stage, troops } = campSetup('shields', 'strong', army(['barq']), {} as never);
    const d = den.newStage(troops, stage as den.Stage, 1);
    const behind = den.worth(d, 0, 'mid', 1).damage;
    den.post(d, 'left').life = den.post(d, 'right').life = 0;
    expect(den.worth(d, 0, 'mid', 1).damage / behind).toBeCloseTo(2, 0);
  });

  it('an average hand that looks wins most small camps and about half of the strong ones', () => {
    const rate = (kind: 'small' | 'strong', hand: den.Hand) => {
      let won = 0;
      const n = 30;
      for (const goal of CAMP_GOALS)
        for (let i = 0; i < n; i++) {
          const setup = campSetup(goal, kind, army(den.SQUADS), {} as never);
          won += +campResult(setup, i * 7919, den.lead(setup, i * 7919, hand, den.reads).orders).won;
        }
      return won / n / CAMP_GOALS.length;
    };
    expect(rate('small', den.HANDS.average)).toBeGreaterThan(0.7);
    expect(rate('strong', den.HANDS.average)).toBeGreaterThan(0.45);
    expect(rate('strong', den.HANDS.sleeper)).toBeLessThan(0.3);
  });

  it('pays whole units of a lost fight', () => {
    expect(shareOf({ iron: 505, gold: 1 }, 0.3)).toEqual({ iron: 151 });
  });
});
