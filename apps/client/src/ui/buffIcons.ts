/** Painted icons of army buffs and traps (made with GPT image generation through Codex). */
import type Phaser from 'phaser';

export const BUFF_ICONS = [
  'horn',
  'mirror',
  'storm',
  'chain',
  'fire',
  'pit',
  'stakes',
  'drum',
  'guard',
  'banner',
  'ambush',
] as const;
export type BuffIcon = (typeof BUFF_ICONS)[number];

export const buffIconKey = (icon: BuffIcon) => `buff:${icon}`;

export function loadBuffIcons(scene: Phaser.Scene): void {
  // A full address: the shared pack loader leaves its own folder set on the scene.
  const root = `${location.origin}/assets/ui/painted/buffs`;
  for (const icon of BUFF_ICONS) {
    const key = buffIconKey(icon);
    if (!scene.textures.exists(key)) scene.load.image(key, `${root}/${icon}.png`);
  }
}
