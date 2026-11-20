import { describe, expect, it } from 'vitest';
import { SIEGE } from '@mamalik/shared';
import { timelineMarks, isSiegeLog, replayAt } from './state.ts';
import { sampleBattle } from './sample.ts';

const log = sampleBattle(undefined, 'test-seed').log;
const total = (u: Readonly<Record<string, number | undefined>>) =>
  Object.values(u).reduce<number>((n, v) => n + (v ?? 0), 0);

describe('replayAt', () => {
  it('starts with full squads and intact pieces', () => {
    const s = replayAt(log, 0);
    expect(s.pieces.every((p) => p.hp === p.maxHp && !p.destroyed)).toBe(true);
    for (const sq of s.squads) expect(sq.count).toBe(log.squads.find((i) => i.id === sq.id)?.count);
    expect(s.ended).toBe(false);
  });

  it('is a pure function of the log: scrubbing back gives the same state', () => {
    const a = replayAt(log, 40);
    replayAt(log, log.endTick);
    expect(replayAt(log, 40)).toEqual(a);
  });

  it('at the end matches the stored result', () => {
    const s = replayAt(log, log.endTick);
    expect(s.ended).toBe(true);
    const alive = (side: 'attacker' | 'defender') =>
      s.squads.filter((q) => q.side === side && !q.lost).reduce((n, q) => n + q.count, 0);
    expect(alive('attacker')).toBe(total(log.attackerAfter));
    expect(alive('defender')).toBe(total(log.defenderAfter));
  });

  it('marks pieces destroyed at their breach tick', () => {
    const breach = log.events.find((e) => e.type === 'breach');
    expect(breach).toBeDefined();
    if (breach?.type !== 'breach') return;
    const at = (t: number) =>
      replayAt(log, t).pieces.find((p) => p.col === breach.col && p.row === breach.row);
    expect(at(breach.t - 1)?.destroyed).toBe(false);
    expect(at(breach.t)?.destroyed).toBe(true);
  });

  it('reconstructs the gate opening interval after a scrub', () => {
    const gate = log.structures.find((p) => p.kind === 'gate');
    expect(gate).toBeDefined();
    if (!gate) return;
    const { col, row } = gate;
    const logWithSortie = { ...log, events: [{ type: 'gate_open' as const, col, row, t: 2, squad: 'D0' }] };
    const at = (t: number) => {
      const state = replayAt(logWithSortie, t);
      return (state.pieces.find((p) => p.col === col && p.row === row)?.openUntil ?? -1) >= state.tick;
    };
    expect(at(2)).toBe(true);
    expect(at(3 + SIEGE.gateOpenTicks)).toBe(false);
    expect(at(1)).toBe(false);
    expect(at(2 + SIEGE.gateOpenTicks)).toBe(true);
  });

  it('retains a movement direction while identifying the tick when it actually moved', () => {
    const squad = log.squads[0];
    expect(squad).toBeDefined();
    if (!squad) return;
    const { id, col, row } = squad;
    const state = replayAt({ ...log, events: [{ type: 'move', squad: id, t: 2, col: col + 1, row }] }, 3);
    expect(state.squads[0]).toMatchObject({ col: col + 1, fromCol: col, movedAt: 2 });
  });

  it('recognises v2 logs only', () => {
    expect(isSiegeLog(log)).toBe(true);
    expect(isSiegeLog({ rounds: [] })).toBe(false);
    expect(isSiegeLog(null)).toBe(false);
  });

  it('builds timeline marks in time order ending with the end mark', () => {
    const marks = timelineMarks(log, {
      phase: (p) => p,
      breach: (k) => k,
      lost: 'lost',
      trap: 'trap',
      end: 'end',
    });
    expect(marks.length).toBeGreaterThan(2);
    expect(marks.at(-1)?.kind).toBe('end');
    expect(marks.map((m) => m.t)).toEqual([...marks.map((m) => m.t)].sort((a, b) => a - b));
  });
});
