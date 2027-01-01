/* eslint-disable @typescript-eslint/no-non-null-assertion -- squads are looked up by their own number. */
import { describe, expect, it } from 'vitest';
import { ASSAULT_POWER, POWER_IDS, type PowerId } from '../../config/powers.ts';
import { DefencePlanSchema } from '../../season/assault.ts';
import { duel, HABITS, lead } from './bots.ts';
import { goesOn, play, replay, resume, type Order } from './orders.ts';
import { cell } from './nav.ts';
import { CAMPS, fair, hasPlace, type Plan } from './plan.ts';
import {
  alive,
  callPower,
  drop,
  FIELD,
  menOf,
  outcome,
  retreat,
  start,
  step,
  type Battle,
  type Setup,
} from './rules.ts';

const open: Plan = { ...CAMPS.both, walls: [], traps: [], gate: null };
const withMine = (id: PowerId | null, plan: Plan = open): Setup => {
  const s = duel(plan);
  return { ...s, attack: { ...s.attack, power: id } };
};
const spot = cell(3, 4);
const owned = (id: PowerId): Plan => ({ ...open, power: { id, at: hasPlace(id) ? spot : null } });
const run = (b: Battle, ms: number): void => {
  for (const until = b.t + ms; b.t < until && b.won === null;) step(b);
};

describe('a kingdom power in the assault', () => {
  it('is called once, by hand, after somebody is in', () => {
    const b = start(withMine('storm'), 1);
    expect(callPower(b, { x: 50, y: 90 })).toBe(false);
    drop(b, 0, { x: 50, y: 20 });
    expect(callPower(b, { x: 50, y: 90 })).toBe(true);
    expect(callPower(b, { x: 50, y: 90 })).toBe(false);
    expect(callPower(start(withMine(null), 1), { x: 50, y: 90 })).toBe(false);
  });

  it('storm: warns first, then strikes only the enemies in the light', () => {
    const b = start(withMine('storm'), 1);
    drop(b, 0, { x: 50, y: 20 });
    const foe = b.squads.find((s) => !s.mine)!;
    const was = foe.hp;
    callPower(b, foe);
    run(b, ASSAULT_POWER.storm.warn - 100);
    expect(foe.hp).toBe(was);
    run(b, 200);
    expect(foe.hp).toBeLessThanOrEqual(was - ASSAULT_POWER.storm.hurt);
    expect(foe.dazed).toBeGreaterThan(b.t);
    expect(b.events.filter((e) => e.what === 'struck')).toHaveLength(1);
  });

  it('dome: nobody in it is hurt while it stands', () => {
    const b = start(withMine('dome'), 1);
    drop(b, 0, { x: 50, y: 20 });
    const mine = b.squads.at(-1)!;
    const foe = b.squads.find((s) => !s.mine && s.kind === 'swordsman')!;
    [foe.x, foe.y] = [mine.x + 8, mine.y];
    callPower(b, mine);
    run(b, 2000);
    expect(mine.hp).toBe(mine.max);
    expect(foe.hp).toBeLessThan(foe.max);
    run(b, 5000);
    expect(mine.hp).toBeLessThan(mine.max);
  });

  it("the owner's dome goes up over the flag, which is not taken under it", () => {
    const b = start(withMine(null, owned('dome')), 1);
    for (const s of b.squads) if (s.kind !== 'hakim') [s.x, s.y] = [6, 40];
    drop(b, 1, { x: 50, y: 20 });
    const mine = b.squads.at(-1)!;
    [mine.x, mine.y] = [FIELD.flag.x, FIELD.flag.y - 6];
    step(b);
    expect(b.powers.theirs).toMatchObject({ used: true, on: true });
    run(b, 1000);
    expect(b.flag.hold).toBe(0);
  });

  it('net: holds whoever is caught, and the owner hides one on his land', () => {
    const b = start(withMine(null, owned('net')), 1);
    drop(b, 0, { x: 50, y: 20 });
    const mine = b.squads.at(-1)!;
    const at = b.powers.theirs!.at!;
    [mine.x, mine.y] = [at.x, at.y - 3];
    step(b);
    expect(mine.dazed).toBe(b.t + ASSAULT_POWER.net.defence.daze);
  });

  it('reaper: the first of the other side gets up, and is nobody when the men are counted', () => {
    for (const mine of [true, false]) {
      const b = start(mine ? withMine('reaper') : withMine(null, owned('reaper')), 1);
      drop(b, 0, { x: 50, y: 20 });
      drop(b, 1, { x: 50, y: 20 });
      run(b, 700);
      drop(b, 1, { x: 30, y: 20 });
      const first = b.squads.find((s) => s.mine !== mine)!;
      first.hp = 0.001;
      b.fires.push({ at: first, until: b.t + 500, by: 0 });
      if (!mine) first.hp = 0;
      if (!mine) b.events.push({ t: b.t, what: 'fell', x: first.x, y: first.y, squad: first.id, mine: true });
      run(b, 200);
      const ghost = b.squads.at(-1)!;
      expect(ghost).toMatchObject({ ghost: true, mine, kind: first.kind });
      expect(ghost.id).toBe(b.squads.length - 1);
      expect(alive(ghost)).toBe(true);
      expect(menOf(ghost)).toBe(0);
      retreat(b);
      const { lost } = outcome(b);
      const gone = [...Object.values(lost.attacker), ...Object.values(lost.defender)];
      expect(gone.every((n) => n >= 0)).toBe(true);
    }
  });

  it.each(POWER_IDS)('%s: the orders alone give the same battle again', (id) => {
    const setup = withMine(id, { ...CAMPS.both, power: { id, at: hasPlace(id) ? cell(2, 6) : null } });
    const { b, orders } = lead(setup, 7, HABITS['bait left']!);
    const again = replay(setup, 7, JSON.parse(JSON.stringify(orders)) as Order[]);
    expect([again.t, again.won, again.events.length]).toEqual([b.t, b.won, b.events.length]);
    expect(again.squads.map((s) => s.hp)).toEqual(b.squads.map((s) => s.hp));
    const half = orders.slice(0, Math.ceil(orders.length / 2));
    expect(play(resume(setup, 7, half), orders.slice(half.length)).t).toBe(b.t);
    expect(goesOn(half, orders)).toBe(true);
  });

  it('a saved order of the power cannot be moved', () => {
    const o: Order = { do: 'power', t: 50, x: 1, y: 2 };
    expect(goesOn([o], [{ ...o, x: 3 }])).toBe(false);
    expect(goesOn([o], [{ ...o }])).toBe(true);
  });

  it('a plan may hold one power, on a free cell, and only where it needs a place', () => {
    expect(fair({ ...CAMPS.both, power: { id: 'dome', at: null } })).toBe(true);
    expect(fair({ ...CAMPS.both, power: { id: 'dome', at: spot } })).toBe(false);
    expect(fair({ ...CAMPS.both, power: { id: 'net', at: null } })).toBe(false);
    expect(fair({ ...CAMPS.both, power: { id: 'net', at: CAMPS.both.tower } })).toBe(false);
    expect(DefencePlanSchema.safeParse(owned('storm')).success).toBe(true);
    expect(DefencePlanSchema.safeParse(CAMPS.flag).success).toBe(true);
  });
});
