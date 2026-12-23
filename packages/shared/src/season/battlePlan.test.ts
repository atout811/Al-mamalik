/** What a season with a battle plan adds: the side ambush an army carries, stored targets, and the scout in words. */
import { describe, expect, it } from 'vitest';
import { simulateCombatRanks } from '../battle/ranks/sim.ts';
import type { V6Unit } from '../config/v6Units.ts';
import {
  FormationSquadRanksSchema,
  autoFormationRanks,
  fromStoredSquadsRanks,
  fromStoredTemplateRanks,
  toCombatRanksSide,
  templateFromSquadsRanks,
  toStoredSquadRanks,
  usesBattlePlan,
  type RanksFormationSquad,
} from '../formation/formationRanks.ts';
import { scoutedArmy, scoutMix } from '../formation/scoutMix.ts';
import { NORMAL_CLOCK } from '../time/clock.ts';
import {
  MarchKitSchema,
  ambushClosedOn,
  ambushFits,
  lineWithout,
  marchKitPrice,
  seasonHasBattlePlan,
} from './battleKit.ts';
import { scoutReport } from './politics.ts';

const ambush = { unit: 'cavalry', count: 15, rows: 3, side: 'left', target: 'back' } as const;

describe('side ambush of a march', () => {
  it('takes the one preparation slot, at its own price', () => {
    expect(MarchKitSchema.safeParse({ buff: 'victory_call', prep: null, ambush }).success).toBe(true);
    expect(MarchKitSchema.safeParse({ buff: 'victory_call', prep: 'war_drums', ambush }).success).toBe(false);
    for (const count of [11, 16, 12.5])
      expect(
        MarchKitSchema.safeParse({ buff: 'victory_call', prep: null, ambush: { ...ambush, count } }).success,
      ).toBe(false);
    expect(marchKitPrice({ buff: 'victory_call', prep: null, ambush })).toBe(150);
    expect(marchKitPrice({ buff: 'victory_call', prep: null })).toBe(0);
  });

  it('needs the soldiers and a line in front of them', () => {
    expect(ambushFits({ cavalry: 15, archer: 5 }, ambush)).toBe(true);
    expect(ambushFits({ cavalry: 15, archer: 4 }, ambush)).toBe(false);
    expect(ambushFits({ cavalry: 14, archer: 50 }, ambush)).toBe(false);
    expect(lineWithout({ cavalry: 15, archer: 5 }, ambush)).toEqual({ archer: 5 });
    expect(lineWithout({ cavalry: 20 }, ambush)).toEqual({ cavalry: 5 });
    expect(lineWithout({ cavalry: 20 }, null)).toEqual({ cavalry: 20 });
    expect(ambushClosedOn('mountain')).toBe(true);
    expect(ambushClosedOn('river')).toBe(false);
  });

  it('leaves room for the hidden squad among the 8', () => {
    const army = { shieldbearer: 25, swordsman: 15, halberdier: 15, cavalry: 15, archer: 20, hakim: 10 };
    expect(autoFormationRanks(army)).toHaveLength(8);
    expect(autoFormationRanks(army, 'plain', undefined, 7)).toHaveLength(7);
  });

  it('belongs to seasons started with it', () => {
    expect(seasonHasBattlePlan({ battleKit: true, battlePlan: true })).toBe(true);
    expect(seasonHasBattlePlan({ battleKit: true })).toBe(false);
    expect(seasonHasBattlePlan({ battlePlan: true })).toBe(false);
  });
});

describe('stored targets', () => {
  const squad: RanksFormationSquad = { unit: 'archer', count: 20, rows: 4, x: 200, y: 400, target: 'back' };
  it('come back from the database, and unknown ones are dropped', () => {
    expect(fromStoredSquadsRanks([toStoredSquadRanks(squad)])).toEqual([squad]);
    expect(fromStoredTemplateRanks(templateFromSquadsRanks([squad]))[0]?.target).toBe('back');
    expect(
      fromStoredSquadsRanks([{ ...toStoredSquadRanks(squad), target: 'king' }])[0]?.target,
    ).toBeUndefined();
    expect(FormationSquadRanksSchema.safeParse(squad).success).toBe(true);
    expect(FormationSquadRanksSchema.safeParse({ ...squad, target: 'king' }).success).toBe(false);
  });
  it('mark a formation as a battle plan', () => {
    const plain: RanksFormationSquad = { ...squad, target: undefined };
    expect(usesBattlePlan([plain, { ...plain, cue: 'late' }])).toBe(false);
    expect(usesBattlePlan([{ ...plain, cue: 'horse' }])).toBe(true);
    expect(usesBattlePlan([plain, squad])).toBe(true);
  });
});

describe('the scout in words', () => {
  it('counts bandits under the names the player knows', () => {
    const report = scoutReport({ levy: 30, archer: 10 }, 1, NORMAL_CLOCK, 0, true);
    expect(report.majority).toBeNull();
    expect(report.approxTotal).toBe(40);
    const seen = [...(report.mix?.many ?? []), ...(report.mix?.some ?? []), ...(report.mix?.few ?? [])];
    expect(seen).toContain('archer');
    expect(seen).toHaveLength(2);
  });
  it('gives the rehearsal an army that would read the same way', () => {
    for (const units of [
      { archer: 50, shieldbearer: 20, cavalry: 10 },
      { archer: 40, shieldbearer: 40 },
      { archer: 35, shieldbearer: 20, cavalry: 20, hakim: 5 },
    ]) {
      const { total, ...mix } = scoutMix(units);
      const guess = scoutedArmy(mix, total);
      expect(Object.values(guess).reduce((a, b) => a + (b ?? 0), 0)).toBe(80);
      expect(scoutMix(guess)).toMatchObject(mix);
    }
    expect(scoutedArmy({ many: [], some: [], few: [] }, 40)).toEqual({});
  });
});

describe('an ambush beside an ally', () => {
  it('keeps the hidden squad, the ally and the losses of each apart', () => {
    const line = (counts: Partial<Record<V6Unit, number>>) =>
      toCombatRanksSide(autoFormationRanks(counts, 'plain'), {});
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const { result, log, allied } = simulateCombatRanks(
        {
          attacker: [
            ...line({ shieldbearer: 45, archer: 40 }),
            { unit: 'cavalry', count: 20, rows: 3, x: 200, y: 520, level: 1, allied: true },
          ],
          defender: line({ shieldbearer: 50, archer: 50 }),
          terrain: 'plain',
          seed,
        },
        undefined,
        undefined,
        { ambush: { unit: 'cavalry', count: 15, rows: 3, level: 1, side: 'left' } },
      );
      const hidden = log.squads.filter((s) => s.ambush);
      expect(log.squads.filter((s) => s.allied && !s.ambush)).toHaveLength(1);
      expect(hidden.every((s) => !s.allied && s.side === 'attacker')).toBe(true);
      const lost = result.attacker.byType.cavalry?.lost ?? 0;
      const allyLost = 20 - (allied?.attacker ?? 0);
      expect(allyLost).toBeGreaterThanOrEqual(0);
      // What the ally did not lose is the ambush's own loss: never more than hid, never below zero.
      expect(lost - allyLost).toBeGreaterThanOrEqual(0);
      expect(lost - allyLost).toBeLessThanOrEqual(15);
    }
  });
});
