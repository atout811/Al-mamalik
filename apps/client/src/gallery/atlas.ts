import { drawGuard } from './guard.ts';
import type Phaser from 'phaser';
import { drawSoldier, stride } from './soldiers.ts';
import { drawCart } from './cart.ts';

const WALK_POSES = 12;
const pose = (t: number, count: number) => ((Math.floor(t * count) % count) + count) % count;

export const roles = ['swordsman', 'cavalry', 'levy', 'spearman', 'archer', 'healer', 'catapult'] as const;
export type Role = (typeof roles)[number];
export const frames = WALK_POSES * 3;
export const baseline = 58 / 64;
export function travel(role: Role) {
  return role === 'catapult' ? 44 : stride(role === 'cavalry');
}
export function gait(distance: number, role: Role) {
  return pose(distance / travel(role) + 1e-9, frames);
}
// All three stride lengths and the 240px road wrap together.
// Include the enlarged 1.35× comparison stage so single-frame reverse steps also wrap cleanly.
export const loopDistance = 18480 * 20;
export function stepDistance(distance: number, role: Role, direction: 1 | -1) {
  const delta = travel(role) / frames;
  const next = (Math.floor(distance / delta + 1e-7) + direction) * delta;
  return (next + loopDistance) % loopDistance;
}
export function drawUnit(
  ctx: CanvasRenderingContext2D,
  role: Role,
  color: string,
  phase: number,
  first = false,
) {
  if (role === 'swordsman' && !first) drawGuard(ctx, color, phase);
  else if (role === 'catapult') drawCart(ctx, color, phase);
  else if (role === 'cavalry') drawSoldier(ctx, true, color, phase, 'swordsman', first);
  else drawSoldier(ctx, false, color, phase, role);
}

// Only bake the full animation when the sprite is actually on stage.
export function soldierAtlas(
  scene: Phaser.Scene,
  role: Role,
  color: string,
  portrait = false,
  first = false,
) {
  const key = 'mamluk:' + (first ? 'first:' : '') + role + color + (portrait ? ':icon' : '');
  if (scene.textures.exists(key)) return key;
  const side = portrait ? 1 : Math.ceil(Math.sqrt(frames));
  const sheet = scene.textures.createCanvas(key, 64 * side, 64 * side);
  if (!sheet) throw new Error(key);
  for (let i = 0; i < (portrait ? 1 : frames); i++) {
    const x = (i % side) * 64,
      y = Math.floor(i / side) * 64;
    const c = sheet.context;
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, 64, 64);
    c.clip();
    drawUnit(c, role, color, i / frames, first);
    c.restore();
    sheet.add(i, 0, x, y, 64, 64);
  }
  sheet.refresh();
  return key;
}
