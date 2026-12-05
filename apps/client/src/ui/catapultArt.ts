/**
 * The Combat V2 catapult, drawn in code in the Tiny Swords look (the free pack has no siege engine): a wooden
 * frame with two wheels and a faction pennant, and a separate throwing arm so the arena can swing it. Dark ink
 * outline, flat fills, one machine per cell, readable at 360 px. Textures are made once per scene (idempotent).
 */
import type Phaser from 'phaser';
import { FACTION_HEX, type Faction } from './tsAssets.ts';

const INK = 0x2b2118;
const WOOD = 0x8a5a3a;
const WOOD_LIGHT = 0xb07a4c;
const IRON = 0x6b6f78;

export const CATAPULT_W = 56;
export const CATAPULT_H = 44;
/** Where the arm turns, inside the frame texture. */
export const CATAPULT_PIVOT = { x: 24, y: 14 } as const;
export const CATAPULT_ARM_LEN = 28;
/** Arm angle in degrees from straight up (negative = leaned back): cocked, released, settling back. */
export const CATAPULT_ARM = { cocked: -42, release: 38, settle: -8 } as const;

export const catapultFrameKey = (f: Faction): string => `mm:cat:frame:${f}`;
export const catapultArmKey = 'mm:cat:arm';
export const catapultIconKey = (f: Faction): string => `mm:cat:icon:${f}`;

type G = Phaser.GameObjects.Graphics;

const armTip = (px: number, py: number, deg: number, len: number) => {
  const r = (deg * Math.PI) / 180;
  return { x: px + Math.sin(r) * len, y: py - Math.cos(r) * len };
};

/** The throwing arm from its pivot at `deg`, with a bucket at the tip. */
function paintArm(g: G, px: number, py: number, deg: number, len: number): void {
  const tip = armTip(px, py, deg, len);
  const tail = armTip(px, py, deg + 180, 5);
  g.lineStyle(6, INK, 1).lineBetween(tail.x, tail.y, tip.x, tip.y);
  g.lineStyle(3, WOOD_LIGHT, 1).lineBetween(tail.x, tail.y, tip.x, tip.y);
  g.fillStyle(WOOD, 1).lineStyle(2, INK, 1).fillCircle(tip.x, tip.y, 4.5).strokeCircle(tip.x, tip.y, 4.5);
}

function paintFrame(g: G, flag: number): void {
  const wheels = [
    { x: 11, y: 38 },
    { x: 41, y: 38 },
  ];
  // Base beam and the two uprights the arm turns between.
  g.fillStyle(WOOD, 1).lineStyle(2, INK, 1);
  g.fillRect(3, 27, 42, 7).strokeRect(3, 27, 42, 7);
  g.fillRect(14, 12, 5, 16).strokeRect(14, 12, 5, 16);
  g.fillRect(29, 12, 5, 16).strokeRect(29, 12, 5, 16);
  g.fillStyle(WOOD_LIGHT, 1).fillRect(5, 28, 38, 2);
  // Wheels.
  for (const w of wheels) {
    g.fillStyle(INK, 1).fillCircle(w.x, w.y, 6);
    g.fillStyle(WOOD, 1).fillCircle(w.x, w.y, 4);
    g.fillStyle(IRON, 1).fillCircle(w.x, w.y, 1.6);
  }
  // Axle pin and the faction pennant on the front upright.
  g.fillStyle(IRON, 1).lineStyle(1.5, INK, 1).fillCircle(CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, 2.4);
  g.strokeCircle(CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, 2.4);
  g.lineStyle(2, INK, 1).lineBetween(32, 12, 32, 2);
  g.fillStyle(flag, 1).lineStyle(1.5, INK, 1);
  g.fillTriangle(32, 2, 32, 9, 42, 5.5).strokeTriangle(32, 2, 32, 9, 42, 5.5);
}

function make(scene: Phaser.Scene, key: string, w: number, h: number, paint: (g: G) => void): void {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  paint(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** Makes the catapult textures for `faction` (frame with pennant, static icon) and the shared arm. */
export function ensureCatapultArt(scene: Phaser.Scene, faction: Faction): void {
  make(scene, catapultFrameKey(faction), CATAPULT_W, CATAPULT_H, (g) => paintFrame(g, FACTION_HEX[faction]));
  make(scene, catapultArmKey, 20, CATAPULT_ARM_LEN * 2 + 14, (g) => {
    // Pivot at (10, ARM_LEN + 7): drawn straight up so a rotation is the only animation it needs.
    paintArm(g, 10, CATAPULT_ARM_LEN + 7, 0, CATAPULT_ARM_LEN);
  });
  make(scene, catapultIconKey(faction), CATAPULT_W, CATAPULT_H, (g) => {
    paintFrame(g, FACTION_HEX[faction]);
    paintArm(g, CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, CATAPULT_ARM.cocked, 22);
  });
}

/** Origin of the arm texture so its pivot sits at the image position. */
export const CATAPULT_ARM_ORIGIN = {
  x: 0.5,
  y: (CATAPULT_ARM_LEN + 7) / (CATAPULT_ARM_LEN * 2 + 14),
} as const;
