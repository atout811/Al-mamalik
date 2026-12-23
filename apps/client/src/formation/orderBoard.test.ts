import { BATTLE_PLANS } from '@mamalik/shared';
import { describe, expect, it } from 'vitest';
import { ACTS, PLAN_LOOK, WHEN, WHOM, actOf, orderPaths, pathPoint } from './orderBoard.ts';
import { TARGETS, TRIAL_CUES } from './planText.ts';

const lane = { xMin: 0, xMax: 400 };
const at = { x: 120, y: 400 };

describe('orders on the trial board', () => {
  it('offers every moment, target and plan the game knows', () => {
    expect(WHEN.map((w) => w.cue)).toEqual(TRIAL_CUES.map((c) => c.cue));
    expect(WHOM.map((w) => w.target)).toEqual(TARGETS.map((t) => t.target));
    for (const p of BATTLE_PLANS) expect(PLAN_LOOK[p.id]).toBeDefined();
  });

  it('names what each squad was told', () => {
    expect(actOf({})).toBe('auto');
    expect(actOf({ pincer: true })).toBe('pincer');
    expect(actOf({ order: { protect: 1 } })).toBe('protect');
    expect(ACTS.map((a) => a.id)).toContain(actOf({ order: 'left' }));
  });

  it('draws an arrow only for a squad that was sent somewhere', () => {
    expect(orderPaths(at, lane, 30)).toHaveLength(0);
    expect(orderPaths({ ...at, order: 'hold', target: 'back' }, lane, 30)).toHaveLength(0);
    expect(orderPaths({ ...at, target: 'back' }, lane, 30)).toHaveLength(1);
    expect(orderPaths({ ...at, pincer: true }, lane, 30)).toHaveLength(2);
  });

  it('bends round the asked side and stays on the ground', () => {
    const narrow = { xMin: 70, xMax: 330 };
    for (const order of ['left', 'right'] as const) {
      const [p] = orderPaths({ ...at, order, target: 'back' }, narrow, 20);
      if (!p) throw new Error('no arrow');
      const xs = Array.from({ length: 21 }, (_, i) => pathPoint(p, i / 20)[0]);
      expect(Math.min(...xs)).toBeGreaterThan(70);
      expect(Math.max(...xs)).toBeLessThan(330);
      expect(pathPoint(p, 0.6)[0] < 200).toBe(order === 'left');
    }
  });
});
