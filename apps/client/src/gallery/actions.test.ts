import { describe, it, expect } from 'vitest';
import { drawAction, clipsFor, actionFor } from './actions.ts';
import { frames, roles } from './atlas.ts';
import { markerRole, clipBounds } from './unitArt.ts';

describe('shared season sprites', () => {
  it('hides enemy composition', () => {
    expect(markerRole({ mine: false, units: { archer: 10 } })).toBe('swordsman');
    expect(markerRole({ mine: true, units: { archer: 10, levy: 3 } })).toBe('archer');
  });
  it('selects role actions', () => {
    expect(actionFor('archer', 'strike')).toBe('shoot');
    expect(actionFor('healer', 'strike')).toBe('heal');
  });
  it.each(roles)('%s has eight bounded animated actions', (role) => {
    const clips = clipsFor(role);
    expect(new Set(clips.map((c) => c[0])).size).toBe(8);
    for (const [action] of clips) {
      let x1 = 0,
        y1 = 0,
        x2 = 0,
        y2 = 0;
      const poses = new Set<number>();
      for (let i = 0; i < frames; i++) {
        let hash = 0;
        const c = {
          fillStyle: '',
          save() {},
          restore() {},
          fillRect(x: number, y: number, w: number, h: number) {
            x1 = Math.min(x1, x);
            x2 = Math.max(x2, x + w);
            y1 = Math.min(y1, y);
            y2 = Math.max(y2, y + h);
            hash = (Math.imul(hash, 31) + x + 128 * y + 16384 * w + 1048576 * h) | 0;
          },
        };
        drawAction(c as unknown as CanvasRenderingContext2D, role, '#2288bb', action, i / frames);
        poses.add(hash);
      }
      const { left, top, w, h } = clipBounds(action);
      expect(poses.size, role + action).toBeGreaterThan(20);
      expect(x1).toBeGreaterThanOrEqual(left - 32);
      expect(y1).toBeGreaterThanOrEqual(top - 20);
      expect(x2).toBeLessThanOrEqual(left + w - 32);
      expect(y2).toBeLessThanOrEqual(top + h - 20);
    }
  });
});
