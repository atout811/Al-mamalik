import { describe, expect, it } from 'vitest';
import { BATTLE_PLANS, planFormation } from './battlePlans.ts';
import { FORMATION_V6 } from '../config/formation.ts';
import {
  RANKS_QUICK_PLANS,
  autoFormationRanks,
  countsOfRanks,
  expandTemplateRanks,
  fitToGarrisonRanks,
  fromStoredSquadsRanks,
  pickFightersRanks,
  templateFromSquadsRanks,
  toStoredSquadRanks,
  validateFormationRanks,
  validateTemplateRanks,
  validateTrapPlacementRanks,
  type RanksFormationSquad,
} from './formationRanks.ts';
import { totalV6 } from './formationV6.ts';

describe('Tactical Ranks formations (1–8 squads, <= 100 fighting, 150 cap, min 5/squad)', () => {
  it('generates valid non-overlapping formations for all 4 quick plans and all 4 terrains', () => {
    const roster = { shieldbearer: 35, halberdier: 15, cavalry: 20, archer: 25, hakim: 5 };
    for (const terrain of ['plain', 'forest', 'mountain', 'river'] as const) {
      for (const plan of RANKS_QUICK_PLANS) {
        const squads = autoFormationRanks(roster, terrain, plan.id);
        expect(squads.length).toBeGreaterThanOrEqual(1);
        expect(squads.length).toBeLessThanOrEqual(FORMATION_V6.maxSquads);
        expect(totalV6(countsOfRanks(squads))).toBe(100);
        expect(validateFormationRanks({ squads, kind: 'defence', terrain, available: roster })).toBeNull();
      }
    }
  });

  it('rejects 1-soldier decoy squads when the player owns >= 5 of that unit, but allows < 5 if total < 5', () => {
    const decoy: RanksFormationSquad[] = [
      { unit: 'shieldbearer', count: 1, rows: 1, x: 140, y: 330 },
      { unit: 'shieldbearer', count: 19, rows: 4, x: 260, y: 330 },
    ];
    expect(validateFormationRanks({ squads: decoy, kind: 'defence', available: { shieldbearer: 20 } })).toBe(
      'formation_bad_size',
    );

    // Only 3 archers left in garrison: allowed as 1 single squad of 3, refused if split into 2+1.
    const threeOk: RanksFormationSquad[] = [{ unit: 'archer', count: 3, rows: 1, x: 200, y: 450 }];
    expect(validateFormationRanks({ squads: threeOk, kind: 'defence', available: { archer: 3 } })).toBeNull();

    const threeSplit: RanksFormationSquad[] = [
      { unit: 'archer', count: 2, rows: 1, x: 150, y: 450 },
      { unit: 'archer', count: 1, rows: 1, x: 250, y: 450 },
    ];
    expect(validateFormationRanks({ squads: threeSplit, kind: 'defence', available: { archer: 3 } })).toBe(
      'formation_bad_size',
    );
  });

  it('fits saved formations proportionally on losses and overflow, keeping up to 50 in reserve', () => {
    const initial = { shieldbearer: 40, cavalry: 20, archer: 40 };
    const saved = autoFormationRanks(initial, 'plain', 'balanced');

    // Overflow to 150 garrison -> 100 fight, 50 stay in reserve.
    const full = fitToGarrisonRanks(saved, { shieldbearer: 60, cavalry: 30, archer: 60 }, 'plain');
    expect(totalV6(countsOfRanks(full.squads))).toBe(100);
    expect(totalV6(full.reserve)).toBe(50);
    expect(validateFormationRanks({ squads: full.squads, kind: 'defence', terrain: 'plain' })).toBeNull();

    // Heavy casualties down to 8 shields + 4 archers -> merges tiny squads so min 5 holds cleanly.
    const hurt = fitToGarrisonRanks(saved, { shieldbearer: 8, archer: 4 }, 'mountain');
    expect(totalV6(countsOfRanks(hurt.squads))).toBe(12);
    expect(totalV6(hurt.reserve)).toBe(0);
    expect(
      validateFormationRanks({
        squads: hurt.squads,
        kind: 'defence',
        terrain: 'mountain',
        available: { shieldbearer: 8, archer: 4 },
      }),
    ).toBeNull();
  });

  it('round-trips templates and stored jsonb cells and validates trap coordinates', () => {
    const roster = { shieldbearer: 40, halberdier: 10, cavalry: 20, archer: 30 };
    const squads = autoFormationRanks(roster, 'river', 'flank');
    const tpl = templateFromSquadsRanks(squads);
    expect(validateTemplateRanks(tpl)).toBeNull();

    const expanded = expandTemplateRanks(
      tpl,
      { shieldbearer: 30, halberdier: 10, cavalry: 10, archer: 20 },
      'mountain',
    );
    expect(totalV6(countsOfRanks(expanded.squads))).toBe(70);
    expect(
      validateFormationRanks({ squads: expanded.squads, kind: 'defence', terrain: 'mountain' }),
    ).toBeNull();

    const stored = squads.map(toStoredSquadRanks);
    expect(fromStoredSquadsRanks(stored)).toEqual(squads);

    const planned = planFormation({ ...roster, swordsman: 20 }, 'plain', 'pincer');
    expect(planned.some((s) => s.pincer) && planned.some((s) => s.cue)).toBe(true);
    const cells = JSON.parse(JSON.stringify(planned.map(toStoredSquadRanks))) as Record<string, unknown>[];
    expect(fromStoredSquadsRanks(cells as never)).toEqual(planned);
    // A cue from another version is dropped, not the squad.
    const other = fromStoredSquadsRanks(cells.map((c) => ({ ...c, cue: 'someday' })) as never);
    expect(other).toHaveLength(planned.length);
    expect(other.some((s) => s.cue)).toBe(false);

    expect(validateTrapPlacementRanks({ id: 'quicksand_sigil', x: 200, y: 250 }, 'mountain')).toBe(true);
    expect(validateTrapPlacementRanks({ id: 'quicksand_sigil', x: 30, y: 250 }, 'mountain')).toBe(false);
  });

  it('keeps >= 5 soldiers for small unit types when garrison overflows 100 (fixes formation_bad_size on save)', () => {
    // Exact reported overflow garrison (166 total, 5 hakim -> naive scaling gave 3 hakim, rejected by validator).
    const reported = {
      shieldbearer: 25,
      swordsman: 16,
      cavalry: 60,
      archer: 41,
      sapper: 19,
      hakim: 5,
    };
    const pool = pickFightersRanks(reported);
    expect(totalV6(pool)).toBe(100);
    expect(pool.hakim).toBe(5);

    for (const terrain of ['plain', 'forest', 'mountain', 'river'] as const) {
      for (const plan of BATTLE_PLANS) {
        const squads = planFormation(reported, terrain, plan.id);
        expect(totalV6(countsOfRanks(squads))).toBe(100);
        expect(validateFormationRanks({ squads, kind: 'defence', terrain, available: reported })).toBeNull();
      }
      const fitted = fitToGarrisonRanks(autoFormationRanks(reported, terrain), reported, terrain);
      expect(totalV6(countsOfRanks(fitted.squads))).toBe(100);
      expect(totalV6(fitted.reserve)).toBe(66);
      expect(
        validateFormationRanks({ squads: fitted.squads, kind: 'defence', terrain, available: reported }),
      ).toBeNull();
    }

    // Standard 150-cap garrisons with 5, 6, 7 of one or many types, and < 5 types still allowed.
    const cases = [
      { shieldbearer: 80, archer: 65, hakim: 5 },
      { shieldbearer: 74, archer: 70, sapper: 6 },
      { shieldbearer: 73, archer: 70, halberdier: 7 },
      { shieldbearer: 120, halberdier: 5, swordsman: 5, cavalry: 5, archer: 5, sapper: 5, hakim: 5 },
      { shieldbearer: 100, archer: 47, hakim: 3 },
    ];
    for (const garrison of cases) {
      const squads = autoFormationRanks(garrison, 'plain', 'balanced');
      expect(totalV6(countsOfRanks(squads))).toBe(100);
      expect(
        validateFormationRanks({ squads, kind: 'defence', terrain: 'plain', available: garrison }),
      ).toBeNull();

      const tpl = templateFromSquadsRanks(squads);
      const expanded = expandTemplateRanks(tpl, garrison, 'plain');
      expect(
        validateFormationRanks({
          squads: expanded.squads,
          kind: 'defence',
          terrain: 'plain',
          available: garrison,
        }),
      ).toBeNull();
    }

    // Edge case: tiny room where not every type can reach minSquadSize drops overflow cleanly.
    const tiny = pickFightersRanks({ shieldbearer: 10, swordsman: 10, cavalry: 10 }, 12, 5);
    expect(totalV6(tiny)).toBe(12);
    expect(Object.values(tiny).every((n) => n >= 5)).toBe(true);
  });
});
