import type { ZoomTier } from './mapTheme.ts';
import type Phaser from 'phaser';

export type SiteHit = { regionId: string; key: string };
export type ArmyHit = { regionId: string } | { marching: true };

/** Test the artwork within a padded sprite frame, including the current animation frame. */
export function hitsSprite(sprite: Phaser.GameObjects.Sprite, x: number, y: number): boolean {
  if (!sprite.visible) return false;
  const px = Math.floor((x - sprite.x) / sprite.scaleX + sprite.displayOriginX);
  const py = Math.floor((y - sprite.y) / sprite.scaleY + sprite.displayOriginY);
  if (px < 0 || py < 0 || px >= sprite.width || py >= sprite.height) return false;
  const frameX = sprite.flipX ? sprite.width - 1 - px : px;
  return !!sprite.scene.textures.getPixelAlpha(frameX, py, sprite.texture.key, sprite.frame.name);
}

/** Land owns the tap unless a player's soldier or a detail-tier icon is directly under it. */
export function mapTap(
  tier: ZoomTier,
  army: ArmyHit | null,
  regionId: string | null,
  hitSite: () => SiteHit | null,
) {
  if (army) return { kind: 'army', army } as const;
  if (tier === 'detail') {
    const site = hitSite();
    // A sprite can overhang its cell. It must not steal a neighbouring region's tap.
    if (site && (regionId === null || site.regionId === regionId)) return { kind: 'site', site } as const;
  }
  return { kind: 'region', regionId } as const;
}
