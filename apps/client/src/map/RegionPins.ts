/**
 * The status layer of the world map (design review D2, C6): small badges on each region (enemy coming, troops idle,
 * treaty waiting) and a banner after a fight. It owns only its own objects, so other layers (the crates, the sites
 * layer) can sit beside it. The map scene feeds it centres and the camera zoom; taps still go through the region.
 */
import type Phaser from 'phaser';
import { pigment as p, textOnMap } from '../ui/sceneArt.ts';
import type { PinKind, ReportPin } from './regionStatus.ts';

type Point = readonly [number, number];

const RADIUS = 13;
/** Badges are kept near this many screen px, whatever the zoom. */
const SCREEN_RADIUS = 15;
const DEPTH = 2000 + 10;

export class RegionPins {
  private objects: Phaser.GameObjects.Container[] = [];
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

  setZoom(zoom: number): void {
    this.zoom = zoom;
    const k = this.scale();
    for (const o of this.objects) o.setScale(k);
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
      });
    }
    for (const r of this.reports) {
      const c = this.centre(r.regionId);
      if (c) this.objects.push(this.banner(r, c[0], c[1] - 84, k));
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

  /** "Victory / defeat" plate above the region. A tap on the region opens the replay (the screen handles it). */
  private banner(r: ReportPin, x: number, y: number, k: number): Phaser.GameObjects.Container {
    const text = r.live ? 'مباشر · اتفرج' : `${r.won ? 'نصر' : 'هزيمة'}${r.replay ? ' · الإعادة' : ''}`;
    const t = textOnMap(this.scene, 0, 0, text, 18, p.cream)
      .setOrigin(0.5)
      .setBackgroundColor(r.live ? '#c0392b' : r.won ? '#3f7a34' : '#a23c32')
      .setPadding(8, 3);
    const c = this.scene.add
      .container(x, y, [t])
      .setDepth(DEPTH + 1)
      .setScale(k * 0.7);
    if (r.live && !this.reduced())
      this.scene.tweens.add({
        targets: t,
        alpha: { from: 1, to: 0.55 },
        duration: 650,
        yoyo: true,
        repeat: -1,
      });
    if (!this.reduced())
      this.scene.tweens.add({
        targets: c,
        y: y - 5,
        duration: 700,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    return c;
  }
}
