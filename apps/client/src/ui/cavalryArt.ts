/**
 * Heavy Cavalry warhorse art, drawn in code in the Tiny Swords look (the free pack has no mounted horse):
 * a chestnut warhorse with a dark ink outline, flat cel-shaded fills, faction caparison / saddle-cloth,
 * steel chamfron, and five distinct gallop poses (0..4). Paired in the arena and formation board with the
 * pack's `Lancer` sprite at `0.56×` scale as the rider. Textures are generated once per scene (idempotent).
 */
import type Phaser from 'phaser';
import { FACTION_HEX, type Faction } from './tsAssets.ts';

const INK = 0x2b2118;
const COAT = 0x8f5634;
const COAT_LIGHT = 0xb37449;
const COAT_BRIGHT = 0xc7895c;
const COAT_DARK = 0x673a20;
const MANE = 0x3b2618;
const MANE_LIGHT = 0x573a26;
const HOOF = 0x261d17;
const IRON = 0x8c96a3;
const IRON_LIGHT = 0xcfd7e3;
const LEATHER = 0x5c3a21;
const LEATHER_LIGHT = 0x7a4f30;
const GOLD = 0xf2c14e;
const GOLD_DARK = 0xc4952b;
const WOOD_SHAFT = 0xb07a4c;

export const CAVALRY_W = 52;
export const CAVALRY_H = 38;
export const CAVALRY_GALLOP_FRAMES = 5;

export type CavalryPose = 0 | 1 | 2 | 3 | 4;

const normalizePose = (pose: number): CavalryPose =>
  (((Math.floor(pose) % CAVALRY_GALLOP_FRAMES) + CAVALRY_GALLOP_FRAMES) %
    CAVALRY_GALLOP_FRAMES) as CavalryPose;

export const cavalryFrameKey = (f: Faction, pose: number = 0): string =>
  `mm:cav:horse:${f}:${normalizePose(pose)}`;
export const cavalryIconKey = (f: Faction): string => `mm:cav:icon:${f}`;

type G = Phaser.GameObjects.Graphics;

interface LegCoords {
  readonly hipX: number;
  readonly hipY: number;
  readonly kneeX: number;
  readonly kneeY: number;
  readonly hoofX: number;
  readonly hoofY: number;
}

interface PoseSpec {
  readonly bobY: number;
  readonly neckDip: number;
  readonly tailTipX: number;
  readonly tailTipY: number;
  readonly tailMidX: number;
  readonly tailMidY: number;
  readonly farHind: LegCoords;
  readonly farFore: LegCoords;
  readonly nearHind: LegCoords;
  readonly nearFore: LegCoords;
}

const POSES: Record<CavalryPose, PoseSpec> = {
  // 0: Gathered stride (legs tucked under barrel, tail flowing low)
  0: {
    bobY: 0,
    neckDip: 0,
    tailTipX: 4,
    tailTipY: 22,
    tailMidX: 8,
    tailMidY: 26,
    farHind: { hipX: 15, hipY: 22, kneeX: 16, kneeY: 28, hoofX: 13, hoofY: 34 },
    farFore: { hipX: 33, hipY: 22, kneeX: 31, kneeY: 28, hoofX: 33, hoofY: 34 },
    nearHind: { hipX: 16, hipY: 23, kneeX: 20, kneeY: 29, hoofX: 19, hoofY: 35 },
    nearFore: { hipX: 31, hipY: 23, kneeX: 28, kneeY: 29, hoofX: 29, hoofY: 35 },
  },
  // 1: Push-off (hind legs driving back, forelegs lifting, tail rising)
  1: {
    bobY: -0.8,
    neckDip: -0.3,
    tailTipX: 3,
    tailTipY: 18,
    tailMidX: 6,
    tailMidY: 24,
    farHind: { hipX: 15, hipY: 21, kneeX: 10, kneeY: 28, hoofX: 6, hoofY: 35 },
    farFore: { hipX: 33, hipY: 21, kneeX: 38, kneeY: 25, hoofX: 41, hoofY: 29 },
    nearHind: { hipX: 16, hipY: 22, kneeX: 12, kneeY: 29, hoofX: 9, hoofY: 35 },
    nearFore: { hipX: 31, hipY: 22, kneeX: 36, kneeY: 24, hoofX: 35, hoofY: 30 },
  },
  // 2: Full airborne extension (forelegs stretched forward, hind legs stretched back, streaming tail)
  2: {
    bobY: -1.8,
    neckDip: -0.5,
    tailTipX: 1,
    tailTipY: 13,
    tailMidX: 4,
    tailMidY: 20,
    farHind: { hipX: 15, hipY: 21, kneeX: 9, kneeY: 26, hoofX: 4, hoofY: 31 },
    farFore: { hipX: 33, hipY: 21, kneeX: 40, kneeY: 25, hoofX: 46, hoofY: 28 },
    nearHind: { hipX: 16, hipY: 22, kneeX: 10, kneeY: 27, hoofX: 6, hoofY: 33 },
    nearFore: { hipX: 31, hipY: 22, kneeX: 39, kneeY: 26, hoofX: 44, hoofY: 31 },
  },
  // 3: Foreleg reach / suspension (lead foreleg descending toward ground, hind legs tucking)
  3: {
    bobY: -1.2,
    neckDip: 0.2,
    tailTipX: 2,
    tailTipY: 16,
    tailMidX: 5,
    tailMidY: 22,
    farHind: { hipX: 15, hipY: 21, kneeX: 17, kneeY: 27, hoofX: 14, hoofY: 32 },
    farFore: { hipX: 33, hipY: 21, kneeX: 38, kneeY: 28, hoofX: 43, hoofY: 34 },
    nearHind: { hipX: 16, hipY: 22, kneeX: 21, kneeY: 27, hoofX: 18, hoofY: 32 },
    nearFore: { hipX: 31, hipY: 22, kneeX: 36, kneeY: 29, hoofX: 40, hoofY: 35 },
  },
  // 4: Landing impact (forelegs planted, hocks flexing, neck dipped slightly)
  4: {
    bobY: 0.5,
    neckDip: 0.9,
    tailTipX: 4,
    tailTipY: 20,
    tailMidX: 7,
    tailMidY: 25,
    farHind: { hipX: 15, hipY: 22, kneeX: 12, kneeY: 28, hoofX: 10, hoofY: 34 },
    farFore: { hipX: 33, hipY: 22, kneeX: 34, kneeY: 29, hoofX: 36, hoofY: 35 },
    nearHind: { hipX: 16, hipY: 23, kneeX: 14, kneeY: 29, hoofX: 12, hoofY: 35 },
    nearFore: { hipX: 31, hipY: 23, kneeX: 33, kneeY: 30, hoofX: 34, hoofY: 36 },
  },
};

function drawLeg(g: G, leg: LegCoords, bobY: number, coat: number, w = 4): void {
  const hy = leg.hipY + bobY;
  const ky = leg.kneeY + bobY * 0.5;
  const fy = leg.hoofY;
  g.lineStyle(w + 2.4, INK, 1);
  g.beginPath().moveTo(leg.hipX, hy).lineTo(leg.kneeX, ky).lineTo(leg.hoofX, fy).strokePath();
  g.lineStyle(w, coat, 1);
  g.beginPath().moveTo(leg.hipX, hy).lineTo(leg.kneeX, ky).lineTo(leg.hoofX, fy).strokePath();
  g.fillStyle(HOOF, 1).lineStyle(1.4, INK, 1);
  g.fillRect(leg.hoofX - 2.2, fy - 1.5, 4.4, 3).strokeRect(leg.hoofX - 2.2, fy - 1.5, 4.4, 3);
}

function paintHorse(g: G, flag: number, pose: CavalryPose, icon = false): void {
  const spec = POSES[pose];
  const bobY = spec.bobY;
  const nd = spec.neckDip;

  // Tail (left side, flowing with gait).
  g.fillStyle(MANE, 1).lineStyle(1.8, INK, 1);
  g.fillTriangle(
    11,
    16 + bobY,
    spec.tailTipX,
    spec.tailTipY + bobY,
    spec.tailMidX,
    spec.tailMidY + bobY,
  ).strokeTriangle(11, 16 + bobY, spec.tailTipX, spec.tailTipY + bobY, spec.tailMidX, spec.tailMidY + bobY);
  g.lineStyle(1, MANE_LIGHT, 0.85).lineBetween(
    10,
    16.5 + bobY,
    (spec.tailTipX + spec.tailMidX) * 0.5,
    (spec.tailTipY + spec.tailMidY) * 0.5 + bobY,
  );

  // Far-side legs (darker shade for depth).
  drawLeg(g, spec.farHind, bobY, COAT_DARK, 3.4);
  drawLeg(g, spec.farFore, bobY, COAT_DARK, 3.4);

  // Barrel / torso (inked capsule with cel-shaded belly shadow and sunlit croup/withers).
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.fillRoundedRect(11, 13 + bobY, 25, 13, 6).strokeRoundedRect(11, 13 + bobY, 25, 13, 6);
  // Belly & flank under-shadow.
  g.fillStyle(COAT_DARK, 0.9).fillRoundedRect(13, 21.5 + bobY, 21, 3.8, 2);
  // Sunlit highlight along croup & withers.
  g.fillStyle(COAT_LIGHT, 1).fillRoundedRect(13.5, 14.2 + bobY, 20, 4.2, 2);
  g.fillStyle(COAT_BRIGHT, 0.85).fillRoundedRect(15, 14.5 + bobY, 7, 2.2, 1);
  g.fillStyle(COAT_BRIGHT, 0.85).fillRoundedRect(27, 14.5 + bobY, 5.5, 2.2, 1);

  // Neck & shoulder (facing right).
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.beginPath();
  g.moveTo(31, 16 + bobY);
  g.lineTo(38, 6 + bobY + nd);
  g.lineTo(44, 7 + bobY + nd);
  g.lineTo(36, 23 + bobY);
  g.closePath();
  g.fillPath().strokePath();
  // Neck chest shadow + highlight.
  g.fillStyle(COAT_DARK, 0.85).fillTriangle(35, 18 + bobY, 41, 11 + bobY + nd, 36, 22.5 + bobY);
  g.fillStyle(COAT_LIGHT, 0.9).fillTriangle(33, 14 + bobY, 38.5, 7 + bobY + nd, 38, 12 + bobY + nd);

  // Mane along the neck crest.
  g.fillStyle(MANE, 1).lineStyle(1.4, INK, 1);
  g.beginPath();
  g.moveTo(31, 14 + bobY);
  g.lineTo(37, 5 + bobY + nd);
  g.lineTo(39, 7 + bobY + nd);
  g.lineTo(33, 15 + bobY);
  g.closePath();
  g.fillPath().strokePath();

  // Head / muzzle & ears + cheek highlight.
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.beginPath();
  g.moveTo(38, 5 + bobY + nd);
  g.lineTo(42, 3 + bobY + nd);
  g.lineTo(43, 6 + bobY + nd);
  g.lineTo(49, 11 + bobY + nd);
  g.lineTo(47, 15 + bobY + nd);
  g.lineTo(40, 13 + bobY + nd);
  g.closePath();
  g.fillPath().strokePath();
  g.fillStyle(COAT_LIGHT, 0.85).fillCircle(42, 10.5 + bobY + nd, 2);

  // Shaded steel chamfron (armoured forehead plate) & leather bridle.
  g.fillStyle(IRON, 1).lineStyle(1.3, INK, 1);
  g.fillTriangle(39.5, 6 + bobY + nd, 44, 7.5 + bobY + nd, 46, 11 + bobY + nd).strokeTriangle(
    39.5,
    6 + bobY + nd,
    44,
    7.5 + bobY + nd,
    46,
    11 + bobY + nd,
  );
  g.lineStyle(1, IRON_LIGHT, 0.95).lineBetween(40.5, 6.8 + bobY + nd, 44.8, 10 + bobY + nd);
  g.fillStyle(INK, 1).fillCircle(43.2, 8.6 + bobY + nd, 1.1);
  g.lineStyle(1.4, LEATHER, 1).lineBetween(46.5, 12.5 + bobY + nd, 33, 16 + bobY);

  // Faction caparison (keep FACTION_HEX.blue 0x3f8fb0 crisp so palette swap targets all 12 colors).
  g.fillStyle(flag, 1).lineStyle(1.8, INK, 1);
  g.beginPath();
  g.moveTo(12, 15 + bobY);
  g.lineTo(33, 15 + bobY);
  g.lineTo(36, 23 + bobY);
  g.lineTo(29, 25 + bobY);
  g.lineTo(24, 23 + bobY);
  g.lineTo(17, 25 + bobY);
  g.lineTo(11, 22 + bobY);
  g.closePath();
  g.fillPath().strokePath();
  // Subtle lower cloth fold shadow + gold trim & buckle.
  g.fillStyle(INK, 0.18).fillRect(13, 21 + bobY, 21, 2);
  g.lineStyle(1.5, GOLD, 0.98).lineBetween(13, 22 + bobY, 33, 22 + bobY);
  g.lineStyle(1, GOLD_DARK, 0.9).lineBetween(13.5, 23.2 + bobY, 32.5, 23.2 + bobY);

  // Leather saddle seat, cantle, and stirrup.
  g.fillStyle(LEATHER, 1).lineStyle(1.5, INK, 1);
  g.fillRoundedRect(18.5, 11.5 + bobY, 10.5, 4.8, 2).strokeRoundedRect(18.5, 11.5 + bobY, 10.5, 4.8, 2);
  g.fillStyle(LEATHER_LIGHT, 1).fillRect(20, 12.2 + bobY, 6, 1.5);
  g.lineStyle(1.2, LEATHER, 1).lineBetween(23.5, 16 + bobY, 23.5, 21 + bobY);
  g.fillStyle(IRON, 1).fillRect(22, 20.5 + bobY, 3, 2);

  // Near-side legs.
  drawLeg(g, spec.nearHind, bobY, COAT, 3.8);
  drawLeg(g, spec.nearFore, bobY, COAT, 3.8);

  if (icon) {
    // Lance & faction pennant silhouette for cards and tray icons.
    g.lineStyle(2.6, INK, 1).lineBetween(14, 24, 46, 3);
    g.lineStyle(1.4, WOOD_SHAFT, 1).lineBetween(14, 24, 46, 3);
    g.fillStyle(IRON, 1).lineStyle(1.2, INK, 1);
    g.fillTriangle(44, 4.5, 49, 1, 46, 6).strokeTriangle(44, 4.5, 49, 1, 46, 6);
    g.fillStyle(flag, 1).lineStyle(1.2, INK, 1);
    g.fillTriangle(41, 6.5, 34, 6, 38, 10.5).strokeTriangle(41, 6.5, 34, 6, 38, 10.5);
  }
}

function make(scene: Phaser.Scene, key: string, w: number, h: number, paint: (g: G) => void): void {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  paint(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** Generates all 5 gallop poses and the static card/tray icon for `faction` (idempotent). */
export function ensureCavalryArt(scene: Phaser.Scene, faction: Faction): void {
  const flag = FACTION_HEX[faction];
  for (let pose = 0; pose < CAVALRY_GALLOP_FRAMES; pose++) {
    const p = pose as CavalryPose;
    make(scene, cavalryFrameKey(faction, p), CAVALRY_W, CAVALRY_H, (g) => paintHorse(g, flag, p, false));
  }
  make(scene, cavalryIconKey(faction), CAVALRY_W, CAVALRY_H, (g) => paintHorse(g, flag, 0, true));
}
