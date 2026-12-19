/**
 * Combat V6 fighter token (placeholder art, shared by the formation editor, the training tab and the upgrade sheet):
 * a disc in the type's colour, a drawn weapon glyph and the kingdom-level badge. Kept apart from the scene so the
 * region sheet can draw it without loading the editor scene.
 */
import type Phaser from 'phaser';
import type { V6Unit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { kitText, WORLD } from '../ui/kit/index.ts';
import { addFigure, hasCharacterArt, wantCharacterArt, type Team, type View } from './characterArt.ts';

const GOLD = 0xf2c14e;
const TOKEN_R = 15;

export const UNIT_FILL: Record<V6Unit, number> = {
  shieldbearer: 0x5b7fa6,
  swordsman: 0xb5523f,
  halberdier: 0x6f8f4a,
  cavalry: 0x8a5a9c,
  archer: 0x3f8f8a,
  sapper: 0xd08a2e,
  hakim: 0xe8e0c8,
};

/**
 * Draws one fighter: the character art standing on a ground ring when the scene loaded it (`loadCharacterArt`),
 * else the placeholder disc in the type's colour with a weapon glyph. Then the level badge.
 */
export function drawFighterToken(
  scene: Phaser.Scene,
  unit: V6Unit,
  level: number,
  o: { r?: number; dim?: boolean; ring?: number | null; badge?: boolean; team?: Team; view?: View } = {},
): Phaser.GameObjects.Container {
  const r = o.r ?? TOKEN_R;
  if (hasCharacterArt(scene, unit)) return artToken(scene, unit, level, r, o);
  wantCharacterArt(scene);
  const g = scene.add.graphics();
  g.fillStyle(0x1b1410, 0.28).fillEllipse(0, r * 0.75, r * 2, r * 0.8);
  g.fillStyle(UNIT_FILL[unit], 1).lineStyle(2, WORLD.ink, 1);
  g.fillCircle(0, 0, r).strokeCircle(0, 0, r);
  if (o.ring != null) g.lineStyle(3, o.ring, 1).strokeCircle(0, 0, r + 3);
  const ink = unit === 'hakim' ? 0x3f8f5a : 0xfff3d6;
  g.lineStyle(2.2, ink, 1).fillStyle(ink, 1);
  const k = r / 15;
  switch (unit) {
    case 'shieldbearer':
      g.fillRoundedRect(-5 * k, -6 * k, 10 * k, 12 * k, 3 * k);
      break;
    case 'swordsman':
      g.lineBetween(-5 * k, 6 * k, 3 * k, -6 * k);
      g.fillTriangle(0, -7 * k, 7 * k, -4 * k, 2 * k, 1 * k);
      break;
    case 'halberdier':
      g.lineBetween(0, 7 * k, 0, -6 * k);
      g.fillTriangle(-3 * k, -3 * k, 3 * k, -3 * k, 0, -9 * k);
      break;
    case 'cavalry':
      g.fillTriangle(-6 * k, 5 * k, 7 * k, 5 * k, 5 * k, -6 * k);
      break;
    case 'archer':
      g.beginPath();
      g.arc(2 * k, 0, 7 * k, -1.2, 1.2, false);
      g.strokePath();
      g.lineBetween(-5 * k, 0, 8 * k, 0);
      break;
    case 'sapper':
      g.fillTriangle(0, -8 * k, -5 * k, 3 * k, 5 * k, 3 * k);
      g.fillCircle(0, 3 * k, 5 * k);
      break;
    case 'hakim':
      g.fillRect(-2 * k, -7 * k, 4 * k, 14 * k);
      g.fillRect(-7 * k, -2 * k, 14 * k, 4 * k);
      break;
  }
  if (o.badge === false) return scene.add.container(0, 0, [g]);
  const c = scene.add.container(0, 0, [g, ...levelBadge(scene, r, level)]);
  if (o.dim) c.setAlpha(0.62);
  return c;
}

/** Figure size for a token of radius `r`: the body fills about the disc's height and a bit more. */
export const figureSize = (r: number): number => r * 3.6;

function artToken(
  scene: Phaser.Scene,
  unit: V6Unit,
  level: number,
  r: number,
  o: { dim?: boolean; ring?: number | null; badge?: boolean; team?: Team; view?: View },
): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  const foot = r * 0.85;
  g.fillStyle(0x1b1410, 0.3).fillEllipse(0, foot, r * 2, r * 0.7);
  if (o.ring != null) g.lineStyle(2.5, o.ring, 1).strokeEllipse(0, foot, r * 2.1, r * 0.8);
  const fig = addFigure(scene, unit, { size: figureSize(r), team: o.team, view: o.view }).setPosition(
    0,
    foot,
  );
  const parts: Phaser.GameObjects.GameObject[] = [g, fig];
  if (o.badge !== false) parts.push(...levelBadge(scene, r, level));
  const c = scene.add.container(0, 0, parts);
  if (o.dim) c.setAlpha(0.62);
  return c;
}

function levelBadge(scene: Phaser.Scene, r: number, level: number): Phaser.GameObjects.GameObject[] {
  const badge = scene.add.graphics();
  badge.fillStyle(GOLD, 1).lineStyle(1.5, WORLD.ink, 1);
  badge.fillCircle(r * 0.8, r * 0.8, r * 0.46).strokeCircle(r * 0.8, r * 0.8, r * 0.46);
  const lv = kitText(scene, r * 0.8, r * 0.8, arDigits(level), {
    size: Math.round(r * 0.7),
    bold: true,
    align: 'center',
  });
  return [badge, lv];
}
