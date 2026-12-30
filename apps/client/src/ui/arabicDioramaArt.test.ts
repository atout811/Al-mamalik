import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { DOME_KEY, ensureArabicDioramaArt, GATE_KEY, PALM_KEYS } from './arabicDioramaArt.ts';

function fakeScene() {
  const generated: { key: string; w: number; h: number }[] = [];
  const existing = new Set<string>();
  const makeGfx = () => {
    const g = {
      fillStyle: vi.fn(() => g),
      lineStyle: vi.fn(() => g),
      fillRect: vi.fn(() => g),
      strokeRect: vi.fn(() => g),
      fillRoundedRect: vi.fn(() => g),
      strokeRoundedRect: vi.fn(() => g),
      fillCircle: vi.fn(() => g),
      strokeCircle: vi.fn(() => g),
      fillEllipse: vi.fn(() => g),
      lineBetween: vi.fn(() => g),
      fillPoints: vi.fn(() => g),
      strokePoints: vi.fn(() => g),
      beginPath: vi.fn(() => g),
      moveTo: vi.fn(() => g),
      lineTo: vi.fn(() => g),
      closePath: vi.fn(() => g),
      fillPath: vi.fn(() => g),
      strokePath: vi.fn(() => g),
      generateTexture: vi.fn((key: string, w: number, h: number) => {
        existing.add(key);
        generated.push({ key, w, h });
      }),
      destroy: vi.fn(),
    };
    return g;
  };
  const scene = {
    textures: { exists: (k: string) => existing.has(k) },
    make: { graphics: vi.fn(() => makeGfx()) },
  } as unknown as Phaser.Scene;
  return { scene, existing, generated };
}

describe('arabicDioramaArt', () => {
  it('generates palm, dome and gate textures idempotently with expected dimensions', () => {
    const { scene, generated } = fakeScene();
    ensureArabicDioramaArt(scene);

    expect(generated).toEqual([
      { key: PALM_KEYS[0], w: 64, h: 80 },
      { key: PALM_KEYS[1], w: 64, h: 80 },
      { key: DOME_KEY, w: 64, h: 64 },
      { key: GATE_KEY, w: 64, h: 64 },
    ]);

    ensureArabicDioramaArt(scene);
    expect(generated).toHaveLength(4);
  });
});
