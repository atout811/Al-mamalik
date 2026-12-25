import { describe, expect, it } from 'vitest';
import type { V6xType } from '../../config/battleSimHex.ts';
import { V6X_TYPES } from '../../config/battleSimHex.ts';
import { BEAST } from '../../config/beast.ts';
import {
  BeastFight,
  beastPlaces,
  replayBeastFight,
  type BeastAct,
  type BeastOrder,
  type BeastOrderRecord,
} from './live.ts';
import { BEAST_PLAYERS, playBeast, type BeastPlayer } from './players.ts';

const TEAM: readonly V6xType[] = ['shieldbearer', 'halberdier', 'cavalry', 'archer'];
const start = (units: readonly V6xType[] = TEAM, seed = 'a', health = 1e9) =>
  new BeastFight({ units, seed, health });
const until = (f: BeastFight, stop: () => boolean) => {
  while (!f.done && !stop()) f.step();
  return !f.done;
};
type Of<K extends BeastAct['kind']> = Extract<BeastAct, { kind: K }>;
/** Runs to the start of her first blow of a kind. */
const warned = <K extends BeastAct['kind']>(f: BeastFight, kind: K): Of<K> => {
  expect(until(f, () => f.log.beast.acts.at(-1)?.kind === kind)).toBe(true);
  return f.log.beast.acts.at(-1) as Of<K>;
};
const run = (f: BeastFight, tick: number) => until(f, () => f.tick >= tick);

describe('orders', () => {
  it('moves a squad where it is sent and lets it stand there', () => {
    const f = start();
    expect(f.order(2, { kind: 'move', x: 340, y: 400 })).toBe(true);
    run(f, 30);
    const s = f.view()[2];
    expect(Math.hypot((s?.x ?? 0) - 340, (s?.y ?? 0) - 400)).toBeLessThan(12);
    expect(s?.goal).toBeNull();
  });

  it('nobody hurts her until told to attack', () => {
    const f = start(['shieldbearer', 'halberdier', 'cavalry', 'swordsman']);
    run(f, 30);
    expect(f.log.beast.damage).toBe(0);
    f.order(2, { kind: 'attack', side: 'front' });
    run(f, 120);
    expect(f.log.beast.byUnit.cavalry).toBeGreaterThan(0);
  });

  it('keeps a skill back until its time has passed', () => {
    const f = start();
    expect(f.order(0, { kind: 'skill' })).toBe(true);
    expect(f.order(0, { kind: 'skill' })).toBe(false);
    run(f, BEAST.skills.shieldbearer.again + 1);
    expect(f.view()[0]?.wait).toBe(0);
  });

  it('takes no orders for a squad that is not there or after the end', () => {
    const f = start();
    expect(f.order(9, { kind: 'skill' })).toBe(false);
    until(f, () => false);
    expect(f.order(0, { kind: 'move', x: 1, y: 1 })).toBe(false);
  });

  it('every kind has a place inside the field, fighters before shooters', () => {
    for (const p of beastPlaces(V6X_TYPES)) {
      expect(p.x).toBeGreaterThan(20);
      expect(p.x).toBeLessThan(380);
    }
    const [shield, , , archer] = beastPlaces(TEAM);
    expect(shield?.y).toBeLessThan(archer?.y ?? 0);
  });
});

describe('pointed skills', () => {
  it('fire falls where it is pointed, and no further than the arm reaches', () => {
    const f = start(['sapper', 'archer', 'cavalry', 'hakim']);
    const s = f.view()[0];
    if (!s) throw new Error('no squad');
    f.order(0, { kind: 'skill', at: { x: s.x + 60, y: s.y - 80 } });
    expect(f.log.beast.fires[0]).toMatchObject({ x: Math.round(s.x + 60), y: Math.round(s.y - 80) });
    const far = f.spot(0, { x: s.x, y: s.y - 1000 });
    expect(s.y - far.y).toBeLessThanOrEqual(BEAST.fire.reach);
  });

  it('a cure goes to the squad it is pointed at, and to nobody else', () => {
    const f = start(['shieldbearer', 'cavalry', 'archer', 'hakim']);
    f.order(3, { kind: 'move', x: 200, y: 360 });
    run(f, 25);
    const [a] = f.view();
    if (!a) throw new Error('no squad');
    expect(f.order(3, { kind: 'skill', at: { x: a.x + 10, y: a.y } })).toBe(true);
    expect(f.log.beast.cures.map((c) => c.squad)).toEqual([0]);
  });

  it('a cure pointed at nobody is not spent', () => {
    const f = start(['shieldbearer', 'cavalry', 'archer', 'hakim']);
    expect(f.order(3, { kind: 'skill', at: { x: 20, y: 20 } })).toBe(false);
    expect(f.view()[3]?.wait).toBe(0);
  });
});

describe('fire, arrows and charge', () => {
  const near = (units: readonly V6xType[]) => {
    const f = start(units, 'n');
    f.order(0, { kind: 'move', x: 200, y: 300 });
    run(f, 26);
    return f;
  };

  it('fire on her burns her, and fire beside her does not', () => {
    const burnt = (at: { x: number; y: number }) => {
      const f = near(['sapper', 'shieldbearer', 'halberdier', 'hakim']);
      const before = f.log.beast.damage;
      f.order(0, { kind: 'skill', at });
      f.step();
      return f.log.beast.damage - before;
    };
    expect(burnt({ x: 200, y: 150 })).toBeGreaterThan(0);
    expect(burnt({ x: 200, y: 400 })).toBe(0);
  });

  it('arrows fall where they are pointed, once, when their flight is over', () => {
    const f = near(['archer', 'shieldbearer', 'halberdier', 'hakim']);
    f.order(0, { kind: 'skill', at: { x: 200, y: 160 } });
    const before = f.log.beast.byUnit.archer;
    const [rain] = f.log.beast.rains;
    run(f, (rain?.until ?? 0) - 1);
    expect(f.log.beast.byUnit.archer).toBe(before);
    f.step();
    expect(f.log.beast.byUnit.archer).toBeGreaterThan(before);
  });

  it('a charge pointed at her side goes round to that side', () => {
    const f = start(['cavalry', 'shieldbearer', 'archer', 'hakim']);
    const at = { x: BEAST.home.x + 80, y: BEAST.home.y };
    expect(f.chargePath(0, at).length).toBeGreaterThan(1);
    f.order(0, { kind: 'skill', at });
    run(f, 40);
    const s = f.view()[0];
    expect(f.sideOf(s?.x ?? 0, s?.y ?? 0)).toBe('right');
  });

  it('a charge tramples the young in its way', () => {
    const left = (charge: boolean) => {
      const f = start(['cavalry', 'shieldbearer', 'archer', 'hakim'], 'y');
      warned(f, 'brood');
      const [b] = f.log.beast.frames.at(-1)?.brood ?? [];
      if (!b || !f.view()[0]?.n) throw new Error('no young');
      const at = { x: b[1] + 30, y: b[2] };
      f.order(0, charge ? { kind: 'skill', at } : { kind: 'move', ...at });
      run(f, f.tick + 14);
      return f.log.beast.frames.at(-1)?.brood.reduce((n, g) => n + g[3], 0) ?? 0;
    };
    expect(left(true)).toBeLessThan(left(false));
  });
});

describe('her blows', () => {
  it('are all announced at least two seconds ahead', () => {
    const { log } = playBeast(BEAST_PLAYERS.good, TEAM, 'warn', 1e9);
    for (const a of log.beast.acts) {
      if (a.kind === 'brood') continue;
      const warning = a.kind === 'dive' ? a.up - a.tick : a.tick - a.from;
      expect(warning).toBeGreaterThanOrEqual(20);
    }
  });

  it('miss a squad that leaves the marked ground', () => {
    const f = start(['cavalry', 'archer', 'swordsman', 'sapper'], 'b');
    const a = warned(f, 'sting');
    f.view().forEach((s, i) => {
      if (Math.hypot(s.x - a.at.x, s.y - a.at.y) < 90)
        f.order(i, { kind: 'move', x: a.at.x < 200 ? a.at.x + 130 : a.at.x - 130, y: a.at.y });
    });
    run(f, a.tick + 1);
    expect(f.log.beast.fell.sting).toBe(0);
    expect(a.grip).toBe('free');
  });

  it.each([
    ['a raised wall holds the tail', true, 'stuck'],
    ['shields that are not ready hold it for a moment', false, 'tug'],
  ] as const)('%s', (_, wall, grip) => {
    const f = start(['shieldbearer', 'archer', 'cavalry', 'hakim'], 'c');
    const a = warned(f, 'sting');
    f.order(0, { kind: 'move', ...a.at });
    run(f, a.tick - 1);
    if (wall) f.order(0, { kind: 'skill' });
    run(f, a.tick);
    expect(a.grip).toBe(grip);
    expect(f.open).toBe(wall);
    expect(f.log.beast.held).toBe(wall ? 1 : 0);
  });

  it('planted spears stop her where she comes up', () => {
    const f = start(TEAM, 'd');
    const a = warned(f, 'dive');
    f.order(1, { kind: 'move', x: a.x, y: a.y });
    run(f, a.up - 1);
    f.order(1, { kind: 'skill' });
    run(f, a.up);
    expect(a.guarded).toBe(true);
    expect(f.open).toBe(true);
  });

  it('come in an order that differs from fight to fight', () => {
    const order = (seed: string) => {
      const f = start(TEAM, seed);
      run(f, 400);
      return f.log.beast.acts.map((a) => `${a.kind}@${a.tick}`).join();
    };
    expect(new Set(['a', 'b', 'c', 'd'].map(order)).size).toBe(4);
  });
});

describe('a whole fight', () => {
  it('is the same again from its seed and its orders', () => {
    const input = { units: TEAM, seed: 'again', health: 40_000 };
    const live = new BeastFight(input);
    const orders: BeastOrderRecord[] = [];
    const give = (squad: number, order: BeastOrder) => {
      orders.push([live.tick, squad, order]);
      live.order(squad, order);
    };
    while (!live.done) {
      if (live.tick === 10) give(2, { kind: 'attack', side: 'left' });
      if (live.tick % 90 === 40) give(((live.tick / 10) % 4) | 0, { kind: 'skill' });
      if (live.tick === 200) give(3, { kind: 'skill', at: { x: 120, y: 200 } });
      if (live.tick % 110 === 70) give(3, { kind: 'move', x: 60 + (live.tick % 280), y: 330 });
      live.step();
    }
    expect(replayBeastFight(input, orders)).toEqual(live.log);
  });

  it('ends when her health does, with exactly that much damage', () => {
    const { log } = playBeast(BEAST_PLAYERS.quick, TEAM, 'end', 5000);
    expect(log.beast).toMatchObject({ beaten: true, damage: 5000 });
    expect(log.summary.winner).toBe('attacker');
    expect(log.summary.durationMs).toBeLessThan(BEAST.maxTicks * BEAST.tickMs);
  });

  it('keeps every squad on the field and never gains men', () => {
    const { log } = playBeast(BEAST_PLAYERS.quick, TEAM, 'field', 1e9);
    let before = TEAM.map(() => 25);
    for (const f of log.frames) {
      const men = TEAM.map((_, i) => f.squads[i]?.[2] ?? 0);
      men.forEach((n, i) => expect(n).toBeLessThanOrEqual(before[i] ?? 0));
      before = men;
      for (const [x, y] of f.squads) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(400);
        expect(y).toBeLessThanOrEqual(540);
      }
    }
  });

  it('rewards watching her over charging in or tapping every button', () => {
    const mean = (p: BeastPlayer) =>
      Array.from({ length: 10 }, (_, i) => playBeast(p, TEAM, `m${i}`, 1e9).log.beast.damage).reduce(
        (a, b) => a + b,
        0,
      ) / 10;
    const { careless, masher, slow, quick } = BEAST_PLAYERS;
    expect(mean(slow)).toBeGreaterThan(mean(careless) * 3);
    expect(mean(slow)).toBeGreaterThan(mean(masher) * 2);
    expect(mean(quick)).toBeGreaterThan(mean(slow) * 1.5);
  });
});

describe("Sanad's lesson", () => {
  const units = ['shieldbearer', 'cavalry', 'sapper', 'archer'] as const;
  it('nobody falls, she keeps still, and it does not run out', () => {
    const f = new BeastFight({ units, seed: 'l', health: Infinity, lesson: true });
    run(f, BEAST.maxTicks + 20);
    expect(f.done).toBe(false);
    expect(f.log.beast.acts).toHaveLength(0);
    f.threaten(2);
    run(f, f.tick + BEAST.lesson.windup + 2);
    expect(f.struck).toBe(true);
    expect(f.view().every((s) => s.n === BEAST.menPerSquad)).toBe(true);
  });

  it('a squad led away is not struck', () => {
    const f = new BeastFight({ units, seed: 'l', health: Infinity, lesson: true });
    f.threaten(2);
    f.order(2, { kind: 'move', x: 40, y: 500 });
    run(f, f.tick + BEAST.lesson.windup + 2);
    expect(f.struck).toBe(false);
  });
});
