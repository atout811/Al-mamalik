import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_V2, simulateBattle, type SimLog, type SimSide } from '@mamalik/shared';
import { narrateRound, pickMoments, resultEvidence } from './narration.ts';
import { buildFrames } from './timeline.ts';

const names = { attacker: 'كريم', defender: 'سارة' };
const side = (units: [SimSide['squads'][number]['unit'], number, number, number][]): SimSide => ({
  squads: units.map(([unit, size, col, row]) => ({ unit, size, col, row })),
});

/** A real version 5 battle: a small defender against a larger attacker with a catapult, so someone breaks. */
function v2Log(seed: string | number): SimLog {
  const a = side([
    ['spearman', 30, 2, 2],
    ['swordsman', 30, 2, 1],
    ['catapult', 5, 0, 2],
  ]);
  const d = side([
    ['levy', 10, 0, 2],
    ['archer', 8, 1, 1],
  ]);
  return simulateBattle(a, d, { terrain: 'plain' }, seed, BATTLE_SIM_V2).log;
}

describe('replay of a Combat V2 log', () => {
  const log = v2Log('cv2-client');
  const frames = buildFrames(log);

  it('is a version 5 log', () => {
    expect(log.sim_version).toBe(5);
  });

  it('carries the log cohesion into every frame, starting at 100', () => {
    expect(frames[0]?.cohesion).toEqual({ attacker: 100, defender: 100 });
    log.rounds.forEach((events, i) => {
      const frame = frames[i + 1];
      for (const e of events)
        if (e.t === 'cohesion') {
          // The last cohesion event of the round for a side is what the bar shows (a break zeroes it).
          const lastOfSide = events.filter((o) => o.t === 'cohesion' && o.side === e.side).at(-1);
          const broke = events.some((o) => o.t === 'break' && o.side === e.side);
          expect(frame?.cohesion?.[e.side]).toBe(
            broke ? 0 : lastOfSide?.t === 'cohesion' ? lastOfSide.v : -1,
          );
        }
    });
  });

  it('marks the broken side from the break round on, and the result says why', () => {
    const breakRound = log.rounds.findIndex((r) => r.some((e) => e.t === 'break'));
    expect(log.summary.reason).toBe('broken');
    expect(breakRound).toBeGreaterThanOrEqual(0);
    const who = log.rounds[breakRound]?.find((e) => e.t === 'break');
    expect(frames[breakRound]?.broken).toBeNull();
    expect(frames[breakRound + 1]?.broken).toBe(who?.t === 'break' ? who.side : null);
    expect(frames.at(-1)?.cohesion?.[frames.at(-1)?.broken ?? 'attacker']).toBe(0);
    expect(resultEvidence(log)).toBe('صفوف الطرف الخاسر انهارت');
  });

  it('narrates a break as the round line, ahead of everything else, and as a ribbon', () => {
    const base = v2Log('cv2-client');
    const withBreak: SimLog = {
      ...base,
      rounds: [
        [
          { t: 'hit', s: 0, to: 1, dmg: 1, kill: 1 },
          { t: 'break', side: 'defender' },
        ],
      ],
    };
    expect(narrateRound(withBreak, 1, names)).toEqual({
      text: 'صفوف جيش سارة انهارت',
      moment: 'collapse',
    });
    expect([...pickMoments(withBreak).values()]).toEqual(['الصفوف انهارت!']);
  });
});

describe('a default (version 4) log replays as before', () => {
  it('has no cohesion in any frame and no break', () => {
    const log = simulateBattle(
      side([
        ['spearman', 20, 2, 2],
        ['archer', 10, 1, 1],
      ]),
      side([['levy', 12, 0, 2]]),
      { terrain: 'plain' },
      3,
    ).log;
    expect(log.sim_version).toBe(4);
    const frames = buildFrames(log);
    expect(frames.every((f) => f.cohesion === null && f.broken === null)).toBe(true);
  });
});
