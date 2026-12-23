import { BATTLE_SIM_RANKS } from './config/battleSimRanks.ts';
import { expect, it } from 'vitest';
import { DispatchAidCommand, RequestAidCommand } from './aid.ts';
import { simulateCombatRanks } from './battle/ranks/sim.ts';
import type { CombatRanksSquadInput } from './battle/ranks/types.ts';
import { effectLinesV6 } from './battle/effectV6.ts';
import { publicEffect } from './battle/replay.ts';
import { autoFormationRanks, toCombatRanksSide } from './formation/formationRanks.ts';
import { inboxText } from './inbox/inbox.ts';

const targetRegionId = 'dbebc001-316b-4218-87ac-d1d668ce109a';
const id = 'af84fe4e-8b85-4421-bec2-dc8255f2bf22';
const force = { targetRegionId, unit: 'halberdier', count: 30 };

it('takes one place to help: a region or an army', () => {
  expect(DispatchAidCommand.safeParse({ ...force, fromRegionId: id }).success).toBe(true);
  expect(RequestAidCommand.safeParse({ armyId: id, unit: 'archer', count: 5, allyId: id }).success).toBe(
    true,
  );
  expect(RequestAidCommand.safeParse({ ...force, armyId: id, allyId: id }).success).toBe(false);
  expect(RequestAidCommand.safeParse({ unit: 'archer', count: 5, allyId: id }).success).toBe(false);
});

it.each([{ count: 4 }, { count: 31 }, { count: 6.5 }, { unit: 'guard' }, { senderId: id }])(
  'rejects invalid or server-owned fields %o',
  (change) => {
    expect(RequestAidCommand.safeParse({ ...force, allyId: id, ...change }).success).toBe(false);
    expect(DispatchAidCommand.safeParse({ ...force, fromRegionId: id, ...change }).success).toBe(false);
  },
);

const eight = toCombatRanksSide(
  autoFormationRanks({ shieldbearer: 20, archer: 20, swordsman: 20, halberdier: 20, cavalry: 20 }, 'plain'),
  {},
);
const allied: CombatRanksSquadInput = {
  unit: 'swordsman',
  count: 30,
  rows: 3,
  level: 2,
  x: 200,
  y: 505,
  order: 'attack',
  allied: true,
};

it('adds the allied squad to a full army and reports its own survivors', () => {
  const input = { attacker: eight, defender: eight, terrain: 'plain' as const, seed: 'aid' };
  const alone = simulateCombatRanks(input);
  expect(alone.allied).toBeUndefined();
  expect(alone.log.squads.some((s) => 'allied' in s)).toBe(false);
  const both = simulateCombatRanks({
    ...input,
    attacker: [...eight, allied],
    defender: [...eight, allied],
  });
  expect(both.result.attacker.start).toBe(130);
  for (const side of ['attacker', 'defender'] as const) {
    const left = both.allied?.[side] ?? -1;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThanOrEqual(30);
    expect(both.log.squads.filter((s) => s.side === side && s.allied && !s.born)).toHaveLength(1);
  }
});

it('does not count a side ambush as the ally, even beside eight squads', () => {
  const few = eight.map((s) => ({ ...s, count: Math.ceil(s.count / 2) }));
  let cameIn = 0;
  for (let i = 0; i < 3; i++) {
    const {
      log,
      result,
      allied: left,
    } = simulateCombatRanks(
      { attacker: [...eight, allied], defender: few, terrain: 'plain', seed: `ambush-${i}` },
      BATTLE_SIM_RANKS,
      undefined,
      { ambush: { unit: 'swordsman', count: 15, rows: 3, level: 1, side: 'left' } },
    );
    if (log.squads.some((s) => s.ambush)) cameIn++;
    expect(left?.attacker).toBeLessThanOrEqual(30);
    // The ally's dead are part of the side's losses, so its own can be told apart.
    expect(30 - (left?.attacker ?? 0)).toBeLessThanOrEqual(result.attacker.byType.swordsman.lost);
  }
  expect(eight).toHaveLength(8);
  expect(cameIn).toBeGreaterThan(0);
});

it('names the ally in the result, without internal ids', () => {
  const effect = publicEffect({
    allies: [
      { side: 'defender', name: 'ليلى', unit: 'archer', count: 30, left: 12, kingdomId: 'secret' },
      { side: 'nobody' },
    ],
  });
  expect(effect.allies).toEqual([{ side: 'defender', name: 'ليلى', unit: 'archer', count: 30, left: 12 }]);
  expect(effectLinesV6({ role: 'attacker', winner: 'defender', goal: 'raid', effect })).toContain(
    'ليلى ساعد المدافع بـ ٣٠ جندي، فضل منهم ١٢',
  );
});

it('tells each side what happened to the soldiers', () => {
  const data = { allyName: 'ليلى', regionName: 'الوادي', side: 'attack' as const, count: 30 };
  const text = (more: object) =>
    inboxText({ id: 'x', kind: 'aid', createdAt: 0, data: { ...data, ...more } as never });
  expect(text({ event: 'withdrawn' }).title).toBe('ليلى سحب جنوده منك');
  expect(text({ event: 'declined' }).title).toBe('ليلى رفض يبعت جنود');
  expect(text({ event: 'sent_home' }).title).toBe('ليلى رجّعلك جنودك');
  expect(text({ event: 'battle', won: true, left: 10, loot: { wood: 50 } }).detail).toBe(
    'الهجوم على الوادي · فضل ١٠ من ٣٠ · نصيبك: ٥٠ خشب',
  );
  expect(text({ event: 'battle', won: false, left: 0 }).detail).toContain('ماتوا كلهم');
});
