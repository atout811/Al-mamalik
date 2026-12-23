/** The headcount, level and morale pill over a squad in the Tactical Ranks replay. */
import { BATTLE_SIM_RANKS, squadDepthRanks, type V6xType } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawUnitIcon, RANKS_CLAY, RANKS_TEAL } from './ranksCanvas.ts';

export interface SquadPill {
  readonly unit: V6xType;
  readonly count: number;
  readonly level?: number;
  readonly morale?: number;
  readonly routing?: boolean;
  readonly mine: boolean;
  readonly focus?: boolean;
  readonly wet?: boolean;
  /** Order tag under the pill (planning only). */
  readonly tag?: string;
}

/** Where a squad's pill sits (its centre), kept inside the field. */
export function pillSpot(s: {
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly rows: number;
  readonly angle: number;
  readonly mine: boolean;
}): {
  x: number;
  y: number;
} {
  const dHalf = squadDepthRanks({ count: s.count, rows: s.rows, angle: s.angle }) / 2;
  return {
    x: Math.max(28, Math.min(BATTLE_SIM_RANKS.width - 28, s.x)),
    y: Math.max(14, Math.min(BATTLE_SIM_RANKS.height - 16, s.y + (s.mine ? dHalf + 17 : -dHalf - 27))),
  };
}

export const PILL_W = 56;
export const PILL_H = 26;

/** Headcount, level and morale pill, centred on (0, 0). */
export function drawSquadPill(c: CanvasRenderingContext2D, o: SquadPill): void {
  const color = o.mine ? RANKS_TEAL : RANKS_CLAY;
  const pillBg = o.focus ? '#ffdc7b' : o.routing ? '#7d1b18' : color;
  const pillInk = o.focus ? '#442913' : '#fff7db';
  const showLv = (o.level ?? 1) > 1;
  const pillW = showLv ? 54 : 42;
  const cy = o.morale === undefined ? 0 : -2.5;
  c.save();
  c.fillStyle = pillBg;
  c.strokeStyle = o.focus ? '#583617' : o.routing ? '#ffb2a6' : o.wet ? '#8ef0ff' : '#ffe6b4';
  c.lineWidth = o.wet ? 1.8 : 1.2;
  c.beginPath();
  c.roundRect(-pillW / 2, cy - 9.5, pillW, 19, 6);
  c.fill();
  c.stroke();

  drawUnitIcon(c, o.unit, -pillW / 2 + 9, cy, pillInk, o.routing);
  c.fillStyle = pillInk;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.font = 'bold 12px Cairo, sans-serif';
  c.fillText(arDigits(o.count), showLv ? 1 : 6.5, cy + 0.5);
  if (showLv) {
    c.fillStyle = o.focus ? '#75410e' : '#ffe694';
    c.font = 'bold 9.5px Cairo, sans-serif';
    c.fillText(`م${arDigits(o.level as number)}`, pillW / 2 - 9, cy + 0.5);
  }

  if (o.morale !== undefined) {
    const my = cy + 10;
    c.fillStyle = o.routing || o.morale < 40 ? '#8c1714' : '#392616';
    c.fillRect(-21, my, 42, 4);
    c.fillStyle = o.routing ? '#ff5747' : o.morale < 40 ? '#ff9957' : '#ffe078';
    c.fillRect(-21, my, (42 * Math.max(0, Math.min(100, o.morale))) / 100, 4);
  }

  if (o.tag) {
    c.fillStyle = 'rgba(26,18,12,.86)';
    c.strokeStyle = '#c89b5a';
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(-22, 11, 44, 14, 4);
    c.fill();
    c.stroke();
    c.fillStyle = '#ffe6a8';
    c.font = 'bold 10px Cairo, sans-serif';
    c.fillText(o.tag, 0, 18.5);
  }
  c.restore();
}
