import { describe, expect, it } from 'vitest';
import { BATTLE_KIT, type BattleKit, type SideAmbush } from '../../config/battleKit.ts';
import { BATTLE_CUES } from '../../config/battleBrain.ts';
import { BATTLE_SIM_RANKS } from '../../config/battleSimRanks.ts';
import type { V6xTerrain } from '../../config/battleSimHex.ts';
import { planFormation } from '../../formation/battlePlans.ts';
import { toCombatRanksSide } from '../../formation/formationRanks.ts';
import { kitLogFor, simulateCombatRanks, whyBattleRanks } from './sim.ts';
import type { CombatRanksLog, CombatRanksSquadInput } from './types.ts';

type Units = Parameters<typeof planFormation>[0];
const side = (units: Units, terrain: V6xTerrain = 'plain') =>
  toCombatRanksSide(planFormation(units, terrain, 'free'), {});
const bows = side({ shieldbearer: 40, archer: 60 });
const foot = side({ shieldbearer: 40, halberdier: 30, swordsman: 30 });
const horse = side({ shieldbearer: 50, cavalry: 50 });
const fight = (
  attacker: readonly CombatRanksSquadInput[],
  defender: readonly CombatRanksSquadInput[],
  kit?: BattleKit,
  terrain: V6xTerrain = 'plain',
  seed = 'plan',
) => simulateCombatRanks({ attacker, defender, terrain, seed }, BATTLE_SIM_RANKS, undefined, kit);
const give = (
  army: readonly CombatRanksSquadInput[],
  unit: CombatRanksSquadInput['unit'],
  extra: Partial<CombatRanksSquadInput>,
) => army.map((s) => (s.unit === unit ? { ...s, ...extra } : s));
const firstMove = (log: CombatRanksLog, i: number) => {
  const at = log.frames[0]?.squads[i];
  return log.frames.find((f) => {
    const s = f.squads[i];
    return !!s && !!at && Math.hypot(s[0] - at[0], s[1] - at[1]) > 6;
  })?.tick;
};
const ambush = (extra: Partial<SideAmbush> = {}): SideAmbush => ({
  unit: 'swordsman',
  count: 12,
  rows: 3,
  level: 1,
  side: 'left',
  ...extra,
});

describe('target group', () => {
  it('is only a preference: with none of the group there the battle is the ordinary one', () => {
    const plain = fight(foot, foot).log;
    const told = fight(give(foot, 'swordsman', { target: 'horse' }), foot).log;
    expect(told.frames).toEqual(plain.frames);
    expect(whyBattleRanks(told).join()).toContain('مالقاش');
  });

  it('sends riders at the front line, who otherwise ride for the archers', () => {
    const marks = (target?: 'front') => {
      const army = target ? give(horse, 'cavalry', { target }) : horse;
      const { log } = fight(army, bows);
      const hits = log.frames.flatMap((f) =>
        (f.shots ?? []).filter(([from]) => log.squads[from]?.unit === 'cavalry').slice(0, 1),
      );
      return log.squads[hits[0]?.[1] ?? -1]?.unit;
    };
    expect(marks('front')).toBe('shieldbearer');
    expect(marks()).toBe('archer');
  });
});

describe('new cues', () => {
  it('horse: moves when enemy riders charge, and with no riders when the lines meet', () => {
    const waiting = give(foot, 'swordsman', { cue: 'horse' });
    const i = foot.findIndex((s) => s.unit === 'swordsman');
    const go = (log: CombatRanksLog) => log.events.find((e) => e.kind === 'go' && e.actor === i)?.tick ?? -1;
    const riders = fight(waiting, horse).log;
    expect(go(riders)).toBeGreaterThan(0);
    expect(firstMove(riders, i)).toBeGreaterThanOrEqual(go(riders));
    const none = fight(waiting, foot).log;
    const contact = fight(give(foot, 'swordsman', { cue: 'contact' }), foot).log;
    expect(go(none)).toBe(go(contact));
  });

  it('broken: moves after an enemy squad fled, or at the latest at the time limit', () => {
    const i = foot.findIndex((s) => s.unit === 'swordsman');
    let onRout = 0;
    for (let n = 0; n < 6; n++) {
      const { log } = fight(
        give(foot, 'swordsman', { cue: 'broken' }),
        n % 2 ? bows : horse,
        undefined,
        'plain',
        `b${n}`,
      );
      const go = log.events.find((e) => e.kind === 'go' && e.actor === i);
      if (!go) continue;
      expect(go.tick).toBeLessThanOrEqual(BATTLE_CUES.latest);
      const rout = log.events.find((e) => e.kind === 'rout' && e.side === 'defender');
      if (rout && rout.tick < go.tick) onRout++;
    }
    expect(onRout).toBeGreaterThan(0);
  });
});

describe('side ambush', () => {
  it('comes in once from its side, about 4 seconds after contact, touching nobody', () => {
    for (const from of ['left', 'right'] as const) {
      const { log, result } = fight(foot, bows, { ambush: ambush({ side: from }) });
      const ev = log.events.filter((e) => e.kind === 'ambush');
      expect(ev).toHaveLength(1);
      const tick = ev[0]?.tick ?? 0;
      expect(tick).toBeGreaterThan(BATTLE_KIT.ambush.afterContact);
      expect(tick).toBeLessThanOrEqual(BATTLE_KIT.ambush.latest + 20);
      expect(from === 'left' ? (ev[0]?.x ?? 999) : 400 - (ev[0]?.x ?? 0)).toBeLessThan(60);
      expect(Math.abs((ev[0]?.y ?? 0) - BATTLE_KIT.ambush.y)).toBeLessThanOrEqual(BATTLE_KIT.ambush.search);
      expect(log.frames[0]?.squads[ev[0]?.actor ?? -1]?.[2]).toBe(0);
      expect(result.attacker.start).toBe(112);
    }
  });

  it('its first strike shakes one squad, once', () => {
    const rule = BATTLE_KIT.ambush as { shock: number };
    const { shock } = rule;
    // The battle is the same up to the strike, so the difference in morale is the surprise alone.
    const moraleAfter = (power: number) => {
      rule.shock = power;
      try {
        const { log } = fight(foot, foot, { ambush: ambush({ count: 15 }) });
        const hits = log.events.filter((e) => e.kind === 'surprise');
        expect(hits).toHaveLength(1);
        const { tick, target = -1 } = hits[0] as { tick: number; target?: number };
        expect(log.squads[target]?.side).toBe('defender');
        return log.frames.find((f) => f.tick === tick)?.squads[target]?.[5] ?? -1;
      } finally {
        rule.shock = shock;
      }
    };
    expect(moraleAfter(0) - moraleAfter(shock)).toBeGreaterThan(15);
  });

  it('is closed on mountain, and an empty kit changes nothing', () => {
    const plain = fight(foot, bows, {}, 'mountain').log;
    expect(fight(foot, bows, { ambush: ambush() }, 'mountain').log.frames).toEqual(plain.frames);
  });

  it('goes home unharmed when the army breaks first, and stays a secret', () => {
    const weak = side({ archer: 8 });
    const { log, result } = fight(weak, foot, { ambush: ambush() });
    expect(result.winner).toBe('defender');
    if (log.events.some((e) => e.kind === 'ambush')) throw new Error('the army lived too long for this test');
    expect(result.attacker.byType.swordsman).toEqual({ start: 12, remaining: 12, lost: 0 });
    expect(log.squads.some((s) => s.ambush)).toBe(false);
    expect(kitLogFor(log, 'defender').kit?.ambush).toBeUndefined();
    expect(kitLogFor(log, 'attacker').kit?.ambush).toBeDefined();
  });

  it('the same seed gives the same battle', () => {
    const kit = { ambush: ambush({ unit: 'cavalry', target: 'back' }) };
    expect(fight(foot, bows, kit).log).toEqual(fight(foot, bows, kit).log);
  });
});
