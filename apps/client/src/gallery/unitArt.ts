import type { MapArmyView } from '@mamalik/shared';
import type Phaser from 'phaser';
import { resolveKingdomHex } from '../season/factionArt.ts';
import { frames, roles, type Role } from './atlas.ts';
import { actionFor, clipsFor, drawAction, type Action } from './actions.ts';

// Keep padding symmetric for flipX. Trim only empty pixels, preserving the logical pivot.
export function clipBounds(action: Action) {
  const half =
    action === 'idle' || action === 'walk' || action === 'trot' || action === 'ready' || action === 'cast'
      ? 36
      : action === 'fall'
        ? 52
        : action === 'strike' || action === 'shoot' || action === 'charge'
          ? 64
          : 48;
  return { w: half * 2, h: action === 'fall' ? 72 : 64, left: 64 - half, top: 16 };
}
// Foot pivot is (64,78) for every pose. Keep a common transparent margin for swings and falls.
export function unitScale(role: Role, figure: number) {
  return figure / (role === 'swordsman' ? 50 : role === 'cavalry' ? 46 : role === 'catapult' ? 48 : 40);
}
export function unitArt(
  scene: Phaser.Scene,
  role: Role,
  color: number | null | undefined,
  action: Action,
  still = false,
) {
  const move = actionFor(role, action);
  const dye = '#' + resolveKingdomHex(color).toString(16).padStart(6, '0');
  const key = ['mm:unit', role, dye, move, still ? 'icon' : 'clip'].join(':');
  if (scene.textures.exists(key)) return key;
  const side = still ? 1 : 6;
  const { w, h, left, top } = clipBounds(move);
  const sheet = scene.textures.createCanvas(key, side * w, side * h);
  if (!sheet) throw Error('Could not create ' + key);
  const c = sheet.context;
  for (let i = 0; i < (still ? 1 : frames); i++) {
    const x = (i % side) * w,
      y = Math.floor(i / side) * h;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x + 32 - left, y + 20 - top);
    drawAction(c, role, dye, move, i / frames);
    c.restore();
    sheet.add(i, 0, x, y, w, h)?.setTrim(128, 88, left, top, w, h);
  }
  sheet.refresh();
  if (!still && !scene.anims.exists(key)) {
    const seconds = clipsFor(role).find(([name]) => name === move)?.[2] ?? 1;
    scene.anims.create({
      key,
      frames: scene.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }),
      duration: seconds * 1000,
      repeat: ['idle', 'walk', 'run', 'charge', 'trot'].includes(move) ? -1 : 0,
    });
  }
  return key;
}

// Enemy map markers never infer composition under fog.
export function markerRole(army: Pick<MapArmyView, 'mine' | 'units'>): Role {
  let result: Role = 'swordsman',
    max = 0;
  if (army.mine)
    for (const role of roles) {
      const n = (army.units as Partial<Record<Role, number>> | undefined)?.[role] ?? 0;
      if (n > max) {
        max = n;
        result = role;
      }
    }
  return result;
}
