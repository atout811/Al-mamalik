/**
 * The Combat V2 catapult, drawn in code in the Tiny Swords look (the free pack has no siege engine):
 * layered timber beams with iron brackets & rivets, twisted torsion rope skein, spoked wooden wheels,
 * Mamluk-inspired notched swallow-tail faction pennant, and a separate reinforced throwing arm so the arena
 * can swing it. Dark ink outline, cel-shaded flat fills, one machine per cell, readable at 360 px.
 * Textures are made once per scene (idempotent).
 */
import type Phaser from 'phaser';
import { FACTION_HEX, type Faction } from './tsAssets.ts';

const INK = 0x2b2118;
const WOOD = 0x8a5a3a;
const WOOD_DARK = 0x633d24;
const WOOD_LIGHT = 0xb07a4c;
const IRON = 0x6b6f78;
const IRON_LIGHT = 0x9aa3b0;
const ROPE = 0xc9b082;
const ROPE_DARK = 0x9a7f52;
const STONE = 0x9a978c;
const STONE_LIGHT = 0xc6c3b6;
const GOLD = 0xf2c14e;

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

/** The throwing arm from its pivot at `deg`, with reinforced timber grain, iron collar, and deep sling-cup. */
function paintArm(g: G, px: number, py: number, deg: number, len: number, withStone = false): void {
  const tip = armTip(px, py, deg, len);
  const collar = armTip(px, py, deg, len - 6);
  const mid = armTip(px, py, deg, len * 0.52);
  const tail = armTip(px, py, deg + 180, 5.5);

  // Heavy inked shaft + sunlit timber grain.
  g.lineStyle(6.5, INK, 1).lineBetween(tail.x, tail.y, tip.x, tip.y);
  g.lineStyle(3.4, WOOD, 1).lineBetween(tail.x, tail.y, tip.x, tip.y);
  g.lineStyle(1.4, WOOD_LIGHT, 0.95).lineBetween(mid.x, mid.y, tip.x, tip.y);

  // Iron reinforcing collar near the cup.
  g.fillStyle(IRON, 1).lineStyle(1.3, INK, 1);
  g.fillCircle(collar.x, collar.y, 2.2).strokeCircle(collar.x, collar.y, 2.2);

  // Deeper wooden sling-cup cradling an optional shaded boulder.
  g.fillStyle(WOOD_DARK, 1)
    .lineStyle(2, INK, 1)
    .fillCircle(tip.x, tip.y, 5.2)
    .strokeCircle(tip.x, tip.y, 5.2);
  g.fillStyle(WOOD, 1).fillCircle(tip.x, tip.y - 0.5, 3.6);
  if (withStone) {
    g.fillStyle(STONE, 1)
      .lineStyle(1.5, INK, 1)
      .fillCircle(tip.x, tip.y - 0.6, 3.4)
      .strokeCircle(tip.x, tip.y - 0.6, 3.4);
    g.fillStyle(STONE_LIGHT, 0.9).fillCircle(tip.x - 1, tip.y - 1.4, 1.3);
  }
}

function paintFrame(g: G, flag: number): void {
  const wheels = [
    { x: 11, y: 37 },
    { x: 41, y: 37 },
  ];

  // Rear iron ratchet gear + cross-brace behind base beam.
  g.fillStyle(IRON, 1).lineStyle(1.6, INK, 1);
  g.fillCircle(9, 25, 4.2).strokeCircle(9, 25, 4.2);
  g.fillStyle(IRON_LIGHT, 1).fillCircle(8.5, 24.5, 1.5);

  // Angled timber strut bracing the front upright.
  g.lineStyle(4.5, INK, 1).lineBetween(18, 16, 39, 28);
  g.lineStyle(2.2, WOOD_DARK, 1).lineBetween(18, 16, 39, 28);

  // Base timber beam (shaded underside + sunlit top bevel).
  g.fillStyle(WOOD, 1).lineStyle(2, INK, 1);
  g.fillRect(3, 27, 43, 7).strokeRect(3, 27, 43, 7);
  g.fillStyle(WOOD_LIGHT, 1).fillRect(5, 27.8, 39, 2);
  g.fillStyle(WOOD_DARK, 0.95).fillRect(4.5, 31.5, 40, 1.8);

  // Twin uprights supporting the torsion axle.
  for (const ux of [14, 29]) {
    g.fillStyle(WOOD, 1).lineStyle(2, INK, 1);
    g.fillRect(ux, 11.5, 5.5, 16.5).strokeRect(ux, 11.5, 5.5, 16.5);
    g.fillStyle(WOOD_LIGHT, 0.9).fillRect(ux + 1, 12.5, 1.6, 13.5);
    g.fillStyle(WOOD_DARK, 0.8).fillRect(ux + 3.4, 12.5, 1.2, 13.5);
  }

  // Iron corner brackets + rivets on the chassis.
  g.fillStyle(IRON, 1).lineStyle(1.3, INK, 1);
  g.fillRect(13.5, 25.5, 6.5, 5).strokeRect(13.5, 25.5, 6.5, 5);
  g.fillRect(28.5, 25.5, 6.5, 5).strokeRect(28.5, 25.5, 6.5, 5);
  g.fillStyle(IRON_LIGHT, 1).fillCircle(16.7, 28, 1).fillCircle(31.7, 28, 1);

  // Twisted torsion rope skein stretched between uprights.
  g.fillStyle(ROPE, 1).lineStyle(1.5, INK, 1);
  g.fillRoundedRect(18, 13.5, 12, 4.5, 2).strokeRoundedRect(18, 13.5, 12, 4.5, 2);
  g.lineStyle(1.2, ROPE_DARK, 0.95);
  for (let rx = 20; rx <= 28; rx += 2.5) g.lineBetween(rx, 14, rx + 1.4, 17.5);

  // Spoked wooden wheels with iron tire rim & protruding iron hub.
  for (const w of wheels) {
    // Iron tire rim.
    g.fillStyle(IRON, 1).lineStyle(1.8, INK, 1).fillCircle(w.x, w.y, 6.4).strokeCircle(w.x, w.y, 6.4);
    // Wooden felloe ring.
    g.fillStyle(WOOD_DARK, 1).fillCircle(w.x, w.y, 4.7);
    g.fillStyle(WOOD, 1).fillCircle(w.x, w.y, 4.2);
    // 4 cross-spokes.
    g.lineStyle(1.5, WOOD_LIGHT, 0.95)
      .lineBetween(w.x - 3.6, w.y, w.x + 3.6, w.y)
      .lineBetween(w.x, w.y - 3.6, w.x, w.y + 3.6);
    g.lineStyle(1.2, INK, 0.65)
      .lineBetween(w.x - 2.6, w.y - 2.6, w.x + 2.6, w.y + 2.6)
      .lineBetween(w.x - 2.6, w.y + 2.6, w.x + 2.6, w.y - 2.6);
    // Protruding iron axle hub.
    g.fillStyle(IRON_LIGHT, 1).lineStyle(1.2, INK, 1).fillCircle(w.x, w.y, 2).strokeCircle(w.x, w.y, 2);
  }

  // Axle pin at pivot.
  g.fillStyle(IRON, 1).lineStyle(1.5, INK, 1).fillCircle(CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, 2.5);
  g.strokeCircle(CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, 2.5);
  g.fillStyle(IRON_LIGHT, 1).fillCircle(CATAPULT_PIVOT.x - 0.5, CATAPULT_PIVOT.y - 0.5, 0.9);

  // Mamluk-inspired notched swallow-tail pennant (preserves FACTION_HEX.blue 0x3f8fb0 for palette swap).
  g.lineStyle(2, INK, 1).lineBetween(32, 12, 32, 2);
  g.fillStyle(GOLD, 1).fillCircle(32, 1.5, 1.3);
  g.fillStyle(flag, 1).lineStyle(1.4, INK, 1);
  g.beginPath();
  g.moveTo(32, 2.5);
  g.lineTo(44, 3.8);
  g.lineTo(40.2, 6);
  g.lineTo(44, 8.2);
  g.lineTo(32, 9.5);
  g.closePath();
  g.fillPath().strokePath();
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
    paintArm(g, 10, CATAPULT_ARM_LEN + 7, 0, CATAPULT_ARM_LEN, false);
  });
  make(scene, catapultIconKey(faction), CATAPULT_W, CATAPULT_H, (g) => {
    paintFrame(g, FACTION_HEX[faction]);
    paintArm(g, CATAPULT_PIVOT.x, CATAPULT_PIVOT.y, CATAPULT_ARM.cocked, 22, true);
  });
}

/** Origin of the arm texture so its pivot sits at the image position. */
export const CATAPULT_ARM_ORIGIN = {
  x: 0.5,
  y: (CATAPULT_ARM_LEN + 7) / (CATAPULT_ARM_LEN * 2 + 14),
} as const;
