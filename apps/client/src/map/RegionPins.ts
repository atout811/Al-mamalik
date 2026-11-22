/**
 * The status layer of the world map (design review D2, C6): small badges on each region (enemy coming, troops idle,
 * treaty waiting) and a banner after a fight. It owns only its own objects, so other layers (the crates, the sites
 * layer) can sit beside it. The map scene feeds it centres and the camera zoom.
 */
import type Phaser from 'phaser';
import { pigment as p, textOnMap } from '../ui/sceneArt.ts';
import { labelScale } from './mapLabel.ts';
import {
  pinSlots,
  REPORT_FONT,
  REPORT_PLATE,
  rectsTouch,
  reportPinText,
  type PinKind,
  type PinRect,
  type ReportPin,
} from './regionStatus.ts';

type Point = readonly [number, number];

const RADIUS = 13;
/** Badges are kept near this many screen px, whatever the zoom. */
const SCREEN_RADIUS = 15;
const DEPTH = 2000 + 10;

/** One drawn pin: which region it belongs to and where it sits in that region's stack. */
interface Placed {
  regionId: string;
  kind: PinKind | 'banner';
  /** 0 or 1 for badges. */
  index: number;
  obj: Phaser.GameObjects.Container;
  bounds?: { width: number; height: number };
}

export class RegionPins {
  private objects: Phaser.GameObjects.Container[] = [];
  private placed: Placed[] = [];
  /** The name plate of a region as it stands on screen now (world rect), or undefined when it is hidden. */
  plateOf: (regionId: string) => PinRect | undefined = () => undefined;
  private zoom = 1;
  private status = new Map<string, PinKind[]>();
  private reports: ReportPin[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly centre: (regionId: string) => Point | undefined,
    private readonly reduced: () => boolean,
  ) {}

  set(status: Map<string, PinKind[]>, reports: ReportPin[]): void {
    this.status = status;
    this.reports = reports;
    this.draw();
  }

  setZoom(zoom: number, occupied: readonly PinRect[]): PinRect[] {
    this.zoom = zoom;
    const k = this.scale();
    for (const p of this.placed) p.obj.setScale(p.kind === 'banner' ? labelScale(15, zoom) : k);
    return this.layout(occupied);
  }

  reportAt(x: number, y: number): string | undefined {
    return this.placed.find((pin) => {
      if (pin.kind !== 'banner' || !pin.obj.visible) return false;
      const box = this.rectOf(pin, this.scale());
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    })?.regionId;
  }

  /**
   * Places the banner and urgent badges first, trying adjacent positions when a plate occupies the preferred spot.
   */
  private layout(occupied: readonly PinRect[]): PinRect[] {
    const k = this.scale();
    const byRegion = new Map<string, Placed[]>();
    for (const p of this.placed) byRegion.set(p.regionId, [...(byRegion.get(p.regionId) ?? []), p]);
    const pending: { pin: Placed; x: number; y: number }[] = [];
    for (const [regionId, list] of byRegion) {
      const centre = this.centre(regionId);
      if (!centre) continue;
      const badges = list.filter((p) => p.kind !== 'banner').sort((a, b) => a.index - b.index);
      const banner = list.find((p) => p.kind === 'banner');
      const slots = pinSlots({
        centre,
        plate: this.plateOf(regionId) ?? null,
        badges: badges.length,
        banner: !!banner,
        k,
        radius: RADIUS,
        bannerScale: labelScale(15, this.zoom),
      });
      badges.forEach((b, i) => {
        const at = slots.badges[i];
        if (at) pending.push({ pin: b, ...at });
      });
      if (banner && slots.banner) pending.push({ pin: banner, ...slots.banner });
    }
    const priority = (pin: Placed) => (pin.kind === 'attack' ? 2 : pin.kind === 'banner' ? 1 : 0);
    pending.sort((a, b) => priority(b.pin) - priority(a.pin));
    const placed: PinRect[] = [];
    for (const { pin, x, y } of pending) {
      pin.obj.setVisible(false);
      const { height: bh, minWidth: bw } = REPORT_PLATE;
      const offsets =
        pin.kind === 'banner'
          ? [
              [0, 0],
              [0, -bh],
              [-(bw + 10), 0],
              [bw + 10, 0],
              [0, bh],
              [0, -2 * bh],
            ]
          : priority(pin) > 0
            ? [
                [0, 0],
                [0, -34],
                [-38, 0],
                [38, 0],
                [0, 34],
                [0, -68],
              ]
            : [
                [0, 0],
                [0, 34],
              ];
      // Banner offsets are label units; badge offsets are screen pixels.
      const unit = pin.kind === 'banner' ? labelScale(15, this.zoom) : 1 / this.zoom;
      for (const [dx = 0, dy = 0] of offsets) {
        pin.obj.setPosition(x + dx * unit, y + dy * unit);
        const box = this.rectOf(pin, k);
        if (occupied.some((b) => rectsTouch(b, box)) || placed.some((b) => rectsTouch(b, box))) continue;
        pin.obj.setVisible(true);
        placed.push(box);
        break;
      }
    }
    return placed;
  }

  private rectOf(p: Placed, k: number): PinRect {
    const w = p.bounds ? (p.bounds.width * p.obj.scaleX) / 2 : (RADIUS + 2) * k;
    const h = p.bounds ? (p.bounds.height * p.obj.scaleY) / 2 : (RADIUS + 4) * k;
    return { left: p.obj.x - w, right: p.obj.x + w, top: p.obj.y - h, bottom: p.obj.y + h };
  }

  destroy(): void {
    this.clear();
  }

  private scale(): number {
    return Math.max(0.4, Math.min(2.4, SCREEN_RADIUS / (RADIUS * this.zoom)));
  }

  private clear(): void {
    for (const o of this.objects) {
      this.scene.tweens.killTweensOf(o);
      o.destroy();
    }
    this.objects = [];
    this.placed = [];
  }

  private draw(): void {
    this.clear();
    const k = this.scale();
    for (const [regionId, kinds] of this.status) {
      const c = this.centre(regionId);
      if (!c) continue;
      // At most two badges, side by side on the left of the region (the crate is in the middle).
      kinds.slice(0, 2).forEach((kind, i) => {
        const badge = this.badge(kind, c[0] - 38 * k - i * 30 * k, c[1] - 30 * k, k);
        this.objects.push(badge);
        this.placed.push({ regionId, kind, index: i, obj: badge });
      });
    }
    for (const r of this.reports) {
      const c = this.centre(r.regionId);
      if (!c) continue;
      const { obj, bounds } = this.banner(r, c[0], c[1] - 84);
      this.objects.push(obj);
      this.placed.push({ regionId: r.regionId, kind: 'banner', index: 0, obj, bounds });
    }
  }

  private badge(kind: PinKind, x: number, y: number, k: number): Phaser.GameObjects.Container {
    const g = this.scene.add.graphics();
    const fill = kind === 'attack' ? p.rust : kind === 'treaty' ? p.sun : p.lapis;
    g.fillStyle(p.ink, 0.35).fillEllipse(0, RADIUS + 4, RADIUS * 2, 7);
    g.fillStyle(fill, 1).fillCircle(0, 0, RADIUS);
    g.lineStyle(3, kind === 'treaty' ? p.umber : p.cream, 1).strokeCircle(0, 0, RADIUS);
    const parts: Phaser.GameObjects.GameObject[] = [g];
    if (kind === 'attack') {
      // An exclamation mark drawn from shapes, so no font can drop it.
      g.fillStyle(p.cream, 1).fillRoundedRect(-2, -8, 4, 10, 2).fillCircle(0, 6, 2.6);
    } else if (kind === 'idle') {
      // A small shield.
      g.fillStyle(p.cream, 1).fillRect(-6, -7, 12, 8).fillTriangle(-6, 1, 6, 1, 0, 8);
      g.lineStyle(2, p.lapis, 1).lineBetween(0, -4, 0, 3);
    } else {
      // A letter.
      g.fillStyle(p.cream, 1).fillRoundedRect(-8, -5.5, 16, 11, 2);
      g.lineStyle(2, p.umber, 1).lineBetween(-7, -4, 0, 2).lineBetween(7, -4, 0, 2);
    }
    const c = this.scene.add.container(x, y, parts).setDepth(DEPTH).setScale(k);
    if (kind === 'attack' && !this.reduced()) {
      const ring = this.scene.add.graphics();
      ring.lineStyle(3, p.rust, 0.9).strokeCircle(0, 0, RADIUS + 4);
      c.addAt(ring, 0);
      this.scene.tweens.add({
        targets: ring,
        scale: { from: 1, to: 1.7 },
        alpha: { from: 0.9, to: 0 },
        duration: 1000,
        repeat: -1,
        ease: 'Sine.easeOut',
      });
    }
    return c;
  }

  /** The outcome is a label; the raised button makes the available action unmistakable. */
  private banner(r: ReportPin, x: number, y: number) {
    const labels = reportPinText(r);
    const outcome = textOnMap(this.scene, 0, -25, labels.outcome, REPORT_FONT);
    const action = textOnMap(this.scene, 9, 12, labels.action, REPORT_FONT);
    const width = Math.max(REPORT_PLATE.minWidth, action.width + 44, outcome.width + 20);
    const g = this.scene.add.graphics();
    g.fillStyle(p.night, 0.94).fillRoundedRect(-width / 2, -38, width, 28, 7);
    g.fillStyle(p.ink, 0.6).fillRoundedRect(-width / 2, -8, width, 48, 8);
    g.fillStyle(p.lapis, 1).fillRoundedRect(-width / 2, -11, width, 46, 8);
    g.lineStyle(2, p.cream, 1).strokeRoundedRect(-width / 2 + 1, -10, width - 2, 44, 7);
    g.fillStyle(p.cream, 1).fillTriangle(-width / 2 + 14, 5, -width / 2 + 14, 20, -width / 2 + 26, 12.5);
    const obj = this.scene.add
      .container(x, y, [g, outcome, action])
      .setDepth(DEPTH + 1)
      .setScale(labelScale(15, this.zoom));
    return { obj, bounds: { width, height: REPORT_PLATE.height } };
  }
}
