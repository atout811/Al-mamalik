import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_RANKS } from '../../config/battleSimRanks.ts';
import { BATTLE_KIT, type BattleKit } from '../../config/battleKit.ts';
import { planFormation } from '../../formation/battlePlans.ts';
import { toCombatRanksSide } from '../../formation/formationRanks.ts';
import { kitLogFor, simulateCombatRanks, whyBattleRanks } from './sim.ts';

const side = (units: Parameters<typeof planFormation>[0]) =>
  toCombatRanksSide(planFormation(units, 'plain', 'free'), {});
const bows = side({ shieldbearer: 30, archer: 60, hakim: 10 });
const foot = side({ shieldbearer: 40, halberdier: 30, swordsman: 30 });
const fight = (attacker: typeof bows, defender: typeof bows, kit?: BattleKit, seed = 'kit') =>
  simulateCombatRanks({ attacker, defender, terrain: 'plain', seed }, BATTLE_SIM_RANKS, undefined, kit);

describe('battle kit', () => {
  it('an empty kit fights exactly the live battle, and a kit is deterministic', () => {
    const plain = fight(bows, foot).log;
    expect(fight(bows, foot, {}).log.frames).toEqual(plain.frames);
    const kit: BattleKit = { attackerBuff: 'victory_call', defenderBuff: 'mirror_shield' };
    expect(fight(bows, foot, kit).log).toEqual(fight(bows, foot, kit).log);
  });

  it('the mirror opens once, on the first missile, and only missiles come back', () => {
    const { log, result } = fight(bows, foot, { defenderBuff: 'mirror_shield' });
    expect(log.events.filter((e) => e.kind === 'buff')).toHaveLength(1);
    expect(result.kit?.reflected).toBeGreaterThan(0);
    const melee = fight(foot, foot, { defenderBuff: 'mirror_shield' });
    expect(melee.log.events.some((e) => e.kind === 'buff')).toBe(false);
    expect(melee.log.frames).toEqual(fight(foot, foot).log.frames);
  });

  it('the trench is lit once by an attacker, and never without one in it', () => {
    const { log, result } = fight(foot, bows, { trap: { id: 'fire_trench', x: 200, y: 250 } });
    const lit = log.events.filter((e) => e.kind === 'kittrap');
    expect(lit).toHaveLength(1);
    expect(log.squads[lit[0]?.target ?? -1]?.side).toBe('attacker');
    expect(result.kit?.burned.attacker).toBeGreaterThan(0);
  });

  it('the victory call helps after an enemy squad broke, or is weaker when ours broke first', () => {
    let called = 0;
    let weak = 0;
    for (let i = 0; i < 24; i++) {
      const [a, d] = i % 2 ? [foot, bows] : [bows, foot];
      const { log } = fight(a, d, { attackerBuff: 'victory_call' }, `call-${i}`);
      const firstBreak = log.events.find((e) => e.kind === 'rout');
      const call = log.events.find((e) => e.kind === 'buff');
      const off = log.events.find((e) => e.kind === 'buffoff');
      if (call && off) expect(off.tick).toBeLessThanOrEqual(call.tick);
      if (call) {
        called++;
        expect(log.squads[call.target ?? -1]?.side).toBe('attacker');
      }
      if (off) {
        weak++;
        if (firstBreak && firstBreak.tick === off.tick) expect(firstBreak.side).toBe('attacker');
      }
    }
    expect(called).toBeGreaterThan(0);
    expect(called).toBeGreaterThan(12);
    expect(weak).toBeGreaterThan(0);
    expect(BATTLE_KIT.buffs.victory_call.ticks).toBe(50);
  });

  it('the drums bring the army in sooner', () => {
    const reach = (kit: BattleKit) =>
      fight(foot, bows, kit).log.events.find(
        (e) => e.kind === 'charge' || e.kind === 'rout' || e.kind === 'kittrap',
      )?.tick ?? 999;
    const trap = { id: 'fire_trench', x: 200, y: 250 } as const;
    expect(reach({ trap, attackerPrep: 'war_drums' })).toBeLessThan(reach({ trap }));
    expect(fight(foot, bows, { attackerPrep: 'war_drums' }).log.events.filter((e) => e.prep)).toHaveLength(1);
  });

  it('the trap guard cuts only the attacker burn, and does nothing without a trap', () => {
    const trap = { id: 'fire_trench', x: 200, y: 250 } as const;
    const open = fight(foot, bows, { trap }).result.kit?.burned.attacker ?? 0;
    const safe = fight(foot, bows, { trap, attackerPrep: 'trap_guard' }).result.kit?.burned.attacker ?? 0;
    expect(safe).toBeLessThan(open * 0.6);
    const idle = fight(foot, bows, { attackerPrep: 'trap_guard' }).log;
    expect(idle.frames).toEqual(fight(foot, bows).log.frames);
    expect(idle.events.some((e) => e.prep)).toBe(false);
  });

  it('the rally banner turns back the first fleeing attacker squad, once', () => {
    let turned = 0;
    for (let i = 0; i < 12; i++) {
      const { log } = fight(foot, bows, { attackerPrep: 'rally_banner' }, `banner-${i}`);
      const back = log.events.filter((e) => e.prep === 'rally_banner');
      const firstRout = log.events.find((e) => e.kind === 'rout' && e.side === 'attacker');
      expect(back).toHaveLength(firstRout ? 1 : 0);
      if (!firstRout || !back[0]) continue;
      turned++;
      expect(back[0].tick).toBe(firstRout.tick);
      const again = log.events.find(
        (e) => e.kind === 'rout' && e.actor === back[0]?.actor && e.tick > firstRout.tick,
      );
      if (again)
        expect(again.tick - firstRout.tick).toBeGreaterThanOrEqual(BATTLE_KIT.preps.rally_banner.holdTicks);
    }
    expect(turned).toBeGreaterThan(0);
  });

  it('the sandstorm stops every missile at the attacker for its time, and only his own archers wait', () => {
    const { ticks } = BATTLE_KIT.buffs.sandstorm;
    const early = (kit?: BattleKit) => {
      const { log } = fight(foot, bows, kit);
      const frame = log.frames.find((f) => f.tick >= ticks);
      const men = (side: string) =>
        log.squads.reduce((n, s, i) => n + (s.side === side ? (frame?.squads[i]?.[2] ?? 0) : 0), 0);
      return { mine: men('attacker'), log };
    };
    const storm = early({ attackerBuff: 'sandstorm' });
    expect(storm.mine).toBeGreaterThanOrEqual(early().mine);
    expect(storm.log.summary.kit?.stormBlocked).toBeGreaterThan(0);
    expect(storm.log.events.filter((e) => e.buff === 'sandstorm')).toHaveLength(1);
  });

  it('steadfast stands the first broken defending squad up once, on the spot', () => {
    let stood = 0;
    for (let i = 0; i < 12; i++) {
      const { log } = fight(foot, bows, { defenderBuff: 'steadfast' }, `stead-${i}`);
      const up = log.events.filter((e) => e.buff === 'steadfast');
      const first = log.events.find((e) => e.kind === 'rout' && e.side === 'defender');
      expect(up).toHaveLength(first ? 1 : 0);
      const at = up[0];
      if (!at || at.target === undefined) continue;
      stood++;
      const { ticks } = BATTLE_KIT.buffs.steadfast;
      const spots = log.frames
        .filter((f) => f.tick >= at.tick && f.tick < at.tick + ticks)
        .flatMap((f) => (f.squads[at.target as number]?.[2] ? [f.squads[at.target as number]] : []));
      const first2 = spots[0] ?? [0, 0];
      // Losses and turning shift the middle of a squad a little; it never walks.
      for (const s of spots)
        expect(Math.hypot((s?.[0] ?? 0) - first2[0], (s?.[1] ?? 0) - first2[1])).toBeLessThan(12);
      const again = log.events.find(
        (e) => e.kind === 'rout' && e.actor === at.target && e.tick > at.tick && e.tick < at.tick + ticks,
      );
      expect(again).toBeUndefined();
    }
    expect(stood).toBeGreaterThan(0);
  });

  it('the sand pit holds one squad in place, less with the guard', () => {
    const trap = { id: 'sand_pit', x: 200, y: 250 } as const;
    const stay = (kit: BattleKit) => {
      const { log } = fight(foot, bows, kit);
      const hit = log.events.filter((e) => e.kind === 'kittrap');
      expect(hit).toHaveLength(1);
      const { tick, target } = hit[0] as { tick: number; target: number };
      const y = (t: number) => log.frames.find((f) => f.tick >= t)?.squads[target]?.[1] ?? 0;
      return Math.abs(y(tick + 30) - y(tick + 2));
    };
    expect(stay({ trap })).toBeLessThan(4);
    expect(stay({ trap, attackerPrep: 'trap_guard' })).toBeGreaterThan(stay({ trap }));
  });

  it('the stakes wait for horsemen and nobody else', () => {
    const trap = { id: 'wood_stakes', x: 105, y: 250 } as const;
    const noHorse = fight(foot, bows, { trap }).log;
    expect(noHorse.events.some((e) => e.kind === 'kittrap')).toBe(false);
    expect(noHorse.frames).toEqual(fight(foot, bows).log.frames);
    const horse = side({ shieldbearer: 40, cavalry: 60 });
    let hits = 0;
    for (const x of [105, 200, 295]) {
      const { log, result } = fight(horse, bows, { trap: { ...trap, x } });
      const hit = log.events.find((e) => e.kind === 'kittrap');
      if (!hit) continue;
      hits++;
      expect(log.squads[hit.target ?? -1]?.unit).toBe('cavalry');
      expect(result.kit?.burned.attacker).toBeGreaterThan(0);
    }
    expect(hits).toBeGreaterThan(0);
  });

  it('what a side never used stays hidden from the other side and from strangers', () => {
    // No missiles and no riders: the mirror, the stakes and the guard never act.
    const kit: BattleKit = {
      attackerBuff: 'victory_call',
      attackerPrep: 'trap_guard',
      defenderBuff: 'mirror_shield',
      trap: { id: 'wood_stakes', x: 200, y: 250 },
    };
    const { log } = fight(foot, foot, kit);
    expect(kitLogFor(log, 'attacker').kit?.trap).toBeUndefined();
    expect(kitLogFor(log, 'attacker').kit?.defenderBuff).toBeUndefined();
    expect(kitLogFor(log, 'attacker').kit?.attackerPrep).toBe('trap_guard');
    expect(kitLogFor(log, 'defender').kit?.trap).toEqual(kit.trap);
    expect(kitLogFor(log, 'defender').kit?.attackerPrep).toBeUndefined();
    expect(kitLogFor(log, null).kit?.trap).toBeUndefined();
    expect(whyBattleRanks(log, 'defender').join()).not.toContain('واقي الفخاخ');
    const lit = fight(foot, bows, { trap: { id: 'fire_trench', x: 200, y: 250 } }).log;
    expect(kitLogFor(lit, 'attacker').kit?.trap?.id).toBe('fire_trench');
  });
});
