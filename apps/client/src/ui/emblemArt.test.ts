import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { drawEmblemSymbol, emblemColors, emblemForColor, emblemIconKey, FLAG_SYMBOLS } from './emblemArt.ts';

function fakeGraphics() {
  const ops: string[] = [];
  const g = {
    fillStyle: vi.fn(() => g),
    lineStyle: vi.fn(() => g),
    fillCircle: vi.fn(() => {
      ops.push('fillCircle');
      return g;
    }),
    strokeCircle: vi.fn(() => {
      ops.push('strokeCircle');
      return g;
    }),
    fillRect: vi.fn(() => {
      ops.push('fillRect');
      return g;
    }),
    strokeRect: vi.fn(() => {
      ops.push('strokeRect');
      return g;
    }),
    lineBetween: vi.fn(() => {
      ops.push('lineBetween');
      return g;
    }),
    beginPath: vi.fn(() => g),
    moveTo: vi.fn(() => g),
    lineTo: vi.fn(() => g),
    closePath: vi.fn(() => g),
    fillPath: vi.fn(() => {
      ops.push('fillPath');
      return g;
    }),
    strokePath: vi.fn(() => {
      ops.push('strokePath');
      return g;
    }),
    generateTexture: vi.fn(),
    destroy: vi.fn(),
  };
  return { g, ops };
}

describe('emblemArt (secondary symbols & medallions)', () => {
  it('defines 12 unique flag symbols and maps colors cleanly', () => {
    expect(FLAG_SYMBOLS).toHaveLength(12);
    expect(new Set(FLAG_SYMBOLS).size).toBe(12);
    expect(emblemForColor(null)).toBeNull();
    expect(emblemForColor(undefined)).toBeNull();
    expect(emblemForColor(-1)).toBeNull();
    const marks = new Set<string>();
    for (let c = 0; c < 20; c++) {
      expect(emblemForColor(c)).toBe(FLAG_SYMBOLS[c % 12]);
      expect(emblemForColor(c + 20)).toBe(FLAG_SYMBOLS[c % 12]);
      marks.add(`${emblemForColor(c)}:${emblemColors(c).join()}`);
    }
    // Symbol and its ink together tell all 20 kingdoms apart without colour.
    expect(marks.size).toBe(20);
  });

  it('draws every one of the 12 symbols without error', () => {
    for (const sym of FLAG_SYMBOLS) {
      const { g, ops } = fakeGraphics();
      drawEmblemSymbol(g as unknown as Phaser.GameObjects.Graphics, 12, 12, sym, 6);
      expect(ops.length).toBeGreaterThan(0);
    }
  });

  it('generates and caches 24x24 medallion textures for colors 0..19 and neutral', () => {
    const existing = new Set<string>();
    const generated: { key: string; w: number; h: number }[] = [];
    const scene = {
      textures: {
        exists: (k: string) => existing.has(k),
      },
      make: {
        graphics: () => {
          const { g } = fakeGraphics();
          g.generateTexture = vi.fn((key: string, w: number, h: number) => {
            existing.add(key);
            generated.push({ key, w, h });
          });
          return g;
        },
      },
    } as unknown as Phaser.Scene;

    for (let c = 0; c < 20; c++) {
      const k1 = emblemIconKey(scene, c);
      const k2 = emblemIconKey(scene, c + 20);
      expect(k1).toBe(`mm:emblem:${c}`);
      expect(k2).toBe(k1);
    }
    expect(emblemIconKey(scene, null)).toBe('mm:emblem:neutral');
    expect(emblemIconKey(scene, -1)).toBe('mm:emblem:neutral');
    expect(generated).toHaveLength(21);
    for (const entry of generated) {
      expect(entry.w).toBe(24);
      expect(entry.h).toBe(24);
    }
  });
});
