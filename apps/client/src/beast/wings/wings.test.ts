import { describe, expect, it } from 'vitest';
import { BEAST, BeastFight, replayBeastFight, type V6xType } from '@mamalik/shared';
import { laneOf, stepWings, wingPlaces, Wings, type Lane, type Sign } from './wings.ts';

const TEAM: readonly V6xType[] = ['halberdier', 'shieldbearer', 'cavalry', 'archer'];
const input = (seed: string, units = TEAM, health = 1e9) => ({ units, seed, health, places: wingPlaces() });
type Bot = (w: Wings, f: BeastFight, mem: Record<string, number>) => void;

const play = (bot: Bot, seed: string, units = TEAM) => {
  const f = new BeastFight(input(seed, units));
  const w = new Wings(f);
  const mem: Record<string, number> = { given: 0, rnd: seed.length * 7919 + (seed.charCodeAt(1) || 1) };
  while (!f.done) {
    bot(w, f, mem);
    stepWings(f, w);
  }
  return { f, w, given: mem.given ?? 0, men: f.view().reduce((n, s) => n + s.n, 0) };
};
const give = (w: Wings, m: Record<string, number>, l: Lane, s: Sign) => {
  if (w.command(l, s)) m.given = (m.given ?? 0) + 1;
};
const LS = [0, 1, 2] as const;
const idle: Bot = () => undefined;
const rush: Bot = (w, f, m) => {
  if (f.tick === 5) {
    LS.forEach((l) => give(w, m, l, 'up'));
    w.commit(1);
  }
};
const upup: Bot = (w, f, m) => {
  if (f.tick === 5) w.commit(1);
  if (f.tick % 12 === 0) give(w, m, ((f.tick / 12) % 3) as Lane, 'up');
};
const random: Bot = (w, f, m) => {
  if (f.tick % 9) return;
  m.rnd = ((m.rnd ?? 1) * 1103515245 + 12345) % 2147483648;
  const r = Math.floor((m.rnd / 2147483648) * 16);
  if (r === 15) w.commit(1);
  else
    give(w, m, (r % 3) as Lane, (['up', 'down', 'left', 'right', 'tap'] as const)[Math.floor(r / 3)] as Sign);
};
/** Reads the marks after `delay` ticks: covers with the right squad, horn for the claws, all in when she is held. */
const reader =
  (delay: number, cover = true): Bot =>
  (w, f, m) => {
    const act = f.log.beast.acts.at(-1);
    const d = w.danger;
    if (f.tick === 5) LS.forEach((l) => give(w, m, l, 'up'));
    const id = f.log.beast.acts.length;
    if (w.claws && act?.kind === 'sweep' && f.tick === act.from + delay) {
      if (w.horn()) m.given = (m.given ?? 0) + 1;
      m.back = act.tick;
    }
    if (m.back && f.tick === m.back + delay) {
      LS.forEach((l) => give(w, m, l, 'up'));
      m.back = 0;
    }
    if (cover && d && f.tick === d.from + delay) {
      const want = d.kind === 'dive' ? 'halberdier' : 'shieldbearer';
      const c = w.captains.find((o) => o.unit === want && w.alive(o));
      if (c && c.post !== 3) {
        const to = laneOf(d.x);
        give(w, m, c.post, d.y > 345 ? 'down' : to < c.post ? 'left' : to > c.post ? 'right' : 'tap');
      } else if (c) w.commit(laneOf(d.x));
    }
    if (f.open && m.open !== id) {
      m.openAt = f.tick + delay;
      m.open = id;
    }
    if (f.open && f.tick === m.openAt) {
      w.commit(1);
      LS.forEach((l) => give(w, m, l, 'up'));
    }
  };
export const BOTS: Record<string, Bot> = {
  idle,
  rush,
  upup,
  random,
  noCover: reader(8, false),
  slow: reader(12),
  good: reader(8),
  quick: reader(5),
};
const mean = (bot: Bot, units = TEAM, n = 16) => {
  const all = Array.from({ length: n }, (_, i) => play(bot, `s${i}`, units));
  const avg = (of: (r: (typeof all)[number]) => number) => Math.round(all.reduce((a, r) => a + of(r), 0) / n);
  return {
    damage: avg((r) => r.f.log.beast.damage),
    men: avg((r) => r.men),
    held: avg((r) => r.f.log.beast.held * 10) / 10,
    secs: avg((r) => r.f.tick / 10),
    orders: avg((r) => r.given),
  };
};

describe('wings', () => {
  it('prints the bots', () => {
    if (!process.env.WINGS_PRINT) return;
    for (const units of [
      TEAM,
      ['shieldbearer', 'halberdier', 'cavalry', 'swordsman'],
      ['cavalry', 'shieldbearer', 'swordsman', 'hakim'],
      ['cavalry', 'swordsman', 'halberdier', 'archer'],
    ] as V6xType[][])
      for (const [k, b] of Object.entries(BOTS)) console.log(units.join(), k, JSON.stringify(mean(b, units)));
  });

  it('reading her beats rushing, tapping at random and doing nothing', () => {
    const good = mean(BOTS.good as Bot).damage;
    for (const k of ['idle', 'rush', 'upup', 'random', 'noCover'])
      expect(good, k).toBeGreaterThan(mean(BOTS[k] as Bot).damage * 1.5);
  });

  it('captains step off marked ground, and back to their order', () => {
    const { f } = play(idle, 'dodge');
    expect(f.log.beast.fell.sting).toBeLessThan(8);
  });

  it('the server can fight it again from the squad orders alone', () => {
    const { f } = play(BOTS.good as Bot, 'again');
    expect(replayBeastFight(input('again'), f.orders)).toEqual(f.log);
  });

  it('gives no order to an empty wing or off the edge, and commits the reserve once', () => {
    const f = new BeastFight(input('x'));
    const w = new Wings(f);
    expect(w.command(0, 'left')).toBe(false);
    expect(w.command(2, 'right')).toBe(false);
    expect(w.commit(2)).toBe(true);
    expect(w.commit(1)).toBe(false);
    expect(w.at(2)).toHaveLength(2);
  });

  it('knows the thirds of the field', () => {
    expect([10, 200, 390].map(laneOf)).toEqual([0, 1, 2]);
    expect(BEAST.squads).toBe(4);
  });
});
