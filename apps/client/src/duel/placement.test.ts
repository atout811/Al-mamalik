import { describe, it, expect } from 'vitest';
import { formation } from '../../../../packages/shared/src/duel/plan.ts';
import { placement } from './placement.ts';
import type { Terrain } from './model.ts';

describe('duel placement', () => {
  const plan = formation();
  const horse = plan.find((s) => s.side === 0 && s.unit === 'cavalry');
  if (!horse) throw Error('No cavalry');
  const start = { x: horse.x + 22, y: horse.y - 18 };
  const drop = (x: number, y: number, t: Terrain = 'river') =>
    placement(plan, horse, t, start, { x: x + 22, y: y - 18 }, 0.6);
  it('keeps all squads fixed under off-center taps and six CSS pixels of drift', () => {
    for (const s of plan.filter((s) => s.side === 0)) {
      for (const scale of [0.5, 0.6, 0.72, 1.2]) {
        for (const a of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
          const result = placement(
            plan,
            s,
            'river',
            start,
            {
              x: start.x + Math.round((6 * Math.cos(a)) / scale),
              y: start.y + Math.round((6 * Math.sin(a)) / scale),
            },
            scale,
          );
          expect(result).toEqual({ kind: 'home', x: s.x, y: s.y });
        }
      }
    }
    expect(drop(horse.x, horse.y).kind).toBe('home');
  });
  it('aligns near the center or right crossing and allied row even with drop error', () => {
    for (const x of [300, 510])
      for (const dx of [-10, 0, 10])
        for (const dy of [-10, 0, 10]) {
          expect(drop(x + dx, 630 + dy)).toMatchObject({ x, y: 630, gate: x === 300 ? 1 : 2 });
        }
    expect(drop(531, 630, 'mountain')).toMatchObject({ x: 535, gate: 2 });
  });
  it('retains the grab offset away from guides and does not move into a blocker', () => {
    expect(drop(253, 672)).toMatchObject({ x: 253, y: 672 });
    expect(drop(300, 530).kind).toBe('blocked');
    expect(drop(300, 400).kind).toBe('blocked');
    expect(drop(365, 490, 'plain')).toMatchObject({ x: 365, y: 490 });
  });
});
