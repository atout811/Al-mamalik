import { describe, expect, it } from 'vitest';
import { crew, outcome, post, share, SQUADS, stands, total, type Muster } from '../den/rules.ts';
import type { Spot } from '../../config/den.ts';
import { coatsOf, DUEL, seeded, total as men, type Grade, type Squad } from '../scorpion/index.ts';
import { DOME } from '../../config/corridorDome.ts';
import { fight, lead, PLAYERS, triesFor, type Mind } from './bots.ts';
import { close, domed, gather, onward, rung, sheltered, wake, type Domes, type Shell } from './dome.ts';
import { obeyBeast, obeyStage, startBeast, startStage, type Bout, type Walk } from './engine.ts';
import { obey, replay, resultOf, start, VERSION, type Order, type Setup } from './orders.ts';
import { wayOf } from './ways.ts';

const FIRST: Muster = [
  { squad: 'sanad', men: 30 },
  { squad: 'haddam', men: 30 },
  { squad: 'watar', men: 20 },
  { squad: 'balsam', men: 20 },
];
/** Nobody who gets the fallen up again. */
const TRIO = share(['haddam', 'sakhr', 'watar'], 100);
const SURE: Grade[] = ['perfect', 'perfect', 'perfect'];
const { average, sleeper } = PLAYERS;
const way = wayOf('dome');
const setup = (stage: number, more: Partial<Setup> = {}): Setup => ({
  version: VERSION,
  power: 'dome',
  stage,
  troops: FIRST,
  ...more,
});
const walk = (stage = 0, seed = 3) => startStage(way, setup(stage), seed) as Walk<Domes>;
const hit = (w: Walk<Domes>, id: number, at: Spot) =>
  obeyStage(way, w, { do: 'hit', id, at, grades: id === 2 ? ['perfect'] : SURE });
const won = (army: Muster, stage: number, mind: Mind, n: number) =>
  Array.from({ length: n }, (_, i) =>
    fight(army, stage, average, mind, 1 + i * 7919, {
      power: 'dome',
      ...(stage === 4 ? { coats: coatsOf(i) } : {}),
    }),
  ).filter((f) => f.won).length / n;

describe('the dome over a stage', () => {
  it('stands over the middle first, and goes where he has just struck', () => {
    const w = walk();
    expect(w.x.at).toBe('mid');
    expect(hit(w, 1, 'left')).toBe(true);
    expect(w.x.at).toBe('left');
    expect(w.x.struck).toBeNull();
  });

  it('lets nothing in: the blow throws down some of those who gave it', () => {
    const w = startStage(way, setup(0, { troops: TRIO }), 3) as Walk<Domes>;
    const { life, men: guards } = post(w.d, 'mid');
    const before = total(w.d);
    w.d.raised = [];
    hit(w, 0, 'mid');
    expect(post(w.d, 'mid')).toMatchObject({ life, men: guards });
    expect(before - total(w.d)).toBe(rung(34));
    expect(w.d.turn).toBe(1);
    expect(w.x.at).toBe('mid');
  });

  it('leaves a post open that the right squad held, as in every den', () => {
    const w = walk();
    w.d.raised = ['right'];
    hit(w, 1, 'left');
    expect(w.d.theirs).toBe(true);
    obeyStage(way, w, { do: 'guard', grades: [['perfect']] });
    expect(w.d.open).toBe('right');
  });

  it('lets nothing out: whoever it closes over does not strike this turn', () => {
    const w = walk();
    w.d.raised = ['left', 'right'];
    hit(w, 2, 'left');
    expect(w.d.raised).toEqual(['right']);
    expect(w.d.theirs).toBe(true);
    const v = walk();
    v.d.raised = ['left'];
    hit(v, 2, 'left');
    // Their turn is gone, and the next round has begun.
    expect(v.d.theirs).toBe(false);
    expect(v.d.turn).toBe(1);
  });

  it('stays where it is while Balsam goes to the fallen', () => {
    const w = walk();
    w.d.wounded = 5;
    (w.d.troops[0] as { men: number }).men -= 5;
    expect(obeyStage(way, w, { do: 'heal', id: 3, men: [0, 0] })).toBe(true);
    expect(w.x.at).toBe('mid');
  });

  it('goes with the place that falls, and is no more where only one is left', () => {
    const w = walk();
    post(w.d, 'left').life = 1;
    hit(w, 1, 'left');
    expect(stands(post(w.d, 'left'))).toBe(false);
    expect(w.x.at).toBeNull();
    const v = walk();
    post(v.d, 'left').life = post(v.d, 'right').life = 0;
    v.x.at = null;
    v.x.struck = 'mid';
    close(v);
    expect(v.x.at).toBeNull();
  });

  it('brings more of them under the dome', () => {
    const w = walk(1);
    w.x.at = 'right';
    const before = crew(post(w.d, 'right'));
    expect(gather(w, 14)).toBe('right');
    expect(crew(post(w.d, 'right'))).toBe(before + 14);
    w.x.at = null;
    post(w.d, 'left').men = 2;
    expect(gather(w, 14)).toBe('left');
  });

  it('goes to the chief when a side falls, and shuts him in', () => {
    const w = walk(2);
    w.d.raised = ['mid'];
    post(w.d, 'left').life = 1;
    w.x.struck = 'left';
    post(w.d, 'left').life = 0;
    expect(close(w)).toMatchObject({ to: 'mid', crowned: true, shut: ['mid'] });
  });

  it('has a second one at its heart that walks by itself, until a side falls', () => {
    const w = walk(3);
    expect(['left', 'right']).toContain(w.x.roam);
    w.x.roam = 'left';
    expect(onward(w.d, w.x)).toBe('mid');
    hit(w, 1, 'left');
    expect(w.x).toMatchObject({ at: 'left', roam: 'mid' });
    expect(domed(w.x, 'left') && domed(w.x, 'mid')).toBe(true);
    expect(domed(w.x, 'right')).toBe(false);
    w.x.roam = 'right';
    expect(onward(w.d, w.x)).toBe('left');
    post(w.d, 'right').life = 0;
    expect(onward(w.d, w.x)).toBeNull();
  });

  it('gives him one of his own: their next blows hurt nobody', () => {
    const w = walk(3);
    expect(obeyStage(way, w, { do: 'own', at: 'mid', grades: SURE })).toBe(true);
    expect(obeyStage(way, w, { do: 'own', at: 'mid', grades: SURE })).toBe(false);
    w.d.raised = ['mid'];
    w.x.roam = 'right';
    hit(w, 2, 'right');
    const before = total(w.d);
    // It walked on over the left: the chief is free to strike.
    expect(w.d.theirs).toBe(true);
    obeyStage(way, w, { do: 'guard', grades: [] });
    expect(total(w.d)).toBe(before);
    expect(w.d.domed).toBe(false);
  });

  it('never leaves him without a turn to take', () => {
    for (let seed = 1; seed < 40; seed++) {
      const w = walk(3, seed);
      for (let i = 0; i < 60 && !outcome(w.d); i++)
        expect(
          w.d.theirs
            ? obeyStage(way, w, { do: 'guard', grades: [] })
            : obeyStage(way, w, {
                do: 'hit',
                id: w.d.troops.find((t) => t.men > 0 && t.squad !== 'balsam')?.id ?? 0,
                at: 'mid',
                grades: w.d.troops.find((t) => t.men > 0)?.squad === 'watar' ? ['ok'] : ['ok', 'ok', 'ok'],
              }),
        ).toBe(true);
      expect(outcome(w.d)).not.toBeNull();
    }
  });
});

describe('the dome on the beast', () => {
  const bout = (seed = 3) => startBeast(way, setup(4, { coats: coatsOf(0) }), seed) as Bout<Shell>;
  const strike = (h: Bout<Shell>, limb: 'tail' | 'claws' | 'belly', squad: Squad = 'haddam') =>
    obeyBeast(way, h, { do: 'hit', squad, limb, grades: squad === 'watar' ? ['ok'] : ['ok', 'ok', 'ok'] });

  it('lies on one limb while it holds up another, and every limb can be struck', () => {
    const h = bout();
    expect(h.x.at).not.toBeNull();
    expect(h.d.raised).not.toBe(h.x.at);
    for (const l of ['tail', 'claws', 'belly'] as const) expect(strike(bout(), l)).toBe(true);
  });

  it('closes over the limb he struck; had it meant that one, it strikes with the one that is free again', () => {
    const h = bout();
    const { raised } = h.d;
    const under = h.x.at;
    if (!raised || !under) throw new Error('no limb');
    strike(h, raised, 'watar');
    expect(h.x.at).toBe(raised);
    expect(h.d.raised).toBe(under);
    const v = bout();
    const third = (['tail', 'claws', 'belly'] as const).find((l) => l !== raised && l !== under);
    if (!third) throw new Error('no limb');
    strike(v, third, 'watar');
    expect(v.x.at).toBe(third);
    expect(v.d.raised).toBe(raised);
  });

  it('takes the whole blow', () => {
    const h = startBeast(way, setup(4, { troops: TRIO, coats: coatsOf(0) }), 3) as Bout<Shell>;
    const under = h.x.at;
    if (!under) throw new Error('no limb');
    const before = structuredClone({ health: h.d.health, part: h.d.parts[under], men: h.d.men.haddam });
    strike(h, under);
    expect(h.d.health).toBe(before.health);
    expect(h.d.parts[under]).toEqual(before.part);
    expect(h.d.men.haddam).toBe(before.men - rung(before.men));
    expect(h.x.at).toBe(under);
  });

  it('shuts it in once it rages, until a blow rings or it is held', () => {
    const h = bout();
    h.d.health = DUEL.health * 0.4;
    wake(h.d, h.x, h.rng);
    expect(h.x).toEqual({ at: null, shut: DOME.beast.shut, raged: true });
    expect(sheltered(h.x, 'tail')).toBe(true);
    strike(h, 'tail');
    expect(h.d.health).toBe(DUEL.health * 0.4);
    expect(h.x.shut).toBe(0);
    const v = bout();
    v.d.health = DUEL.health * 0.4;
    wake(v.d, v.x, v.rng);
    way.beast.met?.(v as never, 'tail');
    expect(v.x.shut).toBe(0);
    // Not a second time.
    wake(v.d, v.x, v.rng);
    expect(v.x.shut).toBe(0);
  });

  it('leaves him one of his own: its next blow hurts nobody', () => {
    const h = bout();
    obeyBeast(way, h, { do: 'own', at: h.d.raised, grades: SURE });
    strike(h, h.d.raised ?? 'tail', 'watar');
    const before = men(h.d);
    expect(obeyBeast(way, h, { do: 'guard', grades: [] })).toBe(true);
    expect(men(h.d)).toBe(before);
    expect(h.d.domed).toBeUndefined();
  });
});

describe('who gets through the corridor of the dome', () => {
  const armies = [
    share(['sanad', 'haddam', 'watar'], 100),
    share(['sanad', 'sakhr', 'haddam', 'watar'], 100),
    share(SQUADS, 100),
  ];
  it.each([0, 1, 2, 3])('stage %i: whoever watches the dome, and hardly anybody else', (stage) => {
    const all = (mind: Mind) => armies.reduce((n, a) => n + won(a, stage, mind, 12), 0) / armies.length;
    const watches = all('watches');
    expect(watches).toBeGreaterThan(0.5);
    expect(watches).toBeGreaterThan(all('blind') + 0.2);
    expect(all('random')).toBeLessThan(0.2);
  });
  it('the beast: a watchful player in one or two tries', () => {
    const tries = (mind: Mind) =>
      Array.from({ length: 12 }, (_, i) =>
        triesFor(armies[1] as Muster, i % 6, average, mind, 1 + i, 'dome'),
      ).reduce((n, k) => n + k, 0) / 12;
    expect(tries('watches')).toBeLessThan(2);
    expect(tries('blind')).toBeGreaterThan(tries('watches'));
    expect(fight(FIRST, 4, sleeper, 'random', 5, { power: 'dome' }).won).toBe(false);
  });
});

describe('a fight under the dome as orders', () => {
  it('is the same fight when it is played again, at every stage', () => {
    for (const n of [0, 1, 2, 3, 4]) {
      const s = setup(n, n === 4 ? { coats: coatsOf(2), health: 420 } : {});
      const { orders, result } = lead(s, 77 + n, average, 'watches', seeded(5));
      const again = replay(
        JSON.parse(JSON.stringify(s)) as Setup,
        77 + n,
        JSON.parse(JSON.stringify(orders)) as Order[],
      );
      expect(resultOf(again)).toEqual(result);
      const half = replay(s, 77 + n, orders.slice(0, 5));
      for (const o of orders.slice(5)) expect(obey(half, o)).toBe(true);
      expect(resultOf(half)).toEqual(result);
    }
  });
  it('gives his own dome once, and only where there is one', () => {
    const own: Order = { do: 'own', at: 'mid', grades: SURE };
    expect(obey(start(setup(0), 1), own)).toBe(false);
    const f = start(setup(3), 1);
    expect(obey(f, own)).toBe(true);
    expect(obey(f, own)).toBe(false);
  });
});
