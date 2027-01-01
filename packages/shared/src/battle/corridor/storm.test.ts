import { describe, expect, it } from 'vitest';
import { CampArmySchema } from '../../season/camps.ts';
import { crew, frontOf, outcome, post, share, stands, total, worth, type Raid } from '../den/rules.ts';
import {
  coatsOf,
  DUEL,
  seeded,
  SQUADS,
  strike,
  total as men,
  type Grade,
  type Squad,
} from '../scorpion/index.ts';
import { fight, lead, PLAYERS, triesFor, type Mind } from './bots.ts';
import { goesOn, obey, replay, resultOf, start, VERSION, type Order, type Setup } from './orders.ts';
import {
  boltOnHer,
  boltOnLine,
  boltOnPost,
  boltOnRow,
  brew,
  calm,
  chargedLoss,
  grounds,
  lit,
  newBeast,
  newStage,
  ownStorm,
  shy,
  STORM,
  unleash,
  wave,
} from './index.ts';

const FIRST = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
] as const;
const fair = (army: unknown) => CampArmySchema.safeParse(army).success;
const { average, sleeper } = PLAYERS;
const TRIO: Squad[] = ['sanad', 'haddam', 'watar'];
const EVEN = share(TRIO, STORM.army);
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const stage = (n = 0): Raid => newStage(EVEN, n, 3);
const duel = () => newBeast(EVEN, coatsOf(0), seeded(3));

describe('the first stage of the storm path', () => {
  it('lights the thickest crowd, theirs or mine', () => {
    const d = stage();
    expect(frontOf(d).men).toBe(34);
    expect(lit(d)).toEqual(['row']);
    // Men who run to the middle take the light with them.
    post(d, 'left').men -= 7;
    post(d, 'mid').men += 7;
    expect(lit(d)).toEqual(['mid']);
    post(d, 'mid').men = 2;
    frontOf(d).men = 5;
    expect(lit(d)).toEqual(['right']);
  });

  it('takes most of a crowd on a post, and that post does not strike', () => {
    const d = stage();
    d.raised = ['mid', 'left'];
    const before = post(d, 'mid').life;
    const b = boltOnPost(d, 'mid');
    expect(b.foes).toBe(Math.ceil(31 * STORM.stage.fells));
    expect(crew(post(d, 'mid'))).toBe(31 - b.foes);
    expect(post(d, 'mid').life).toBe(before - b.damage);
    expect(d.raised).toEqual(['left']);
    expect(d.stopped).toBe(false);
    boltOnPost(d, 'left');
    expect(d.stopped).toBe(true);
  });

  it('sends the men of a fallen side to the middle, and is won when that breaks', () => {
    const d = stage();
    post(d, 'left').life = 1;
    boltOnPost(d, 'left');
    expect(stands(post(d, 'left'))).toBe(false);
    expect(crew(post(d, 'left'))).toBe(0);
    expect(post(d, 'mid').men).toBe(31 + 4);
    post(d, 'mid').life = 1;
    boltOnPost(d, 'mid');
    expect(outcome(d)).toBe('won');
  });

  it('takes half of the squad in front, or the ones who are held there', () => {
    const d = stage();
    const b = boltOnRow(d, null);
    expect(b.mine).toBe(17);
    expect(total(d)).toBe(83);
    expect(boltOnRow(d, 'mid')).toMatchObject({ foes: 25, mine: 0 });
    expect(total(d)).toBe(83);
  });

  it('takes an army of any make: a small squad hides from the sky, a large one strikes harder', () => {
    const many = newStage(share(SQUADS, STORM.army), 0, 3);
    expect(many.troops).toHaveLength(7);
    expect(total(many)).toBe(100);
    expect(lit(many)).toEqual(['mid']);
    const d = stage();
    expect(worth(d, 1, 'mid', 1).damage).toBeGreaterThan(worth(many, 2, 'mid', 1).damage * 1.4);
    expect(fair(FIRST)).toBe(true);
    expect(fair(share(['sanad', 'sanad'], 100))).toBe(false);
    expect(fair(share(TRIO, 60))).toBe(false);
    expect(
      fair([
        { squad: 'sanad', men: 97 },
        { squad: 'watar', men: 3 },
      ]),
    ).toBe(false);
  });

  it('is won by whoever watches the sky, not by habit', () => {
    const won = (mind: Mind) =>
      Array.from({ length: 40 }, (_, i) => fight(EVEN, 0, average, mind, 1 + i * 7919)).filter((f) => f.won)
        .length / 40;
    const watches = won('watches');
    expect(watches).toBeGreaterThan(0.6);
    expect(watches).toBeGreaterThan(won('blind') + 0.2);
    expect(won('random')).toBeLessThan(0.2);
  });

  it('is open to armies of many makes, and to none by habit', () => {
    const armies = [
      FIRST,
      share(['sanad', 'sakhr', 'haddam', 'barq'], 100),
      share(['sanad', 'sakhr', 'haddam', 'barq', 'balsam'], 100),
      share(SQUADS, 100),
    ];
    for (const army of armies) {
      const won = (mind: Mind) =>
        Array.from({ length: 24 }, (_, i) => fight(army, 0, average, mind, 1 + i * 7919)).filter((f) => f.won)
          .length / 24;
      expect(won('watches')).toBeGreaterThan(0.4);
      expect(won('blind')).toBeLessThan(0.3);
    }
  });
});

describe('the stages after it', () => {
  it('brings more of them after every round, and is won by how many have fallen', () => {
    const d = stage(1);
    const men = d.posts.map((p) => p.men);
    post(d, 'mid').men = 3;
    expect(wave(d, 22)).toBe('mid');
    expect(post(d, 'mid').men).toBe(25);
    expect(post(d, 'left').men).toBe(men[0]);
    d.felled = (d.cull ?? 0) - 1;
    expect(outcome(d)).toBeNull();
    boltOnPost(d, 'mid');
    expect(outcome(d)).toBe('won');
  });

  it('sends half of the lit ones to where there are fewest', () => {
    const d = stage(2);
    frontOf(d).men = 5;
    post(d, 'right').men = 9;
    expect(shy(d)).toEqual({ from: 'mid', to: 'right', men: 13 });
    expect(post(d, 'mid').men).toBe(13);
    expect(lit(d)).toEqual(['left']);
    // The row does not run.
    frontOf(d).men = 60;
    expect(shy(d)).toBeNull();
  });

  it('lets the chief ride away while his horses stand', () => {
    const d = stage(2);
    d.flee = 0;
    expect(outcome(d)).toBe('fled');
  });

  it('strikes the two thickest crowds at its heart', () => {
    expect(lit(stage(3), 2)).toEqual(['row', 'mid']);
  });

  it('gives him one storm of his own: a post that is about to strike does not', () => {
    const d = stage(3);
    d.raised = ['mid'];
    const b = ownStorm(d, 'mid', THREE);
    expect(b.foes).toBe(Math.ceil(31 * STORM.stage.fells));
    expect(d.stopped).toBe(true);
    const e = stage(3);
    e.raised = ['mid'];
    expect(ownStorm(e, 'mid', ['miss', 'miss', 'miss']).foes).toBe(0);
    expect(e.stopped).toBe(false);
  });

  it('is won more often by whoever watches the sky, at every step', () => {
    for (const n of [1, 2, 3]) {
      const won = (mind: Mind) =>
        [FIRST, share(['sanad', 'sakhr', 'haddam', 'watar'], 100)].reduce(
          (sum, army) =>
            sum +
            Array.from({ length: 16 }, (_, i) => fight(army, n, average, mind, 1 + i * 7919)).filter(
              (f) => f.won,
            ).length,
          0,
        ) / 32;
      expect(won('watches')).toBeGreaterThan(0.5);
      expect(won('watches')).toBeGreaterThan(won('blind') + 0.2);
      expect(won('random')).toBeLessThan(0.3);
    }
  });
});

describe('the beast of the storm', () => {
  it('lights her or the row, and both once she rages', () => {
    const d = duel();
    const t = calm(true);
    brew(d, t, seeded(1));
    expect(t.lit).toHaveLength(1);
    d.health = 100;
    brew(d, t, seeded(1));
    expect(t.lit).toEqual(['her', 'row']);
  });

  it('runs back into her when a squad strikes the raised limb from close by', () => {
    const d = duel();
    const t = calm(true);
    const { raised } = d;
    const hit = strike(d, 'haddam', raised, THREE);
    expect(grounds('haddam', raised, raised, hit, THREE)).toBe('perfect');
    const before = d.health;
    expect(boltOnHer(d, t, 'perfect')).toBe(STORM.beast.back.perfect);
    expect(d.health).toBe(before - STORM.beast.back.perfect);
    expect(t.charged).toBe(false);
  });

  it('is drunk otherwise: it heals her and her blow costs more', () => {
    const d = duel();
    const t = calm(true);
    d.health = 500;
    expect(boltOnHer(d, t, 'miss')).toBe(-STORM.beast.drinks);
    expect(d.health).toBe(500 + STORM.beast.drinks);
    expect(chargedLoss(d, t, 10)).toBe(6);
    d.health = DUEL.health;
    expect(boltOnHer(d, t, 'miss') + 0).toBe(0);
  });

  it('strikes her on the row when she is held there', () => {
    const d = duel();
    expect(boltOnLine(d, true).damage).toBe(STORM.beast.held);
    expect(men(d)).toBe(100);
    expect(boltOnLine(d, false).mine).toBe(19);
    expect(men(d)).toBe(81);
  });

  it('gives the player one storm of his own, which stops her but never ends the fight', () => {
    const d = duel();
    const t = calm(true);
    unleash(d, t, d.raised, THREE);
    expect(d.health).toBe(DUEL.health - 72);
    expect(d.stopped).toBe(true);
    expect(t.power).toBe(false);
    d.health = 10;
    unleash(d, t, d.raised, THREE);
    expect(d.health).toBe(1);
  });

  it('falls to a watchful player in one or two tries, later to one who does not look up', () => {
    const tries = (mind: Mind) =>
      Array.from({ length: 30 }, (_, i) => triesFor(EVEN, i % 6, average, mind, 1 + i)).reduce(
        (n, k) => n + k,
        0,
      ) / 30;
    expect(tries('watches')).toBeLessThan(2);
    expect(tries('blind')).toBeGreaterThan(tries('watches'));
    expect(fight(EVEN, 4, sleeper, 'random', 5).won).toBe(false);
  });
});

describe('a fight in the corridor as orders', () => {
  const setup = (n: number, more: Partial<Setup> = {}): Setup => ({
    version: VERSION,
    power: 'storm',
    stage: n,
    troops: FIRST,
    ...more,
  });
  it('is the same fight when it is played again, at every stage', () => {
    for (const n of [0, 1, 2, 3, 4]) {
      const s = setup(n, n === 4 ? { coats: coatsOf(2), health: 420 } : {});
      const { orders, result } = lead(s, 77 + n, average, 'watches', seeded(5));
      // As it comes back from the database.
      const again = replay(JSON.parse(JSON.stringify(s)) as Setup, 77 + n, orders);
      expect(resultOf(again)).toEqual(result);
      // Half of it is a fight that goes on from there.
      const half = replay(s, 77 + n, orders.slice(0, 5));
      for (const o of orders.slice(5)) expect(obey(half, o)).toBe(true);
      expect(resultOf(half)).toEqual(result);
    }
  });
  it('gives his own storm once, and only where there is one', () => {
    const own: Order = { do: 'own', at: 'mid', grades: THREE };
    expect(obey(start(setup(0), 1), own)).toBe(false);
    const f = start(setup(3), 1);
    expect(obey(f, { ...own, at: 'tail' })).toBe(false);
    expect(obey(f, own)).toBe(true);
    expect(obey(f, own)).toBe(false);
    const b = start(setup(4), 1);
    expect(obey(b, own)).toBe(false);
    const at = b.bout?.d.raised ?? null;
    expect(obey(b, { ...own, at })).toBe(true);
    expect(obey(b, { ...own, at })).toBe(false);
  });
  it('refuses what is not his to do, and keeps what he did', () => {
    const f = start(setup(0), 1);
    expect(obey(f, { do: 'guard', grades: [['perfect']] })).toBe(false);
    expect(obey(f, { do: 'leave' })).toBe(true);
    expect(resultOf(f)).toMatchObject({ end: 'left', won: false });
    const a: Order = { do: 'hit', id: 0, at: 'mid', grades: THREE };
    const same = { grades: THREE, at: 'mid', do: 'hit', id: 0 } as Order;
    expect(goesOn([a], [same, { do: 'leave' }])).toBe(true);
    expect(goesOn([a], [{ ...a, at: 'left' } as Order])).toBe(false);
    expect(goesOn([a], [])).toBe(false);
  });
});
