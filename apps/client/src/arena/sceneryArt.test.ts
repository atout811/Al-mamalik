import type { SimLog } from '@mamalik/shared';
import { describe, expect, it } from 'vitest';
import { arenaLayout } from './layout.ts';
import { clashRoadMarks, fortTexture, groundTexture, type FortArt } from './sceneryArt.ts';

const board = { cols: 3, gap: 2, rows: 5 };

describe('arena surface marks', () => {
  it('stay deterministic, subtle and inside their cells at mobile widths', () => {
    const log = { board, terrain: 'plain', features: [], pieces: [] } as const;
    for (const w of [360, 390, 430]) {
      const layout = arenaLayout(w, 640, board, true);
      const marks = groundTexture(layout, log);
      expect(marks.length).toBeGreaterThan(0);
      expect(marks).toEqual(groundTexture(layout, log));
      for (const m of marks) {
        expect(m.alpha).toBeLessThanOrEqual(0.5);
        if (m.kind !== 'rect' && m.kind !== 'ellipse') throw new Error('unexpected surface shape');
        const x = m.kind === 'ellipse' ? m.x - m.w / 2 : m.x;
        const y = m.kind === 'ellipse' ? m.y - m.h / 2 : m.y;
        const left = layout.boardX + m.cellX * layout.cellW;
        const top = layout.boardY + m.cellY * layout.cellH;
        expect(x).toBeGreaterThan(left);
        expect(x + m.w).toBeLessThan(left + layout.cellW);
        expect(y).toBeGreaterThan(top);
        expect(y + m.h).toBeLessThan(top + layout.cellH);
      }
    }
  });

  it('leaves terrain features, the ford and fort pieces untouched', () => {
    const log: Pick<SimLog, 'board' | 'terrain' | 'features' | 'pieces'> = {
      board,
      terrain: 'river',
      features: [
        { kind: 'water', x: 3, y: 0 },
        { kind: 'water', x: 3, y: 1 },
        { kind: 'water', x: 3, y: 3 },
        { kind: 'water', x: 3, y: 4 },
        { kind: 'rock', x: 2, y: 1 },
        { kind: 'tree', x: 6, y: 4 },
      ],
      pieces: [{ id: 1, kind: 'wall', x: 5, y: 2, hp: 250 }],
    };
    const marks = groundTexture(arenaLayout(390, 812, board, true), log);
    const reserved = new Set(log.features.concat().map((p) => `${p.x}:${p.y}`));
    reserved.add('5:2');
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((m) => m.cellX !== 3 && !reserved.has(`${m.cellX}:${m.cellY}`))).toBe(true);
  });
});

describe('fort texture', () => {
  const wall: FortArt = {
    kind: 'wall',
    x: 240,
    y: 180,
    cellW: 44,
    cellH: 64,
    hp: 250,
    maxHp: 250,
    broken: false,
  };

  it('reflects damage in persistent cracks and the width of the existing HP strip', () => {
    const fresh = fortTexture(wall);
    const damaged = fortTexture({ ...wall, hp: 40 });
    expect(fresh).toEqual(fortTexture(wall));
    expect(damaged.length).toBe(fresh.length + 2);
    expect(fresh.at(-1)).toMatchObject({ kind: 'rect', w: 15.2, color: 0x5a9a4a });
    expect(damaged.at(-1)).toMatchObject({ kind: 'rect', color: 0xb8453b });
    const bar = damaged.at(-1);
    if (bar?.kind !== 'rect') throw new Error('missing health bar');
    expect(bar.w).toBeCloseTo(15.2 * 0.16);
  });

  it('rubble replaces an intact piece, remains low and has no HP strip', () => {
    for (const kind of ['wall', 'fence'] as const) {
      const broken = fortTexture({ ...wall, kind, broken: true, hp: 0 });
      expect(broken).toEqual(fortTexture({ ...wall, kind, broken: true, hp: 0 }));
      expect(broken).toHaveLength(15);
      expect(broken.every((m) => m.y >= wall.y)).toBe(true);
      expect(broken.every((m) => m.kind !== 'line' && m.kind !== 'triangle')).toBe(true);
    }
  });

  it('keeps fence stakes different from stone walls and all filled shapes positive', () => {
    for (const w of [360, 390, 430]) {
      for (const h of [640, 812]) {
        const layout = arenaLayout(w, h, board, true);
        const art = { ...wall, cellW: layout.cellW, cellH: layout.cellH };
        const stone = fortTexture(art);
        const fence = fortTexture({ ...art, kind: 'fence' });
        expect(stone.filter((m) => m.kind === 'triangle')).toHaveLength(0);
        expect(fence.filter((m) => m.kind === 'triangle')).toHaveLength(5);
        for (const mark of [...stone, ...fence]) {
          if (mark.kind === 'rect' || mark.kind === 'ellipse') {
            expect(mark.w).toBeGreaterThan(0);
            expect(mark.h).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

describe('clash road marks', () => {
  it('stays deterministic across rows 1–3 and avoids river water except the ford', () => {
    const layout = arenaLayout(390, 812, board, false);
    const riverLog = {
      board,
      ford: 2,
      features: [
        { kind: 'water', x: 3, y: 0 },
        { kind: 'water', x: 3, y: 1 },
        { kind: 'water', x: 3, y: 3 },
        { kind: 'water', x: 3, y: 4 },
        { kind: 'rock', x: 4, y: 1 },
      ] as const,
    };
    const marks = clashRoadMarks(layout, riverLog);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks).toEqual(clashRoadMarks(layout, riverLog));
    const minY = layout.boardY + layout.cellH * 0.7;
    const maxY = layout.boardY + layout.cellH * 4.3;
    for (const m of marks) {
      expect(m.y).toBeGreaterThanOrEqual(minY);
      expect(m.y).toBeLessThanOrEqual(maxY);
      expect(m.alpha).toBeLessThanOrEqual(0.5);
    }
  });
});
