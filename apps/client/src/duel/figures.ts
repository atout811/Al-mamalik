import type Phaser from 'phaser';
import { frames, roles } from '../gallery/atlas.ts';
import { unitArt, unitScale } from '../gallery/unitArt.ts';
import { playerColor, WORLD } from '../ui/kit/theme.ts';
import type { Pose } from './model.ts';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Bake the shared pixel sheets before contact, so the first volley doesn't hitch. */
export function preloadFigures(scene: Phaser.Scene): void {
  const still = reduced();
  for (const side of [0, 1]) {
    for (const role of roles) {
      unitArt(scene, role, side, 'idle', still);
      if (!still) {
        unitArt(scene, role, side, 'run');
        unitArt(scene, role, side, 'strike');
        unitArt(scene, role, side, 'fall');
      }
    }
  }
}

type Actor = {
  image: Phaser.GameObjects.Image;
  capacity: number;
  action: Pose['action'];
  since: number;
  target: number | undefined;
};

/** The replay clock drives the clip frames, including when paused or fast-forwarded. */
export class Figures {
  private readonly actors = new Map<number, Actor>();
  private readonly shadows: Phaser.GameObjects.Graphics;
  private readonly bodies: Phaser.GameObjects.Container;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly still = reduced();

  constructor(
    private readonly scene: Phaser.Scene,
    parent: Phaser.GameObjects.Container,
  ) {
    this.shadows = scene.add.graphics();
    this.bodies = scene.add.container();
    this.marks = scene.add.graphics();
    parent.add([this.shadows, this.bodies, this.marks]);
  }

  reset(): void {
    this.bodies.removeAll(true);
    this.actors.clear();
    this.shadows.clear();
    this.marks.clear();
  }

  private create(p: Pose): Actor {
    const key = unitArt(this.scene, p.unit, p.side, 'idle', this.still);
    const scale = p.unit === 'spearman' ? 58 / 54 : unitScale(p.unit, p.unit === 'cavalry' ? 52 : 56);
    const image = this.scene.add
      .image(p.x, p.y + 24, key, 0)
      .setOrigin(0.5, 78 / 88)
      .setScale(scale)
      .setFlipX(p.side === 1);
    this.bodies.add(image);
    const actor: Actor = {
      image,
      capacity: Math.max(1, p.size),
      action: 'idle',
      since: 0,
      target: undefined,
    };
    this.actors.set(p.id, actor);
    return actor;
  }

  draw(units: Pose[], ms = this.scene.time.now): void {
    this.shadows.clear();
    this.marks.clear();
    const poses = new Map(units.map((p) => [p.id, p]));
    for (const [id, actor] of this.actors) actor.image.setVisible(poses.has(id));
    for (const p of units) {
      const a = this.actors.get(p.id) ?? this.create(p);
      const { image } = a;
      // Keep the recovery of a one-tick attack visible between hits.
      const action =
        p.size <= 0
          ? 'fall'
          : p.action === 'idle' && a.action === 'strike' && ms - a.since < 300
            ? 'strike'
            : p.action;
      if (a.action !== action || ms < a.since) {
        a.action = action;
        a.since = ms;
        a.target = p.target;
      }
      const elapsed = ms - a.since;
      const target = poses.get(p.target ?? a.target ?? -1);
      const dx = action === 'run' ? p.x - image.x : target ? target.x - p.x : 0;
      if (Math.abs(dx) > (action === 'run' ? 0.08 : 3)) image.setFlipX(dx < 0);
      const fallen = action === 'fall';
      const alpha = fallen ? (this.still ? 0 : Math.max(0, Math.min(1, (900 - elapsed) / 300))) : 1;
      image.setPosition(p.x, p.y + 24).setAlpha(alpha);
      if (!alpha) continue;
      this.shadows.fillStyle(WORLD.ink, 0.28 * alpha).fillEllipse(p.x + 2, p.y + 24, 44, 12);
      if (!this.still) {
        const phase =
          action === 'strike'
            ? Math.min(0.99, 0.43 + elapsed / 520)
            : fallen
              ? Math.min(0.99, elapsed / 680)
              : (ms / (action === 'idle' ? 1650 : 620) + p.id * 0.27) % 1;
        const key = unitArt(this.scene, p.unit, p.side, action);
        image.setTexture(key, Math.floor(phase * frames));
      }
      if (fallen) continue;
      if (action === 'strike' && target && elapsed < 160 && !this.still) {
        const heal = p.unit === 'healer';
        const color = heal ? 0x96ff94 : WORLD.paper;
        const opacity = 1 - elapsed / 160;
        if (heal || p.unit === 'archer' || p.unit === 'catapult') {
          this.marks.lineStyle(3, color, opacity * 0.8).lineBetween(p.x, p.y, target.x, target.y);
        }
        this.marks.lineStyle(4, color, opacity).strokeCircle(target.x, target.y, 7 + elapsed * 0.09);
      }
      const x = Math.round(p.x) - 20;
      const y = Math.round(p.y) + 24;
      this.marks.fillStyle(WORLD.ink).fillRoundedRect(x - 2, y - 2, 44, 10, 3);
      this.marks
        .fillStyle(playerColor(p.side))
        .fillRect(x, y, Math.max(2, Math.round((40 * p.size) / a.capacity)), 6);
    }
    this.bodies.sort('y');
  }
}
