import { describe, expect, it } from 'vitest';
import { scorpion, type BeastEventView } from '@mamalik/shared';
import {
  beastNew,
  beastSeen,
  dropFight,
  goesOn,
  keepArmy,
  keepFight,
  keptFight,
  lastArmy,
  markBeastSeen,
  omenShown,
  type KeptFight,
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
const here = { stage: 'here', kind: 'scorpion', id: 'a' } as BeastEventView;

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
    expect(omenShown(here, markBeastSeen(s, here))).toBe('scorpion');
    expect(omenShown({ ...here, kind: 'rukh' } as BeastEventView, beastSeen(s))).toBe('rukh');
    expect(omenShown({ ...here, stage: 'slain' } as BeastEventView, beastSeen(s))).toBeNull();
  });

  const fight: KeptFight = {
    roomId: 'r',
    fightId: 'f',
    at: 1_000,
    version: scorpion.SCORPION_VERSION,
    over: false,
    seed: 7,
    army: [{ squad: 'watar', men: 100 }],
    health: 9_000,
    orders: [{ do: 'hit', squad: 'watar', limb: 'tail', grades: ['perfect'] }],
  };

  it('keeps a fight for its own room until it is dropped, and survives a broken store', () => {
    const s = store();
    expect(keptFight(s, 'r')).toBeNull();
    keepFight(s, fight);
    expect(keptFight(s, 'r')).toEqual(fight);
    expect(keptFight(s, 'other')).toBeNull();
    dropFight(s);
    expect(keptFight(s, 'r')).toBeNull();
    // What the fight of December left behind.
    s.setItem('mamalik.beast-fight', JSON.stringify({ roomId: 'r', fightId: 'f', orders: [] }));
    expect(keptFight(s, 'r')).toBeNull();
    s.setItem('mamalik.beast-fight', '{');
    expect(keptFight(s, 'r')).toBeNull();
    expect(keptFight(null, 'r')).toBeNull();
  });

  it('lets a fight go on for half an hour, while she is here and the rules are the same', () => {
    const view = { stage: 'here', kind: 'scorpion', closesAt: 10_000_000 } as BeastEventView;
    expect(goesOn(fight, view, 60_000)).toBe(true);
    expect(goesOn(fight, view, 31 * 60_000)).toBe(false);
    expect(goesOn({ ...fight, over: true }, view, 60_000)).toBe(false);
    expect(goesOn({ ...fight, version: 0 }, view, 60_000)).toBe(false);
    expect(goesOn(fight, { ...view, stage: 'survived' } as BeastEventView, 60_000)).toBe(false);
    expect(goesOn({ ...fight, at: 10_000_000 }, view, 10_000_000 + 9 * 60_000)).toBe(false);
    expect(goesOn(fight, undefined, 60_000)).toBe(false);
  });

  it('remembers the army that went last', () => {
    const s = store();
    expect(scorpion.isArmy(lastArmy(s))).toBe(true);
    keepArmy(s, fight.army);
    expect(lastArmy(s)).toEqual(fight.army);
    s.setItem('mamalik.beast-army', '[{"squad":"watar","men":4}]');
    expect(lastArmy(s)).toHaveLength(4);
  });
});
