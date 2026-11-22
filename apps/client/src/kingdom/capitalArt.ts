import type Phaser from 'phaser';

export const CAPITAL_BUILDINGS = 'capital:buildings';
export const CAPITAL_PROPS = 'capital:props';

export function loadCapitalArt(scene: Phaser.Scene) {
  for (const [key, name] of [
    [CAPITAL_BUILDINGS, 'buildings'],
    [CAPITAL_PROPS, 'props'],
  ] as const) {
    scene.load.atlas(key, `/assets/capital/${name}.webp`, `/assets/capital/${name}.json`);
  }
}
