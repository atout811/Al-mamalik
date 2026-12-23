import { describe, expect, it } from 'vitest';
import type { RanksFormationSquad } from '@mamalik/shared';
import { hideFromSquad, setSquadOrder, setSquadTarget } from './draftV6.ts';

const squad = (
  unit: RanksFormationSquad['unit'],
  count: number,
  more: Partial<RanksFormationSquad> = {},
) => ({
  unit,
  count,
  rows: 3,
  x: 200,
  y: 400,
  ...more,
});

describe('hiding a squad at the side', () => {
  it('takes a small squad whole, and 15 at most of a big one', () => {
    const draft = { squads: [squad('cavalry', 12), squad('archer', 25), squad('swordsman', 17)] };
    const whole = hideFromSquad(draft, 0, 'left');
    expect(whole?.hidden).toEqual({ unit: 'cavalry', count: 12, rows: 3, side: 'left' });
    expect(whole?.draft.squads.map((s) => s.count)).toEqual([25, 17]);
    expect(hideFromSquad(draft, 1, 'right')?.draft.squads[1]?.count).toBe(10);
    // Five at least stay in the line.
    expect(hideFromSquad(draft, 2, 'right')?.hidden.count).toBe(12);
  });

  it('keeps "protect" on the right squad when the numbers move', () => {
    const draft = {
      squads: [
        squad('cavalry', 12),
        squad('archer', 20),
        squad('swordsman', 20, { order: { protect: 1 } }),
        squad('shieldbearer', 20, { order: { protect: 0 } }),
      ],
    };
    const left = hideFromSquad(draft, 0, 'left')?.draft.squads;
    expect(left?.[1]?.order).toEqual({ protect: 0 });
    expect(left?.[2]?.order).toBeUndefined();
  });

  it('refuses the last squad, a tiny one, and a ninth squad', () => {
    expect(hideFromSquad({ squads: [squad('cavalry', 12)] }, 0, 'left')).toBeNull();
    expect(hideFromSquad({ squads: [squad('cavalry', 11), squad('archer', 20)] }, 0, 'left')).toBeNull();
    expect(
      hideFromSquad({ squads: Array.from({ length: 8 }, () => squad('archer', 20)) }, 0, 'left'),
    ).toBeNull();
  });
});

describe('target', () => {
  it('lives beside an order, but not beside protect', () => {
    const draft = setSquadTarget({ squads: [squad('cavalry', 20), squad('archer', 20)] }, 0, 'back');
    expect(setSquadOrder(draft, 0, 'left').squads[0]).toMatchObject({ order: 'left', target: 'back' });
    const guard = setSquadOrder(draft, 0, { protect: 1 });
    expect(guard.squads[0]?.target).toBeUndefined();
    expect(setSquadTarget(guard, 0, 'front').squads[0]?.order).toBeUndefined();
  });
});
