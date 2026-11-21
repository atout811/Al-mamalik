import { describe, expect, it } from 'vitest';
import { resolveGarrison, validateGarrison } from '../garrison/garrison.ts';
import { sanitizeAttackPlan, snapshotFromLog } from './plan.ts';
import { autoAttackDraft, autoGarrisonOrders, frontPiece, sideStrength } from './boardPlan.ts';
import { fortressLayout, garrisonOf, layoutOf } from './scenarios.ts';
import { simulateBattleV2 } from './sim.ts';
import type { AttackPlanV2 } from './types.ts';

const rules = { terrain: 'plains' as const };
const army = { ram: 2, catapult: 2, spearman: 24, archer: 10, knight: 6 };
type Run = ReturnType<typeof simulateBattleV2>;
const run = (
  plan: AttackPlanV2,
  layout = layoutOf('keep'),
  garrison = garrisonOf({ archer: 10 }, { spearman: 12 }, { spearman: 10 }),
  seed = 'plan',
): Run => simulateBattleV2(army, plan, layout, garrison, rules, seed);
const total = (u: Record<string, number | undefined>) =>
  Object.values(u).reduce<number>((a, b) => a + (b ?? 0), 0);
const hitCells = (r: Run) => {
  const n = new Map<string, number>();
  for (const e of r.log.events)
    if (e.type === 'wall_hit') n.set(`${e.col},${e.row}`, (n.get(`${e.col},${e.row}`) ?? 0) + e.damage);
  return n;
};

describe('plan board: attacker', () => {
  it('same seed and same plan give the same battle', () => {
    const plan: AttackPlanV2 = { side: 'N', lanes: { knight: 'left' }, siegeTarget: { col: 10, row: 0 } };
    expect(run(plan)).toEqual(run(plan));
  });

  it('flank vs front: a lane moves the start zone and changes the log', () => {
    const front = run({ side: 'S' });
    const flank = run({ side: 'S', lanes: { knight: 'left', spearman: 'right' } });
    const left = flank.log.squads.find((s) => s.unit === 'knight');
    const right = flank.log.squads.find((s) => s.unit === 'spearman');
    expect(left?.col).toBeLessThan(10);
    expect(right?.col).toBeGreaterThan(10);
    expect(flank.log.squads.map((s) => s.col)).not.toEqual(front.log.squads.map((s) => s.col));
    expect(flank.log.events).not.toEqual(front.log.events);
  });

  it('a lane is relative to the side: west attackers spread along rows', () => {
    const r = run({ side: 'W', lanes: { knight: 'right' } });
    const k = r.log.squads.find((s) => s.unit === 'knight');
    expect(k?.col).toBeLessThan(0);
    expect(k?.row).toBeGreaterThan(10);
  });

  it('siege target: the tapped wall takes more siege damage than without the tap', () => {
    const layout = fortressLayout();
    expect(layout.some((p) => p.kind === 'tower' && p.col === 6 && p.row === 19)).toBe(true);
    const g = garrisonOf({}, {}, { spearman: 4 });
    const siege = { ram: 'left', catapult: 'left' } as const;
    const byGate = run({ side: 'S', targetPriority: 'gate', lanes: siege }, layout, g);
    const byTap = run(
      { side: 'S', targetPriority: 'gate', lanes: siege, siegeTarget: { col: 6, row: 19 } },
      layout,
      g,
    );
    const share = (r: Run) => hitCells(r).get('6,19') ?? 0;
    expect(share(byTap)).toBeGreaterThan(share(byGate));
    expect(share(byTap)).toBeGreaterThan(0);
  });

  it('withdraw rule: a lower share pulls the army out earlier and saves troops', () => {
    const hard = garrisonOf({ archer: 20 }, { spearman: 20 }, { spearman: 30, archer: 10 });
    const fight = run({ side: 'S' }, layoutOf('keep'), hard);
    const careful = run({ side: 'S', retreatLossShare: 0.25 }, layoutOf('keep'), hard);
    expect(careful.log.ending).toBe('retreat');
    expect(careful.log.endTick).toBeLessThan(fight.log.endTick);
    expect(total(careful.log.attackerAfter)).toBeGreaterThan(total(fight.log.attackerAfter));
  });

  it('sanitizer drops junk lanes and out-of-grid targets', () => {
    expect(
      sanitizeAttackPlan({
        lanes: { knight: 'left', nope: 'left', archer: 'up', ram: 'centre' },
        siegeTarget: { col: 3, row: 40 },
      }),
    ).toEqual({ lanes: { knight: 'left' } });
    expect(sanitizeAttackPlan({ siegeTarget: { col: 3, row: 19 } })).toEqual({
      siegeTarget: { col: 3, row: 19 },
    });
  });

  it('auto plan is deterministic and attacks the thinnest side', () => {
    const layout = layoutOf('keep').filter((p) => p.kind === 'gate' || p.row !== 0);
    const a = simulateBattleV2({ spearman: 10 }, {}, layout, garrisonOf({}, {}, { spearman: 3 }), rules, 'x');
    const snap = snapshotFromLog(a.log, 'r', 0);
    const d1 = autoAttackDraft(snap, army);
    expect(autoAttackDraft(snap, army)).toEqual(d1);
    expect(d1.waves?.[0]).toEqual(['catapult', 'ram']);
    expect(d1.lanes).toEqual({ knight: 'left' });
    expect(d1.retreatLossShare).toBe(0.5);
    const st = sideStrength(snap.pieces);
    expect(st[d1.side ?? 'S']).toBe(Math.min(...Object.values(st)));
    expect(autoAttackDraft(null, army).side).toBe('S');
  });

  it('front piece prefers the gate', () => {
    const layout = layoutOf('keep');
    const gate = layout.find((p) => p.kind === 'gate');
    expect(gate).toBeDefined();
    const side = gate?.row === 19 ? 'S' : gate?.row === 0 ? 'N' : gate?.col === 0 ? 'W' : 'E';
    expect(frontPiece(layout, side)).toEqual({ col: gate?.col, row: gate?.row });
  });
});

describe('plan board: defender', () => {
  const layout = fortressLayout();
  const cells = (r: Run) =>
    r.log.squads.filter((s) => s.side === 'defender' && s.role === 'wall').map((s) => `${s.col},${s.row}`);

  it('placed posts take every wall squad, and unplaced wall spreads out', () => {
    const base = garrisonOf({ archer: 20 }, {}, {});
    const spread = run({}, layout, base);
    const placed = run({}, layout, {
      ...base,
      posts: [
        { col: 6, row: 0 },
        { col: 13, row: 0 },
      ],
    });
    expect(new Set(cells(placed))).toEqual(new Set(['6,0', '13,0']));
    expect(new Set(cells(spread)).size).toBeGreaterThan(2);
    expect(placed.log.events).not.toEqual(spread.log.events);
  });

  it('where the garrison stands changes the fight: archers on the attacked side hurt more', () => {
    const base = garrisonOf({ archer: 20 }, {}, {});
    const at = (row: number) => ({
      ...base,
      posts: [
        { col: 6, row },
        { col: 13, row },
      ],
    });
    const big = { spearman: 90, archer: 20 };
    const fight = (g: ReturnType<typeof at>) =>
      simulateBattleV2(big, { side: 'S' }, layout, g, rules, 'plan');
    const front = fight(at(19));
    const back = fight(at(0));
    const volleys = (r: Run) =>
      r.log.events.reduce(
        (sum, e) => (e.type === 'shoot' && e.squad?.startsWith('Dw') ? sum + e.damage : sum),
        0,
      );
    expect(volleys(front)).toBeGreaterThan(volleys(back));
  });

  it('golden: archers placed on the south wall maul a frontal attack; a west flank on a tapped wall wins cheaply', () => {
    const army = { ram: 2, catapult: 3, spearman: 30, swordsman: 16, archer: 10, knight: 6 };
    const home = {
      ...garrisonOf({ archer: 12 }, { spearman: 6 }, {}),
      posts: [
        { col: 6, row: 19 },
        { col: 13, row: 19 },
      ],
    };
    const fight = (plan: AttackPlanV2) => simulateBattleV2(army, plan, layout, home, rules, 'demo');
    const front = fight({ side: 'S' });
    const flank = fight({ side: 'W', lanes: { knight: 'left' }, siegeTarget: { col: 0, row: 6 } });
    expect([front.result, front.log.ending, total(front.log.attackerAfter)]).toEqual([
      'attacker_won',
      'castle_taken',
      7,
    ]);
    expect([flank.result, flank.log.ending, total(flank.log.attackerAfter)]).toEqual([
      'attacker_won',
      'defenders_wiped',
      60,
    ]);
  });

  it('the reserve waits where the player said', () => {
    const g = { ...garrisonOf({}, {}, { spearman: 10 }), reserveAt: { col: 3, row: 3 } };
    const r = run({}, layout, g);
    const reserve = r.log.squads.find((s) => s.role === 'reserve');
    expect([reserve?.col, reserve?.row]).toEqual([3, 3]);
  });

  it('invalid placement is refused, valid placement is saved and survives resolve', () => {
    const base = { wall: { archer: 4 }, gate: {}, rule: 'reserve_to_breach', stationed: { archer: 4 } };
    const ok = validateGarrison({
      ...base,
      pieces: layout,
      posts: [{ col: 6, row: 0 }],
      reserveAt: { col: 9, row: 9 },
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(resolveGarrison({ archer: 4 }, ok.orders).posts).toEqual([{ col: 6, row: 0 }]);
    const bad = validateGarrison({ ...base, pieces: layout, posts: [{ col: 9, row: 9 }] });
    expect(bad).toEqual({ ok: false, error: 'garrison_bad_post' });
    const onWall = validateGarrison({ ...base, pieces: layout, reserveAt: { col: 6, row: 0 } });
    expect(onWall).toEqual({ ok: false, error: 'garrison_bad_post' });
  });

  it('auto defence gives a plan that has archers on the wall', () => {
    const o = autoGarrisonOrders({ archer: 10, spearman: 10 }, true);
    expect(o.wall.archer).toBe(10);
    expect(o.gate.spearman).toBeGreaterThan(0);
    expect(autoGarrisonOrders({ archer: 10 }, false).wall).toEqual({});
  });
});
