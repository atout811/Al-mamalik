import type Phaser from 'phaser';
import { isSlotProducer, type SlotBuilding, type SlotProducer } from '@mamalik/shared';
import { buildingTexture, type Faction, type TsBuilding } from '../ui/tsAssets.ts';
import capital from './capital-b.png?url';
import { CAPITAL_KEY, buildingVariant } from './capitalArt.ts';
import { colorTexture } from './factionArt.ts';
import { siteSheetKey } from './seasonEnvironment.ts';
import { SITE_ICON } from './siteIcons.ts';
import house from './house.png?url';
import barracks from './barracks.png?url';
import fort from './fort.png?url';
import watchtower from './watchtower.png?url';
import storehouse from './storehouse.png?url';

export const HOUSE_KEY = 'season:house';
const slots = { barracks, fort, watchtower, storehouse } satisfies Record<
  Exclude<SlotBuilding, SlotProducer>,
  string
>;
const fallback: Record<Exclude<SlotBuilding, SlotProducer>, TsBuilding> = {
  barracks: 'barracks',
  fort: 'castle',
  watchtower: 'tower',
  storehouse: 'house1',
};

export function loadSeasonBuildings(scene: Phaser.Scene, includeLandmarks = false): void {
  // A pooled panel may still have the pack loader's directory set.
  const path = scene.load.path;
  scene.load.setPath('');
  if (includeLandmarks && !scene.textures.exists(CAPITAL_KEY)) scene.load.image(CAPITAL_KEY, capital);
  if (includeLandmarks && !scene.textures.exists(HOUSE_KEY)) scene.load.image(HOUSE_KEY, house);
  for (const [kind, url] of Object.entries(slots)) {
    const key = 'season:' + kind;
    if (!scene.textures.exists(key)) scene.load.image(key, url);
  }
  scene.load.setPath(path);
}

export function slotBuildingKey(
  scene: Phaser.Scene,
  kind: SlotBuilding,
  color?: number,
  faction?: Faction,
): string {
  // A resource building looks the same in a slot as on its site.
  if (isSlotProducer(kind)) return siteSheetKey(scene, kind) ?? SITE_ICON[kind].key;
  const key = 'season:' + kind;
  if (!scene.textures.exists(key)) {
    if (faction) return buildingTexture(faction, fallback[kind]);
    return colorTexture(scene, color, (f) => buildingTexture(f, fallback[kind]));
  }
  return buildingVariant(
    scene,
    color ?? Math.max(0, ['blue', 'red', 'yellow', 'purple'].indexOf(faction ?? 'blue')),
    key,
  );
}
