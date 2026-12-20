import type Phaser from 'phaser';
import type { MapSiteKind } from '@mamalik/shared';
import palmLeft from './painted-palm1.png?url';
import palmRight from './painted-palm2.png?url';
import farmland from './painted-site-farmland.png?url';
import forest from './painted-site-forest.png?url';
import quarry from './painted-site-quarry.png?url';
import ironMine from './painted-site-iron_mine.png?url';
import goldVein from './painted-site-gold_vein.png?url';
import pasture from './painted-site-pasture.png?url';

export const ENVIRONMENT_FRAME_SIZE = 96;
export const ENVIRONMENT_FRAMES = 12;
export const ENVIRONMENT_FPS = 8;

export const PALM_SHEETS = [
  { key: 'season:date-palm-left', url: palmLeft },
  { key: 'season:date-palm-right', url: palmRight },
] as const;

const SITE_URLS: Record<MapSiteKind, string> = {
  farmland,
  forest,
  quarry,
  iron_mine: ironMine,
  gold_vein: goldVein,
  pasture,
};

export const SITE_SHEETS: ReadonlyArray<{ kind: MapSiteKind; key: string; url: string }> = (
  Object.entries(SITE_URLS) as Array<[MapSiteKind, string]>
).map(([kind, url]) => ({ kind, key: `season:site:${kind}`, url }));

const ALL_SHEETS: ReadonlyArray<{ key: string; url: string }> = [...PALM_SHEETS, ...SITE_SHEETS];

export function loadSeasonEnvironment(scene: Phaser.Scene): void {
  const path = scene.load.path;
  scene.load.setPath('');
  for (const { key, url } of ALL_SHEETS) {
    if (!scene.textures.exists(key)) {
      scene.load.spritesheet(key, url, {
        frameWidth: ENVIRONMENT_FRAME_SIZE,
        frameHeight: ENVIRONMENT_FRAME_SIZE,
      });
    }
  }
  scene.load.setPath(path);
}

export function createSeasonEnvironmentAnims(scene: Phaser.Scene): void {
  for (const { key } of ALL_SHEETS) {
    if (scene.textures.exists(key) && !scene.anims.exists(key)) {
      scene.anims.create({
        key,
        frames: scene.anims.generateFrameNumbers(key, { start: 0, end: ENVIRONMENT_FRAMES - 1 }),
        frameRate: ENVIRONMENT_FPS,
        repeat: -1,
      });
    }
  }
}

export function siteSheetKey(scene: Phaser.Scene, kind: MapSiteKind): string | null {
  const key = `season:site:${kind}`;
  return scene.textures.exists(key) ? key : null;
}
