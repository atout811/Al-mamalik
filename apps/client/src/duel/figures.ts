import type Phaser from 'phaser';
import { frames, roles } from '../gallery/atlas.ts';
import { unitArt, unitScale } from '../gallery/unitArt.ts';
import { playerColor, WORLD } from '../ui/kit/theme.ts';
import { motion } from './motion.ts';
import { flight, projectile } from './flight.ts';
import { facing, verticalArt, type Facing } from './vertical.ts';
import { dt, type Frame, type Pose } from './model.ts';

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
        unitArt(scene, role, side, 'hit');
      }
    }
  }
}

type Actor = {
  image: Phaser.GameObjects.Image;
  capacity: number;
  direction: Facing;
  scale: number;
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
      scale,
      direction: p.side === 0 ? 'up' : 'down',
      capacity: Math.max(1, p.size),
    };
    this.actors.set(p.id, actor);
    return actor;
  }

  draw(units: Pose[], ms = this.scene.time.now, log: readonly Frame[] = []): void {
    this.shadows.clear();
    this.marks.clear();
    const poses = new Map(units.map((p) => [p.id, p]));
    for (const [id, actor] of this.actors) actor.image.setVisible(poses.has(id));
    for (const [slot, p] of units.entries()) {
      const a = this.actors.get(p.id) ?? this.create(p);
      const { image } = a;
      const { action, elapsed: age, phase, target: targetId } = motion(p, ms, log, slot);
      const target = poses.get(targetId ?? -1);

      const shot = this.still ? undefined : flight(log, slot, ms, p.unit);
      const aim = shot?.to ?? target;
      const next = log[Math.floor(ms / dt) + 1]?.units[slot];
      if (aim) a.direction = facing(aim.x - p.x, aim.y - p.y, a.direction);
      else if (next && (next.action === 'run' || action === 'run'))
        a.direction = facing(next.x - p.x, next.y - p.y, a.direction);
      const fallen = action === 'fall';
      const alpha = fallen ? (this.still ? 0 : Math.max(0, Math.min(1, (900 - age) / 300))) : 1;
      image.setPosition(p.x, p.y + 24).setAlpha(alpha);
      if (!alpha) continue;
      this.shadows.fillStyle(WORLD.ink, 0.28 * alpha).fillEllipse(p.x + 2, p.y + 24, 44, 12);

      const clip = this.still ? 'idle' : action;
      if (a.direction === 'up' || a.direction === 'down') {
        const art = verticalArt(this.scene, p, a.direction === 'up', clip, this.still ? 0 : phase);
        image
          .setTexture(art.key, art.frame)
          .setOrigin(0.5, 39 / 48)
          .setScale(1.8)
          .setFlipX(false);
      } else {
        const key = unitArt(this.scene, p.unit, p.side, clip, this.still);
        image
          .setTexture(key, this.still ? 0 : Math.floor(phase * frames))
          .setOrigin(0.5, 78 / 88)
          .setScale(a.scale)
          .setFlipX(a.direction === 'left');
      }
      if (shot && p.unit === 'catapult')
        this.shadows.fillStyle(WORLD.ink, 0.38).fillEllipse(shot.x, shot.groundY, 18, 7);
      if (shot) projectile(this.marks, p.unit, shot);
      if (fallen) continue;

      const i = Math.floor(ms / dt);
      const hit = log[i]?.units[slot]?.action === 'strike' ? log[i] : log[i - 1];
      const source = hit?.units[slot];
      const recipient = poses.get(source?.target ?? -1);
      const elapsed = ms - (hit?.ms ?? 0);
      if (source?.action === 'strike' && recipient && elapsed < 160 && !this.still) {
        const heal = p.unit === 'healer';
        const color = heal ? 0x96ff94 : WORLD.paper;
        const opacity = 1 - elapsed / 160;
        if (heal) this.marks.fillStyle(color, opacity * 0.35).fillCircle(recipient.x, recipient.y, 20);
        this.marks.lineStyle(4, color, opacity).strokeCircle(recipient.x, recipient.y, 7 + elapsed * 0.09);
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
