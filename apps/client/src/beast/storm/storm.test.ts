import { describe, expect, it } from 'vitest';
import { crew, frontOf, outcome, post, share, stands, total, type Raid } from '../den/den.ts';
import { HANDS } from '../turns/bots.ts';
import { DUEL, newDuel, seeded, strike, total as men, type Grade, type Squad } from '../turns/duel.ts';
import { beastFight, stageFight, triesFor, type Mind } from './bots.ts';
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
  newStage,
  STORM,
  unleash,
} from './storm.ts';

const TRIO: Squad[] = ['sanad', 'haddam', 'watar'];
const THREE: Grade[] = ['perfect', 'perfect', 'perfect'];
const stage = (): Raid => newStage(share(TRIO, STORM.army), seeded(3));
const duel = () => newDuel(TRIO, undefined, seeded(3));

describe('the first stage of the storm path', () => {
  it('lights the thickest crowd, theirs or mine', () => {
    const d = stage();
    expect(frontOf(d).men).toBe(20);
    expect(lit(d)).toBe('row');
    // Men who run to the middle take the light with them.
    post(d, 'left').men -= 7;
    post(d, 'mid').men += 7;
    expect(lit(d)).toBe('mid');
    post(d, 'mid').men = 2;
    frontOf(d).men = 5;
    expect(lit(d)).toBe('right');
  });

  it('takes most of a crowd on a post, and that post does not strike', () => {
    const d = stage();
    d.raised = ['mid', 'left'];
    const before = post(d, 'mid').life;
    const b = boltOnPost(d, 'mid');
    expect(b.foes).toBe(Math.ceil(18 * STORM.stage.fells));
    expect(crew(post(d, 'mid'))).toBe(18 - b.foes);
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
    expect(post(d, 'mid').men).toBe(18 + 2);
    post(d, 'mid').life = 1;
    boltOnPost(d, 'mid');
    expect(outcome(d)).toBe('won');
  });

  it('takes half of the squad in front, or the ones who are held there', () => {
    const d = stage();
    const b = boltOnRow(d, null);
    expect(b.mine).toBe(10);
    expect(total(d)).toBe(50);
    expect(boltOnRow(d, 'mid')).toMatchObject({ foes: 15, mine: 0 });
    expect(total(d)).toBe(50);
  });

  it('is won by whoever watches the sky, not by habit', () => {
    const won = (mind: Mind) =>
      Array.from({ length: 40 }, (_, i) =>
        stageFight(share(TRIO, STORM.army), HANDS.average, mind, 1 + i * 7919),
      ).filter((f) => f.won).length / 40;
    const watches = won('watches');
    expect(watches).toBeGreaterThan(0.6);
    expect(watches).toBeGreaterThan(won('blind') + 0.2);
    expect(won('random')).toBeLessThan(0.2);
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
    expect(men(d)).toBe(60);
    expect(boltOnLine(d, false).mine).toBe(9);
    expect(men(d)).toBe(51);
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
      Array.from({ length: 30 }, (_, i) => triesFor(TRIO, i % 6, HANDS.average, mind, 1 + i)).reduce(
        (n, k) => n + k,
        0,
      ) / 30;
    expect(tries('watches')).toBeLessThan(2);
    expect(tries('blind')).toBeGreaterThan(tries('watches'));
    expect(beastFight(TRIO, 0, HANDS.sleeper, 'random', 5).won).toBe(false);
  });
});
