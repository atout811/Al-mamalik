/**
 * The guide's spotlight (owner decision, 2026-12-21): everything around the wanted control is dimmed, a gold ring
 * marks it and a drawn hand points at it. Purely visual: it never takes a touch, so nothing is ever blocked.
 */
import type Phaser from 'phaser';
import { WORLD } from './theme.ts';

export type SpotRect = { x: number; y: number; w: number; h: number };

const DIM = 0.5;
const PAD = 4;
/** Taps before the hand rests, so an open sheet settles and stops drawing. */
const TAPS = 8;

/** A pointing hand; its fingertip is at (0, 0). */
export function guideHand(scene: Phaser.Scene, size = 1): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  const part = (grow: number, color: number) => {
    g.fillStyle(color, 1);
    g.fillRoundedRect(-5 - grow, -grow, 10 + grow * 2, 28 + grow * 2, 5 + grow);
    g.fillRoundedRect(4 - grow, 15 - grow, 9 + grow * 2, 18 + grow * 2, 4.5 + grow);
    g.fillRoundedRect(11 - grow, 18 - grow, 8 + grow * 2, 15 + grow * 2, 4 + grow);
    g.fillRoundedRect(-13 - grow, 20 - grow, 12 + grow * 2, 9 + grow * 2, 4.5 + grow);
    g.fillRoundedRect(-7 - grow, 22 - grow, 26 + grow * 2, 20 + grow * 2, 7 + grow);
  };
  part(2.5, WORLD.ink);
  part(0, 0xfff3d6);
  g.fillStyle(0x0f6a64, 1).fillRoundedRect(-6, 38, 24, 9, 3);
  g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(-6, 38, 24, 9, 3);
  g.lineStyle(1.5, 0xb98b5a, 0.9).lineBetween(4.5, 22, 4.5, 29).lineBetween(12, 23, 12, 29);
  const hand = scene.add.container(0, 0, [g]);
  hand.setScale(size).setAngle(-18);
  return hand;
}

/** Bob the hand at its spot. */
export function tapHand(scene: Phaser.Scene, hand: Phaser.GameObjects.Container, repeat = TAPS): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  scene.tweens.add({
    targets: hand,
    x: hand.x + 4,
    y: hand.y + 9,
    duration: 420,
    ease: 'Sine.easeInOut',
    yoyo: true,
    repeat,
  });
}

/**
 * Dim `area`, leave `hole` clear and point at it. Without a hole the whole area is dimmed (the control is in
 * another part of the screen).
 */
export function drawSpot(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  area: SpotRect,
  hole: SpotRect | null,
): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  g.fillStyle(WORLD.ink, DIM);
  const c = scene.add.container(0, 0, [g]);
  parent.add(c);
  if (!hole) {
    g.fillRect(area.x, area.y, area.w, area.h);
    return c;
  }
  const x = hole.x - PAD;
  const y = hole.y - PAD;
  const w = hole.w + PAD * 2;
  const h = hole.h + PAD * 2;
  const right = area.x + area.w;
  const bottom = area.y + area.h;
  if (y > area.y) g.fillRect(area.x, area.y, area.w, y - area.y);
  if (bottom > y + h) g.fillRect(area.x, y + h, area.w, bottom - y - h);
  if (x > area.x) g.fillRect(area.x, y, x - area.x, h);
  if (right > x + w) g.fillRect(x + w, y, right - x - w, h);
  g.lineStyle(5, WORLD.ink, 0.7).strokeRoundedRect(x, y, w, h, 10);
  g.lineStyle(3, 0xffd54a, 1).strokeRoundedRect(x, y, w, h, 10);
  // A control at the very bottom is pointed at from above, or the hand would be cut off.
  const low = hole.y + hole.h + 34 > bottom;
  const hand = guideHand(scene).setPosition(hole.x + hole.w * 0.16, low ? hole.y + 8 : hole.y + hole.h - 12);
  if (low) hand.setAngle(162);
  c.add(hand);
  tapHand(scene, hand);
  return c;
}
