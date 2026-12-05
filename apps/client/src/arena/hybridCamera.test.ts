import { describe, expect, it } from 'vitest';
import {
  BATTLE_SIM,
  DUMMY_ARMIES,
  SAMPLE_FORMATION,
  simulateBattle,
  type SimEvent,
  type SimLog,
} from '@mamalik/shared';
import { arenaLayout } from './layout.ts';
import { buildFrames } from './timeline.ts';
import {
  HYBRID_MAX_MOMENTS,
  HYBRID_MAX_ZOOM,
  HYBRID_MOMENT_GAP,
  hybridCameraPose,
  hybridFocusViewport,
  hybridWidePose,
  selectHybridMoments,
  type HybridMoment,
} from './hybridCamera.ts';

const board = BATTLE_SIM.board;
const baseline = simulateBattle(SAMPLE_FORMATION, DUMMY_ARMIES.balanced.side, { terrain: 'plain' }, 1).log;
const fixture = (rounds: SimEvent[][]): SimLog => ({
  ...baseline,
  rounds,
  squads: [
    { id: 0, side: 'attacker', unit: 'swordsman', size: 20, x: 2, y: 1 },
    { id: 1, side: 'defender', unit: 'swordsman', size: 20, x: 5, y: 1 },
    { id: 2, side: 'defender', unit: 'archer', size: 20, x: 7, y: 2 },
    { id: 3, side: 'attacker', unit: 'levy', size: 10, x: null, y: null },
  ],
  pieces: [{ id: 0, kind: 'wall', x: 4, y: 1, hp: 50 }],
});
const hit = { t: 'hit', s: 0, to: 1, dmg: 20, kill: 5 } as const;
const wall = { t: 'wall', s: 0, piece: 0, dmg: 50, broken: true } as const;
const rout = { t: 'rout', s: 1, men: 5 } as const;

describe('cinematic moments from logged events', () => {
  it('chooses the breach over lesser events in the same round and uses post-move cells', () => {
    const log = fixture([[{ t: 'move', s: 0, x: 3, y: 1 }, hit, wall, rout]]);
    const moments = selectHybridMoments(log, buildFrames(log));
    expect(moments.size).toBe(1);
    expect(moments.get(1)).toEqual({
      round: 1,
      kind: 'breach',
      eventIndex: 2,
      points: [
        { x: 3, y: 1 },
        { x: 4, y: 1 },
      ],
    });
  });

  it('keeps manning defender in the focus for a hit that breaches a wall', () => {
    const log = fixture([[{ ...hit, broken: true, piece: 0, pieceDmg: 50 }]]);
    expect(selectHybridMoments(log, buildFrames(log)).get(1)?.points).toEqual([
      { x: 2, y: 1 },
      { x: 4, y: 1 },
      { x: 5, y: 1 },
    ]);
  });

  it('does not invent cinematic events from routine actions, missing positions or reduced motion', () => {
    const log = fixture([
      [
        { ...hit, kill: 0 },
        { ...hit, s: 3 },
        { t: 'move', s: 0, x: 3, y: 1 },
      ],
    ]);
    expect(selectHybridMoments(log, buildFrames(log)).size).toBe(0);
    const eventful = fixture([[wall]]);
    expect(selectHybridMoments(eventful, buildFrames(eventful), true).size).toBe(0);
    expect(selectHybridMoments(eventful, []).size).toBe(0);
  });

  it('prioritizes a breach and separated rout; caps frequent highlights and is deterministic', () => {
    const log = fixture([[hit], [wall], [hit], [], [rout], [], [hit]]);
    const frames = buildFrames(log);
    const moments = selectHybridMoments(log, frames);
    expect(moments).toEqual(selectHybridMoments(log, frames));
    expect(moments.size).toBe(HYBRID_MAX_MOMENTS);
    expect(moments.get(2)?.kind).toBe('breach');
    expect(moments.get(5)?.kind).toBe('rout');
    const rounds = [...moments.keys()].sort((a, b) => a - b);
    expect(rounds.every((r, i) => i === 0 || r - (rounds[i - 1] ?? r) >= HYBRID_MOMENT_GAP)).toBe(true);
  });

  it('marks a lethal critical hit but not an inconsequential critical hit', () => {
    const log = fixture([
      [
        { ...hit, crit: true, kill: 1 },
        { t: 'die', s: 1 },
      ],
    ]);
    expect(selectHybridMoments(log, buildFrames(log)).get(1)?.kind).toBe('crit');
    const mild = fixture([[{ ...hit, crit: true, kill: 1 }]]);
    expect(selectHybridMoments(mild, buildFrames(mild)).size).toBe(0);
  });
});

const sizes = [
  [360, 640],
  [360, 812],
  [390, 640],
  [390, 812],
  [430, 640],
  [430, 812],
] as const;
const focus = (...points: HybridMoment['points']): HybridMoment => ({
  round: 1,
  kind: 'breach',
  eventIndex: 0,
  points,
});

describe.each(sizes)('bounded battlefield focus %i x %i', (w, h) => {
  const L = arenaLayout(w, h, board, true);
  const v = hybridFocusViewport(L);
  it('keeps a local clash on screen and the crop strictly inside the wide viewport', () => {
    for (const moment of [
      focus({ x: 0, y: 0 }),
      focus({ x: 7, y: 4 }),
      focus({ x: 3, y: 1 }, { x: 4, y: 2 }),
    ]) {
      const pose = hybridCameraPose(L, board, moment);
      expect(pose.zoom).toBeGreaterThan(1);
      expect(pose.zoom).toBeLessThanOrEqual(HYBRID_MAX_ZOOM);
      const ww = v.w / pose.zoom;
      const hh = v.h / pose.zoom;
      const crop = {
        left: pose.centerX - ww / 2,
        top: pose.centerY - hh / 2,
        right: pose.centerX + ww / 2,
        bottom: pose.centerY + hh / 2,
      };
      expect(crop.left).toBeGreaterThanOrEqual(v.x - 0.001);
      expect(crop.top).toBeGreaterThanOrEqual(v.y - 0.001);
      expect(crop.right).toBeLessThanOrEqual(v.x + v.w + 0.001);
      expect(crop.bottom).toBeLessThanOrEqual(v.y + v.h + 0.001);
      expect(ww).toBeGreaterThanOrEqual(v.w * 0.8 - 0.001);
      expect(hh).toBeGreaterThanOrEqual(v.h * 0.8 - 0.001);
      for (const p of moment.points) {
        const cx = L.boardX + (p.x + 0.5) * L.cellW;
        const cy = L.boardY + (p.y + 0.5) * L.cellH;
        expect(cx).toBeGreaterThan(crop.left);
        expect(cx).toBeLessThan(crop.right);
        expect(cy).toBeGreaterThan(crop.top);
        expect(cy).toBeLessThan(crop.bottom);
      }
    }
  });
  it('keeps the full view for distant, absent, or invalid subjects', () => {
    const wide = hybridWidePose(L);
    expect(wide).toEqual({ zoom: 1, centerX: w / 2, centerY: (L.header + L.narrationY) / 2 });
    expect(hybridCameraPose(L, board, focus({ x: 0, y: 0 }, { x: 7, y: 4 }))).toEqual(wide);
    expect(hybridCameraPose(L, board, focus())).toEqual(wide);
    expect(hybridCameraPose(L, board, focus({ x: 9, y: 9 }))).toEqual(wide);
  });
});
