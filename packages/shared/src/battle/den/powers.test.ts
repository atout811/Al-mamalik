/* eslint-disable @typescript-eslint/no-non-null-assertion -- squads are looked up by their own number. */
import { describe, expect, it } from 'vitest';
import { DEN_POWER, POWER_IDS, type PowerId } from '../../config/powers.ts';
import { HANDS, lead, reads } from './bots.ts';
import { goesOn, obey, outcomeOf, replay, start, type Order, type Setup } from './orders.ts';
import {
  callPower,
  crew,
  denOf,
  endRound,
  mayCall,
  nextAttacks,
  post,
  reap,
  share,
  takeBlow,
  total,
} from './rules.ts';

const setup = (power: PowerId | null, size = 100): Setup => ({
  shape: denOf(0),
  size,
  troops: share(['sanad', 'haddam', 'sakhr', 'watar']),
  power,
});

describe('a kingdom power in a den', () => {
  it('is called once, in his own turn, and his blow is still his', () => {
    const d = start(setup('storm'), 3);
    expect(obey(d, { do: 'power', at: null })).toBe(false);
    expect(obey(d, { do: 'power', at: 'mid' })).toBe(true);
    expect(d.turn).toBe(0);
    expect(d.theirs).toBe(false);
    expect(obey(d, { do: 'power', at: 'mid' })).toBe(false);
    expect(mayCall(start(setup(null), 3), 'mid')).toBe(false);
    expect(mayCall(start(setup('reaper'), 3), 'mid')).toBe(false);
  });

  it('storm: takes its share of a post and of its men', () => {
    const d = start(setup('storm'), 3);
    const p = post(d, 'mid');
    const [life, men] = [p.life, crew(p)];
    callPower(d, 'mid');
    expect(p.life).toBe(life - Math.round(p.full * DEN_POWER.storm.life));
    expect(crew(p)).toBe(men - Math.ceil(men * DEN_POWER.storm.men));
  });

  it('dome: one turn of blows that hurt nobody', () => {
    const d = start(setup('dome'), 3);
    callPower(d, null);
    const before = total(d);
    for (const a of nextAttacks(d)) takeBlow(d, a, 'miss');
    expect(total(d)).toBe(before);
    endRound(d);
    for (const a of nextAttacks(d)) takeBlow(d, a, 'miss');
    expect(total(d)).toBeLessThan(before);
  });

  it('net: a post that is caught does not strike', () => {
    const d = start(setup('net'), 3);
    const at = d.raised[0]!;
    callPower(d, at);
    expect(d.raised).not.toContain(at);
    expect(d.netted).toBe(at);
    endRound(d);
    expect(d.netted).toBeNull();
  });

  it('reaper: the dead of the first post stand in front and are nobody’s loss', () => {
    const d = start(setup('reaper'), 3);
    expect(reap(d)).toBe(0);
    post(d, 'left').life = 0;
    const n = reap(d);
    expect(n).toBeGreaterThan(5);
    expect(reap(d)).toBe(0);
    const before = total(d);
    const [a] = nextAttacks(d);
    takeBlow(d, a!, 'miss');
    expect(d.ghosts).toBeLessThan(n);
    expect(before - total(d)).toBeLessThan(40);
    expect(outcomeOf(d).left).toBeLessThanOrEqual(before);
  });

  it.each(POWER_IDS)('%s: the orders alone give the same den again', (id) => {
    for (let seed = 1; seed < 12; seed++) {
      const { d, orders } = lead(setup(id), seed, HANDS.average, reads);
      const sent = JSON.parse(JSON.stringify(orders)) as Order[];
      expect(outcomeOf(replay(setup(id), seed, sent))).toEqual(outcomeOf(d));
      expect(goesOn(sent.slice(0, 3), orders)).toBe(true);
    }
  });
});
