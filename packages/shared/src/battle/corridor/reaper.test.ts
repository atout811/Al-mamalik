import { describe, expect, it } from 'vitest';
import type { Spot } from '../../config/den.ts';
import { crew, outcome, post, share, stands, tend, total, worth } from '../den/rules.ts';
import {
  coatsOf,
  DUEL,
  seeded,
  SQUADS,
  strike,
  total as men,
  type Duel,
  type Grade,
  type Squad,
} from '../scorpion/index.ts';
import { fight, lead, PLAYERS, triesFor, type Mind } from './bots.ts';
import { newBeast, newStage, type Bout, type Walk } from './engine.ts';
import { obey, replay, resultOf, start, VERSION, type Order, type Setup } from './orders.ts';
import {
  carve,
  crowd,
  gather,
  ground,
  harvest,
  REAPER,
  rest,
  rise,
  rising,
  saved,
  strikeAt,
  sweep,
  tended,
  took,
  wake,
  type Court,
  type Graves,
} from './reaper.ts';

const { average, sleeper } = PLAYERS;
const TRIO: Squad[] = ['sanad', 'haddam', 'watar'];
const EVEN = share(TRIO, 100);
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const NONE: Grade[] = ['miss', 'miss', 'miss'];
/** Not everyone who fell can still be helped. */
const helped = (n: number) => Math.floor(n * DUEL.wounded);
const setup = (n: number, more: Partial<Setup> = {}): Setup => ({
  version: VERSION,
  power: 'reaper',
  stage: n,
  troops: EVEN,
  ...more,
});
const stage = (n = 0): Walk<Graves> => start(setup(n), 3).walk as Walk<Graves>;
const beast = (): Bout<Court> => start(setup(4, { coats: coatsOf(0) }), 3).bout as Bout<Court>;
const lying = ({ x, d }: Walk<Graves>, at: Spot) => x.lie[at] + (d.fallen?.[at] ?? 0);
/** So many of his men fall to a blow of that post. */
function lose(w: Walk<Graves>, at: Spot, n: number): void {
  const t = w.d.troops[0];
  if (t) t.men -= n;
  w.d.wounded += n * DUEL.wounded;
  took(w, { spot: at } as never);
}
const wins = (army: typeof EVEN, n: number, mind: Mind, fights: number): number =>
  Array.from({ length: fights }, (_, i) =>
    fight(army, n, average, mind, 1 + i * 7919, {
      power: 'reaper',
      ...(n === 4 ? { coats: coatsOf(i % 6) } : {}),
    }),
  ).filter((f) => f.won).length / fights;

describe('the fallen on a stage of the reaper path', () => {
  it('leaves whoever fell at his post for a round, and then he stands there again', () => {
    const w = stage();
    const { d, x } = w;
    const before = crew(post(d, 'mid'));
    strikeAt(w, { do: 'hit', id: 1, at: 'mid', grades: THREE });
    const dead = lying(w, 'mid');
    // Of his own, those the gate's stones fell on.
    const mine = x.taken.mid;
    expect(dead).toBeGreaterThan(3);
    expect(d.felled).toBe(0);
    expect(rise(w)).toEqual([]);
    expect(rising(w, 'mid')).toBe(dead + mine);
    expect(rise(w)).toEqual([{ from: 'mid', to: 'mid', men: dead + mine, mine }]);
    expect(crew(post(d, 'mid'))).toBe(before + mine);
    expect(x.pale.mid).toBe(dead + mine);
    expect(rising(w, 'mid')).toBe(0);
  });

  it('takes his own men as well, unless somebody gets them up before', () => {
    const w = stage();
    lose(w, 'left', 8);
    rise(w);
    expect(w.x.held.left).toBe(8);
    for (let n = 0; n < 3; n++) expect(tend(w.d, 0)).toBe(true);
    tended(w);
    expect(w.x.held.left).toBe(5);
    const bandits = crew(post(w.d, 'left'));
    expect(rise(w)).toEqual([{ from: 'left', to: 'left', men: 5, mine: 5 }]);
    expect(crew(post(w.d, 'left'))).toBe(bandits + 5);
    // They are not his any more.
    while (tend(w.d, 0));
    expect(total(w.d)).toBeLessThanOrEqual(95);
  });

  it('gives all who lie at a broken post to him: the dead run at the middle, his own come back', () => {
    const w = stage();
    const { d, x } = w;
    x.lie.left = 6;
    x.held.left = 4;
    const [t] = d.troops;
    if (t) t.men -= 4;
    d.wounded += 4 * DUEL.wounded;
    x.men = total(d);
    const { life } = post(d, 'mid');
    post(d, 'left').life = 0;
    const [laid] = rest(w);
    expect(laid).toMatchObject({ spot: 'left', foes: 6, mine: helped(4) });
    expect(laid?.rush).toEqual({ at: 'mid', damage: 6 * REAPER.stage.rush });
    expect(post(d, 'mid').life).toBe(life - 6 * REAPER.stage.rush);
    expect(d.ghosts).toBe(6);
    expect(d.felled).toBe(6);
    expect(total(d)).toBe(96 + helped(4));
    expect(rest(w)).toEqual([]);
    expect(rise(w)).toEqual([]);
  });

  it('is won when the middle breaks', () => {
    const w = stage();
    post(w.d, 'mid').life = 1;
    strikeAt(w, { do: 'hit', id: 1, at: 'mid', grades: THREE });
    expect(stands(post(w.d, 'mid'))).toBe(false);
    expect(outcome(w.d)).toBe('won');
  });

  it('counts on the second stage only those who do not get up with them any more', () => {
    const w = stage(1);
    strikeAt(w, { do: 'hit', id: 1, at: 'left', grades: THREE });
    const dead = lying(w, 'left');
    expect(w.d.felled).toBe(0);
    post(w.d, 'left').life = 0;
    rest(w);
    expect(w.d.felled).toBe(dead);
  });

  it('sends the risen of the third stage to their chief', () => {
    const w = stage(2);
    w.x.lie.right = 5;
    const before = crew(post(w.d, 'mid'));
    expect(rise(w)).toEqual([{ from: 'right', to: 'mid', men: 5, mine: 0 }]);
    expect(crew(post(w.d, 'mid'))).toBe(before + 5);
    w.d.flee = 0;
    expect(outcome(w.d)).toBe('fled');
  });

  it('gets three up for every two on the fourth', () => {
    const w = stage(3);
    w.x.lie.mid = 6;
    expect(rising(w, 'mid')).toBe(9);
  });

  it('gives him one harvest: who lies there and who stands there get up with him', () => {
    const w = stage(3);
    const { d, x } = w;
    d.raised = ['left'];
    x.lie.left = 5;
    const stood = crew(post(d, 'left'));
    const h = harvest(w, 'left', THREE);
    expect(h.men).toBe(5 + Math.round(stood * REAPER.stage.reaps));
    expect(crew(post(d, 'left'))).toBe(stood - h.men + 5);
    expect(d.ghosts).toBe(h.men);
    expect(h.rush?.damage).toBe(h.men * REAPER.stage.rush);
    expect(d.stopped).toBe(true);
    const e = stage(3);
    e.d.raised = ['left'];
    expect(harvest(e, 'left', NONE)).toEqual({ men: 0, rush: null });
    expect(e.d.stopped).toBe(false);
  });

  it('lets no squad strike harder for being more than there is room for', () => {
    const at = (troops: typeof EVEN) =>
      worth((start(setup(0, { troops }), 3).walk as Walk).d, 0, 'mid', 1).damage;
    expect(at(share(['sakhr'], 100))).toBe(at(share(['sakhr', 'sanad'], 100)));
    // Nowhere else.
    expect(newStage(REAPER, EVEN, 0, 3).room).toBeUndefined();
    expect(newStage(REAPER, EVEN, 0, 3).fallen).toBeUndefined();
  });
});

describe('the stages are won by whoever looks at who will get up', () => {
  const KINDS: readonly Squad[][] = [
    TRIO,
    ['sanad', 'sakhr', 'haddam', 'barq'],
    ['sanad', 'sakhr', 'haddam', 'barq', 'balsam'],
    [...SQUADS],
  ];
  for (const n of [0, 1, 2, 3])
    it(`stage ${n + 1}`, () => {
      const mean = (mind: Mind) =>
        KINDS.reduce((sum, k) => sum + wins(share(k, 100), n, mind, 10), 0) / KINDS.length;
      const watches = mean('watches');
      expect(watches).toBeGreaterThan(0.5);
      expect(mean('blind')).toBeLessThan(Math.min(0.25, watches - 0.2));
      expect(mean('random')).toBeLessThan(0.2);
    });
  it('mostly loses with a single kind', () => {
    const alone = SQUADS.filter((s) => s !== 'balsam');
    const won = alone.reduce((sum, s) => sum + wins(share([s], 100), 3, 'watches', 12), 0) / alone.length;
    expect(won).toBeLessThan(0.3);
  });
});

describe('the beast of the reaper', () => {
  const hit = (h: Bout<Court>, squad: Squad = 'watar') =>
    carve(h, { do: 'hit', squad, limb: h.d.raised, grades: THREE });

  it('has risen dead before the limb it holds up, who keep the blow off and fall to it', () => {
    const h = beast();
    const { raised } = h.d;
    const { guard } = h.x;
    expect(guard).toBe(REAPER.beast.guard);
    const open = strike(newBeast(REAPER, EVEN, coatsOf(0), seeded(3)) as Duel, 'watar', raised, THREE).damage;
    const a = hit(h);
    expect(a.kills).toBeGreaterThan(8);
    expect(a.damage).toBeLessThan(open * 0.5);
    expect(h.x).toMatchObject({ guard: guard - a.kills, fresh: a.kills });
  });

  it('gets them up again a round later, and wakes a few more', () => {
    const h = beast();
    const { kills } = hit(h);
    const left = h.x.guard;
    expect(gather(h)).toMatchObject({ up: REAPER.beast.wakes, mine: 0 });
    expect(h.x).toMatchObject({ lie: kills, fresh: 0 });
    gather(h);
    expect(h.x.guard).toBe(Math.min(REAPER.beast.most, left + 2 * REAPER.beast.wakes + kills));
  });

  it('strikes harder for those who stand before it, and his own fallen join them', () => {
    const h = beast();
    const more = crowd(h, 10);
    expect(more).toBe(Math.round(10 * REAPER.beast.guard * REAPER.beast.joins));
    expect(men(h.d)).toBe(100 - more);
    expect(h.x.taken).toBe(10 + more);
    gather(h);
    expect(gather(h).mine).toBe(10 + more);
  });

  it('loses the ground when none of them stands: whoever lies there gets up with him', () => {
    const h = beast();
    expect(ground(h)).toBeNull();
    h.x.guard = 0;
    h.x.lie = 7;
    h.x.fresh = 5;
    h.x.held = 4;
    h.d.men.haddam -= 4;
    h.d.wounded = 4 * DUEL.wounded;
    h.x.men = men(h.d);
    const before = h.d.health;
    expect(ground(h)).toEqual({ dead: 12, mine: helped(4), damage: 12 * REAPER.beast.turns });
    expect(h.d.health).toBe(before - 12 * REAPER.beast.turns);
    expect(men(h.d)).toBe(96 + helped(4));
    expect(h.x).toMatchObject({ lie: 0, fresh: 0, held: 0 });
    // It never ends the fight by itself.
    h.d.health = 3;
    h.x.lie = 9;
    ground(h);
    expect(h.d.health).toBe(1);
  });

  it('does not get those whom Balsam got up', () => {
    const h = beast();
    h.x.held = 5;
    h.x.men = men(h.d) - 3;
    saved(h);
    expect(h.x.held).toBe(2);
  });

  it('lifts the scythe once it rages, a whole round before it falls', () => {
    const h = beast();
    expect(wake(h)).toBe(false);
    h.d.health = 100;
    expect(wake(h)).toBe(true);
    h.x.guard = 2;
    h.x.fresh = 4;
    h.x.taken = 3;
    expect(gather(h)).toEqual({
      up: 4 + 3 + REAPER.beast.wakes + REAPER.beast.harvest,
      mine: 3,
      scythe: true,
    });
    expect(h.x).toMatchObject({ lie: 0, held: 0, scythe: 'spent' });
    expect(wake(h)).toBe(false);
  });

  it('gives him one harvest of its whole guard', () => {
    const h = beast();
    const before = h.d.health;
    const s = sweep(h, THREE);
    expect(s.dead).toBe(REAPER.beast.guard);
    expect(h.x.guard).toBe(0);
    expect(h.d.health).toBe(before - s.damage);
    expect(h.d.stopped).toBe(true);
    expect(sweep(beast(), NONE)).toEqual({ dead: 0, damage: 0 });
  });

  it('falls to a watchful player in a try or two, later to one who strikes by habit', () => {
    const tries = (mind: Mind) =>
      Array.from({ length: 30 }, (_, i) => triesFor(EVEN, i % 6, average, mind, 1 + i, 'reaper')).reduce(
        (n, k) => n + k,
        0,
      ) / 30;
    expect(tries('watches')).toBeLessThan(2);
    expect(tries('blind')).toBeGreaterThan(tries('watches'));
    expect(fight(EVEN, 4, sleeper, 'random', 5, { power: 'reaper' }).won).toBe(false);
  });
});

describe('a fight on the reaper path as orders', () => {
  it('is the same fight when it is played again, at every stage', () => {
    for (const n of [0, 1, 2, 3, 4])
      for (const troops of [EVEN, share(SQUADS, 100)]) {
        const s = setup(n, { troops, ...(n === 4 ? { coats: coatsOf(2), health: 420 } : {}) });
        const { orders, result } = lead(s, 77 + n, average, 'watches', seeded(5));
        // As it comes back from the database.
        const again = replay(JSON.parse(JSON.stringify(s)) as Setup, 77 + n, orders);
        expect(resultOf(again)).toEqual(result);
        // Half of it is a fight that goes on from there, and it remembers the same dead.
        const half = replay(s, 77 + n, orders.slice(0, 5));
        for (const o of orders.slice(5)) expect(obey(half, o)).toBe(true);
        expect(resultOf(half)).toEqual(result);
        expect((half.walk ?? half.bout)?.x).toEqual((again.walk ?? again.bout)?.x);
        expect(JSON.parse(JSON.stringify(half.walk?.x ?? null))).toEqual(half.walk?.x ?? null);
      }
  });
  it('gives his own harvest once, and only where there is one', () => {
    const own: Order = { do: 'own', at: 'mid', grades: THREE };
    expect(obey(start(setup(0), 1), own)).toBe(false);
    const f = start(setup(3), 1);
    expect(obey(f, { ...own, at: 'tail' })).toBe(false);
    expect(obey(f, own)).toBe(true);
    expect(obey(f, own)).toBe(false);
    const b = start(setup(4), 1);
    const at = b.bout?.d.raised ?? null;
    expect(obey(b, { ...own, at })).toBe(true);
    expect(obey(b, { ...own, at })).toBe(false);
  });
});
