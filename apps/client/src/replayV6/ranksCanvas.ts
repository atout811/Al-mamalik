/**
 * Shared 400×540 Tactical Ranks canvas drawing helpers used by both `FormationSceneRanks` (planning) and
 * `ReplaySceneRanks` (playback). Reuses the painted `/assets/arena/*.webp` backgrounds and
 * `/assets/v6/characters/*.webp` atlases from Arabian Dawn.
 */
import type Phaser from 'phaser';
import {
  BATTLE_SIM_RANKS,
  LOADOUT_V12,
  inTreesRanks,
  inWaterRanks,
  squadDepthRanks,
  squadWidthRanks,
  type CombatRanksTrapPlacement,
  type RanksCue,
  type RanksOrder,
  type RanksTarget,
  type V6xTerrain,
  type V6xType,
} from '@mamalik/shared';
import { cueLabel, targetLabel } from '../formation/planText.ts';
import { arDigits } from '../digits.ts';
import {
  preloadSoldiers,
  SOLDIER_FRAMES,
  soldierFrame,
  type FallenSoldier,
  type SoldierLayer,
} from './soldierArt.ts';

export const RANKS_ATLAS_NAME: Readonly<Record<V6xType, string>> = {
  shieldbearer: 'sanad',
  halberdier: 'sakhr',
  archer: 'watar',
  cavalry: 'barq',
  swordsman: 'haddam',
  sapper: 'shoela',
  hakim: 'balsam',
};

export const RANKS_TERRAINS: readonly V6xTerrain[] = ['plain', 'forest', 'mountain', 'river'];

/** Drawn size of a soldier's cell on the 400-wide field. Looks only: spacing and hits come from the simulator. */
export const RANKS_SOLDIER_PX = { foot: 25, cavalry: 30 } as const;

export const RANKS_TEAL = '#006965';
export const RANKS_CLAY = '#b43525';

/** `soldiers: false` leaves the soldiers to the caller (the replay keeps larger copies for its camera). */
export function preloadRanksAssets(scene: Phaser.Scene, terrain?: V6xTerrain, soldiers = true): void {
  const prevPath = scene.load.path;
  scene.load.setPath('');
  const arenas = terrain ? [terrain] : RANKS_TERRAINS;
  for (const a of arenas) {
    const key = `ranks-arena-${a}`;
    if (!scene.textures.exists(key)) {
      scene.load.image(key, `/assets/arena/${a}.webp`);
    }
  }
  if (soldiers) preloadSoldiers(scene, Object.values(RANKS_ATLAS_NAME));
  scene.load.setPath(prevPath);
}

export function drawTerrainZones(c: CanvasRenderingContext2D, terrain: V6xTerrain, planning: boolean): void {
  const spec = BATTLE_SIM_RANKS.terrains[terrain];
  c.save();
  c.direction = 'rtl';
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  if (spec.water) {
    const { yMin, yMax, fordMin, fordMax } = spec.water;
    c.fillStyle = planning ? 'rgba(26, 145, 190, 0.20)' : 'rgba(26, 145, 190, 0.12)';
    c.fillRect(0, yMin, fordMin, yMax - yMin);
    c.fillRect(fordMax, yMin, 400 - fordMax, yMax - yMin);
    c.strokeStyle = planning ? 'rgba(148, 232, 255, 0.78)' : 'rgba(148, 232, 255, 0.42)';
    c.lineWidth = 1.5;
    c.setLineDash([5, 4]);
    c.strokeRect(2, yMin, fordMin - 4, yMax - yMin);
    c.strokeRect(fordMax + 2, yMin, 396 - fordMax, yMax - yMin);
    c.strokeStyle = planning ? 'rgba(255, 232, 160, 0.85)' : 'rgba(255, 232, 160, 0.48)';
    c.beginPath();
    c.moveTo(fordMin, yMin);
    c.lineTo(fordMin, yMax);
    c.moveTo(fordMax, yMin);
    c.lineTo(fordMax, yMax);
    c.stroke();
    c.setLineDash([]);
    if (planning) {
      c.font = 'bold 11px Cairo, sans-serif';
      for (const [tx, ty, txt, bg, fg] of [
        [fordMin / 2, yMin + 14, 'مية • تباطؤ', 'rgba(13,56,77,.86)', '#b9f2ff'],
        [fordMax + (400 - fordMax) / 2, yMin + 14, 'مية • تباطؤ', 'rgba(13,56,77,.86)', '#b9f2ff'],
        [200, yMin + 14, 'مخاضة ناشفة', 'rgba(66,44,18,.86)', '#ffebb0'],
      ] as const) {
        const w = c.measureText(txt).width + 12;
        c.fillStyle = bg;
        c.beginPath();
        c.roundRect(tx - w / 2, ty - 9, w, 18, 5);
        c.fill();
        c.fillStyle = fg;
        c.fillText(txt, tx, ty + 0.5);
      }
    }
  } else if (spec.xMin > 0) {
    c.fillStyle = planning ? 'rgba(16, 11, 8, 0.42)' : 'rgba(16, 11, 8, 0.28)';
    c.fillRect(0, 0, spec.xMin, 540);
    c.fillRect(spec.xMax, 0, 400 - spec.xMax, 540);
    c.strokeStyle = planning ? 'rgba(242, 198, 126, 0.80)' : 'rgba(242, 198, 126, 0.44)';
    c.lineWidth = 2;
    c.setLineDash([7, 5]);
    c.beginPath();
    c.moveTo(spec.xMin, 0);
    c.lineTo(spec.xMin, 540);
    c.moveTo(spec.xMax, 0);
    c.lineTo(spec.xMax, 540);
    c.stroke();
    c.setLineDash([]);
    if (planning) {
      c.font = 'bold 11px Cairo, sans-serif';
      const txt = 'ممر جبلي ضيّق';
      const w = c.measureText(txt).width + 14;
      c.fillStyle = 'rgba(42,27,18,.86)';
      c.beginPath();
      c.roundRect(200 - w / 2, 246, w, 18, 5);
      c.fill();
      c.fillStyle = '#ffe5ad';
      c.fillText(txt, 200, 255.5);
    }
  } else if (spec.trees) {
    const { leftMax, rightMin } = spec.trees;
    c.fillStyle = planning ? 'rgba(22, 92, 48, 0.20)' : 'rgba(22, 92, 48, 0.11)';
    c.fillRect(0, 0, leftMax, 540);
    c.fillRect(rightMin, 0, 400 - rightMin, 540);
    c.strokeStyle = planning ? 'rgba(146, 232, 168, 0.70)' : 'rgba(146, 232, 168, 0.36)';
    c.lineWidth = 1.5;
    c.setLineDash([6, 5]);
    c.beginPath();
    c.moveTo(leftMax, 0);
    c.lineTo(leftMax, 540);
    c.moveTo(rightMin, 0);
    c.lineTo(rightMin, 540);
    c.stroke();
    c.setLineDash([]);
    if (planning) {
      c.font = 'bold 11px Cairo, sans-serif';
      for (const tx of [leftMax / 2, rightMin + (400 - rightMin) / 2]) {
        const txt = 'غطاء شجر';
        const w = c.measureText(txt).width + 12;
        c.fillStyle = 'rgba(16,52,29,.84)';
        c.beginPath();
        c.roundRect(tx - w / 2, 246, w, 18, 5);
        c.fill();
        c.fillStyle = '#b4f8c6';
        c.fillText(txt, tx, 255.5);
      }
    }
  }
  c.restore();
}

export function drawUnitIcon(
  c: CanvasRenderingContext2D,
  unit: V6xType,
  x: number,
  y: number,
  color: string,
  routing?: boolean,
): void {
  c.save();
  c.translate(x, y);
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 1.4;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  if (routing) {
    c.beginPath();
    c.moveTo(-3, 4.5);
    c.lineTo(-3, -4.5);
    c.lineTo(4, -2.5);
    c.lineTo(-3, 0.5);
    c.stroke();
    c.fill();
    c.restore();
    return;
  }
  if (unit === 'shieldbearer') {
    c.beginPath();
    c.moveTo(-4, -4);
    c.lineTo(4, -4);
    c.lineTo(4, 0.5);
    c.lineTo(0, 4.8);
    c.lineTo(-4, 0.5);
    c.closePath();
    c.stroke();
  } else if (unit === 'halberdier') {
    c.beginPath();
    c.moveTo(-4, 4.5);
    c.lineTo(3.5, -3.5);
    c.moveTo(0.5, -4);
    c.lineTo(4, -4);
    c.lineTo(4, -0.5);
    c.stroke();
  } else if (unit === 'archer') {
    c.beginPath();
    c.arc(-1.5, 0, 4.5, -Math.PI * 0.42, Math.PI * 0.42);
    c.stroke();
    c.beginPath();
    c.moveTo(-0.5, -4);
    c.lineTo(-0.5, 4);
    c.moveTo(-3, 0);
    c.lineTo(4.5, 0);
    c.stroke();
  } else if (unit === 'cavalry') {
    c.beginPath();
    c.moveTo(-4, -3.5);
    c.lineTo(-0.5, 0);
    c.lineTo(-4, 3.5);
    c.moveTo(0, -3.5);
    c.lineTo(3.5, 0);
    c.lineTo(0, 3.5);
    c.stroke();
  } else if (unit === 'swordsman') {
    c.beginPath();
    c.moveTo(-3.5, 4.5);
    c.lineTo(2.5, -3.5);
    c.stroke();
    c.beginPath();
    c.arc(1.5, -1.8, 3.2, -0.9, 1.3);
    c.fill();
  } else if (unit === 'sapper') {
    c.beginPath();
    c.moveTo(0, -4.8);
    c.quadraticCurveTo(4.5, 0, 0, 4.5);
    c.quadraticCurveTo(-4.5, 0, 0, -4.8);
    c.fill();
  } else {
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -4);
    c.lineTo(0, 4);
    c.moveTo(-4, 0);
    c.lineTo(4, 0);
    c.stroke();
  }
  c.restore();
}

export function drawTrapMarker(
  c: CanvasRenderingContext2D,
  trap: CombatRanksTrapPlacement,
  x: number,
  y: number,
  active: boolean,
  enemyStyle = false,
): void {
  const def = LOADOUT_V12.traps[trap.id];
  const color = enemyStyle ? '#ff7c66' : active ? '#ffe27a' : '#f2c14e';
  const fill = enemyStyle ? 'rgba(180,53,37,0.22)' : 'rgba(242,193,78,0.22)';
  c.save();
  c.fillStyle = fill;
  c.strokeStyle = color;
  c.lineWidth = active ? 2.4 : 1.6;
  c.setLineDash([4, 3]);
  c.beginPath();
  c.arc(x, y, 22, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.setLineDash([]);
  c.fillStyle = '#241710';
  c.strokeStyle = color;
  c.lineWidth = 1.6;
  c.beginPath();
  c.arc(x, y, 10, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = color;
  c.font = 'bold 11px Cairo, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('◆', x, y + 0.5);

  c.direction = 'rtl';
  c.font = 'bold 10px Cairo, sans-serif';
  const label = def.nameAr;
  const tw = c.measureText(label).width + 10;
  c.fillStyle = 'rgba(28,18,12,0.88)';
  c.beginPath();
  c.roundRect(x - tw / 2, y + 14, tw, 15, 4);
  c.fill();
  c.fillStyle = color;
  c.fillText(label, x, y + 22);
  c.restore();
}

export interface DrawSquadOpts {
  readonly soldiers: SoldierLayer;
  readonly c: CanvasRenderingContext2D;
  readonly unit: V6xType;
  readonly count: number;
  readonly rows: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly level?: number;
  readonly morale?: number;
  readonly routing?: boolean;
  readonly rooted?: boolean;
  readonly burning?: boolean;
  readonly mine: boolean;
  readonly focus: boolean;
  readonly planning: boolean;
  readonly showOrders: boolean;
  readonly order?: RanksOrder;
  readonly cue?: RanksCue;
  readonly pincer?: true;
  readonly target?: RanksTarget;
  readonly clip: 'idle' | 'walk' | 'attack' | 'hit';
  readonly timeMs: number;
  readonly phase: number;
  readonly still: boolean;
  readonly terrain: V6xTerrain;
}

const soldierSize = (unit: V6xType): number =>
  unit === 'cavalry' ? RANKS_SOLDIER_PX.cavalry : RANKS_SOLDIER_PX.foot;

const tint = (css: string): number => Number.parseInt(css.slice(1), 16);

/** One lost soldier: falls where they stood, lies for a moment and fades. */
export function addFallenSoldier(layer: SoldierLayer, unit: V6xType, mine: boolean, f: FallenSoldier): void {
  layer.add({
    name: RANKS_ATLAS_NAME[unit],
    mine,
    x: f.x,
    y: f.y,
    size: soldierSize(unit),
    angle: f.angle,
    clip: 'fall',
    frame: soldierFrame('fall', SOLDIER_FRAMES.fall, {
      timeMs: 0,
      phase: f.age / 0.45,
      offset: 0,
      gallop: false,
    }),
    alpha: Math.min(1, (1 - f.age) * 2.2),
  });
}

export function drawRanksSquad(o: DrawSquadOpts): void {
  const { c, unit, count, rows: rawRows, x, y, angle: deg, mine, focus, planning, showOrders } = o;
  if (count <= 0) return;
  const color = mine ? RANKS_TEAL : RANKS_CLAY;
  const rows = Math.max(1, Math.min(count, rawRows));
  const cols = Math.ceil(count / rows);
  const w = cols * BATTLE_SIM_RANKS.fileWidth;
  const h = rows * BATTLE_SIM_RANKS.rankDepth;
  const rad = (deg * Math.PI) / 180;
  const wet = inWaterRanks(x, y, o.terrain);
  const sheltered = o.terrain === 'forest' && inTreesRanks(x, o.terrain);

  c.save();
  c.translate(x, y);

  // The squad's plate lies on the ground, under its soldiers.
  const g = o.soldiers.ground;
  g.save();
  g.translate(x, y);
  g.rotate(rad);
  g.globalAlpha = o.routing ? 0.72 : 1;
  g.beginPath();
  g.roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 5);
  g.fillStyle = focus
    ? '#ffdf7766'
    : o.routing
      ? '#9e191944'
      : o.burning
        ? '#ff782238'
        : color + (planning ? '38' : '17');
  g.fill();
  g.strokeStyle = focus
    ? '#ffed99'
    : o.routing
      ? '#ff9180'
      : o.rooted
        ? '#ffd36b'
        : o.burning
          ? '#ff9138'
          : color;
  g.lineWidth = focus ? 2.5 : o.rooted || o.burning ? 1.8 : 1;
  if (planning || o.routing || o.rooted || o.burning) g.stroke();

  if (mine && planning) {
    g.beginPath();
    g.moveTo(0, -h / 2 - 13);
    g.lineTo(8, -h / 2 - 4);
    g.lineTo(-8, -h / 2 - 4);
    g.closePath();
    g.fillStyle = focus ? '#ffe385' : '#92fff3';
    g.fill();
    g.strokeStyle = '#13423f';
    g.lineWidth = 1;
    g.stroke();
  }
  g.restore();

  for (let j = 0; j < count; j++) {
    const r = Math.floor((j * rows) / count);
    const first = Math.ceil((r * count) / rows);
    const slots = Math.ceil(((r + 1) * count) / rows) - first;
    const dx = (j - first - (slots - 1) / 2) * BATTLE_SIM_RANKS.fileWidth;
    const dy = (r - (rows - 1) / 2) * BATTLE_SIM_RANKS.rankDepth;
    const sx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const sy = dx * Math.sin(rad) + dy * Math.cos(rad);

    o.soldiers.add({
      name: RANKS_ATLAS_NAME[unit],
      mine,
      x: x + sx,
      y: y + sy,
      size: soldierSize(unit),
      angle: deg,
      clip: o.still ? 'idle' : o.clip,
      frame: o.still
        ? 0
        : soldierFrame(o.clip, SOLDIER_FRAMES[o.clip], {
            timeMs: o.timeMs,
            phase: o.phase,
            offset: (j * 0.37) % 1,
            gallop: unit === 'cavalry',
          }),
      alpha: o.routing ? 0.72 : 1,
      ring: tint(o.routing ? '#a8342a' : wet ? '#4cc8eb' : sheltered ? '#46b56d' : color),
    });
  }

  const sqGeom = { count, rows, angle: deg };
  const dHalf = squadDepthRanks(sqGeom) / 2;
  const by = Math.max(12 - y, Math.min(528 - y, (mine ? 1 : -1) * (dHalf + 12)));
  const pillBg = focus ? '#ffdc7b' : o.routing ? '#7d1b18' : color;
  const pillInk = focus ? '#442913' : '#fff7db';
  const showLv = (o.level ?? 1) > 1;
  const pillW = showLv ? 54 : 42;
  c.fillStyle = pillBg;
  c.strokeStyle = focus ? '#583617' : o.routing ? '#ffb2a6' : wet ? '#8ef0ff' : '#ffe6b4';
  c.lineWidth = wet ? 1.8 : 1.2;
  c.beginPath();
  c.roundRect(-pillW / 2, by - 9.5, pillW, 19, 6);
  c.fill();
  c.stroke();

  drawUnitIcon(c, unit, -pillW / 2 + 9, by, pillInk, o.routing);
  c.fillStyle = pillInk;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.font = 'bold 12px Cairo, sans-serif';
  c.fillText(arDigits(count), showLv ? 1 : 6.5, by + 0.5);
  if (showLv) {
    c.fillStyle = focus ? '#75410e' : '#ffe694';
    c.font = 'bold 9.5px Cairo, sans-serif';
    c.fillText(`م${arDigits(o.level as number)}`, pillW / 2 - 9, by + 0.5);
  }

  if (planning && !showOrders && mine && !focus && (o.order || o.cue || o.pincer || o.target)) {
    const doing = !o.order
      ? o.pincer
        ? 'كماشة'
        : ''
      : typeof o.order === 'object'
        ? `احمي ${arDigits(o.order.protect + 1)}`
        : o.order === 'hold'
          ? 'اثبت'
          : o.order === 'attack'
            ? 'هاجم'
            : o.order === 'left'
              ? 'لف ◀'
              : 'لف ▶';
    const tag = [o.cue && cueLabel(o.cue), doing, o.target && targetLabel(o.target)]
      .filter(Boolean)
      .join(' · ');
    c.font = 'bold 10px Cairo, sans-serif';
    const half = Math.max(22, c.measureText(tag).width / 2 + 5);
    const ty = by + 17;
    // Keep the whole tag on the field.
    const tx = Math.max(half + 3, Math.min(BATTLE_SIM_RANKS.width - half - 3, x)) - x;
    if (y + ty < 534) {
      c.fillStyle = 'rgba(26,18,12,.86)';
      c.strokeStyle = '#c89b5a';
      c.lineWidth = 1;
      c.beginPath();
      c.roundRect(tx - half, ty - 7, half * 2, 14, 4);
      c.fill();
      c.stroke();
      c.fillStyle = '#ffe6a8';
      c.font = 'bold 10px Cairo, sans-serif';
      c.fillText(tag, tx, ty + 0.5);
    }
  }

  if (o.morale !== undefined) {
    const my = by + (mine ? 10.5 : -14.5);
    c.fillStyle = o.routing || o.morale < 40 ? '#8c1714' : '#392616';
    c.fillRect(-21, my, 42, 4);
    c.fillStyle = o.routing ? '#ff5747' : o.morale < 40 ? '#ff9957' : '#ffe078';
    c.fillRect(-21, my, (42 * Math.max(0, Math.min(100, o.morale))) / 100, 4);
  }

  c.restore();
}

export function drawDustPuff(c: CanvasRenderingContext2D, x: number, y: number, p: number): void {
  c.fillStyle = `rgba(241,204,138,${(1 - p) * 0.42})`;
  c.beginPath();
  c.ellipse(x, y, 2 + p * 6, 1.5 + p * 4, 0, 0, Math.PI * 2);
  c.fill();
}

export function squadGeomWidth(count: number, rows: number, angle = 0): number {
  return squadWidthRanks({ count, rows, angle });
}
