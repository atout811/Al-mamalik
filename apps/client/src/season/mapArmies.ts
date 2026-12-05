/**
 * Armies on the season map (step 9, docs/visual-language.md "Map marker: army"). Calm with ten players marching:
 * - one marker per road segment (merged armies get a count badge);
 * - three small soldiers in the owner's colour walk the road, placed from progress 0..1 every frame (no tweens);
 * - own armies carry a small paper timer chip, an attack on me a red ⚠ chip; anyone else's is dimmer, no chip;
 * - an own army walking home with loot carries a sack;
 * - far zoom: a dot with a small arrow only.
 * Chips live on the unzoomed label layer so they keep one readable size.
 */
import type Phaser from 'phaser';
import type { MapArmyView, MapWarningView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { kitText, playerColor, setKitText, WORLD } from '../ui/kit/index.ts';
import { T_SHADOW, unitTexture } from '../ui/tsAssets.ts';
import type { Pt } from './mapGeometry.ts';
import { chipTime, groupArmies, liveProgress, onRoad, pointAlong, type ArmyGroup } from './marchView.ts';

export { chipTime } from './marchView.ts';
import { colorTexture } from './factionArt.ts';
import { playFrom } from './mapLife.ts';

const DANGER = 0x8a2a20;
/** 30% larger than the first cut so an army reads at 360 px; the soldiers run with the pack's run frames. */
const FIGURE_SCALE = 0.25;
const FIGURES: readonly Pt[] = [
  [-12, -1],
  [0, 4],
  [12, -2],
];
/** Finger radius around a marker, in screen px (a 48 px target). */
const HIT = 24;
const CHIP_H = 24;
const CHIP_LIFT = 44;
/** Markers stand above buildings and sites, under the clouds of the fog. */
const MARKER_DEPTH = 2900;

type Chip = { c: Phaser.GameObjects.Container; bg: Phaser.GameObjects.Graphics; t: Phaser.GameObjects.Text };
type Marker = {
  group: ArmyGroup;
  pts: Pt[];
  close: Phaser.GameObjects.Container;
  figures: Phaser.GameObjects.Sprite[];
  far: Phaser.GameObjects.Graphics;
  chip: Chip | null;
  chipText: string;
  at: { x: number; y: number; angle: number };
};

export interface MapArmiesHost {
  scene: Phaser.Scene;
  world: Phaser.GameObjects.Layer;
  hud: Phaser.GameObjects.Layer;
  dpr: number;
  /** The drawn road from `from` to `to` (oriented), or null when it is not drawn. */
  road: (from: string, to: string) => Pt[] | null;
  screen: (p: Pt) => Pt;
  zoom: () => number;
  far: () => boolean;
  reduced: () => boolean;
}

export class MapArmies {
  private markers: Marker[] = [];
  private fetchedAt = 0;

  constructor(private readonly h: MapArmiesHost) {}

  /** Replace every marker (after a map reload). */
  set(armies: readonly MapArmyView[], warnings: readonly MapWarningView[], fetchedAt: number) {
    for (const m of this.markers) {
      m.close.destroy();
      m.far.destroy();
      m.chip?.c.destroy();
    }
    this.markers = [];
    this.fetchedAt = fetchedAt;
    for (const group of groupArmies(armies, warnings)) {
      const pts = this.h.road(group.lead.from, group.lead.to);
      if (pts) this.markers.push(this.make(group, pts));
    }
  }

  private make(group: ArmyGroup, pts: Pt[]): Marker {
    const { scene, world, hud } = this.h;
    const colour = playerColor(group.lead.color);
    // The owner's colour on the pack soldier (colours 4–11 are palette swaps of the blue sheet).
    const key = colorTexture(scene, group.lead.color, (f) => unitTexture(f, 'warrior', 'run'));
    const close = scene.add.container(0, 0);
    // The pack's soft shadow under the soldiers so they read on any ground.
    if (scene.textures.exists(T_SHADOW))
      close.add(scene.add.image(0, 5, T_SHADOW).setScale(0.5, 0.17).setAlpha(0.35));
    else {
      const shadow = scene.add.graphics();
      shadow.fillStyle(WORLD.ink, 0.28).fillEllipse(0, 5, 44, 11);
      close.add(shadow);
    }
    const figures: Phaser.GameObjects.Sprite[] = [];
    if (!scene.textures.exists(key)) {
      // Sprites not loaded: three small drawn soldiers in the owner's colour, so the army is never invisible.
      const g = scene.add.graphics();
      for (const [fx, fy] of FIGURES) {
        g.fillStyle(colour, 1).fillRoundedRect(fx - 3.5, fy - 11, 7, 10, 2);
        g.fillStyle(0xf0d2a8, 1).fillCircle(fx, fy - 14, 3.2);
        g.lineStyle(1.2, WORLD.ink, 1)
          .strokeRoundedRect(fx - 3.5, fy - 11, 7, 10, 2)
          .strokeCircle(fx, fy - 14, 3.2);
      }
      close.add(g);
    } else {
      for (const [fx, fy] of FIGURES) {
        const s = scene.add.sprite(fx, fy, key, 0).setOrigin(0.5, 0.72).setScale(FIGURE_SCALE);
        if (!this.h.reduced() && scene.anims.exists(key)) playFrom(s, key, fx + 12);
        figures.push(s);
      }
      // Back figures first so the front one overlaps them.
      figures.sort((a, b) => a.y - b.y);
      close.add(figures);
    }
    // The owner's colour as a pennant dot above the lead figure: the second cue beside the sprite colour.
    const tag = scene.add.graphics();
    tag.fillStyle(colour, 1).fillCircle(0, -31, 5);
    tag.lineStyle(1.5, WORLD.ink, 1).strokeCircle(0, -31, 5);
    close.add(tag);
    if (group.armies.length > 1) {
      const badge = scene.add.container(18, -23);
      const g = scene.add.graphics();
      g.fillStyle(colour, 1).fillCircle(0, 0, 8);
      g.lineStyle(1.5, WORLD.ink, 1).strokeCircle(0, 0, 8);
      const t = kitText(scene, 0, 0, arDigits(group.armies.length), {
        size: 11,
        bold: true,
        color: '#ffffff',
        align: 'center',
        stroke: '#3a2210',
      }).setOrigin(0.5);
      t.setResolution(this.h.dpr * 2);
      badge.add([g, t]);
      close.add(badge);
    }
    if (group.loot) {
      // A loot sack on the back figure's shoulder (pack wood colours).
      const sack = scene.add.graphics();
      sack.fillStyle(0xf0e2c0, 1).fillCircle(-15, -15, 6.5);
      sack.fillStyle(0x8a5a3a, 1).fillRect(-17, -23, 4, 3);
      sack.lineStyle(1.5, WORLD.ink, 1).strokeCircle(-15, -15, 6.5);
      close.add(sack);
    }
    if (group.kind === 'other') close.setAlpha(0.6);
    world.add(close);

    const far = scene.add.graphics();
    const ring = group.kind === 'incoming' ? DANGER : group.kind === 'mine' ? 0xffffff : WORLD.ink;
    far.fillStyle(colour, group.kind === 'other' ? 0.7 : 1).fillCircle(0, 0, 6);
    far.lineStyle(group.kind === 'other' ? 1.5 : 2.5, ring, 1).strokeCircle(0, 0, 6);
    // Small arrow ahead of the dot, pointing along the road (rotated in update).
    far.fillStyle(WORLD.ink, group.kind === 'other' ? 0.6 : 1).fillTriangle(9, -4, 9, 4, 15, 0);
    world.add(far);

    let chip: Chip | null = null;
    if (group.kind !== 'other' && group.chipAt !== null) {
      const danger = group.kind === 'incoming';
      const bg = scene.add.graphics();
      const t = kitText(scene, 0, 0, '', {
        size: 13,
        bold: true,
        align: 'center',
        ...(danger ? { color: '#f4ead2' } : {}),
      }).setOrigin(0.5);
      t.setResolution(this.h.dpr);
      const c = scene.add.container(0, 0, [bg, t]).setData('danger', danger).setData('colour', colour);
      hud.add(c);
      chip = { c, bg, t };
    }
    return { group, pts, close, figures, far, chip, chipText: '', at: { x: 0, y: 0, angle: 0 } };
  }

  private paintChip(m: Marker, text: string) {
    const chip = m.chip;
    if (!chip || text === m.chipText) return;
    m.chipText = text;
    setKitText(chip.t, text);
    const danger = chip.c.getData('danger') as boolean;
    const dot = danger ? 0 : 12;
    const w = Math.ceil(chip.t.width) + 18 + dot;
    chip.t.setX(-dot / 2);
    const g = chip.bg.clear();
    g.fillStyle(danger ? DANGER : WORLD.paper, 1).fillRoundedRect(-w / 2, -CHIP_H / 2, w, CHIP_H, CHIP_H / 2);
    g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(-w / 2, -CHIP_H / 2, w, CHIP_H, CHIP_H / 2);
    if (!danger) {
      g.fillStyle(chip.c.getData('colour') as number, 1).fillCircle(w / 2 - 11, 0, 5);
      g.lineStyle(1.5, WORLD.ink, 1).strokeCircle(w / 2 - 11, 0, 5);
    }
  }

  /** Place every marker for `now` (game time). Cheap: a handful of markers, plain maths. */
  update(now: number) {
    const far = this.h.far();
    const zoom = this.h.zoom();
    for (const m of this.markers) {
      const p = pointAlong(m.pts, onRoad(liveProgress(m.group.lead, this.fetchedAt, now)));
      m.at = p;
      m.close
        .setVisible(!far)
        .setPosition(p.x, p.y)
        .setDepth(MARKER_DEPTH + p.y / 10_000);
      const left = Math.cos(p.angle) < 0;
      for (const f of m.figures) f.setFlipX(left);
      m.far
        .setVisible(far)
        .setPosition(p.x, p.y)
        .setRotation(p.angle)
        .setScale(1 / Math.max(0.05, zoom))
        .setDepth(3500);
      if (!m.chip) continue;
      const at = m.group.chipAt ?? now;
      const time = chipTime(at - now);
      const lead = m.group.lead;
      this.paintChip(
        m,
        m.group.kind === 'incoming' ? `⚠ ${time}` : lead.status === 'returning' ? `راجع · ${time}` : time,
      );
      const [sx, sy] = this.h.screen([p.x, p.y]);
      m.chip.c.setVisible(!far).setPosition(sx, sy - CHIP_LIFT);
    }
  }

  /**
   * The marker under a tap (world coords), if any: a 48 px circle around the soldiers, or the timer chip above
   * them (its width, at least 44 px tall). Checked before the region under the finger.
   */
  hit(x: number, y: number): ArmyGroup | null {
    const [tx, ty] = this.h.screen([x, y]);
    let best: Marker | null = null;
    let bestD = Infinity;
    for (const m of this.markers) {
      const [sx, sy] = this.h.screen([m.at.x, m.at.y]);
      let d = Math.hypot(sx - tx, sy - 11 - ty);
      if (d > HIT) d = Infinity;
      if (m.chip?.c.visible) {
        const half = Math.max(22, m.chip.t.width / 2 + 16);
        if (Math.abs(tx - sx) <= half && Math.abs(ty - (sy - CHIP_LIFT)) <= 22) d = Math.min(d, 0);
      }
      if (d < bestD) {
        best = m;
        bestD = d;
      }
    }
    return best?.group ?? null;
  }

  motionChanged() {
    for (const m of this.markers)
      for (const f of m.figures) {
        if (this.h.reduced()) f.stop().setFrame(0);
        else if (this.h.scene.anims.exists(f.texture.key)) f.play(f.texture.key);
      }
  }
}
