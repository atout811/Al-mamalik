import { describe, expect, it } from 'vitest';
import { assault, den } from '../index.ts';
import type { SkillId } from '../config/skills.ts';
import { freshPicks, pickSkill, skillsOf } from './skills.ts';

describe('picking skills', () => {
  const go = (had = freshPicks('shieldbearer'), level = 4, slot = 0, skill: SkillId = 'cover') =>
    pickSkill(had, level, slot, skill);
  const ok = (r: ReturnType<typeof pickSkill>) => {
    if (!r.ok) throw new Error(r.error);
    return r.picks;
  };
  it('each place opens at its level, and holds what the other does not', () => {
    expect(go(undefined, 1)).toEqual({ ok: false, error: 'skill_closed' });
    const one = ok(go(undefined, 2));
    expect(go(one, 3, 1, 'stop')).toEqual({ ok: false, error: 'skill_closed' });
    expect(go(one, 4, 1, 'cover')).toEqual({ ok: false, error: 'skill_taken' });
    const two = ok(go(one, 4, 1, 'stop'));
    expect(skillsOf([two])).toEqual({ shieldbearer: ['cover', 'stop'] });
    expect(go(freshPicks('archer'), 4)).toEqual({ ok: false, error: 'skill_unknown' });
  });
  it('one of them may be changed, once', () => {
    const full = ok(go(ok(go()), 4, 1, 'stop'));
    const other = ok(go(full, 4, 1, 'shove'));
    expect(other).toMatchObject({ picks: ['cover', 'shove'], changes: 1 });
    expect(go(other, 4, 0, 'banner')).toEqual({ ok: false, error: 'skill_fixed' });
  });
});

describe('Sanad in the assault', () => {
  const army = { shieldbearer: 32, archer: 32, hakim: 16 };
  const rider = { cavalry: 48, swordsman: 32 };
  const battle = (skills: SkillId[], theirs: assault.Army = assault.GARRISON, mine: assault.Army = army) => {
    const setup = {
      ...assault.duel(assault.CAMPS.flag, mine, theirs),
      attack: { army: mine, skills: { shieldbearer: skills } },
    };
    const habit = assault.HABITS['all middle'];
    if (!habit) throw new Error('no habit');
    return assault.lead(setup, 11, habit).b;
  };
  const knacks = (b: assault.Battle) => b.events.filter((e) => e.what === 'knack').map((e) => e.knack);
  it('pushes once with each squad, and stops riders; without them nothing of it happens', () => {
    const shove = battle(['shove']);
    const squads = shove.squads.filter((s) => s.mine && s.kind === 'shieldbearer').length;
    expect(knacks(shove).length).toBeGreaterThan(0);
    expect(knacks(shove).length).toBeLessThanOrEqual(squads);
    expect(knacks(battle(['stop'], rider))).toContain('stop');
    expect(knacks(battle([]))).toEqual([]);
  });
  it('a battle with skills is the same when it is played again', () => {
    const two = [battle(['cover', 'banner']), battle(['cover', 'banner'])];
    expect(JSON.stringify(two[0])).toBe(JSON.stringify(two[1]));
  });
});

describe('Sanad in a den', () => {
  const raid = (skills: SkillId[]) =>
    den.newRaid(
      [
        { squad: 'sanad', men: 50, skills },
        { squad: 'haddam', men: 50 },
      ],
      den.denOf(7),
      3,
    );
  const attack = (d: den.Raid, onset: den.Onset): den.Attack => ({
    spot: d.posts.find((p) => p.onset === onset)?.spot ?? 'mid',
    onset,
    part: 1,
    blows: [],
  });
  const fell = (skills: SkillId[], onset: den.Onset, grade: den.Grade) =>
    den.takeBlow(raid(skills), attack(raid(skills), onset), grade).reduce((n, k) => n + k, 0);
  it('meets a charge better, but stands open for nobody', () => {
    expect(fell(['stop'], 'charge', 'perfect')).toBeLessThan(fell([], 'charge', 'perfect'));
    expect(fell(['stop'], 'charge', 'miss')).toBe(fell([], 'charge', 'miss'));
    const d = raid(['stop']);
    expect(den.endAttack(d, attack(d, 'charge'), ['perfect'])).toBe(false);
  });
  it('pushes a post back once in each place', () => {
    const d = raid(['shove']);
    const [spot] = d.raised as [den.Spot];
    expect(den.strike(d, 0, spot, ['perfect', 'ok', 'ok']).shoved).toBe(true);
    expect(d.raised).not.toContain(spot);
    den.endRound(d);
    const [next] = d.raised as [den.Spot];
    expect(den.strike(d, 0, next, ['perfect', 'ok', 'ok']).shoved).toBeUndefined();
  });
});
