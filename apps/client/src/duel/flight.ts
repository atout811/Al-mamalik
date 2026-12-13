import type Phaser from 'phaser';
import { dt, type Frame, type Pose } from './model.ts';

export const travel = (unit: Pose['unit']) =>
  unit === 'archer' ? 300 : unit === 'catapult' ? 500 : unit === 'healer' ? 400 : 0;

// Sample the endpoints once in log space. Moving targets meet the projectile at the recorded impact.
export function flight(log: readonly Frame[], slot: number, ms: number, unit: Pose['unit']) {
  const duration = travel(unit);
  if (!duration) return;
  for (let k = Math.floor(ms / dt) + 1; k <= Math.floor((ms + duration) / dt); k++) {
    const frame = log[k],
      shot = frame?.units[slot];
    if (!frame || shot?.action !== 'strike') continue;
    const start = Math.max(0, frame.ms - duration);
    const from = log[start / dt]?.units[slot],
      to = frame.units.find((s) => s.id === shot.target);
    if (!from || !to) continue;
    const t = (ms - start) / (frame.ms - start);
    const dx = to.x - from.x,
      dy = to.y - from.y + 12;
    const height = unit === 'catapult' ? 82 : unit === 'archer' ? 22 : 12;
    const x = from.x + dx * t,
      y = from.y - 12 + dy * t - 4 * height * t * (1 - t);
    return {
      x,
      y,
      groundY: from.y + (to.y - from.y) * t + 21,
      t,
      angle: Math.atan2(dy - 4 * height * (1 - 2 * t), dx),
      to,
    };
  }
}

export function projectile(
  g: Phaser.GameObjects.Graphics,
  unit: Pose['unit'],
  f: NonNullable<ReturnType<typeof flight>>,
) {
  const { x, y, t, angle } = f;
  if (unit === 'archer') {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const point = (u: number, v: number) => ({ x: x + c * u - s * v, y: y + s * u + c * v });
    const tri = (color: number, a: number, b: number, w: number) => {
      const tip = point(a, 0),
        l = point(b, -w),
        r = point(b, w);
      g.fillStyle(color).fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
    };
    const tail = point(-14, 0),
      head = point(10, 0);
    for (const [width, color] of [
      [6, 0x392335],
      [2, 0xffdd94],
    ] as const)
      g.lineStyle(width, color).lineBetween(tail.x, tail.y, head.x, head.y);
    tri(0x342332, 19, 5, 8);
    tri(0xfff6cc, 16, 7, 5);
    tri(0x382338, -5, -17, 7);
    tri(0xffcf64, -8, -16, 4);
  } else if (unit === 'catapult') {
    g.fillStyle(0x392537).fillCircle(x, y, 12);
    g.fillStyle(0x71616a).fillCircle(x, y, 9);
    g.fillStyle(0xa59991).fillCircle(x - 2, y - 2, 7);
    g.fillStyle(0xffe1b0).fillRect(x - 6, y - 6, 6, 4);
    g.fillStyle(0x524352).fillRect(x + 2, y + 3, 5, 4);
  } else {
    g.fillStyle(0x39ffaa, 0.28).fillCircle(x, y, 17);
    g.fillStyle(0x137861).fillCircle(x, y, 10);
    g.fillStyle(0x76ffac).fillCircle(x, y, 8);
    g.fillStyle(0xffffcf).fillCircle(x, y, 5);
    for (let i = 0; i < 3; i++) {
      const a = t * 9 + i * 2.094,
        px = x + Math.cos(a) * 15,
        py = y + Math.sin(a) * 12;
      g.fillRect(px - 4, py - 1, 8, 2).fillRect(px - 1, py - 4, 2, 8);
    }
  }
}
