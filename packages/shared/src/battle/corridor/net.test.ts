import { describe, expect, it } from 'vitest';
import { crew, outcome, post, share, troop, type Raid } from '../den/rules.ts';
import type { Onset, Spot } from '../../config/den.ts';
import { coatsOf, DUEL, off, seeded, SQUADS, type Duel, type Grade, type Squad } from '../scorpion/index.ts';
import { fight, lead, PLAYERS, type Mind } from './bots.ts';
import { newBeast, newStage, obeyStage, startStage, type Walk } from './engine.ts';
import { net, WAYS } from './index.ts';
import { obey, replay, resultOf, start, VERSION, type Order, type Setup } from './orders.ts';

const {
  NET,
  allHeld,
  bind,
  caught,
  mend,
  netFalls,
  newSnares,
  noWebs,
  ownNet,
  ownWeb,
  spin,
  stepsIn,
  stickTo,
  sticks,
  stuck,
  thrownAt,
  trip,
} = net;
type Snares = net.Snares;
const FIRST = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'sakhr', men: 20 },
  { squad: 'watar', men: 20 },
] as const;
const [SANAD, HADDAM, , WATAR] = [0, 1, 2, 3];
const way = WAYS.net as NonNullable<typeof WAYS.net>;
const { average } = PLAYERS;
const ARMIES: Squad[][] = [
  ['sanad', 'haddam', 'watar'],
  ['sanad', 'sakhr', 'haddam', 'watar'],
  ['sanad', 'sakhr', 'haddam', 'barq', 'balsam'],
  [...SQUADS],
];
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const setup = (n: number, more: Partial<Setup> = {}): Setup => ({
  version: VERSION,
  power: 'net',
  stage: n,
  troops: FIRST,
  ...more,
});
/** A stage with one net, here and nowhere else. */
const scene = (at: Spot | null = 'mid', n = 0): { d: Raid; x: Snares } => {
  const d = newStage(NET, FIRST, n, 3);
  const x = newSnares(d, n);
  return { d, x: { ...x, nets: at ? [at] : [], fake: null } };
};
const walk = (at: Spot | null = 'mid', n = 0): Walk<Snares> => {
  const w = startStage(way, setup(n), 3) as Walk<Snares>;
  w.x.nets = at ? [at] : [];
  return w;
};
const hit = (id: number, at: Spot): Order => ({
  do: 'hit',
  id,
  at,
  grades: id === WATAR ? ['perfect'] : THREE,
});

describe('a net on the ground', () => {
  it('lies before one post, or two in the house of nets, with a false trace beside it later', () => {
    for (let seed = 1; seed < 30; seed++)
      NET.stages.forEach((row, n) => {
        const x = newSnares(newStage(NET, FIRST, n, seed), n);
        expect(new Set(x.nets).size).toBe(row.nets);
        expect(x.fake === null).toBe(!row.fake);
        if (x.fake) expect(x.nets).not.toContain(x.fake);
      });
  });

  it('catches the squad that walks in: no blow, a few fall, and somebody else stands in front', () => {
    const { d, x } = scene();
    d.lead = HADDAM;
    const { life } = post(d, 'mid');
    expect(stepsIn(d, x, SANAD, 'mid')).toBe(true);
    expect(caught(d, x, SANAD, 'mid').damage).toBe(0);
    expect(post(d, 'mid').life).toBe(life);
    expect(troop(d, SANAD).men).toBe(30 - Math.ceil(30 * NET.stage.hurt));
    expect(d.lead).toBe(HADDAM);
    expect(x.nets).toEqual([]);
    expect(x.where[SANAD]).toBe('mid');
  });

  it('holds them for two of his turns, and lies somewhere again after one without', () => {
    const w = walk();
    const may = () => way.stage.may?.(w, SANAD);
    caught(w.d, w.x, SANAD, 'mid');
    const nets: number[] = [];
    const free: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      w.d.turn += 1;
      mend(w.d, 0, w.x);
      nets.push(w.x.nets.length);
      free.push(may());
    }
    expect(nets).toEqual([0, 1, 1]);
    expect(free).toEqual([false, false, true]);
  });

  it('is nothing to those who strike from afar, or somewhere else', () => {
    const { d, x } = scene();
    expect(stepsIn(d, x, WATAR, 'mid')).toBe(false);
    expect(stepsIn(d, x, SANAD, 'left')).toBe(false);
  });

  it('catches the bandits who run out over it: they fall, they do not strike, and they sit there', () => {
    const { d, x } = scene();
    d.raised = ['mid'];
    const before = post(d, 'mid').men;
    const t = trip(d, x);
    expect(t).toEqual({ at: 'mid', foes: Math.ceil(before * NET.stage.fells) });
    expect(crew(post(d, 'mid'))).toBe(before - (t?.foes ?? 0));
    expect(d).toMatchObject({ raised: [], stopped: true, open: 'mid' });
    expect(x).toMatchObject({ tied: 'mid', nets: [] });
  });

  it('does nothing to those who throw from where they stand', () => {
    const { d, x } = scene('left');
    for (const onset of ['rocks', 'arrows'] as Onset[]) {
      post(d, 'left').onset = onset as never;
      d.raised = ['left'];
      expect(trip(d, x)).toBe(null);
    }
  });

  it('follows him on the second stage', () => {
    const { d, x } = scene('left', 1);
    x.last = 'right';
    mend(d, 1, x);
    expect(x.nets).toEqual(['right']);
  });

  it('lets one squad cut itself out when nobody else is left, and that is its turn', () => {
    const w = walk(null);
    w.x.held = w.d.troops.map(() => 2);
    expect(allHeld(w.d, w.x)).toBe(true);
    const { life } = post(w.d, 'mid');
    expect(obeyStage(way, w as Walk, hit(HADDAM, 'mid') as never)).toBe(true);
    expect(post(w.d, 'mid').life).toBe(life);
    expect(w.x.held[HADDAM]).toBe(0);
  });
});

describe('a net in their hands', () => {
  const shot = (raised: Spot[]) => {
    const w = walk();
    w.d.raised = raised;
    expect(obeyStage(way, w as Walk, hit(WATAR, 'mid') as never)).toBe(true);
    return w;
  };
  const round = (w: Walk<Snares>) =>
    w.d.theirs && obeyStage(way, w as Walk, { do: 'guard', grades: [THREE, THREE, THREE] });

  it('is there once somebody has struck over it from afar', () => {
    const w = shot(['left']);
    expect(post(w.d, 'mid').life).toBeLessThan(post(w.d, 'mid').full);
    round(w);
    expect(w.x).toMatchObject({ up: 'mid', nets: [] });
  });

  it('stays on the ground long enough for the ones who run out over it', () => {
    const w = shot(['mid']);
    round(w);
    expect(w.x).toMatchObject({ up: null, tied: 'mid' });
  });

  it('comes down on the next who strike there from afar, and is nothing to those who walk in', () => {
    const w = shot(['left']);
    round(w);
    expect(stepsIn(w.d, w.x, SANAD, 'mid')).toBe(false);
    expect(thrownAt(w.d, w.x, SANAD, 'mid')).toBe(false);
    expect(thrownAt(w.d, w.x, WATAR, 'left')).toBe(false);
    expect(thrownAt(w.d, w.x, WATAR, 'mid')).toBe(true);
    const { life } = post(w.d, 'mid');
    expect(obeyStage(way, w as Walk, hit(WATAR, 'mid') as never)).toBe(true);
    expect(post(w.d, 'mid').life).toBe(life);
    expect(w.x.held[WATAR]).toBeGreaterThan(0);
    // In its own row, not before the post.
    expect(w.x.where[WATAR]).toBe(null);
    expect(w.x.up).toBe(null);
  });

  it('lies on the ground again a turn later', () => {
    const w = shot(['left']);
    round(w);
    w.d.turn += 1;
    mend(w.d, 0, w.x);
    expect(w.x.up).toBe(null);
    expect(w.x.nets).toHaveLength(1);
  });
});

describe('his own net', () => {
  it('takes the blow of a post and lays it open, if two of three pegs hold', () => {
    const { d } = scene(null, 3);
    d.raised = ['mid', 'left'];
    expect(ownNet(d, 'mid', ['perfect', 'miss', 'miss'])).toBe(false);
    expect(d.raised).toEqual(['mid', 'left']);
    expect(ownNet(d, 'mid', ['perfect', 'ok', 'miss'])).toBe(true);
    expect(d).toMatchObject({ raised: ['left'], open: 'mid', netted: 'mid', stopped: false });
  });
  it('is given once, and only where there is one', () => {
    const own: Order = { do: 'own', at: 'mid', grades: THREE };
    expect(obey(start(setup(0), 1), own)).toBe(false);
    for (const n of [3, 4]) {
      const f = start(setup(n), 1);
      const at = f.bout ? f.bout.d.raised : 'mid';
      expect(obey(f, { ...own, at })).toBe(true);
      expect(obey(f, { ...own, at })).toBe(false);
    }
  });
});

describe('the beast of the nets', () => {
  const duel = (): Duel => newBeast(NET, FIRST, coatsOf(0), seeded(3));

  it('spins over what she holds up, and aims at somebody every other round', () => {
    const d = duel();
    const x = noWebs();
    const aims = Array.from({ length: 4 }, () => {
      spin(d, x, seeded(1));
      return !!x.aim;
    });
    expect(x.web).toBe(d.raised);
    expect(aims).toEqual([false, true, false, true]);
  });

  it('holds whoever walks into the net on her limb, and not those who strike from afar', () => {
    const d = duel();
    const x = { ...noWebs(), web: d.raised };
    expect(sticks(x, 'watar', d.raised)).toBe(false);
    expect(sticks(x, 'haddam', d.raised)).toBe(true);
    const { health } = d;
    stickTo(d, x, 'haddam', d.raised as never);
    expect(d.health).toBe(health);
    expect(d.men.haddam).toBe(30 - Math.ceil(30 * NET.beast.hurt));
    expect(stuck(x, 'haddam')).toBe(true);
    expect(x.web).toBe(null);
  });

  it('throws at a squad: it misses the ones who ran out at her, and nobody else', () => {
    const fall = (aim: Squad, out: Squad | null, stopped = false) => {
      const d = duel();
      d.stopped = stopped;
      return netFalls(d, { ...noWebs(), aim, out });
    };
    expect(fall('haddam', 'haddam')).toBe(null);
    expect(fall('haddam', 'watar')).toBe(Math.ceil(30 * NET.beast.hurt));
    expect(fall('watar', 'watar')).toBe(Math.ceil(20 * NET.beast.hurt));
    expect(fall('haddam', 'watar', true)).toBe(null);
  });

  it('is caught herself when the limb in the net is held', () => {
    const d = duel();
    const limb = d.raised as NonNullable<Duel['raised']>;
    const x = { ...noWebs(), web: limb };
    const { layers } = d.parts[limb];
    expect(ownWeb(d, x, null)).toBe(0);
    expect(ownWeb(d, x, limb)).toBe(NET.beast.held);
    expect(d.health).toBe(DUEL.health - NET.beast.held);
    expect(d.parts[limb].layers).toBe(Math.max(0, layers - 1));
    expect(off(d, limb) || x.web === null).toBe(true);
  });

  it('loses her turn under his net, which never ends the fight', () => {
    const d = duel();
    expect(bind(d, d.raised, THREE)).toBe(3 * NET.beast.power.each.perfect);
    expect(d).toMatchObject({ stopped: true, open: d.raised });
    d.health = 10;
    bind(d, d.raised, THREE);
    expect(d.health).toBe(1);
  });
});

describe('a fight on the net path as orders', () => {
  it('is the same fight when it is played again, at every stage', () => {
    for (const n of [0, 1, 2, 3, 4])
      for (const mind of ['watches', 'random'] as Mind[]) {
        const s = setup(n, n === 4 ? { coats: coatsOf(2), health: 420 } : {});
        const { orders, result } = lead(s, 77 + n, average, mind, seeded(5));
        const again = replay(JSON.parse(JSON.stringify(s)) as Setup, 77 + n, orders);
        expect(resultOf(again)).toEqual(result);
        // Half of it goes on from there, as it was kept.
        const half = replay(s, 77 + n, JSON.parse(JSON.stringify(orders.slice(0, 5))) as Order[]);
        for (const o of orders.slice(5)) expect(obey(half, o)).toBe(true);
        expect(resultOf(half)).toEqual(result);
        expect(JSON.stringify(half.walk ?? half.bout)).toBe(JSON.stringify(again.walk ?? again.bout));
      }
  });

  it('never leaves him without anything to do', () => {
    for (let seed = 1; seed < 40; seed++) {
      const w = startStage(way, setup(3), seed) as Walk<Snares>;
      for (let i = 0; i < 40 && !outcome(w.d); i++) {
        if (w.d.theirs) {
          expect(obeyStage(way, w as Walk, { do: 'guard', grades: [] })).toBe(true);
          continue;
        }
        const at = w.x.nets[0] ?? 'mid';
        const spot = post(w.d, at).life > 0 ? at : 'mid';
        const id = [SANAD, HADDAM, WATAR].find((k) => (w.d.troops[k]?.men ?? 0) > 0 && way.stage.may?.(w, k));
        if (id === undefined) break;
        expect(obeyStage(way, w as Walk, hit(id, spot) as never)).toBe(true);
      }
    }
  });
});

describe('who gets through', () => {
  const won = (army: readonly Squad[], n: number, mind: Mind, fights = 24) =>
    Array.from({ length: fights }, (_, i) =>
      fight(share(army, NET.squad * 3 + 1), n, average, mind, 1 + i * 7919, {
        power: 'net',
        ...(n === 4 ? { coats: coatsOf(i % 6) } : {}),
      }),
    ).filter((f) => f.won).length / fights;
  const mean = (n: number, mind: Mind) => ARMIES.reduce((sum, a) => sum + won(a, n, mind), 0) / ARMIES.length;

  it('is whoever reads the signs, at every step', () => {
    for (const n of [0, 1, 2, 3, 4]) {
      const watches = mean(n, 'watches');
      expect(watches).toBeGreaterThan(0.55);
      expect(watches).toBeGreaterThan(mean(n, 'blind') + 0.2);
      expect(won(ARMIES[1] as Squad[], n, 'random')).toBeLessThan(0.2);
    }
  });
  it('is not an army of one kind in the house of nets, nor before the beast', () => {
    for (const s of ['sanad', 'haddam', 'barq', 'watar', 'shoela', 'sakhr'] as Squad[])
      for (const n of [3, 4]) expect(won([s], n, 'watches')).toBeLessThan(0.6);
  });
});
