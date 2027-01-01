/** The scenes of every corridor that can be walked: `<power>-stage` leads to `<power>-beast` and back. */
import type Phaser from 'phaser';
import type { PowerId } from '@mamalik/shared';
import { NetBeast } from '../net/NetBeast.ts';
import { NetStage } from '../net/NetStage.ts';
import { StormBeast } from '../storm/StormBeast.ts';
import { StormStage } from '../storm/StormStage.ts';

interface Scenes {
  readonly stage: new () => Phaser.Scene;
  readonly beast: new () => Phaser.Scene;
}
export const SCENES: Partial<Record<PowerId, Scenes>> = {
  storm: { stage: StormStage, beast: StormBeast },
  net: { stage: NetStage, beast: NetBeast },
};
export function addCorridors(g: Phaser.Game): void {
  for (const [power, { stage, beast }] of Object.entries(SCENES)) {
    g.scene.add(`${power}-stage`, stage, false);
    g.scene.add(`${power}-beast`, beast, false);
  }
}
