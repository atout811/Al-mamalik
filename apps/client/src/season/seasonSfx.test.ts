import { describe, expect, it } from 'vitest';
import { detectNewIds, toastSfx } from './seasonSfx.ts';

describe('seasonSfx', () => {
  describe('detectNewIds', () => {
    it('does not flag initial items as new on first load', () => {
      const first = detectNewIds(null, ['w1', 'w2']);
      expect(first.added).toEqual([]);
      expect([...first.next]).toEqual(['w1', 'w2']);
    });

    it('reports only newly added IDs on subsequent reloads', () => {
      const first = detectNewIds(null, ['w1', 'w2']);
      const second = detectNewIds(first.next, ['w2', 'w3', 'w3']);
      expect(second.added).toEqual(['w3']);
      expect([...second.next]).toEqual(['w2', 'w3']);
    });

    it('returns empty added list when nothing new arrives', () => {
      const first = detectNewIds(null, ['b1']);
      const second = detectNewIds(first.next, ['b1']);
      expect(second.added).toEqual([]);
    });
  });

  describe('toastSfx', () => {
    it('plays error for bad toasts by default', () => {
      expect(toastSfx('bad')).toBe('error');
      expect(toastSfx('good')).toBeNull();
      expect(toastSfx('info')).toBeNull();
    });

    it('honors explicit SFX overrides and suppression', () => {
      expect(toastSfx('bad', false)).toBeNull();
      expect(toastSfx('good', 'coin')).toBe('coin');
      expect(toastSfx('bad', 'arrival')).toBe('arrival');
    });
  });
});
