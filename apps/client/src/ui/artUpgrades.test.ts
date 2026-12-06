import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import {
  CAVALRY_GALLOP_FRAMES,
  CAVALRY_H,
  CAVALRY_W,
  cavalryFrameKey,
  cavalryIconKey,
  ensureCavalryArt,
  type CavalryPose,
} from './cavalryArt.ts';
import {
  CATAPULT_ARM,
  CATAPULT_ARM_LEN,
  CATAPULT_ARM_ORIGIN,
  CATAPULT_H,
  CATAPULT_PIVOT,
  CATAPULT_W,
  catapultArmKey,
  catapultFrameKey,
  catapultIconKey,
  ensureCatapultArt,
} from './catapultArt.ts';
import { FACTION_HEX } from './tsAssets.ts';

interface RecordedGraphic {
  readonly colors: number[];
  readonly ops: string[];
}

function fakeScene() {
  const existing = new Set<string>();
  const generated: { key: string; w: number; h: number; rec: RecordedGraphic }[] = [];

  const makeGraphics = () => {
    const rec: RecordedGraphic = { colors: [], ops: [] };
    const g = {
      fillStyle: vi.fn((c: number) => {
        rec.colors.push(c);
        return g;
      }),
      lineStyle: vi.fn((_w: number, c: number) => {
        rec.colors.push(c);
        return g;
      }),
      beginPath: vi.fn(() => {
        rec.ops.push('beginPath');
        return g;
      }),
      moveTo: vi.fn((x: number, y: number) => {
        rec.ops.push(`M(${x.toFixed(1)},${y.toFixed(1)})`);
        return g;
      }),
      lineTo: vi.fn((x: number, y: number) => {
        rec.ops.push(`L(${x.toFixed(1)},${y.toFixed(1)})`);
        return g;
      }),
      closePath: vi.fn(() => g),
      fillPath: vi.fn(() => g),
      strokePath: vi.fn(() => g),
      fillRect: vi.fn((x: number, y: number) => {
        rec.ops.push(`FR(${x.toFixed(1)},${y.toFixed(1)})`);
        return g;
      }),
      strokeRect: vi.fn(() => g),
      fillRoundedRect: vi.fn((x: number, y: number) => {
        rec.ops.push(`FRR(${x.toFixed(1)},${y.toFixed(1)})`);
        return g;
      }),
      strokeRoundedRect: vi.fn(() => g),
      fillTriangle: vi.fn((x1: number, y1: number) => {
        rec.ops.push(`FT(${x1.toFixed(1)},${y1.toFixed(1)})`);
        return g;
      }),
      strokeTriangle: vi.fn(() => g),
      fillCircle: vi.fn((x: number, y: number) => {
        rec.ops.push(`FC(${x.toFixed(1)},${y.toFixed(1)})`);
        return g;
      }),
      strokeCircle: vi.fn(() => g),
      lineBetween: vi.fn((x1: number, y1: number, x2: number, y2: number) => {
        rec.ops.push(`LB(${x1.toFixed(1)},${y1.toFixed(1)}->${x2.toFixed(1)},${y2.toFixed(1)})`);
        return g;
      }),
      generateTexture: vi.fn((key: string, w: number, h: number) => {
        existing.add(key);
        generated.push({ key, w, h, rec });
      }),
      destroy: vi.fn(),
    };
    return g;
  };

  const scene = {
    textures: {
      exists: (k: string) => existing.has(k),
    },
    add: {
      graphics: makeGraphics,
    },
  } as unknown as Phaser.Scene;

  return { scene, existing, generated };
}

describe('cavalryArt (5-frame gallop & shading)', () => {
  it('generates 5 distinct gallop frames + icon idempotently with team-blue caparison', () => {
    expect(CAVALRY_GALLOP_FRAMES).toBe(5);
    expect(CAVALRY_W).toBe(52);
    expect(CAVALRY_H).toBe(38);
    expect(cavalryFrameKey('blue')).toBe('mm:cav:horse:blue:0');
    expect(cavalryFrameKey('blue', 4)).toBe('mm:cav:horse:blue:4');
    expect(cavalryFrameKey('blue', 5)).toBe('mm:cav:horse:blue:0');

    const { scene, generated } = fakeScene();
    ensureCavalryArt(scene, 'blue');
    expect(generated).toHaveLength(6); // 5 gallop poses + 1 icon

    // Idempotent on second call
    ensureCavalryArt(scene, 'blue');
    expect(generated).toHaveLength(6);

    const frameOps = new Set<string>();
    for (let pose = 0 as CavalryPose; pose < CAVALRY_GALLOP_FRAMES; pose++) {
      const entry = generated.find((g) => g.key === cavalryFrameKey('blue', pose));
      expect(entry).toBeDefined();
      expect(entry?.w).toBe(CAVALRY_W);
      expect(entry?.h).toBe(CAVALRY_H);
      expect(entry?.rec.colors).toContain(FACTION_HEX.blue);
      frameOps.add(entry?.rec.ops.join('|') ?? '');
    }
    // Every one of the 5 gallop poses paints distinct leg/body coordinates
    expect(frameOps.size).toBe(5);

    const icon = generated.find((g) => g.key === cavalryIconKey('blue'));
    expect(icon).toBeDefined();
    expect(icon?.rec.colors).toContain(FACTION_HEX.blue);
  });
});

describe('catapultArt (upgraded timber, wheels, rope & pennant)', () => {
  it('preserves geometry constants and generates frame, arm and icon idempotently', () => {
    expect(CATAPULT_W).toBe(56);
    expect(CATAPULT_H).toBe(44);
    expect(CATAPULT_PIVOT).toEqual({ x: 24, y: 14 });
    expect(CATAPULT_ARM_LEN).toBe(28);
    expect(CATAPULT_ARM).toEqual({ cocked: -42, release: 38, settle: -8 });
    expect(CATAPULT_ARM_ORIGIN.x).toBe(0.5);
    expect(CATAPULT_ARM_ORIGIN.y).toBeCloseTo((28 + 7) / (28 * 2 + 14));

    const { scene, generated } = fakeScene();
    ensureCatapultArt(scene, 'blue');
    expect(generated).toHaveLength(3);

    // Idempotent on repeat and shared arm reused for other factions
    ensureCatapultArt(scene, 'blue');
    expect(generated).toHaveLength(3);
    ensureCatapultArt(scene, 'red');
    expect(generated).toHaveLength(5); // only frame + icon added for red, arm reused

    const blueFrame = generated.find((g) => g.key === catapultFrameKey('blue'));
    const arm = generated.find((g) => g.key === catapultArmKey);
    const blueIcon = generated.find((g) => g.key === catapultIconKey('blue'));

    expect(blueFrame?.w).toBe(CATAPULT_W);
    expect(blueFrame?.h).toBe(CATAPULT_H);
    expect(blueFrame?.rec.colors).toContain(FACTION_HEX.blue);
    expect(arm?.w).toBe(20);
    expect(arm?.h).toBe(CATAPULT_ARM_LEN * 2 + 14);
    expect(blueIcon?.rec.colors).toContain(0x9a978c); // stone in cocked icon cup
  });
});
