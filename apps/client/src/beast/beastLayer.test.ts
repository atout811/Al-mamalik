import { describe, expect, it, vi } from 'vitest';
import { BEAST, BeastFight, type BeastAct } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Point } from '../replayV6/ranksLayout.ts';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('../ui/kit/index.ts', () => ({ kitText: () => ({}) }));
vi.mock('../replayV6/soldierArt.ts', () => ({ soldierFrameId: () => 0, soldierTexture: () => null }));
vi.mock('../replayV6/ranksCanvas.ts', () => ({ RANKS_ATLAS_NAME: {} }));
const { beastPose, beastSounds, tailPoints } = await import('./beastLayer.ts');
const { BeastControls, clockText, squadAt } = await import('./beastControls.ts');

const acts: BeastAct[] = [
  { kind: 'sweep', from: 13, tick: 35, hit: 10 },
  { kind: 'sting', from: 54, tick: 78, until: 114, at: { x: 210, y: 230 }, grip: 'stuck' },
  { kind: 'dive', tick: 140, up: 156, until: 176, home: 186, x: 100, y: 470, guarded: true },
];

describe('scorpion pose', () => {
  it('rests at home, draws the claws back and closes them on the blow', () => {
    expect(beastPose(acts, 0)).toMatchObject({ ...BEAST.home, up: 1, claws: 0, open: false });
    expect(beastPose(acts, 34).claws).toBeGreaterThan(0.8);
    expect(beastPose(acts, 38).claws).toBeLessThan(-0.8);
  });

  it('keeps the tail in the ground where it struck while she is open', () => {
    const p = beastPose(acts, 100);
    expect(p).toMatchObject({ open: true, strike: 1 });
    expect(p.tip.x).toBeCloseTo(210);
    expect(p.tip.y).toBeCloseTo(230);
    expect(beastPose(acts, 125).open).toBe(false);
  });

  it('goes under, comes up by the squad and returns home', () => {
    expect(beastPose(acts, 150)).toMatchObject({ up: 0 });
    expect(beastPose(acts, 150).mound).not.toBeNull();
    expect(beastPose(acts, 165)).toMatchObject({ x: 100, up: 1, open: true });
    expect(beastPose(acts, 190)).toMatchObject({ ...BEAST.home, up: 1 });
  });

  it('never jumps between two frames, except where she is out of sight', () => {
    for (let t = 1; t < 200; t += 0.25) {
      const [a, b] = [beastPose(acts, t - 0.25), beastPose(acts, t)];
      if (a.up < 0.05 || b.up < 0.05) continue;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(5);
      expect(Math.abs(b.up - a.up)).toBeLessThan(0.25);
      expect(Math.abs(b.claws - a.claws)).toBeLessThan(0.5);
      // The strike itself takes two ticks.
      expect(Math.hypot(b.tip.x - a.tip.x, b.tip.y - a.tip.y)).toBeLessThan(45);
    }
  });

  it('spaces the tail plates evenly', () => {
    const pts = tailPoints(beastPose(acts, 100), 14);
    const gaps = pts.slice(1).map((p, i) => Math.hypot(p.x - (pts[i]?.x ?? 0), p.y - (pts[i]?.y ?? 0)));
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.4);
  });
});

describe('scorpion sounds', () => {
  it('are handed over once each as the fight goes on', () => {
    const all = beastSounds(acts, -1, 999);
    const parts = [0, 40, 80, 150, 999].flatMap((to, i, l) => beastSounds(acts, l[i - 1] ?? -1, to));
    expect(parts.length).toBe(all.length);
  });
});

describe('orders by hand', () => {
  const make = () => {
    const fight = new BeastFight({
      units: ['shieldbearer', 'halberdier', 'cavalry', 'archer'],
      seed: 'hand',
      health: 1e9,
    });
    return { fight, hand: new BeastControls(fight, () => ({}) as never) };
  };
  const drag = (hand: InstanceType<typeof BeastControls>, from: Point, to: Point) => {
    hand.touch('down', from);
    hand.touch('move', to);
    hand.touch('up', to);
  };

  it('takes hold of the nearest living squad', () => {
    const { fight } = make();
    const squads = fight.view();
    squads.forEach((s, i) => expect(squadAt(squads, { x: s.x + 6, y: s.y - 6 })).toBe(i));
    expect(squadAt(squads, { x: 200, y: 520 })).toBeNull();
    const gone = squads.map((s) => ({ ...s, n: 0 }));
    expect(squadAt(gone, { x: squads[0]?.x ?? 0, y: squads[0]?.y ?? 0 })).toBeNull();
  });

  it('sends a dragged squad to a place, or at her', () => {
    const { fight, hand } = make();
    const [a, , c] = fight.view();
    if (!a || !c) throw new Error('no squads');
    drag(hand, a, { x: 60, y: 450 });
    drag(hand, c, BEAST.home);
    fight.step();
    expect(fight.view()[0]?.goal).toMatchObject({ x: 60, y: 450 });
    expect(fight.view()[2]?.attacking).toBe(true);
  });

  it('a tap only chooses; the next tap on the ground sends the chosen squad', () => {
    const { fight, hand } = make();
    const a = fight.view()[1];
    if (!a) throw new Error('no squad');
    drag(hand, a, { x: a.x + 3, y: a.y });
    fight.step();
    expect(fight.view()[1]?.goal).toBeNull();
    drag(hand, { x: 330, y: 500 }, { x: 330, y: 500 });
    fight.step();
    expect(fight.view()[1]?.goal).toMatchObject({ x: 330, y: 500 });
  });

  it('counts the time down', () => {
    expect(clockText(0)).toBe(arDigits('1:30'));
    expect(clockText(BEAST.maxTicks - 55)).toBe(arDigits('0:06'));
  });
});
