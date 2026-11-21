import { describe, expect, it } from 'vitest';
import { BATTLE_LIVE } from '../config/battle.ts';
import { SIEGE } from '../config/siege.ts';
import { isTruce } from '../time/truce.ts';
import { battleDurationMs, battleEndsAt, liveTick, partialLog } from './live.ts';
import type { SiegeLog } from './types.ts';

const MIN = 60_000;
const NOON = Date.UTC(2026, 10, 23, 10); // 12:00 Cairo

describe('battle duration', () => {
  it('scales between the configured bounds, longer for a capital', () => {
    expect(battleDurationMs(0, false)).toBe(BATTLE_LIVE.field.minMinutes * MIN);
    expect(battleDurationMs(SIEGE.ticks, false)).toBe(BATTLE_LIVE.field.maxMinutes * MIN);
    expect(battleDurationMs(SIEGE.ticks * 3, true)).toBe(BATTLE_LIVE.capital.maxMinutes * MIN);
    expect(battleDurationMs(60, true)).toBeGreaterThan(battleDurationMs(60, false));
  });

  it('is paused by the night truce', () => {
    const start = Date.UTC(2026, 10, 22, 22, 50); // 00:50 Cairo
    const end = battleEndsAt(start, 30 * MIN);
    expect(isTruce(end)).toBe(false);
    expect(end).toBe(Date.UTC(2026, 10, 23, 7, 20)); // 09:20 Cairo: 10 min before 01:00, 20 after 09:00
  });
});

describe('live tick', () => {
  const ends = battleEndsAt(NOON, 40 * MIN);
  it('runs from 0 to the end tick in step with the clock', () => {
    expect(liveTick(100, NOON, ends, NOON - 1)).toBe(0);
    expect(liveTick(100, NOON, ends, NOON + 20 * MIN)).toBe(50);
    expect(liveTick(100, NOON, ends, ends)).toBe(100);
    expect(liveTick(100, NOON, ends, ends + 5 * MIN)).toBe(100);
  });

  it('stands still through the truce', () => {
    const start = Date.UTC(2026, 10, 22, 22, 50);
    const end = battleEndsAt(start, 30 * MIN);
    expect(liveTick(60, start, end, Date.UTC(2026, 10, 22, 23, 30))).toBe(
      liveTick(60, start, end, Date.UTC(2026, 10, 23, 7, 0)),
    );
  });
});

describe('partial log', () => {
  const log = {
    version: 2,
    endTick: 10,
    attackerBefore: { spearman: 10 },
    defenderBefore: { archer: 5 },
    attackerAfter: { spearman: 2 },
    defenderAfter: {},
    outcome: 'attacker_won',
    ending: 'defenders_wiped',
    events: [
      { t: 0, type: 'phase', phase: 'approach' },
      { t: 4, type: 'phase', phase: 'siege' },
      { t: 10, type: 'end', outcome: 'attacker_won', ending: 'defenders_wiped' },
    ],
    squads: [],
    structures: [{ col: 1, row: 1, kind: 'wall_stone', maxHp: 400, hp: 0, damageTaken: 400, damageDealt: 0 }],
  } as unknown as SiegeLog;

  it('cuts the future and hides the result', () => {
    const p = partialLog(log, 5);
    expect(p.events.map((e) => e.t)).toEqual([0, 4]);
    expect(p.attackerAfter).toEqual(log.attackerBefore);
    expect(p.defenderAfter).toEqual(log.defenderBefore);
    expect(p.structures[0]?.hp).toBe(400);
    expect(p.outcome).not.toBe('attacker_won');
    expect(p.live).toBe(true);
    expect(JSON.stringify(p)).not.toContain('defenders_wiped');
  });
});
