/** Everything the assault's two screens draw with, loaded by whichever opens first. */
import type Phaser from 'phaser';
import type { V6xTerrain } from '@mamalik/shared';
import { loadArenaArt } from '../replayV6/arenaArt.ts';
import { RANKS_ATLAS_NAME } from '../replayV6/ranksCanvas.ts';
import { preloadReplaySoldiers } from '../replayV6/soldierArt.ts';
import { prepareKit } from '../ui/kit/index.ts';
import { HAND } from './engine.ts';
import { FX_KEY, makeTextures } from './fx.ts';
import { loadLand } from './land.ts';
import { loadPowers } from '../powers/words.ts';
import { loadSkills } from '../skills/words.ts';

export function loadAssault(scene: Phaser.Scene, terrain: V6xTerrain): void {
  loadArenaArt(scene, terrain);
  if (scene.textures.exists(FX_KEY)) return;
  scene.load.image(FX_KEY, '/assets/v6/battle-fx.webp');
  loadLand(scene);
  loadPowers(scene);
  loadSkills(scene);
  preloadReplaySoldiers(
    scene,
    HAND.flatMap((k) => [true, false].map((mine) => ({ name: RANKS_ATLAS_NAME[k], mine }))),
  );
  scene.load.image('ts:ui:paper', '/assets/ui/painted/RegularPaper.png');
  const words = scene.add
    .text(scene.scale.width / 2, scene.scale.height / 2, 'الجيش بيتجمّع…', {
      fontFamily: 'Cairo',
      fontSize: `${Math.round(scene.scale.width / 18)}px`,
      color: '#f4ead2',
      padding: { top: 12, bottom: 12 },
    })
    .setOrigin(0.5);
  scene.load.once('complete', () => words.destroy());
}

export function readyAssault(scene: Phaser.Scene): void {
  prepareKit(scene);
  makeTextures(scene);
}
