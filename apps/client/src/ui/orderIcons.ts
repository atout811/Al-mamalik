/** Painted icons of the orders and ready plans on the trial board (GPT image generation through Codex). */
import type Phaser from 'phaser';

export const ORDER_ICONS = [
  'start',
  'contact',
  'late',
  'near',
  'shaken',
  'broken',
  'horse',
  'auto',
  'hold',
  'attack',
  'left',
  'right',
  'pincer',
  'protect',
  'back',
  'front',
  'anvil',
  'waves',
  'lure',
] as const;
export type OrderIcon = (typeof ORDER_ICONS)[number];

export const orderIconKey = (icon: OrderIcon) => `order:${icon}`;

export function loadOrderIcons(scene: Phaser.Scene): void {
  const root = `${location.origin}/assets/ui/painted/orders`;
  for (const icon of ORDER_ICONS) {
    const key = orderIconKey(icon);
    if (!scene.textures.exists(key)) scene.load.image(key, `${root}/${icon}.png`);
  }
}
