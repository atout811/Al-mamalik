import { describe, expect, it } from 'vitest';
import type { BeastEventView } from '@mamalik/shared';
import {
  beastNew,
  beastSeen,
  dropFight,
  keepFight,
  keptFight,
  lessonDone,
  markBeastSeen,
  markLessonDone,
  omenShown,
} from './beastState.ts';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
const omen: BeastEventView = { stage: 'omen', id: 'a' };
const here = { stage: 'here', id: 'a' } as BeastEventView;

describe('scorpion event on this device', () => {
  it('shows each stage as news once, for each event', () => {
    const s = store();
    expect(beastNew(beastSeen(s), undefined)).toBe(false);
    expect(beastNew(beastSeen(s), omen)).toBe(true);
    markBeastSeen(s, omen);
    expect(beastNew(beastSeen(s), omen)).toBe(false);
    expect(beastNew(beastSeen(s), here)).toBe(true);
    markBeastSeen(s, here);
    expect(beastNew(beastSeen(s), { ...omen, id: 'b' })).toBe(true);
  });

  it('does not put on the map what Sanad has not told yet', () => {
    const s = store();
    expect(omenShown(undefined, '')).toBeNull();
    expect(omenShown(omen, '')).toBeNull();
    expect(omenShown(omen, markBeastSeen(s, omen))).toBe('storm');
    expect(omenShown(here, beastSeen(s))).toBe('storm');
    expect(omenShown(here, markBeastSeen(s, here))).toBe('here');
    expect(omenShown({ ...here, stage: 'slain' } as BeastEventView, beastSeen(s))).toBeNull();
  });

  it('keeps a fight for its own room until it is dropped, and survives a broken store', () => {
    const s = store();
    expect(keptFight(s, 'r')).toBeNull();
    keepFight(s, 'r', 'f', [[3, 0, { kind: 'attack', side: 'front' }]]);
    expect(keptFight(s, 'r')).toMatchObject({ fightId: 'f', orders: [[3, 0, { kind: 'attack' }]] });
    expect(keptFight(s, 'other')).toBeNull();
    dropFight(s);
    expect(keptFight(s, 'r')).toBeNull();
    s.setItem('mamalik.beast-fight', '{');
    expect(keptFight(s, 'r')).toBeNull();
    expect(keptFight(null, 'r')).toBeNull();
  });

  it('remembers the lesson', () => {
    const s = store();
    expect(lessonDone(s)).toBe(false);
    markLessonDone(s);
    expect(lessonDone(s)).toBe(true);
  });
});
