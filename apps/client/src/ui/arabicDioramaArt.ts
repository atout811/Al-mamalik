/**
 * Procedural Tiny-Swords-style Arabic diorama props for the world map ($0, zero external assets):
 * - Date palms (`mm:arab:palm:1`, `mm:arab:palm:2` — 64×80)
 * - Sandstone dome / oasis pavilion (`mm:arab:dome` — 64×64)
 * - Fortified Arabian gatehouse (`mm:arab:gate` — 64×64)
 * - Mamluk swallow-tail banners (`mm:arab:banner:<0..19>` — 48×64) with kingdom emblem
 */
import type Phaser from 'phaser';
import { drawEmblemSymbol, emblemForColor, isDarkEmblem } from './emblemArt.ts';
import { PLAYER_COLORS, playerColor } from './kit/theme.ts';

export const PALM_KEYS = ['mm:arab:palm:1', 'mm:arab:palm:2'] as const;
export const DOME_KEY = 'mm:arab:dome';
export const GATE_KEY = 'mm:arab:gate';

const INK = 0x2b2118;
const SANDSTONE = 0xf0e2c0;
const SAND_BODY = 0xe5cfa0;
const SAND_SHADE = 0xc9ae74;
const WOOD = 0x8a5a3a;
const WOOD_DARK = 0x633d24;
const GOLD = 0xffd54a;
const FROND_DARK = 0x2f6e28;
const FROND_MID = 0x4f9a3c;
const FROND_LIGHT = 0x8fb54a;
const TURQUOISE = 0x3d8aa6;
const TURQUOISE_HI = 0x5cb4d1;

export function arabBannerKey(color: number): string {
  const idx = ((Math.trunc(color) % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length;
  return `mm:arab:banner:${idx}`;
}

function fillPoly(
  g: Phaser.GameObjects.Graphics,
  pts: readonly (readonly [number, number])[],
  fill: number,
  stroke?: { width: number; color: number },
): void {
  if (pts.length === 0) return;
  g.fillStyle(fill, 1);
  g.beginPath();
  pts.forEach(([x, y], i) => {
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.closePath();
  g.fillPath();
  if (stroke) {
    g.lineStyle(stroke.width, stroke.color, 1);
    g.strokePath();
  }
}

function drawDatePalm(g: Phaser.GameObjects.Graphics, variant: 1 | 2): void {
  const flip = variant === 1 ? 1 : -1;
  const baseX = 32 - flip * 4;
  const topX = 32 + flip * 7;
  const topY = 25;

  // Segmented curved trunk from base (y=75) to crown (y=25)
  const segments = 6;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const curve0 = Math.sin(t0 * Math.PI * 0.65);
    const curve1 = Math.sin(t1 * Math.PI * 0.65);
    const x0 = baseX + (topX - baseX) * curve0;
    const x1 = baseX + (topX - baseX) * curve1;
    const y0 = 75 - t0 * (75 - topY);
    const y1 = 75 - t1 * (75 - topY);
    const w0 = 5.2 - t0 * 2.2;
    const w1 = 5.0 - t1 * 2.1;

    fillPoly(
      g,
      [
        [x0 - w0, y0],
        [x0 + w0, y0],
        [x1 + w1, y1],
        [x1 - w1, y1],
      ],
      i % 2 === 0 ? WOOD : WOOD_DARK,
      { width: 2, color: INK },
    );
    // Sunlit bark highlight on one side
    g.fillStyle(0xb07a4c, 0.85).fillRect(
      x0 - w0 * 0.35,
      y1 + 1.5,
      Math.max(1.5, w1 * 0.55),
      Math.max(2, y0 - y1 - 3),
    );
  }

  // Golden-brown date clusters hanging under the crown
  for (const dx of [-5, 5]) {
    g.fillStyle(0xb87628, 1)
      .lineStyle(1.6, INK, 1)
      .fillCircle(topX + dx, topY + 6, 3.6)
      .strokeCircle(topX + dx, topY + 6, 3.6);
    g.fillStyle(GOLD, 0.9).fillCircle(topX + dx - 1, topY + 5, 1.4);
  }

  // 6 arching feathered fronds
  const frondSpecs: readonly (readonly [number, number, number])[] =
    variant === 1
      ? [
          [-20, 6, -12],
          [-18, -8, -14],
          [-4, -17, -4],
          [12, -14, 6],
          [21, -3, 14],
          [17, 10, 12],
        ]
      : [
          [-21, -2, -13],
          [-15, -14, -10],
          [3, -18, 2],
          [18, -9, 13],
          [20, 7, 13],
          [-16, 11, -11],
        ];

  for (const [dx, dy, droop] of frondSpecs) {
    const midX = topX + dx * 0.58;
    const midY = topY + dy * 0.72 - 3;
    const tipX = topX + dx;
    const tipY = topY + dy + Math.abs(droop) * 0.45;
    fillPoly(
      g,
      [
        [topX, topY],
        [midX - 2, midY - 4],
        [tipX, tipY],
        [midX + 2, midY + 4],
      ],
      FROND_MID,
      { width: 2, color: INK },
    );
    // Darker under-leaf shading & bright sunlit upper rib
    fillPoly(
      g,
      [
        [topX, topY + 1],
        [midX, midY + 1],
        [tipX, tipY],
        [midX + 1.5, midY + 3.5],
      ],
      FROND_DARK,
    );
    g.lineStyle(1.6, FROND_LIGHT, 1).lineBetween(topX, topY - 1, midX, midY - 1.5);
  }
}

function drawSandstoneDome(g: Phaser.GameObjects.Graphics): void {
  // Ground plinth
  g.fillStyle(SAND_SHADE, 1)
    .lineStyle(2, INK, 1)
    .fillRoundedRect(10, 52, 44, 8, 2)
    .strokeRoundedRect(10, 52, 44, 8, 2);

  // Cream mud-brick lower body
  g.fillStyle(SAND_BODY, 1).lineStyle(2.2, INK, 1).fillRect(14, 32, 36, 22).strokeRect(14, 32, 36, 22);
  // Side shade on right face
  g.fillStyle(SAND_SHADE, 1).fillRect(38, 33, 11, 20);
  // Sandstone cornice band
  g.fillStyle(SANDSTONE, 1).lineStyle(1.8, INK, 1).fillRect(12, 30, 40, 5).strokeRect(12, 30, 40, 5);

  // Arched doorway
  g.fillStyle(INK, 1).fillRect(26, 40, 12, 14);
  g.fillCircle(32, 40, 6);
  g.lineStyle(1.6, SANDSTONE, 0.9).strokeCircle(32, 40, 7);

  // Ribbed turquoise dome with sandstone base ring
  g.fillStyle(TURQUOISE, 1).lineStyle(2.2, INK, 1).fillCircle(32, 27, 15).strokeCircle(32, 27, 15);
  // Mask lower half of circle cleanly under the cornice
  g.fillStyle(SANDSTONE, 1).lineStyle(1.8, INK, 1).fillRect(12, 30, 40, 5).strokeRect(12, 30, 40, 5);
  // Highlight rib & geometric arch on dome
  g.fillStyle(TURQUOISE_HI, 0.85).fillEllipse(27, 22, 10, 12);
  g.lineStyle(1.4, SANDSTONE, 0.7).lineBetween(32, 12, 32, 30);

  // Brass finial & crescent
  g.lineStyle(2.2, INK, 1).lineBetween(32, 12, 32, 5);
  g.lineStyle(1.5, GOLD, 1).lineBetween(32, 12, 32, 6);
  g.fillStyle(GOLD, 1).lineStyle(1.5, INK, 1).fillCircle(32, 6, 3).strokeCircle(32, 6, 3);
}

function drawArabianGate(g: Phaser.GameObjects.Graphics): void {
  // Center recessed wall & pointed arch
  g.fillStyle(SAND_SHADE, 1).lineStyle(2.2, INK, 1).fillRect(20, 22, 24, 36).strokeRect(20, 22, 24, 36);
  // Battlement merlons across center bridge
  for (const mx of [22, 29, 36]) {
    g.fillStyle(SAND_BODY, 1).lineStyle(1.8, INK, 1).fillRect(mx, 17, 6, 6).strokeRect(mx, 17, 6, 6);
  }

  // Twin flanking crenellated towers
  for (const [tx, shadeRight] of [
    [10, false],
    [40, true],
  ] as const) {
    g.fillStyle(SAND_BODY, 1).lineStyle(2.2, INK, 1).fillRect(tx, 14, 14, 44).strokeRect(tx, 14, 14, 44);
    if (shadeRight) g.fillStyle(SAND_SHADE, 1).fillRect(tx + 9, 15, 4, 42);
    // Merlons
    g.fillStyle(SANDSTONE, 1)
      .lineStyle(1.8, INK, 1)
      .fillRect(tx - 1, 9, 6, 6)
      .strokeRect(tx - 1, 9, 6, 6);
    g.fillStyle(SANDSTONE, 1)
      .lineStyle(1.8, INK, 1)
      .fillRect(tx + 9, 9, 6, 6)
      .strokeRect(tx + 9, 9, 6, 6);
    // Arrow slit
    g.fillStyle(INK, 1).fillRect(tx + 6, 24, 2.5, 8);
  }

  // Pointed horseshoe arch & timber doors with iron studs
  fillPoly(
    g,
    [
      [24, 58],
      [24, 41],
      [32, 32],
      [40, 41],
      [40, 58],
    ],
    WOOD_DARK,
    { width: 2.2, color: INK },
  );
  g.lineStyle(1.5, WOOD, 1).lineBetween(32, 34, 32, 57);
  for (const sy of [43, 50]) {
    g.fillStyle(0x9aa3b0, 1).fillCircle(28, sy, 1.4).fillCircle(36, sy, 1.4);
  }
}

function drawMamlukBanner(g: Phaser.GameObjects.Graphics, color: number): void {
  const idx = ((Math.trunc(color) % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length;
  const silk = playerColor(idx);
  const symbol = emblemForColor(idx) ?? 'disc';

  // Timber lance pole
  g.fillStyle(INK, 1).fillRoundedRect(7, 8, 5, 52, 2.5);
  g.fillStyle(WOOD, 1).fillRoundedRect(8.2, 9, 2.6, 50, 1.3);

  // Brass crescent finial at tip
  g.fillStyle(GOLD, 1).lineStyle(1.6, INK, 1).fillCircle(9.5, 7, 3.6).strokeCircle(9.5, 7, 3.6);

  // Swallow-tail silk banner
  fillPoly(
    g,
    [
      [12, 13],
      [43, 14],
      [37, 23],
      [43, 32],
      [12, 33],
    ],
    silk,
    { width: 2.2, color: INK },
  );
  // Subtle lower fold shadow
  g.fillStyle(INK, 0.16).fillRect(13, 27, 26, 4);

  // Secondary identity symbol in parchment cream
  const dark = isDarkEmblem(idx);
  drawEmblemSymbol(g, 25, 23, symbol, 5.4, dark ? INK : SANDSTONE, dark ? SANDSTONE : INK);
}

/**
 * Generates and caches procedural Arabic diorama textures (`mm:arab:palm:1..2`, `mm:arab:dome`,
 * `mm:arab:gate`, and `mm:arab:banner:<0..19>`) on `scene.textures`. Idempotent.
 */
export function ensureArabicDioramaArt(scene: Phaser.Scene, colors: readonly number[] = []): void {
  const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({}, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };

  make(PALM_KEYS[0], 64, 80, (g) => drawDatePalm(g, 1));
  make(PALM_KEYS[1], 64, 80, (g) => drawDatePalm(g, 2));
  make(DOME_KEY, 64, 64, drawSandstoneDome);
  make(GATE_KEY, 64, 64, drawArabianGate);

  for (const c of colors) {
    if (!Number.isFinite(c) || c < 0) continue;
    const key = arabBannerKey(c);
    make(key, 48, 64, (g) => drawMamlukBanner(g, c));
  }
}
