/** Combat V6 terrain names, ground colours and chip arrows (docs/characters/terrain.md). Pure data, no Phaser. */
import type { V6Unit } from '@mamalik/shared';

export type TerrainV6 = 'plain' | 'forest' | 'mountain' | 'river';
export const TERRAIN_NAME: Record<TerrainV6, string> = {
  plain: 'سهل',
  forest: 'غابة',
  mountain: 'جبل',
  river: 'نهر',
};
export const TERRAIN_GROUND: Record<TerrainV6, number> = {
  plain: 0x8fb54a,
  forest: 0x4f8a3e,
  mountain: 0x9a9384,
  river: 0xc9bd8c,
};
/** The terrain chip's two arrows (docs/characters/terrain.md): who gets stronger (up) and weaker (down). */
export const TERRAIN_ARROWS: Record<TerrainV6, readonly { unit: V6Unit; up: boolean }[]> = {
  plain: [
    { unit: 'cavalry', up: true },
    { unit: 'hakim', up: true },
  ],
  forest: [
    { unit: 'swordsman', up: true },
    { unit: 'archer', up: false },
  ],
  mountain: [
    { unit: 'archer', up: true },
    { unit: 'swordsman', up: false },
  ],
  river: [
    { unit: 'halberdier', up: true },
    { unit: 'cavalry', up: false },
  ],
};

