/**
 * World resource sites on the map (M5 step 5): a small Tiny Swords icon per site, dimmed while nobody works
 * it, with pawns at work at close zoom, a soft "+N" pulse for the sites you run, and smoke after a raid.
 * One layer, redrawn from the map data; the scene owns the camera and only forwards zoom, time and taps.
 */
import type Phaser from 'phaser';
import { SITE_DEFS, type SiteKind } from '@mamalik/shared';
import type { MapSite } from '../api.ts';
import { pigment as p } from '../ui/sceneArt.ts';
import { mapLabel, labelScale, labelRect } from './mapLabel.ts';
import { rectsTouch, type PinRect } from './regionStatus.ts';
import { T_SHADOW, fxKey, unitAnim, unitTexture, type Faction } from '../ui/tsAssets.ts';
import type { ZoomTier } from './mapTheme.ts';
import { hitsSprite, type SiteHit } from './mapTap.ts';

/** Sprites are drawn at the pack's half size, like the rest of the map. */
const S = 0.5;
const depthAt = (y: number) => 100 + y;
const TOP = 2000;

/** One region's worth of sites, with where it sits on the map. */
export interface SiteRegion {
  id: string;
  x: number;
  y: number;
  /** Room for sites around the centre, in world units. */
  r: number;
  sites: readonly MapSite[];
  ownerId: string | null;
  mine: boolean;
  faction: Faction;
}

interface Icon {
  region: string;
  key: string;
  x: number;
  y: number;
  sprite: Phaser.GameObjects.Sprite;
  mine: boolean;
  rate: number;
  busy: boolean;
  idle: boolean;
  /** Everything that scales with the zoom or hides at far zoom. */
  parts: Phaser.GameObjects.GameObject[];
  workers: Phaser.GameObjects.Sprite[];
  pulse: Phaser.GameObjects.Text | null;
  ring: Phaser.GameObjects.Graphics | null;
  offset: number;
}

/** Which pack sprite stands for a site, and how big. */
const LOOK: Record<SiteKind, { key: string; scale: number; anim?: string; extra?: string; tint?: number }> = {
  forest: { key: 'ts:tree:3', scale: 0.3, anim: 'ts:tree:3' },
  quarry: { key: 'ts:rock:2', scale: 0.85 },
  mine: { key: 'ts:rock:4', scale: 0.8, extra: 'ts:tool:1', tint: 0xb8c0d8 },
  pasture: { key: 'ts:sheep:idle', scale: 0.42, anim: 'ts:sheep:idle' },
  gold: { key: 'ts:goldstone:3', scale: 0.9 },
};
const WORK: Record<SiteKind, 'axe' | 'pickaxe' | 'idle'> = {
  forest: 'axe',
  quarry: 'pickaxe',
  mine: 'pickaxe',
  pasture: 'idle',
  gold: 'pickaxe',
};

export class SitesLayer {
  private icons: Icon[] = [];
  private zoom = 1;
  private tier: ZoomTier = 'region';

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reduced: () => boolean,
  ) {}

  destroy() {
    for (const icon of this.icons) {
      for (const o of icon.parts) o.destroy();
    }
    this.icons = [];
  }

  /** Draws every site again. Cheap: a handful of sprites per visible region. */
  rebuild(regions: readonly SiteRegion[], now: number) {
    this.destroy();
    let index = 0;
    for (const region of regions) {
      for (const site of region.sites) {
        const x = region.x + site.dx * region.r;
        const y = region.y + site.dy * region.r * 0.8 - 6;
        this.icons.push(this.drawSite(region, site, x, y, now, index++));
      }
    }
    this.apply();
  }

  private drawSite(region: SiteRegion, site: MapSite, x: number, y: number, now: number, i: number): Icon {
    const look = LOOK[site.kind];
    const idle = site.idleUntil !== null && site.idleUntil > now;
    const busy = site.workers > 0 && !idle;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const dim = busy ? 1 : idle ? 0.5 : 0.62;
    const hurt = site.damage ?? 0;
    // A damaged site looks charred until it is repaired (M5 step 8).
    const tint = hurt >= 2 ? 0x4a423c : hurt === 1 ? 0x9a8e82 : !busy ? 0xc9c0b0 : (look.tint ?? 0xffffff);
    const add = (key: string, px: number, py: number, scale: number, alpha: number, play?: string) => {
      const sprite = this.scene.add
        .sprite(px, py, key)
        .setOrigin(0.5, 0.88)
        .setScale(scale * S)
        .setDepth(depthAt(py))
        .setAlpha(alpha)
        .setTint(tint);
      if (play && this.scene.anims.exists(play)) sprite.play(play);
      parts.push(sprite);
      return sprite;
    };
    parts.push(
      this.scene.add
        .sprite(x, y + 2, T_SHADOW)
        .setOrigin(0.5, 0.55)
        .setScale(0.5 * S)
        .setDepth(depthAt(y) - 1)
        .setAlpha(0.45 * dim),
    );
    const sprite = add(look.key, x, y, look.scale, dim, look.anim);
    if (look.extra) add(look.extra, x + 9, y + 3, 0.5, dim);
    if (site.kind === 'gold' && busy && this.scene.anims.exists('ts:goldglow')) {
      parts.push(
        this.scene.add
          .sprite(x, y - 2, 'ts:goldglow')
          .setOrigin(0.5, 0.6)
          .setScale(0.5 * S)
          .setDepth(depthAt(y) - 1)
          .play('ts:goldglow'),
      );
    }

    // A ring marks the sites you can staff: solid while working, dashed-looking (thin) while empty.
    let ring: Phaser.GameObjects.Graphics | null = null;
    if (region.mine) {
      ring = this.scene.add.graphics().setDepth(depthAt(y) - 2);
      ring.lineStyle(busy ? 2.5 : 1.8, busy ? p.sun : 0xf4ecd8, busy ? 0.85 : 0.55);
      ring.strokeEllipse(x, y + 2, 34, 22);
      parts.push(ring);
    }

    const workers: Phaser.GameObjects.Sprite[] = [];
    if (busy) {
      const count = Math.min(2, Math.max(1, Math.ceil(site.workers / 4)));
      for (let k = 0; k < count; k++) {
        const kind = WORK[site.kind];
        const texture = unitTexture(region.faction, 'pawn', kind);
        if (!this.scene.textures.exists(texture)) continue;
        const pawn = this.scene.add
          .sprite(x + (k === 0 ? -12 : 13), y + 5 + k * 2, texture)
          .setOrigin(0.5, 0.7)
          .setScale(0.4 * S * 2)
          .setFlipX(k === 1)
          .setDepth(depthAt(y + 5) + 2);
        const anim = unitAnim(region.faction, 'pawn', kind);
        if (this.scene.anims.exists(anim)) pawn.play(anim);
        workers.push(pawn);
        parts.push(pawn);
      }
    }
    if (idle || hurt >= 2) {
      for (const [dx, key] of [
        [-4, 'fire1'],
        [7, 'fire2'],
      ] as const) {
        const fx = fxKey(key);
        if (!this.scene.anims.exists(fx)) continue;
        parts.push(
          this.scene.add
            .sprite(x + dx, y + 1, fx)
            .setOrigin(0.5, 0.85)
            .setScale(0.4 * S * 2)
            .setDepth(depthAt(y) + 3)
            .play(fx),
        );
      }
    }
    let pulse: Phaser.GameObjects.Text | null = null;
    if (region.mine && busy && site.ratePerHour > 0) {
      const amount =
        site.ratePerHour >= 10 ? Math.round(site.ratePerHour) : Math.round(site.ratePerHour * 10) / 10;
      pulse = mapLabel(this.scene, x, y - 22, `+${amount}`).setDepth(TOP + 4);
      parts.push(pulse);
    }
    return {
      region: region.id,
      key: site.key,
      x,
      y,
      sprite,
      mine: region.mine,
      rate: site.ratePerHour,
      busy,
      idle,
      parts,
      workers,
      pulse,
      ring,
      offset: (i * 1731) % 7000,
    };
  }

  /** Far zoom: no sites (the kingdoms view stays calm). Region zoom: icons. Close zoom: workers and "+N". */
  setZoom(zoom: number, tier: ZoomTier) {
    this.zoom = zoom;
    this.tier = tier;
    this.apply();
  }

  private apply() {
    const visible = this.tier !== 'kingdom';
    const close = this.tier === 'detail';
    for (const icon of this.icons) {
      for (const o of icon.parts) (o as Phaser.GameObjects.Sprite).setVisible(visible);
      for (const w of icon.workers) w.setVisible(close);
      icon.pulse?.setVisible(false);
    }
  }

  /** The soft "+N" pulse: every few seconds a number floats up from each site you run. */
  animate(time: number, occupied: PinRect[]) {
    const close = this.tier !== 'kingdom';
    for (const icon of this.icons) {
      const pulse = icon.pulse;
      if (!pulse) continue;
      if (!close || this.reduced()) {
        pulse.setVisible(false);
        continue;
      }
      const phase = ((time + icon.offset) % 7000) / 7000;
      if (phase > 0.28) {
        pulse.setVisible(false);
        continue;
      }
      const t = phase / 0.28;
      pulse.setPosition(icon.x, icon.y - 20 - t * 16).setScale(labelScale(14, this.zoom));
      const box = labelRect(pulse);
      const visible = !occupied.some((other) => rectsTouch(other, box));
      pulse.setVisible(visible);
      if (visible) occupied.push(box);
    }
  }

  /** The site under a point, if any. The target is at least 44 screen pixels wide. */
  hit(x: number, y: number): SiteHit | null {
    if (this.tier !== 'detail') return null;
    let best: SiteHit | null = null;
    let bestDepth = -Infinity;
    for (const icon of this.icons) {
      if (icon.sprite.depth >= bestDepth && hitsSprite(icon.sprite, x, y)) {
        best = { regionId: icon.region, key: icon.key };
        bestDepth = icon.sprite.depth;
      }
    }
    return best;
  }

  /** Where a site is drawn, so the camera can fly to it. */
  where(regionId: string, key: string): { x: number; y: number } | null {
    const icon = this.icons.find((i) => i.region === regionId && i.key === key);
    return icon ? { x: icon.x, y: icon.y } : null;
  }

  /** What a kind produces, for sheets and labels. */
  static resourceOf(kind: SiteKind) {
    return SITE_DEFS[kind].resource;
  }
}
