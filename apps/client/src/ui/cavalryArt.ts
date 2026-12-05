/**
 * Heavy Cavalry warhorse art, drawn in code in the Tiny Swords look (the free pack has no mounted horse):
 * a chestnut warhorse with a dark ink outline, flat fills, faction caparison / saddle-cloth, and two gallop
 * poses (0 = gathered stride, 1 = extended leap). Paired in the arena and formation board with the pack's
 * `Lancer` sprite at `0.56×` scale as the rider. Textures are generated once per scene (idempotent).
 */
import type Phaser from 'phaser';
import { FACTION_HEX, type Faction } from './tsAssets.ts';

const INK = 0x2b2118;
const COAT = 0x8f5634;
const COAT_LIGHT = 0xb37449;
const COAT_DARK = 0x673a20;
const MANE = 0x3b2618;
const HOOF = 0x261d17;
const IRON = 0x8c96a3;
const LEATHER = 0x5c3a21;
const GOLD = 0xf2c14e;

export const CAVALRY_W = 52;
export const CAVALRY_H = 38;

export const cavalryFrameKey = (f: Faction, pose: 0 | 1 = 0): string => `mm:cav:horse:${f}:${pose}`;
export const cavalryIconKey = (f: Faction): string => `mm:cav:icon:${f}`;

type G = Phaser.GameObjects.Graphics;

function drawLeg(
  g: G,
  hipX: number,
  hipY: number,
  kneeX: number,
  kneeY: number,
  hoofX: number,
  hoofY: number,
  coat: number,
  w = 4,
): void {
  g.lineStyle(w + 2.4, INK, 1);
  g.beginPath().moveTo(hipX, hipY).lineTo(kneeX, kneeY).lineTo(hoofX, hoofY).strokePath();
  g.lineStyle(w, coat, 1);
  g.beginPath().moveTo(hipX, hipY).lineTo(kneeX, kneeY).lineTo(hoofX, hoofY).strokePath();
  g.fillStyle(HOOF, 1).lineStyle(1.4, INK, 1);
  g.fillRect(hoofX - 2.2, hoofY - 1.5, 4.4, 3).strokeRect(hoofX - 2.2, hoofY - 1.5, 4.4, 3);
}

function paintHorse(g: G, flag: number, pose: 0 | 1, icon = false): void {
  const bobY = pose === 1 ? -1.5 : 0;

  // Tail (left side, streaming on extended gallop).
  g.fillStyle(MANE, 1).lineStyle(1.8, INK, 1);
  if (pose === 1) {
    g.fillTriangle(11, 16 + bobY, 2, 13 + bobY, 4, 21 + bobY).strokeTriangle(
      11,
      16 + bobY,
      2,
      13 + bobY,
      4,
      21 + bobY,
    );
  } else {
    g.fillTriangle(11, 16 + bobY, 4, 21 + bobY, 8, 26 + bobY).strokeTriangle(
      11,
      16 + bobY,
      4,
      21 + bobY,
      8,
      26 + bobY,
    );
  }

  // Far-side legs (darker shade for depth).
  if (pose === 0) {
    drawLeg(g, 15, 22, 12, 29, 10, 35, COAT_DARK, 3.4);
    drawLeg(g, 33, 22, 36, 29, 38, 35, COAT_DARK, 3.4);
  } else {
    drawLeg(g, 15, 21, 10, 27, 6, 33, COAT_DARK, 3.4);
    drawLeg(g, 33, 21, 39, 26, 44, 31, COAT_DARK, 3.4);
  }

  // Barrel / torso (inked capsule).
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.fillRoundedRect(11, 13 + bobY, 25, 13, 6).strokeRoundedRect(11, 13 + bobY, 25, 13, 6);
  // Highlight along back & shoulder.
  g.fillStyle(COAT_LIGHT, 1).fillRoundedRect(14, 14.5 + bobY, 19, 4, 2);

  // Neck & head (facing right).
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.beginPath();
  g.moveTo(31, 16 + bobY);
  g.lineTo(38, 6 + bobY);
  g.lineTo(44, 7 + bobY);
  g.lineTo(36, 23 + bobY);
  g.closePath();
  g.fillPath().strokePath();

  // Mane along the neck.
  g.fillStyle(MANE, 1).lineStyle(1.4, INK, 1);
  g.beginPath();
  g.moveTo(31, 14 + bobY);
  g.lineTo(37, 5 + bobY);
  g.lineTo(39, 7 + bobY);
  g.lineTo(33, 15 + bobY);
  g.closePath();
  g.fillPath().strokePath();

  // Head / muzzle & ears + barding brow-plate.
  g.fillStyle(COAT, 1).lineStyle(2, INK, 1);
  g.beginPath();
  g.moveTo(38, 5 + bobY);
  g.lineTo(42, 3 + bobY);
  g.lineTo(43, 6 + bobY);
  g.lineTo(49, 11 + bobY);
  g.lineTo(47, 15 + bobY);
  g.lineTo(40, 13 + bobY);
  g.closePath();
  g.fillPath().strokePath();

  // Steel chamfron (armoured forehead plate) & bridle.
  g.fillStyle(IRON, 1).lineStyle(1.3, INK, 1);
  g.fillTriangle(39.5, 6 + bobY, 44, 7.5 + bobY, 46, 11 + bobY).strokeTriangle(
    39.5,
    6 + bobY,
    44,
    7.5 + bobY,
    46,
    11 + bobY,
  );
  g.fillStyle(INK, 1).fillCircle(43.2, 8.6 + bobY, 1.1);
  g.lineStyle(1.3, LEATHER, 1).lineBetween(46, 12.5 + bobY, 33, 16 + bobY);

  // Faction caparison (armoured cloth drape across flank and chest) + gold trim.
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
  g.lineStyle(1.4, GOLD, 0.95).lineBetween(13, 22 + bobY, 33, 22 + bobY);

  // Saddle seat.
  g.fillStyle(LEATHER, 1).lineStyle(1.5, INK, 1);
  g.fillRoundedRect(19, 12 + bobY, 10, 4.5, 2).strokeRoundedRect(19, 12 + bobY, 10, 4.5, 2);

  // Near-side legs.
  if (pose === 0) {
    drawLeg(g, 16, 23, 18, 29, 17, 35, COAT, 3.8);
    drawLeg(g, 31, 23, 29, 29, 30, 35, COAT, 3.8);
  } else {
    drawLeg(g, 16, 22, 13, 28, 9, 34, COAT, 3.8);
    drawLeg(g, 31, 22, 37, 27, 42, 33, COAT, 3.8);
  }

  if (icon) {
    // Lance & faction pennant silhouette for cards and tray icons.
    g.lineStyle(2.5, INK, 1).lineBetween(14, 24, 46, 3);
    g.lineStyle(1.4, WOOD_SHAFT, 1).lineBetween(14, 24, 46, 3);
    g.fillStyle(IRON, 1).lineStyle(1.2, INK, 1);
    g.fillTriangle(44, 4.5, 49, 1, 46, 6).strokeTriangle(44, 4.5, 49, 1, 46, 6);
    g.fillStyle(flag, 1).lineStyle(1.2, INK, 1);
    g.fillTriangle(41, 6.5, 34, 6, 38, 10.5).strokeTriangle(41, 6.5, 34, 6, 38, 10.5);
  }
}

const WOOD_SHAFT = 0xb07a4c;

function make(scene: Phaser.Scene, key: string, w: number, h: number, paint: (g: G) => void): void {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  paint(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** Generates both gallop poses and the static card/tray icon for `faction` (idempotent). */
export function ensureCavalryArt(scene: Phaser.Scene, faction: Faction): void {
  const flag = FACTION_HEX[faction];
  make(scene, cavalryFrameKey(faction, 0), CAVALRY_W, CAVALRY_H, (g) => paintHorse(g, flag, 0, false));
  make(scene, cavalryFrameKey(faction, 1), CAVALRY_W, CAVALRY_H, (g) => paintHorse(g, flag, 1, false));
  make(scene, cavalryIconKey(faction), CAVALRY_W, CAVALRY_H, (g) => paintHorse(g, flag, 0, true));
}
