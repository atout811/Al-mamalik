import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_V2, BATTLE_SIM_V3, simulateBattle, type SimLog, type SimSide } from '@mamalik/shared';
import { detectMoments, PACE_TEMPO, pickKeyMoments, roundPace } from './moments.ts';
import { momentBanner, momentLine, narrateRound, pickMoments, resultEvidence } from './narration.ts';
import { buildFrames, losses } from './timeline.ts';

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
    const moments = detectMoments(withBreak);
    expect(moments.some((m) => m.kind === 'collapse' && m.side === 'defender')).toBe(true);
    const picked = pickKeyMoments(moments);
    const key = picked.get(1);
    expect(key?.kind).toBe('collapse');
    expect(key && momentBanner(withBreak, key)).toBe('الصفوف انهارت!');
    expect(key && momentLine(withBreak, key, names)).toBe('صفوف جيش سارة انهارت');
    expect(roundPace(withBreak.rounds[0] ?? [])).toBe('dwell');
  });

  it('keeps collapse ahead of other moments on the same round', () => {
    const base = v2Log('cv2-client');
    const crowded: SimLog = {
      ...base,
      rounds: [
        [
          { t: 'hit', s: 0, to: 1, dmg: 10, kill: 1, crit: true },
          { t: 'die', s: 1 },
          { t: 'wall', s: 2, piece: 0, dmg: 100, broken: true },
          { t: 'break', side: 'defender' },
        ],
      ],
    };
    const key = pickKeyMoments(detectMoments(crowded)).get(1);
    expect(key?.kind).toBe('collapse');
    expect(key && momentBanner(crowded, key)).toBe('الصفوف انهارت!');
    expect(key && momentLine(crowded, key, names)).toBe('صفوف جيش سارة انهارت');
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

describe('tower break in Combat V2 timeline and moments', () => {
  it('tracks tower hp and broken state, and emits "البرج وقع!" breach moment', () => {
    const a: SimSide = {
      squads: [
        { unit: 'levy', size: 40, col: 0, row: 1 },
        { unit: 'archer', size: 20, col: 0, row: 2, order: 'hold' },
        { unit: 'catapult', size: 5, col: 1, row: 2, order: 'hold' },
        { unit: 'catapult', size: 5, col: 1, row: 3, order: 'hold' },
      ],
    };
    const d: SimSide = {
      squads: [
        { unit: 'levy', size: 40, col: 0, row: 1 },
        { unit: 'levy', size: 40, col: 0, row: 2 },
        { unit: 'archer', size: 30, col: 1, row: 1 },
      ],
      fortPieces: [{ piece: 'tower', col: 1, row: 1 }],
    };
    const log = simulateBattle(a, d, { terrain: 'plain' }, 'tower-break-ui', BATTLE_SIM_V2).log;
    const frames = buildFrames(log);
    expect(frames[0]?.pieces[0]?.maxHp).toBeGreaterThan(0);
    expect(frames[0]?.pieces[0]?.broken).toBe(false);
    expect(frames.at(-1)?.pieces[0]?.broken).toBe(true);
    expect(frames.at(-1)?.pieces[0]?.hp).toBe(0);
    const breakRound = log.rounds.findIndex((r) => r.some((e) => e.t === 'hit' && e.piece === 0 && e.broken));
    expect(breakRound).toBeGreaterThanOrEqual(0);
    expect(narrateRound(log, breakRound + 1, names).text).toContain('البرج وقع!');
    const keyMoments = [...pickKeyMoments(detectMoments(log)).values()].map((m) => momentBanner(log, m));
    expect(keyMoments).toContain('البرج وقع!');
  });
});

describe('replay of a Combat V3 (sim_version 6) log', () => {
  it('reads charge snapshots and synergies directly from the log, and stays 0 on v4/v5', () => {
    const a = side([
      ['spearman', 15, 2, 1],
      ['swordsman', 15, 2, 2],
      ['archer', 12, 1, 1],
      ['cavalry', 8, 0, 3],
    ]);
    const d = side([
      ['spearman', 15, 0, 1],
      ['swordsman', 15, 0, 2],
      ['archer', 12, 1, 1],
      ['healer', 8, 2, 2],
    ]);
    const v6 = simulateBattle(a, d, { terrain: 'plain' }, 'cv3-replay', BATTLE_SIM_V3).log;
    expect(v6.sim_version).toBe(6);
    const frames = buildFrames(v6);
    expect(frames).toHaveLength(v6.rounds.length + 1);
    expect(frames[0]?.squads.every((s) => s.charge === 0)).toBe(true);
    expect(frames[1]?.synergies?.attacker.length).toBeGreaterThan(0);

    // Every charge event in round r is reflected accurately in frame r+1.
    v6.rounds.forEach((events, i) => {
      const f = frames[i + 1];
      for (const e of events) {
        if (e.t === 'charge') {
          expect(f?.squads[e.s]?.charge).toBe(e.v);
        }
      }
    });
    const last = frames.at(-1);
    expect(last?.men[v6.summary.winner]).toBe(losses(v6, v6.summary.winner).left);
    if (v6.summary.reason === 'broken') {
      const loser = v6.summary.winner === 'attacker' ? 'defender' : 'attacker';
      expect(last?.broken).toBe(loser);
      expect(last?.cohesion?.[loser]).toBe(0);
    } else {
      expect(last?.men).toEqual({
        attacker: losses(v6, 'attacker').left,
        defender: losses(v6, 'defender').left,
      });
    }

    // Legacy v5 log keeps charge at 0 across all frames.
    const v5 = v2Log('cv2-client');
    expect(buildFrames(v5).every((f) => f.squads.every((s) => s.charge === 0))).toBe(true);
  });

  it('targets 20–45s playback at 1x for typical 8–12 round v5/v6 battles', () => {
    // Estimate ArenaScene.playRound timing with ROUND_BEAT=620, MOMENT_HOLD=950, minRound=1550.
    const estimateDurationSec = (log: SimLog): number => {
      const moments = pickKeyMoments(detectMoments(log));
      let ms = 900 + 500;
      log.rounds.forEach((events, i) => {
        const pace = roundPace(events);
        const tempo = PACE_TEMPO[pace];
        const moveCounts = new Map<number, number>();
        for (const e of events) if (e.t === 'move') moveCounts.set(e.s, (moveCounts.get(e.s) ?? 0) + 1);
        const maxSteps = Math.max(0, ...moveCounts.values());
        const walkMs = maxSteps > 0 ? maxSteps * 780 + (maxSteps - 1) * 85 : 0;
        const hasStrike = events.some((e) => e.t === 'hit' || e.t === 'wall' || e.t === 'heal');
        const hasArcher = events.some((e) => e.t === 'hit' && log.squads[e.s]?.unit === 'archer');
        const attackAt = walkMs > 0 ? walkMs + 160 : 120;
        const land = hasArcher ? 750 : hasStrike ? 200 : 0;
        const settle = (hasStrike ? attackAt + land : walkMs > 0 ? attackAt : 0) + 120;
        const key = moments.get(i + 1);
        const length = Math.max(settle + 620, 1550) + (key ? 950 : 0);
        ms += length / tempo + (key ? 300 : 0);
      });
      return ms / 1000;
    };

    const a = side([
      ['spearman', 18, 2, 1],
      ['swordsman', 18, 2, 2],
      ['archer', 12, 1, 1],
      ['cavalry', 8, 0, 3],
    ]);
    const d = side([
      ['spearman', 18, 0, 1],
      ['swordsman', 18, 0, 2],
      ['archer', 12, 1, 1],
      ['cavalry', 8, 2, 3],
    ]);
    let checked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const log = simulateBattle(a, d, { terrain: 'plain' }, seed, BATTLE_SIM_V3).log;
      if (log.rounds.length >= 8 && log.rounds.length <= 12) {
        const sec = estimateDurationSec(log);
        expect(sec).toBeGreaterThanOrEqual(20);
        expect(sec).toBeLessThanOrEqual(45);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
