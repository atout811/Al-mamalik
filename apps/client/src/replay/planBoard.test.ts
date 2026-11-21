import { describe, expect, it } from 'vitest';
import { buildAttackPlan, STARTER_LAYOUTS, type SimPiece } from '@mamalik/shared';
import {
  attackBoardFromDraft,
  attackDraft,
  attackStill,
  cycleWave,
  defendBoardFromOrders,
  defendOrders,
  defendStill,
  dropOnLane,
  dropSquad,
  emptyAttackBoard,
  laneOfCell,
  nextRetreat,
  nextRule,
  pieceNear,
  toggleTarget,
} from './planBoard.ts';

const keep = (STARTER_LAYOUTS.find((l) => l.id === 'keep')?.pieces ?? []) as SimPiece[];
const gate = keep.find((p) => p.kind === 'gate') as SimPiece;
const wall = keep.find((p) => p.kind.startsWith('wall') || p.kind === 'tower') as SimPiece;
const army = { ram: 2, spearman: 20, archer: 8, knight: 4 };

describe('attacker board', () => {
  it('lane follows the cell the squad is dropped on, relative to the side', () => {
    expect(laneOfCell('S', 3, 25)).toBe('left');
    expect(laneOfCell('S', 10, 25)).toBe('centre');
    expect(laneOfCell('N', 17, -5)).toBe('right');
    expect(laneOfCell('W', -5, 16)).toBe('right');
    expect(laneOfCell('E', 25, 2)).toBe('left');
  });

  it('badges cycle through the waves and never past the troops there are', () => {
    let b = emptyAttackBoard();
    b = cycleWave(b, 'knight', 4);
    expect(b.waveOf.knight).toBe(1);
    b = cycleWave(cycleWave(cycleWave(b, 'knight', 4), 'knight', 4), 'knight', 4);
    expect(b.waveOf.knight).toBe(0);
    expect(cycleWave(emptyAttackBoard(), 'ram', 1).waveOf.ram).toBe(0);
  });

  it('dropping back in the middle clears the lane; a tap on the same piece clears the target', () => {
    const left = dropOnLane(emptyAttackBoard(), 'knight', 'left');
    expect(left.lanes).toEqual({ knight: 'left' });
    expect(dropOnLane(left, 'knight', 'centre').lanes).toEqual({});
    const t = toggleTarget(left, { col: 4, row: 4 });
    expect(t.target).toEqual({ col: 4, row: 4 });
    expect(toggleTarget(t, { col: 4, row: 4 }).target).toBeUndefined();
  });

  it('board → draft → plan keeps lanes and the tapped target, and drops them when the castle is unknown', () => {
    let b = emptyAttackBoard();
    b = { ...b, side: 'N', retreat: 0.5 };
    b = dropOnLane(b, 'knight', 'right');
    b = { ...b, waveOf: { ram: 0, spearman: 0, archer: 0, knight: 0 } };
    b = cycleWave(b, 'ram', 2);
    b = toggleTarget(b, { col: gate.col, row: gate.row });
    const plan = buildAttackPlan(attackDraft(b, true, keep), army);
    expect(plan).toMatchObject({
      side: 'N',
      retreatLossShare: 0.5,
      lanes: { knight: 'right' },
      siegeTarget: { col: gate.col, row: gate.row },
      targetPriority: 'gate',
    });
    expect(plan.waves).toEqual(
      [['spearman', 'archer', 'knight'], ['ram']].map((w) => expect.arrayContaining(w)),
    );
    const blind = buildAttackPlan(attackDraft(b, false, keep), army);
    expect(blind.siegeTarget).toBeUndefined();
    expect(blind.lanes).toEqual({ knight: 'right' });
  });

  it('a draft round-trips through the board', () => {
    const d = {
      side: 'W' as const,
      waves: [['ram'], ['spearman']] as never,
      lanes: { knight: 'left' as const },
      retreatLossShare: 0.25,
    };
    const b = attackBoardFromDraft(d);
    expect(b.waveOf).toEqual({ ram: 0, spearman: 1 });
    expect(attackDraft(b, false, keep)).toMatchObject({
      side: 'W',
      lanes: { knight: 'left' },
      retreatLossShare: 0.25,
    });
  });

  it('retreat steps cycle through the choices', () => {
    expect([0, 0.25, 0.5, 0.75].map(nextRetreat)).toEqual([0.25, 0.5, 0.75, 0]);
  });

  it('the still picture puts the squads where the plan says and plays nothing', () => {
    const still = (lane: 'left' | 'centre') =>
      attackStill({
        army,
        plan: { side: 'S', ...(lane === 'left' ? { lanes: { knight: 'left' as const } } : {}) },
        pieces: keep,
        foe: { spearman: 10 },
        terrain: 'plains',
      });
    const a = still('centre');
    const b = still('left');
    expect(a.events).toEqual([]);
    expect(a.squads.filter((s) => s.side === 'attacker').every((s) => s.spawnTick === 0)).toBe(true);
    const knight = (l: typeof a) => l.squads.find((s) => s.unit === 'knight');
    expect(knight(b)?.col).toBeLessThan(knight(a)?.col ?? 0);
  });
});

describe('defender board', () => {
  const stationed = { archer: 10, spearman: 10, swordsman: 6 };
  const start = defendBoardFromOrders(stationed, { wall: {}, gate: {}, rule: 'reserve_to_breach' });

  it('dropping on a wall piece puts the troops there and marks the post', () => {
    const b = dropSquad(start, stationed, keep, 'archer', 'reserve', wall.col + 0.5, wall.row + 0.5);
    expect(b.board.wall.archer).toBeGreaterThan(0);
    expect(b.posts).toEqual([{ col: wall.col, row: wall.row }]);
    expect(defendOrders(b).posts).toEqual(b.posts);
  });

  it('dropping on the gate fills the gate; on open ground it sets the reserve', () => {
    const g = dropSquad(start, stationed, keep, 'spearman', 'reserve', gate.col + 0.5, gate.row + 0.5);
    expect(g.board.gate.spearman).toBeGreaterThan(0);
    expect(g.posts).toEqual([]);
    const r = dropSquad(g, stationed, keep, 'spearman', 'gate', 9.5, 10.5);
    expect(r.reserveAt).toEqual({ col: 9, row: 10 });
    expect(r.board.gate.spearman ?? 0).toBe(0);
  });

  it('a drop outside the castle does nothing', () => {
    expect(dropSquad(start, stationed, keep, 'archer', 'reserve', 30, 30)).toBe(start);
  });

  it('the still picture shows the garrison on the chosen posts and the reserve where it waits', () => {
    const b = dropSquad(
      { ...start, reserveAt: { col: 4, row: 4 } },
      stationed,
      keep,
      'archer',
      'reserve',
      wall.col + 0.5,
      wall.row + 0.5,
    );
    const log = defendStill({ stationed, orders: defendOrders(b), pieces: keep, terrain: 'plains' });
    const onWall = log.squads.filter((s) => s.role === 'wall');
    expect(onWall.length).toBeGreaterThan(0);
    expect(new Set(onWall.map((s) => `${s.col},${s.row}`))).toEqual(new Set([`${wall.col},${wall.row}`]));
    expect(log.squads.find((s) => s.role === 'reserve')).toMatchObject({ col: 4, row: 4 });
    expect(log.squads.some((s) => s.side === 'attacker')).toBe(false);
  });

  it('piece lookup prefers the gate and rules cycle', () => {
    expect(pieceNear(keep, gate.col + 0.5, gate.row + 0.5)?.kind).toBe('gate');
    expect(pieceNear(keep, 9.5, 9.5)).toBeUndefined();
    expect(nextRule('reserve_to_breach')).toBe('archers_hunt_siege');
  });
});
