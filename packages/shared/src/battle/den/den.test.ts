import { describe, expect, it } from 'vitest';
import { DEN, DEN_VERSION, type Grade, type Shape, type Spot, type Squad } from '../../config/den.ts';
import { ASSAULT_RETREAT } from '../../config/assault.ts';
import { greedy, HANDS, lead, rate, reads, rotates, stubborn } from './bots.ts';
import {
  goesOn,
  logOf,
  obey,
  OrdersSchema,
  outcomeOf,
  price,
  replay,
  start,
  type Order,
  type Setup,
} from './orders.ts';
import {
  advance,
  answer,
  banditsFor,
  burnTick,
  crew,
  denOf,
  dismiss,
  endAttack,
  endRound,
  enlist,
  heated,
  newRaid,
  nextAttacks,
  outcome,
  planOf,
  pelt,
  post,
  redraw,
  resize,
  share,
  sizeOf,
  squadsOf,
  steadied,
  strike,
  takeBlow,
  through,
  total,
  troop,
  worth,
  type Muster,
  type Raid,
} from './rules.ts';

const PERFECT: Grade[] = ['perfect'];
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const DEN0: Shape = { road: 'towers', entry: 'gate', yard: 'horses' };
const never = () => 0.999;
const always = () => 0;
const ARMY: Squad[] = ['haddam', 'shoela', 'watar'];
const raid = (picked = ARMY): Raid => newRaid(share(picked), DEN0, 3);
const [HADDAM, SHOELA, WATAR] = [0, 1, 2];
const bandits = (d: Raid) => d.posts.reduce((n, p) => n + crew(p), 0);

describe('the bandits den', () => {
  it('has eight shapes, and the next one never starts on the same road', () => {
    const all = Array.from({ length: 8 }, (_, i) => denOf(i));
    expect(new Set(all.map((s) => Object.values(s).join())).size).toBe(8);
    all.forEach((s, i) => expect(s.road).not.toBe(denOf(i + 1).road));
  });

  it('sends men to the post that was struck, and leaves the other one easier to break', () => {
    const d = raid();
    d.raised = ['left'];
    const before = bandits(d);
    const easy = worth(d, HADDAM, 'mid', 1).damage;
    const hit = strike(d, HADDAM, 'left', THREE);
    const a = answer(d, 'left', hit, never);
    expect(a).toMatchObject({ kind: 'brace', from: 'mid', to: 'left' });
    expect(bandits(d)).toBe(before - hit.kills);
    expect(d.thin).toBe('mid');
    expect(worth(d, HADDAM, 'mid', 1).damage).toBeGreaterThan(easy);
  });

  it('does not stir for a slap', () => {
    const d = raid();
    troop(d, HADDAM).men = 2;
    const hit = strike(d, HADDAM, 'left', ['miss', 'miss', 'miss']);
    expect(answer(d, 'left', hit, never)).toBeNull();
    expect(d.thin).toBeNull();
  });

  it('only bluffs after the trick has worked once, and never loses a man by it', () => {
    const d = raid();
    d.posts.forEach((p) => (p.men = 12));
    expect(answer(d, 'left', strike(d, HADDAM, 'left', THREE), always)?.kind).toBe('brace');
    const thin = d.thin ?? 'mid';
    const before = bandits(d);
    const hit = strike(d, WATAR, thin, PERFECT);
    const a = answer(d, thin, hit, always);
    expect(d.tricked).toBe(1);
    expect(a?.kind).toBe('bluff');
    expect(post(d, a?.from ?? 'mid').hidden).toBe(a?.men);
    expect(bandits(d)).toBe(before - hit.kills);
  });

  it('ambushes whoever runs into hidden men, but not whoever shoots at them', () => {
    const near = raid();
    post(near, 'left').hidden = 4;
    expect(strike(near, HADDAM, 'left', THREE).ambushed).toBe(DEN.ambush);
    const far = raid();
    post(far, 'left').hidden = 4;
    const open = worth(raid(), WATAR, 'left', 1).kills;
    const hit = strike(far, WATAR, 'left', PERFECT);
    expect(hit).toMatchObject({ ambushed: 0, exposed: true });
    expect(hit.kills).toBeGreaterThan(open);
  });

  it('pours oil from a gate that is manned, on those below it only', () => {
    const at = (squad: number, men: number) => {
      const d = raid();
      advance(d);
      post(d, 'mid').men = men;
      return strike(d, squad, 'mid', THREE).oiled;
    };
    expect(at(HADDAM, 9)).toBe(DEN.oil.lost);
    expect(at(HADDAM, 2)).toBe(0);
    expect(at(WATAR, 9)).toBe(0);
  });

  it('puts out a fire with men who then guard nothing, or lets it burn once it knows better', () => {
    const d = raid();
    const a = answer(d, 'mid', strike(d, SHOELA, 'mid', PERFECT), never);
    expect(a?.kind).toBe('water');
    expect(post(d, 'mid').busy).toBe(a?.men);
    expect(burnTick(d)).toEqual([]);
    const wise = raid();
    wise.tricked = 2;
    const lit = answer(wise, 'mid', strike(wise, SHOELA, 'mid', PERFECT), always);
    expect(lit?.kind).toBe('letBurn');
    expect(burnTick(wise)[0]).toMatchObject({ spot: 'mid' });
  });

  it('is ready for a squad that struck twice in a row, until another one strikes', () => {
    const d = raid();
    d.posts.forEach((p) => (p.life = 1000));
    strike(d, WATAR, 'left', PERFECT);
    expect(d.ready).toBeNull();
    strike(d, WATAR, 'left', PERFECT);
    expect(d.ready).toBe('watar');
    expect(strike(d, WATAR, 'left', PERFECT).awaited).toBe(true);
    strike(d, HADDAM, 'left', THREE);
    expect(d.ready).toBeNull();
  });

  it('opens the way when any post falls, and those who fled stand in the next place', () => {
    const d = raid();
    post(d, 'right').life = 1;
    expect(strike(d, HADDAM, 'right', THREE).broken).toBe(true);
    expect(through(d)).toBe(true);
    const away = bandits(d);
    advance(d);
    expect(d.stage).toBe(1);
    expect(post(d, 'mid').men).toBe(13 + Math.round(away * DEN.joins));
  });

  it('is won with the chief, and he rides away while his horses are there', () => {
    const d = raid();
    advance(d);
    advance(d);
    expect(through(d)).toBe(false);
    for (let i = 0; i < DEN.flee; i++) endRound(d);
    expect(outcome(d)).toBe('fled');
    d.flee = 3;
    post(d, 'right').life = 0;
    endRound(d);
    expect(d.flee).toBeNull();
    expect(outcome(d)).toBeNull();
    post(d, 'mid').life = 0;
    expect(outcome(d)).toBe('won');
  });

  it('sends the men of a tent that burnt down to their chief', () => {
    const d = raid();
    advance(d);
    advance(d);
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
    const d = newRaid(share(['sanad', 'haddam', 'watar']), DEN0, 1);
    d.raised = ['left'];
    const [a] = nextAttacks(d, never);
    expect(a && endAttack(d, a, ['perfect', 'perfect'])).toBe(true);
    expect(d.open).toBe('left');
  });

  it('brings a hundred men, as any land does, against about as many bandits', () => {
    expect(share(['sanad', 'haddam', 'watar']).map((t) => t.men)).toEqual([34, 33, 33]);
    expect(total(raid())).toBe(100);
    for (let i = 0; i < 8; i++) {
      const d = newRaid(share(['sanad']), denOf(i), 1);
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
    advance(d);
    expect(d.raised).toHaveLength(2);
    const [first, second] = nextAttacks(d, never);
    expect([first?.part, second?.part]).toEqual([1, DEN.second]);
    const [one, two] = [...d.raised];
    post(d, two as Spot).life = 1;
    post(d, one as Spot).life = 1;
    strike(d, HADDAM, two as Spot, THREE);
    expect(d.raised).toEqual([one]);
    expect(d.stopped).toBe(false);
    strike(d, HADDAM, one as Spot, THREE);
    expect(d.stopped).toBe(true);
  });

  it('makes any army of one to eight squads, always a hundred men, never a squad too small', () => {
    const men = (m: Muster) => m.map((t) => t.men);
    let army: Muster = share(['sanad']);
    expect(men(army)).toEqual([100]);
    for (let i = 0; i < 9; i++) {
      army = enlist(army, 'haddam');
      expect(men(army).reduce((a, b) => a + b)).toBe(100);
    }
    expect(army).toHaveLength(8);
    army = resize(army, 2, 500);
    expect(men(army)).toEqual([5, 5, 65, 5, 5, 5, 5, 5]);
    expect(men(resize(army, 2, 0)).reduce((a, b) => a + b)).toBe(100);
    while (army.length > 1) {
      army = dismiss(army, 0);
      expect(men(army).reduce((a, b) => a + b)).toBe(100);
      expect(Math.min(...men(army))).toBeGreaterThanOrEqual(5);
    }
  });

  it('counts two squads of one kind as one when they make ready for it', () => {
    const d = raid(['haddam', 'haddam', 'watar']);
    d.posts.forEach((p) => (p.life = 1000));
    strike(d, 0, 'left', THREE);
    strike(d, 1, 'left', THREE);
    expect(d.ready).toBe('haddam');
    expect(strike(d, 0, 'left', THREE).awaited).toBe(true);
  });

  it('hits harder with more men, but a small squad is worth more than its share', () => {
    const at = (men: number) =>
      worth(
        newRaid(
          [
            { squad: 'haddam', men },
            { squad: 'watar', men: 100 - men },
          ],
          DEN0,
          1,
        ),
        0,
        'mid',
        1,
      ).damage;
    expect(at(60)).toBeGreaterThan(at(15));
    expect(at(15)).toBeGreaterThan(at(60) / 2);
  });

  it('makes a steady arm and a hot pot stronger, at a price', () => {
    expect(steadied(2000)).toBeGreaterThan(steadied(500));
    expect(heated(3000)).toBeGreaterThan(heated(1000));
    const d = raid();
    expect(pelt(d, SHOELA, never)).toBeGreaterThan(0);
    const before = troop(d, SHOELA).men;
    expect(strike(d, SHOELA, 'left', ['miss'], { q: 0, part: null, burst: true }).burst).toBe(DEN.fuse.lost);
    expect(troop(d, SHOELA).men).toBe(before - DEN.fuse.lost);
  });

  it('throws at the men, at the post, or at what stands ready on it', () => {
    const at = (part: 'men' | 'base') => worth(raid(), WATAR, 'left', 1, part);
    expect(at('men').kills).toBeGreaterThan(at('base').kills);
    expect(at('base').damage).toBeGreaterThan(at('men').damage);
    const d = raid();
    advance(d);
    d.raised = ['mid'];
    const hit = strike(d, SHOELA, 'mid', PERFECT, { q: 1, part: 'load' });
    expect(hit.spilt).toBe(true);
    expect(d.stopped).toBe(true);
    post(d, 'mid').men = 12;
    expect(strike(d, HADDAM, 'mid', THREE).oiled).toBe(0);
    expect(strike(d, SHOELA, 'mid', PERFECT, { q: 1, part: 'load' }).spilt).toBe(false);
  });

  it('grows with the kingdom, and with the riches of the land', () => {
    const at = (riches: 'poor' | 'normal' | 'rich') =>
      Array.from({ length: 12 }, (_, lands) => banditsFor(lands, riches));
    for (const row of [at('poor'), at('normal'), at('rich')])
      row.forEach((men, i) => expect(men).toBeGreaterThanOrEqual(row[i - 1] ?? 0));
    expect(at('normal').slice(0, 3)).toEqual([40, 52, 64]);
    expect(at('normal')[5]).toBe(100);
    for (const r of ['poor', 'normal', 'rich'] as const) {
      expect(banditsFor(0, r)).toBeGreaterThanOrEqual(30);
      expect(banditsFor(0, r)).toBeLessThanOrEqual(50);
    }
    at('poor').forEach((men, i) => expect(men).toBeLessThan(at('rich')[i] ?? 0));
  });

  it('is only a yard when it is small, and holds as many bandits as the land says', () => {
    expect([25, 50, 100].map((n) => sizeOf(n).places.length)).toEqual([1, 2, 3]);
    for (const size of [20, 25, 37, 38, 50, 67, 68, 85, 100])
      for (let i = 0; i < 8; i++) {
        const d = newRaid(share(['haddam'], size), denOf(i), 1, size);
        let men = bandits(d);
        while (d.stage < d.places.length - 1) {
          d.posts.forEach((p) => (p.men = 0));
          advance(d);
          men += bandits(d);
        }
        expect(Math.abs(men - size)).toBeLessThanOrEqual(3);
      }
  });

  it('costs a small army about the same share of its men as a large one', () => {
    const share25 = share(['sanad', 'haddam', 'watar'], 25);
    const d = newRaid(share25, DEN0, 1, 25);
    const [a] = nextAttacks(d, never);
    if (a) takeBlow(d, a, 'miss');
    expect(total(d)).toBeGreaterThan(25 / 2);
    expect(total(d)).toBeLessThan(25);
    expect(squadsOf(25)).toBe(5);
    expect(redraw(share(['sanad', 'haddam', 'watar', 'barq', 'sakhr', 'shoela']), 25)).toHaveLength(5);
    expect(redraw(share25, 100).reduce((n, t) => n + t.men, 0)).toBe(100);
  });

  it('can be won by a starting army of 25, and still asks for a plan', () => {
    const won = (army: number, head = reads) =>
      rate(share(['sanad', 'sakhr', 'haddam', 'watar'], army), HANDS.average, head, 160, 25).won;
    expect(won(25)).toBeGreaterThan(0.7);
    expect(won(100)).toBeGreaterThan(0.95);
    for (const habit of [greedy, stubborn, rotates]) expect(won(25, habit)).toBeLessThan(0.5);
  });

  it('is won by whoever reads them, not by habit, and not without a hand', () => {
    const army = share(['sanad', 'sakhr', 'haddam', 'watar']);
    const won = (hand: keyof typeof HANDS, head: typeof reads) => rate(army, HANDS[hand], head, 120).won;
    expect(won('average', reads)).toBeGreaterThan(0.55);
    expect(won('good', reads)).toBeGreaterThan(0.9);
    for (const habit of [greedy, stubborn, rotates]) expect(won('average', habit)).toBeLessThan(0.45);
    expect(won('masher', reads)).toBeLessThan(0.4);
  });
});

describe('a raid told by its orders', () => {
  const troops = share(['sanad', 'sakhr', 'haddam', 'shoela', 'balsam', 'watar', 'barq']);
  const setup = (size = 100, shape = 5): Setup => ({ shape: denOf(shape), size, troops });

  it('ends the same way every time, and its orders pass through the database unharmed', () => {
    for (let i = 0; i < 24; i++) {
      const s = setup([25, 50, 100][i % 3], i);
      const { d, orders } = lead(s, 91 + i, i % 2 ? HANDS.average : HANDS.good, i % 4 ? reads : rotates);
      const kept = OrdersSchema.parse(JSON.parse(JSON.stringify(orders)));
      expect(replay(s, 91 + i, kept)).toEqual(d);
      expect(outcome(d)).not.toBeNull();
    }
  });

  it('stands where it was left, on his turn or on theirs', () => {
    const s = setup();
    const { orders } = lead(s, 7, HANDS.good, reads);
    const d = start(s, 7);
    orders.forEach((o, i) => {
      expect(d.theirs).toBe(o.do === 'guard');
      expect(replay(s, 7, orders.slice(0, i))).toEqual(d);
      expect(obey(d, o)).toBe(true);
    });
  });

  it('refuses what cannot be done, and changes nothing by it', () => {
    const d = start(setup(), 7);
    const before = structuredClone(d);
    const bad: Order[] = [
      { do: 'guard', grades: [['perfect']] },
      { do: 'hit', id: 2, at: 'left', grades: ['perfect'] },
      { do: 'hit', id: 1, at: 'left', grades: ['perfect'] },
      { do: 'hit', id: 12, at: 'left', grades: ['perfect'] },
      { do: 'throw', id: 1, at: 'mid', part: 'load', ms: 900, pelts: 2 },
      { do: 'heal', id: 4, men: [0, 0] },
    ];
    for (const o of bad) expect(obey(d, o)).toBe(false);
    expect(d).toEqual(before);
  });

  it('lets nobody heal more than call, nor more than fell', () => {
    const s = setup();
    const d = start(s, 7);
    d.troops.forEach((t) => (t.men -= 2));
    d.wounded = 5;
    obey(d, { do: 'heal', id: 4, men: Array.from({ length: 60 }, (_, i) => i % 7) });
    expect(d.troops.reduce((n, t) => n + t.full - t.men, 0)).toBeGreaterThanOrEqual(14 - 5);
  });

  it('gives a level its weight, on both sides of the blow', () => {
    const s = setup();
    const high = { ...s, troops: s.troops.map((t) => ({ ...t, level: 5 })) };
    expect(worth(start(high, 1), 2, 'mid', 1).damage).toBeGreaterThan(worth(start(s, 1), 2, 'mid', 1).damage);
    const lost = (x: Setup) => {
      const d = start(x, 1);
      d.raised = ['mid'];
      const [a] = nextAttacks(d);
      if (a) takeBlow(d, a, 'miss');
      return 100 - total(d);
    };
    expect(lost(high)).toBeLessThan(lost(s));
  });

  it('goes home when it is called back or left half way, and only on its own turn', () => {
    const s = setup();
    const { orders } = lead(s, 7, HANDS.good, reads);
    const half = replay(s, 7, orders.slice(0, 3));
    expect(outcomeOf(half)).toMatchObject({ end: 'left', won: false });
    const theirs = orders.findIndex((o) => o.do === 'guard');
    expect(obey(replay(s, 7, orders.slice(0, theirs)), { do: 'leave' })).toBe(false);
    const d = replay(s, 7, orders.slice(0, theirs + 1));
    expect(obey(d, { do: 'leave' })).toBe(true);
    expect(outcome(d)).toBe('left');
    expect(logOf(s, 7, orders, d)).toMatchObject({
      sim_version: DEN_VERSION,
      summary: { winner: 'defender' },
    });
  });

  it('costs a fifth of those who still stand to go home without the land, and nothing of an ally', () => {
    const s = setup();
    const d = start({ ...s, troops: s.troops.map((t, i) => (i ? t : { ...t, ally: true as const })) }, 7);
    const all = total(d);
    const ally = d.troops[0]?.men ?? 0;
    expect(obey(d, { do: 'leave' })).toBe(true);
    const o = outcomeOf(d);
    expect(price(d)).toBe(Math.ceil((all - ally) * ASSAULT_RETREAT));
    expect(o).toMatchObject({ ally, left: all - price(d) });
    expect(Object.values(o.lost).reduce((n, m) => n + m, 0)).toBe(price(d));
    const won = [1, 2, 3, 4].map((x) => lead(s, x, HANDS.good, reads).d).find((r) => outcomeOf(r).won);
    expect(won && [price(won), outcomeOf(won).left - total(won)]).toEqual([0, 0]);
  });

  it('lets nobody take back what he did', () => {
    const { orders } = lead(setup(), 7, HANDS.good, reads);
    expect(goesOn(orders.slice(0, 2), orders)).toBe(true);
    expect(goesOn(orders, orders.slice(0, 2))).toBe(false);
    expect(goesOn(orders.slice(0, 2), [{ do: 'leave' }, ...orders.slice(1)])).toBe(false);
  });
});
