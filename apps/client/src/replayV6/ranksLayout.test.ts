import { describe, expect, it } from 'vitest';
import {
  autoFormationRanks,
  BATTLE_SIM_TRIAL,
  RANKS_COUNTERS,
  simulateCombatRanks,
  toCombatRanksSide,
  trialFormation,
  V6X_TYPES,
  type CountsV6,
} from '@mamalik/shared';
import { countersLine } from '../formation/countersText.ts';
import {
  nth,
  AUTO_ZOOM_MAX,
  buildCasualtyTimeline,
  byDepth,
  chooseVictims,
  declutterLabels,
  epochAt,
  fillGaps,
  FULL_VIEW,
  rankOfSlot,
  slotLocal,
  turningPoints,
  viewFor,
} from './ranksLayout.ts';
import { recolorTealToRed } from '../formation/characterArt.ts';

const ARMY: CountsV6 = {
  shieldbearer: 25,
  swordsman: 15,
  halberdier: 15,
  cavalry: 15,
  archer: 15,
  sapper: 8,
  hakim: 7,
};

describe('slots and painter order', () => {
  it('keeps the front rank toward -y and counts every soldier once', () => {
    const slots = Array.from({ length: 23 }, (_, j) => slotLocal(j, 23, 4));
    expect(new Set(slots.map((s) => `${s.x},${s.y}`)).size).toBe(23);
    expect(rankOfSlot(0, 23, 4)).toBe(0);
    expect(rankOfSlot(22, 23, 4)).toBe(3);
    expect(nth(slots, 0).y).toBeLessThan(nth(slots, 22).y);
  });

  it('sorts far to near, then by x', () => {
    const men = [
      { x: 5, y: 30 },
      { x: 9, y: 10 },
      { x: 1, y: 30 },
    ];
    expect(men.sort(byDepth).map((m) => m.x)).toEqual([9, 1, 5]);
  });
});

describe('who falls', () => {
  // Two ranks of four: the front rank is at y = -5.
  const slots = Array.from({ length: 8 }, (_, j) => slotLocal(j, 8, 2));

  it('melee takes the rank facing the attacker', () => {
    expect(chooseVictims(slots, 4, 'front', 3, { x: 0, y: -60 }).sort()).toEqual([0, 1, 2, 3]);
    expect(chooseVictims(slots, 4, 'front', 3, { x: 0, y: 60 }).sort()).toEqual([4, 5, 6, 7]);
  });

  it('arrows scatter and oil takes one spot, always the asked number and stable for the same seed', () => {
    for (const cause of ['scatter', 'cluster'] as const) {
      const a = chooseVictims(slots, 3, cause, 11);
      expect(new Set(a).size).toBe(3);
      expect(chooseVictims(slots, 3, cause, 11)).toEqual(a);
    }
    const [first, second] = chooseVictims(slots, 2, 'cluster', 4).map((i) => nth(slots, i));
    expect(
      Math.hypot((first?.x ?? 0) - (second?.x ?? 99), (first?.y ?? 0) - (second?.y ?? 99)),
    ).toBeLessThanOrEqual(14);
    expect(chooseVictims(slots, 20, 'scatter', 1)).toHaveLength(8);
  });

  it('closes the gaps with the rearmost survivors only', () => {
    expect(fillGaps([0, 1, 2, 3, 4, 5], [1])).toEqual([0, 5, 2, 3, 4]);
    expect(fillGaps([0, 1, 2, 3], [3, 0])).toEqual([2, 1]);
  });
});

describe('casualty timeline', () => {
  const { log } = simulateCombatRanks({
    attacker: toCombatRanksSide(autoFormationRanks(ARMY, 'plain', 'flank'), {}),
    defender: toCombatRanksSide(autoFormationRanks(ARMY, 'plain', 'balanced'), {}),
    terrain: 'plain',
    seed: 'timeline',
  });
  const t = buildCasualtyTimeline(log);
  const last = nth(log.frames, log.frames.length - 1);

  it('shows exactly the headcounts of the log, and a body for every man lost on the field', () => {
    let fled = 0;
    log.squads.forEach((squad, i) => {
      for (const frame of log.frames) {
        const epochs = nth(t.epochs, i);
        expect(nth(epochs, epochAt(epochs, frame.tick)).order.length).toBe(nth(frame.squads, i)[2]);
      }
      const bodies = t.corpses.filter((c) => c.squad === i);
      const standing = nth(last.squads, i)[2];
      const left = nth(t.epochs, i).at(-1)?.order.length;
      expect(left).toBe(standing);
      if (t.fledAt[i] === null) expect(bodies.length).toBe(squad.startN - standing);
      else fled++;
      // Nobody falls twice.
      expect(new Set(bodies.map((c) => c.figure)).size).toBe(bodies.length);
    });
    expect(fled).toBeLessThan(log.squads.length);
  });
});

describe('camera and labels', () => {
  it('shows the whole field with nothing to follow, and holds every point when it zooms', () => {
    expect(viewFor([])).toEqual(FULL_VIEW);
    const close = viewFor([{ x: 180, y: 260 }]);
    expect(close.zoom).toBe(AUTO_ZOOM_MAX);
    const wide = viewFor([
      { x: 20, y: 40 },
      { x: 380, y: 500 },
    ]);
    expect(wide.zoom).toBe(1);
    expect(wide).toMatchObject({ x: 200, y: 270 });
  });

  it('pushes a covered label aside and leaves free ones alone', () => {
    const boxes = [
      { x: 100, y: 100, w: 56, h: 24 },
      { x: 110, y: 105, w: 56, h: 24 },
      { x: 300, y: 100, w: 56, h: 24 },
    ];
    declutterLabels(boxes);
    expect(Math.abs(nth(boxes, 1).y - nth(boxes, 0).y)).toBeGreaterThanOrEqual(24);
    expect(nth(boxes, 2).y).toBe(100);
  });
});

describe('counters and team cloth', () => {
  it('lists the documented counters for every type', () => {
    expect(Object.keys(RANKS_COUNTERS).sort()).toEqual([...V6X_TYPES].sort());
    expect(RANKS_COUNTERS.halberdier.beats).toEqual(['cavalry']);
    expect(countersLine('hakim')).toContain('دعم');
    expect(countersLine('shieldbearer')).toContain('بيغلب وتر، برق');
  });

  it('repaints teal cloth red and leaves skin and metal', () => {
    const px = new Uint8ClampedArray([
      20,
      115,
      110,
      255, // teal cloth
      214,
      150,
      105,
      255, // skin
      150,
      150,
      160,
      255, // steel
    ]);
    recolorTealToRed(px);
    expect(nth(px, 0)).toBeGreaterThan(nth(px, 1) * 2);
    expect([...px.slice(4)]).toEqual([214, 150, 105, 255, 150, 150, 160, 255]);
  });
});

describe('battle trial replay', () => {
  const army: CountsV6 = { shieldbearer: 40, swordsman: 40, archer: 20 };
  const { log } = simulateCombatRanks(
    {
      attacker: toCombatRanksSide(trialFormation(army, 'plain', 'pincer'), {}),
      defender: toCombatRanksSide(trialFormation(army, 'plain', 'free'), {}),
      terrain: 'plain',
      seed: 'pincer-show',
    },
    BATTLE_SIM_TRIAL,
  );

  it('a squad that divides leaves no bodies, and both halves show the logged men', () => {
    const halves = log.squads.filter((s) => s.born);
    expect(halves.length).toBeGreaterThan(0);
    const line = buildCasualtyTimeline(log);
    for (const half of halves) {
      const born = half.born as { tick: number; from: number };
      expect(nth(line.epochs, half.id)[0]?.order).toEqual([]);
      expect(line.corpses.some((c) => c.squad === born.from && c.tick === born.tick)).toBe(false);
    }
    for (const f of log.frames)
      f.squads.forEach((s, i) => {
        const epochs = nth(line.epochs, i);
        expect(nth(epochs, epochAt(epochs, f.tick)).order).toHaveLength(s[2]);
      });
  });

  it('slows down at most twice, in order', () => {
    const slow = turningPoints(log);
    expect(slow.length).toBeLessThanOrEqual(2);
    expect([...slow].sort((a, b) => a - b)).toEqual(slow);
  });
});
