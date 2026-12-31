import { describe, expect, it } from 'vitest';
import { seeded, type Grade, type Squad } from '../turns/duel.ts';
import { HANDS } from '../turns/bots.ts';
import { greedy, rate, reads, rotates, stubborn } from './bots.ts';
import {
  advance,
  answer,
  burnTick,
  crew,
  DEN,
  denOf,
  endAttack,
  endRound,
  newRaid,
  musterOf,
  nextAttacks,
  outcome,
  planOf,
  post,
  strike,
  takeBlow,
  through,
  total,
  worth,
  type Raid,
  type Shape,
  type Spot,
} from './den.ts';

const PERFECT: Grade[] = ['perfect'];
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const DEN0: Shape = { road: 'towers', entry: 'gate', yard: 'horses' };
const never = () => 0.999;
const always = () => 0;
const raid = (picked = ['haddam', 'shoela', 'watar'] as Squad[]): Raid => newRaid(picked, DEN0, seeded(3));
const bandits = (d: Raid) => d.posts.reduce((n, p) => n + crew(p), 0);

describe('the bandits den', () => {
  it('has eight shapes, and the next one never starts on the same road', () => {
    const all = Array.from({ length: 8 }, (_, i) => denOf(i));
    expect(new Set(all.map((s) => Object.values(s).join())).size).toBe(8);
    all.forEach((s, i) => expect(s.road).not.toBe(denOf(i + 1).road));
  });

  it('sends men to the post that was struck, and leaves the other one easier to break', () => {
    const d = raid();
    const before = bandits(d);
    const easy = worth(d, 'haddam', 'mid', 1).damage;
    const hit = strike(d, 'haddam', 'left', THREE);
    const a = answer(d, 'left', hit, never);
    expect(a).toMatchObject({ kind: 'brace', from: 'mid', to: 'left' });
    expect(bandits(d)).toBe(before - hit.kills);
    expect(d.thin).toBe('mid');
    expect(worth(d, 'haddam', 'mid', 1).damage).toBeGreaterThan(easy);
  });

  it('does not stir for a slap', () => {
    const d = raid();
    d.men.haddam = 2;
    const hit = strike(d, 'haddam', 'left', ['miss', 'miss', 'miss']);
    expect(answer(d, 'left', hit, never)).toBeNull();
    expect(d.thin).toBeNull();
  });

  it('only bluffs after the trick has worked once, and never loses a man by it', () => {
    const d = raid();
    d.posts.forEach((p) => (p.men = 12));
    expect(answer(d, 'left', strike(d, 'haddam', 'left', THREE), always)?.kind).toBe('brace');
    const thin = d.thin ?? 'mid';
    const before = bandits(d);
    const hit = strike(d, 'watar', thin, PERFECT);
    const a = answer(d, thin, hit, always);
    expect(d.tricked).toBe(1);
    expect(a?.kind).toBe('bluff');
    expect(post(d, a?.from ?? 'mid').hidden).toBe(a?.men);
    expect(bandits(d)).toBe(before - hit.kills);
  });

  it('ambushes whoever runs into hidden men, but not whoever shoots at them', () => {
    const near = raid();
    post(near, 'left').hidden = 4;
    expect(strike(near, 'haddam', 'left', THREE).ambushed).toBe(DEN.ambush);
    const far = raid();
    post(far, 'left').hidden = 4;
    const open = worth(raid(), 'watar', 'left', 1).kills;
    const hit = strike(far, 'watar', 'left', PERFECT);
    expect(hit).toMatchObject({ ambushed: 0, exposed: true });
    expect(hit.kills).toBeGreaterThan(open);
  });

  it('pours oil from a gate that is manned, on those below it only', () => {
    const at = (squad: 'haddam' | 'watar', men: number) => {
      const d = raid();
      advance(d, never);
      post(d, 'mid').men = men;
      return strike(d, squad, 'mid', THREE).oiled;
    };
    expect(at('haddam', 9)).toBe(DEN.oil.lost);
    expect(at('haddam', 2)).toBe(0);
    expect(at('watar', 9)).toBe(0);
  });

  it('puts out a fire with men who then guard nothing, or lets it burn once it knows better', () => {
    const d = raid();
    const a = answer(d, 'mid', strike(d, 'shoela', 'mid', PERFECT), never);
    expect(a?.kind).toBe('water');
    expect(post(d, 'mid').busy).toBe(a?.men);
    expect(burnTick(d)).toEqual([]);
    const wise = raid();
    wise.tricked = 2;
    const lit = answer(wise, 'mid', strike(wise, 'shoela', 'mid', PERFECT), always);
    expect(lit?.kind).toBe('letBurn');
    expect(burnTick(wise)[0]).toMatchObject({ spot: 'mid' });
  });

  it('is ready for a squad that struck twice in a row, until another one strikes', () => {
    const d = raid();
    d.posts.forEach((p) => (p.life = 1000));
    strike(d, 'watar', 'left', PERFECT);
    expect(d.ready).toBeNull();
    strike(d, 'watar', 'left', PERFECT);
    expect(d.ready).toBe('watar');
    expect(strike(d, 'watar', 'left', PERFECT).awaited).toBe(true);
    strike(d, 'haddam', 'left', THREE);
    expect(d.ready).toBeNull();
  });

  it('opens the way when any post falls, and those who fled stand in the next place', () => {
    const d = raid();
    post(d, 'right').life = 1;
    expect(strike(d, 'haddam', 'right', THREE).broken).toBe(true);
    expect(through(d)).toBe(true);
    const away = bandits(d);
    advance(d, never);
    expect(d.stage).toBe(1);
    expect(post(d, 'mid').men).toBe(13 + Math.round(away * DEN.joins));
  });

  it('is won with the chief, and he rides away while his horses are there', () => {
    const d = raid();
    advance(d, never);
    advance(d, never);
    expect(through(d)).toBe(false);
    for (let i = 0; i < DEN.flee; i++) endRound(d, never);
    expect(outcome(d)).toBe('fled');
    d.flee = 3;
    post(d, 'right').life = 0;
    endRound(d, never);
    expect(d.flee).toBeNull();
    expect(outcome(d)).toBeNull();
    post(d, 'mid').life = 0;
    expect(outcome(d)).toBe('won');
  });

  it('sends the men of a tent that burnt down to their chief', () => {
    const d = raid();
    advance(d, never);
    advance(d, never);
    const before = bandits(d);
    Object.assign(post(d, 'left'), { life: 5, burn: { turns: 1, hit: 20 } });
    burnTick(d);
    expect(crew(post(d, 'left'))).toBe(0);
    expect(bandits(d)).toBe(before - DEN.burn.men);
  });

  it('strikes harder with more men, and the right squad with a sure hand leaves them open', () => {
    const lost = (men: number) => {
      const d = raid();
      d.raised = [(d.struck = 'left')];
      post(d, 'left').men = men;
      for (const a of nextAttacks(d, never)) takeBlow(d, a, 'miss');
      return DEN.army - total(d);
    };
    expect(lost(13)).toBeGreaterThan(lost(5));
    const d = newRaid(['sanad', 'haddam', 'watar'], DEN0, seeded(1));
    d.raised = ['left'];
    const [a] = nextAttacks(d, never);
    expect(a && endAttack(d, a, ['perfect', 'perfect'])).toBe(true);
    expect(d.open).toBe('left');
  });

  it('brings a hundred men, as any land does, against about as many bandits', () => {
    expect(Object.values(musterOf(['sanad', 'haddam', 'watar'])).filter(Boolean)).toEqual([34, 33, 33]);
    expect(total(raid())).toBe(100);
    for (let i = 0; i < 8; i++) {
      const d = newRaid(['sanad'], denOf(i), never);
      let men = 0;
      for (const place of ['road', 'entry', 'yard'] as const)
        men += planOf(d.shape, place).reduce((n, [, , m]) => n + m, 0);
      expect(men).toBeGreaterThanOrEqual(95);
      expect(men).toBeLessThanOrEqual(105);
    }
  });

  it('lets a crowded post strike second, past the road only, until one of the two is broken up', () => {
    const d = raid();
    expect(d.raised).toHaveLength(1);
    advance(d, never);
    expect(d.raised).toHaveLength(2);
    const [first, second] = nextAttacks(d, never);
    expect([first?.part, second?.part]).toEqual([1, DEN.second]);
    const [one, two] = [...d.raised];
    post(d, two as Spot).life = 1;
    post(d, one as Spot).life = 1;
    strike(d, 'haddam', two as Spot, THREE);
    expect(d.raised).toEqual([one]);
    expect(d.stopped).toBe(false);
    strike(d, 'haddam', one as Spot, THREE);
    expect(d.stopped).toBe(true);
  });

  it('is won by whoever reads them, not by habit, and not without a hand', () => {
    const trio = ['sanad', 'haddam', 'watar'] as const;
    const won = (hand: keyof typeof HANDS, head: typeof reads) => rate(trio, HANDS[hand], head, 120).won;
    expect(won('average', reads)).toBeGreaterThan(0.55);
    expect(won('good', reads)).toBeGreaterThan(0.9);
    for (const habit of [greedy, stubborn, rotates]) expect(won('average', habit)).toBeLessThan(0.45);
    expect(won('masher', reads)).toBeLessThan(0.4);
  });
});
