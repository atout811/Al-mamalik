import { describe, expect, it } from 'vitest';
import { MarchCommand } from '../commands.ts';
import { boardFromOrders, checkBoard, moveSquad, ordersFromDrag, validateGarrison } from '../index.ts';
import { resolveGarrison } from '../garrison/garrison.ts';
import { layoutOf } from './scenarios.ts';
import { simulateBattleV2 } from './sim.ts';
import {
  buildAttackPlan,
  previewAttack,
  sanitizeAttackPlan,
  snapshotFromLog,
  type AttackDraft,
} from './plan.ts';

const army = { ram: 2, ladders: 2, spearman: 20, archer: 10 };
const draft: AttackDraft = {
  side: 'W',
  waves: [
    ['ram', 'ladders'],
    ['spearman', 'archer', 'knight'],
  ],
  targetPriority: 'towers',
  retreatLossShare: 0.5,
};

describe('drawn attack plan', () => {
  it('draft → plan keeps only the army units and drops junk', () => {
    expect(buildAttackPlan(draft, army)).toEqual({
      side: 'W',
      waves: [
        ['ram', 'ladders'],
        ['spearman', 'archer'],
      ],
      targetPriority: 'towers',
      retreatLossShare: 0.5,
    });
    expect(sanitizeAttackPlan({ side: 'X', waves: [['nope', 'ram', 'ram']], retreatLossShare: 3 })).toEqual({
      waves: [['ram']],
    });
    expect(buildAttackPlan({ waves: [] }, army)).toEqual({});
  });

  it('the plan the UI builds equals the plan the API reads, and gives the same sim result', () => {
    const plan = buildAttackPlan(draft, army);
    const body = MarchCommand.parse(
      JSON.parse(JSON.stringify({ fromRegionId: ID, targetRegionId: ID, units: army, plan })),
    );
    const served = sanitizeAttackPlan(body.plan);
    expect(served).toEqual(plan);
    const layout = layoutOf('ring');
    const def = resolveGarrison(
      { spearman: 20, archer: 10 },
      { wall: { archer: 10 }, gate: {}, rule: 'reserve_to_breach' },
    );
    const rules = { terrain: 'plains' as const };
    const a = simulateBattleV2(army, plan, layout, def, rules, 'seed');
    const b = simulateBattleV2(army, served, layout, def, rules, 'seed');
    expect(b).toEqual(a);
    expect(a.log.side).toBe('W');
  });

  it('preview uses the scout snapshot only and is deterministic', () => {
    const real = simulateBattleV2(
      army,
      {},
      layoutOf('ring'),
      resolveGarrison({ spearman: 20 }, EMPTY),
      { terrain: 'plains' },
      'x',
    );
    const snap = snapshotFromLog(real.log, 'r', 5);
    expect(snap.pieces.every((p) => p.kind !== 'spikes' && p.kind !== 'oil')).toBe(true);
    const p1 = previewAttack(snap, army, buildAttackPlan(draft, army));
    expect(previewAttack(snap, army, buildAttackPlan(draft, army))).toEqual(p1);
    expect(p1.log.side).toBe('W');
  });
});

describe('drag to defend', () => {
  const stationed = { archer: 10, spearman: 8 };
  const pieces = [
    { kind: 'wall_stone' as const },
    { kind: 'wall_stone' as const },
    { kind: 'gate' as const },
  ];
  it('moves squads, clips to capacity and matches the garrison command validation', () => {
    const cap = { wall: 8, gate: 30 };
    let b = boardFromOrders(stationed, { wall: {}, gate: {} });
    b = moveSquad(b, stationed, cap, 'archer', 'reserve', 'wall', 10);
    expect(b.wall).toEqual({ archer: 8 });
    b = moveSquad(b, stationed, cap, 'spearman', 'reserve', 'gate', 9);
    expect(b.gate).toEqual({ spearman: 8 });
    b = moveSquad(b, stationed, { wall: 8, gate: 8 }, 'archer', 'wall', 'gate', 3);
    expect(b.gate).toEqual({ spearman: 8 });
    const orders = ordersFromDrag(b, 'reserve_to_breach');
    const check = validateGarrison({ ...orders, stationed, pieces });
    expect(check.ok).toBe(true);
    expect(check.ok && check.orders).toEqual(orders);
    expect(checkBoard(b, 'reserve_to_breach', stationed, pieces).error).toBeNull();
  });
});

const ID = '11111111-1111-4111-8111-111111111111';
const EMPTY = { wall: {}, gate: {}, rule: 'reserve_to_breach' as const };
