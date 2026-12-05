import type { SimLog } from '@mamalik/shared';
import { describe, expect, it } from 'vitest';
import { arenaLayout } from './layout.ts';
import { dressArena, nonCellStageProps } from './dressing.ts';
import { hybridStageBounds, hybridStageDecor, hybridWaterColumns } from './hybridStage.ts';

const board = { cols: 3, rows: 5, gap: 2 };
type StageLog = Pick<SimLog, 'board' | 'terrain' | 'features'>;
const plain: StageLog = { board, terrain: 'plain', features: [] };

describe('Hybrid battle cutaway', () => {
  it('fits the board and reserves a visible foreground cliff outside the playfield', () => {
    for (const w of [360, 390, 430, 768]) {
      for (const h of [640, 812]) {
        const L = arenaLayout(w, h, board, true, true);
        const b = hybridStageBounds(L, board);
        const boardR = L.boardX + (board.cols * 2 + board.gap) * L.cellW;
        const boardB = L.boardY + board.rows * L.cellH;
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.left).toBeLessThanOrEqual(L.boardX);
        expect(b.right).toBeGreaterThanOrEqual(boardR);
        expect(b.right).toBeLessThanOrEqual(w);
        expect(b.top).toBeLessThan(L.boardY);
        expect(b.bottom).toBeGreaterThanOrEqual(boardB);
        expect(b.cliffBottom - b.bottom).toBeGreaterThanOrEqual(20);
        expect(b.cliffBottom).toBeLessThan(L.narrationY);
      }
    }
  });

  it('uses the available margin safely even for a dense baseline layout', () => {
    const L = arenaLayout(360, 640, board, false);
    const b = hybridStageBounds(L, board);
    expect(b.bottom).toBeGreaterThanOrEqual(L.boardY + board.rows * L.cellH);
    expect(b.cliffBottom).toBeLessThan(L.narrationY);
    expect(b.cliffBottom).toBeGreaterThanOrEqual(b.bottom);
  });

  it('uses deterministic terrain-specific pack decorations whose full boxes avoid combat cells', () => {
    const terrainKinds = ['plain', 'forest', 'mountain', 'river'] as const;
    for (const terrain of terrainKinds) {
      const L = arenaLayout(390, 640, board, true, true);
      const log = { ...plain, terrain };
      const b = hybridStageBounds(L, board);
      const decor = hybridStageDecor(L, log);
      expect(decor).toEqual(hybridStageDecor(L, log));
      const rear = decor.filter((d) => d.edge === 'rear');
      expect(rear.length).toBeGreaterThan(0);
      const asset = terrain === 'forest' ? 'tree' : terrain === 'mountain' ? 'rock' : 'bush';
      expect(rear.every((d) => d.key.startsWith(`ts:${asset}:`))).toBe(true);
      for (const d of decor) {
        expect(d.x - d.maxW / 2).toBeGreaterThanOrEqual(b.left);
        expect(d.x + d.maxW / 2).toBeLessThanOrEqual(b.right);
        expect(d.y - d.maxH).toBeGreaterThanOrEqual(L.header);
        if (d.edge === 'rear') expect(d.y).toBeLessThan(L.boardY);
        else {
          expect(d.y - d.maxH).toBeGreaterThan(b.bottom);
          expect(d.y).toBeLessThan(b.cliffBottom);
        }
      }
    }
  });

  it('preserves water mouths and ford visually without adding scenery across the logged river', () => {
    const L = arenaLayout(390, 812, board, true, true);
    const river: StageLog = {
      board,
      terrain: 'river',
      features: [
        { kind: 'water', x: 3, y: 0 },
        { kind: 'water', x: 3, y: 1 },
        { kind: 'water', x: 3, y: 3 },
        { kind: 'water', x: 4, y: 3 },
        { kind: 'water', x: 3, y: 4 },
        { kind: 'rock', x: 1, y: 1 },
      ],
    };
    expect(hybridWaterColumns(river)).toEqual([3, 4]);
    expect(hybridWaterColumns(plain)).toEqual([]);
    const decor = hybridStageDecor(L, river);
    expect(decor.length).toBeGreaterThan(0);
    for (const d of decor) {
      for (const col of [3, 4]) {
        const center = L.boardX + (col + 0.5) * L.cellW;
        expect(Math.abs(d.x - center)).toBeGreaterThanOrEqual(L.cellW * 0.7 + d.maxW / 2);
      }
    }
  });

  it('places non-cell dressArena props at depth <= -7 strictly outside the 3x5 combat cells', () => {
    const dress = dressArena('forest', 'river', 7, 390);
    for (const hybrid of [false, true]) {
      const L = arenaLayout(390, 812, board, false, hybrid);
      const b = hybridStageBounds(L, board);
      const placed = nonCellStageProps(dress, L, b, [3]);
      expect(placed.length).toBeGreaterThan(0);
      const boardB = L.boardY + board.rows * L.cellH;
      const riverX = L.boardX + 3.5 * L.cellW;
      for (const p of placed) {
        expect(p.depth).toBeLessThanOrEqual(-7);
        expect(p.y < L.boardY || p.y > boardB).toBe(true);
        expect(Math.abs(p.x - riverX)).toBeGreaterThanOrEqual(L.cellW * 0.7);
      }
    }
  });
});
