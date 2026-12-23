/* eslint-disable @typescript-eslint/no-non-null-assertion -- indexes into fixtures built in the test */
import { describe, expect, it } from 'vitest';
import {
  FORMATION_V6,
  templateFromSquadsRanks,
  validateFormationRanks,
  type CountsV6,
  type RanksFormationSquad,
} from '@mamalik/shared';
import {
  adjustSquadCount,
  autoDraftV6,
  deployFromReserve,
  deployedTotal,
  disbandDraftSquad,
  draftFromTemplateV6,
  reshapeDraftSquad,
  reserveOf,
  sameDraftV6,
  planDraftV6,
  planNeeds,
  setSquadCue,
  setSquadOrder,
  setSquadPincer,
  splitDraftSquad,
  squadAtPoint,
  totalReserveCount,
  type DraftV6,
} from './draftV6.ts';

const ROSTER: CountsV6 = {
  shieldbearer: 30,
  swordsman: 20,
  halberdier: 20,
  cavalry: 20,
  archer: 20,
  sapper: 15,
  hakim: 15,
};

describe('autoDraftV6 (Tactical Ranks)', () => {
  it('places up to 100 of a 140-strong roster in <= 8 squads and keeps the rest in reserve', () => {
    const d = autoDraftV6(ROSTER, 'plain');
    expect(d.squads.length).toBeGreaterThan(0);
    expect(d.squads.length).toBeLessThanOrEqual(FORMATION_V6.maxSquads);
    expect(deployedTotal(d)).toBe(100);
    expect(
      validateFormationRanks({ squads: d.squads, kind: 'defence', terrain: 'plain', available: ROSTER }),
    ).toBeNull();
    expect(totalReserveCount(d, ROSTER)).toBe(40);
  });

  it('places everyone of a small roster and keeps the reserve empty', () => {
    const small: CountsV6 = { archer: 12, shieldbearer: 10 };
    const d = autoDraftV6(small, 'mountain', 'shield_wall');
    expect(deployedTotal(d)).toBe(22);
    expect(totalReserveCount(d, small)).toBe(0);
    expect(
      validateFormationRanks({ squads: d.squads, kind: 'defence', terrain: 'mountain', available: small }),
    ).toBeNull();
  });
});

describe('squad reshape, split, disband, count and orders', () => {
  const base: DraftV6 = {
    squads: [
      { unit: 'shieldbearer', count: 20, rows: 4, x: 140, y: 360 },
      { unit: 'archer', count: 16, rows: 3, x: 260, y: 455 },
    ],
  };

  it('moves, turns and widens a squad within bounds and rejects overlaps', () => {
    const moved = reshapeDraftSquad(base, 0, base.squads[0]!, 'move', 20, 15, 'plain');
    expect(moved.ok).toBe(true);
    if (moved.ok) {
      expect(moved.draft.squads[0]!.x).toBe(160);
      expect(moved.draft.squads[0]!.y).toBe(375);
      expect(
        validateFormationRanks({ squads: moved.draft.squads, kind: 'defence', terrain: 'plain' }),
      ).toBeNull();
    }
    const turned = reshapeDraftSquad(base, 0, base.squads[0]!, 'turn', 24, 0, 'plain');
    expect(turned.ok).toBe(true);
    if (turned.ok) expect(turned.draft.squads[0]!.angle).toBe(30);

    const collide = reshapeDraftSquad(base, 0, base.squads[0]!, 'move', 120, 95, 'plain');
    expect(collide).toMatchObject({ ok: false, reason: 'overlap' });
  });

  it('splits a squad >= 10 into two legal squads and refuses splitting < 10', () => {
    const sp = splitDraftSquad(base, 0, 'plain');
    expect(sp.ok).toBe(true);
    if (sp.ok) {
      expect(sp.draft.squads).toHaveLength(3);
      expect(deployedTotal(sp.draft)).toBe(36);
      expect(
        validateFormationRanks({ squads: sp.draft.squads, kind: 'defence', terrain: 'plain' }),
      ).toBeNull();
    }
    const tiny: DraftV6 = { squads: [{ unit: 'archer', count: 8, rows: 2, x: 200, y: 450 }] };
    expect(splitDraftSquad(tiny, 0, 'plain')).toMatchObject({ ok: false, reason: 'min_squad' });
  });

  it('disbands a squad on defence (fixing protect indices) and refuses disband on attack', () => {
    const guarded = setSquadOrder(base, 0, { protect: 1 });
    expect(guarded.squads[0]!.order).toEqual({ protect: 1 });
    expect(disbandDraftSquad(guarded, 1, 'attack')).toMatchObject({ ok: false, reason: 'attack_keep_all' });
    const dis = disbandDraftSquad(guarded, 1, 'defence');
    expect(dis.ok).toBe(true);
    if (dis.ok) {
      expect(dis.draft.squads).toHaveLength(1);
      expect(dis.draft.squads[0]!.order).toBeUndefined();
    }
  });

  it('adjusts count and deploys from reserve respecting min-5 and 100 cap', () => {
    const avail: CountsV6 = { shieldbearer: 30, archer: 25, cavalry: 15 };
    const plus = adjustSquadCount(base, 0, 5, avail, 'defence', 'plain');
    expect(plus.ok).toBe(true);
    if (plus.ok) expect(plus.draft.squads[0]!.count).toBe(25);

    const dep = deployFromReserve(base, 'cavalry', avail, 'plain');
    expect(dep.ok).toBe(true);
    if (dep.ok) {
      expect(dep.draft.squads).toHaveLength(3);
      expect(reserveOf(dep.draft, avail).cavalry).toBeUndefined();
      expect(
        validateFormationRanks({
          squads: dep.draft.squads,
          kind: 'defence',
          terrain: 'plain',
          available: avail,
        }),
      ).toBeNull();
    }
  });
});

describe('ready plans and timing', () => {
  it('says what a plan is missing instead of laying out a plan that does nothing', () => {
    const bows: CountsV6 = { shieldbearer: 30, archer: 20 };
    for (const plan of ['anvil', 'pincer', 'waves', 'ambush'] as const)
      expect(planNeeds(plan, planDraftV6(bows, 'plain', plan)), plan).toContain('محتاجة');
    expect(planNeeds('free', planDraftV6(bows, 'plain', 'free'))).toBeNull();
    expect(planNeeds('anvil', planDraftV6(ROSTER, 'plain', 'anvil'))).toBeNull();
  });

  it('splitting by hand keeps the timing, and the halves of a dividing squad take one side each', () => {
    const one: DraftV6 = { squads: [{ unit: 'swordsman', count: 40, rows: 4, x: 200, y: 400 }] };
    const split = splitDraftSquad(setSquadCue(setSquadPincer(one, 0), 0, 'contact'), 0, 'plain');
    expect(split.ok).toBe(true);
    const [a, b] = [...split.draft.squads].sort((p, q) => p.x - q.x);
    expect(a).toMatchObject({ count: 20, order: 'left', cue: 'contact' });
    expect(b).toMatchObject({ count: 20, order: 'right', cue: 'contact' });
    expect(split.draft.squads.some((s) => s.pincer)).toBe(false);
  });
});

describe('templates and hit testing', () => {
  it('expands a saved Ranks template onto a smaller roster legally', () => {
    const tpl = templateFromSquadsRanks(autoDraftV6(ROSTER, 'plain').squads);
    const small: CountsV6 = { shieldbearer: 15, archer: 12 };
    const d = draftFromTemplateV6(tpl, small, 'forest');
    expect(deployedTotal(d)).toBe(27);
    expect(
      validateFormationRanks({ squads: d.squads, kind: 'defence', terrain: 'forest', available: small }),
    ).toBeNull();
  });

  it('sameDraftV6 and squadAtPoint behave consistently', () => {
    const a: RanksFormationSquad[] = [
      { unit: 'archer', count: 15, rows: 3, x: 140, y: 450 },
      { unit: 'hakim', count: 10, rows: 2, x: 260, y: 450 },
    ];
    expect(sameDraftV6({ squads: a }, { squads: [...a] })).toBe(true);
    expect(sameDraftV6({ squads: a }, { squads: [a[0]!] })).toBe(false);
    expect(squadAtPoint(a, 145, 452)).toBe(0);
    expect(squadAtPoint(a, 50, 300)).toBe(-1);
  });
});
