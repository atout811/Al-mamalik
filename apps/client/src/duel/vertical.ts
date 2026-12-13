import type Phaser from 'phaser';
import type { Pose } from './model.ts';
import type { motion } from './motion.ts';

export type Facing = 'up' | 'down' | 'left' | 'right';
export function facing(dx: number, dy: number, previous: Facing): Facing {
  if (Math.hypot(dx, dy) < 0.08) return previous;
  const vertical = previous === 'up' || previous === 'down';
  if (Math.abs(dy) > (vertical ? 0.82 : 1.18) * Math.abs(dx)) return dy < 0 ? 'up' : 'down';
  return dx < 0 ? 'left' : 'right';
}

type Action = ReturnType<typeof motion>['action'];
const count = 12;
export function verticalArt(scene: Phaser.Scene, p: Pose, back: boolean, action: Action, phase: number) {
  const key = ['duel', p.unit, p.side, back, action].join(':');
  if (!scene.textures.exists(key)) {
    const sheet = scene.textures.createCanvas(key, 48 * count, 48);
    if (!sheet) throw Error(key);
    for (let i = 0; i < count; i++) {
      const c = sheet.context;
      c.save();
      c.beginPath();
      c.rect(i * 48, 0, 48, 48);
      c.clip();
      c.translate(i * 48 + 24, 39);
      paint(c, p, back, action, i / count);
      c.restore();
      sheet.add(i, 0, i * 48, 0, 48, 48);
    }
    sheet.refresh();
  }
  return { key, frame: Math.floor(count * phase) };
}

function paint(c: CanvasRenderingContext2D, p: Pose, back: boolean, action: Action, t: number) {
  const ink = '#392339',
    gold = '#efa24b',
    sun = '#ffe299',
    steel = '#a2b9c1',
    white = '#fff2cf',
    wood = '#9c5035',
    skin = '#efaa70';
  const [bright, cloth, dark] = p.side
    ? ['#ff9065', '#d54140', '#792c43']
    : ['#72d7ec', '#2484b5', '#284073'];
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
  // Stepped silhouette, with a one-pixel outline and top-left rim light.
  const box = (x: number, y: number, w: number, h: number, color: string, light: string) => {
    rect(x + 1, y, w - 2, h, ink);
    rect(x, y + 1, w, h - 2, ink);
    rect(x + 1, y + 1, w - 2, h - 2, color);
    rect(x + 2, y + 1, w - 4, 1, light);
    rect(x + 1, y + 2, 1, h - 4, light);
  };
  const role = p.unit,
    horse = role === 'cavalry',
    robe = role === 'healer',
    bow = role === 'archer',
    spear = role === 'spearman';
  const wave = Math.sin(t * Math.PI * 2),
    run = action === 'run',
    step = run ? Math.round(wave * 3) : 0;
  const punch = action === 'strike' ? Math.round(5 * Math.max(0, 1 - Math.abs(t - 0.48) * 3)) : 0;
  const bob = run
    ? -Math.abs(step)
    : action === 'hit'
      ? Math.round(3 * Math.sin(t * Math.PI))
      : Math.round(wave * 0.6);
  if (action === 'fall') {
    c.translate(-Math.round(13 * t), -3);
    c.rotate(Math.min(1, t * 1.65) * 1.5);
    c.translate(0, Math.round(t * 5));
  }
  if (role === 'catapult') {
    for (const x of [-12, 7]) {
      box(x, -21, 6, 20, wood, gold);
      for (let i = 0; i < 3; i++) rect(x + 1, -18 + i * 6 + ((step + 3) % 4), 4, 2, ink);
    }
    box(-9, -20, 18, 17, wood, gold);
    box(-10, -11, 20, 7, cloth, bright);
    for (const x of [-7, 4]) box(x, -24, 4, 20, wood, sun);
    const y = back ? -28 - punch : -17 + punch;
    box(-3, y, 6, 15, wood, gold);
    box(-6, y - 3, 12, 8, wood, gold);
    if (!punch) box(-4, y - 6, 8, 7, '#746173', steel);
    box(7, -31, 3, 16, wood, gold);
    rect(9, -30, 7, 6, ink);
    rect(9, -29, 6, 4, cloth);
    rect(9, -29, 5, 1, bright);
    return;
  }
  for (const sign of [-1, 1]) {
    const x = sign * (horse ? 6 : 4) - 3;
    box(x, -9 + Math.min(0, sign * step), 6, 9, horse ? '#763b32' : '#693841', wood);
  }
  c.translate(0, bob);
  if (horse) {
    box(-10, -18, 20, 15, wood, '#db8250');
    box(-11, -19, 22, 10, cloth, bright);
    if (back) {
      rect(-9, -12, 18, 6, wood);
      rect(-8, -12, 16, 1, gold);
    }
    if (back) box(-3 + step, -10, 6, 10, '#4e2932', wood);
    c.translate(0, -4);
  }
  box(-8, -18, 16, 14, dark, bright);
  rect(-6, -16, 12, 10, cloth);
  rect(-6, -7, 12, 2, gold);
  rect(-1, -15, 2, 8, bright);
  if (!back) {
    rect(-6, -11, 12, 2, ink);
    rect(-2, -12, 4, 4, gold);
    rect(-1, -11, 2, 2, sun);
  } else {
    rect(-5, -14, 2, 7, bright);
    rect(4, -14, 2, 8, dark);
  }
  for (const sign of [-1, 1]) {
    box(sign * 8 - 3, -18 + sign * step, 6, 9, cloth, bright);
    box(sign * 9 - 2, -13 + sign * step, 5, 5, skin, white);
  }
  const hood = bow || robe;
  box(-8, -26, 16, 12, hood ? dark : steel, hood ? bright : white);
  if (!back) {
    rect(-6, -21, 12, 6, ink);
    rect(-5, -21, 10, 4, skin);
    for (const x of [-4, 2]) rect(x, -20, 2, 2, ink);
    rect(-2, -17, 4, 2, '#874031');
  } else rect(-6, -20, 12, 4, hood ? cloth : '#627088');
  if (hood) {
    box(-6, -29, 12, 6, cloth, bright);
    rect(-6, -24, 12, 3, cloth);
  } else if (role === 'levy') {
    box(-9, -27, 18, 7, '#e99b64', white);
    rect(-7, -23, 14, 2, cloth);
  } else {
    box(-6, -29, 12, 6, steel, white);
    rect(-6, -25, 12, 3, steel);
    box(-9, -24, 18, 5, cloth, bright);
    rect(-2, -24, 4, 5, gold);
    rect(-1, -23, 2, 2, sun);
    box(-2, -32, 5, 5, gold, sun);
  }

  // Wrapped headcloth, helmet cheek pieces and a trailing sash.
  if (role === 'levy' || robe) {
    box(-9, -28, 18, 7, robe ? white : '#ffcf92', white);
    rect(-7, -24, 13, 1, skin);
    rect(-4, -25, 11, 1, skin);
    rect(-5, -28, 9, 2, white);
    box(-2, -25, 5, 5, gold, sun);
    rect(0, -23, 2, 2, cloth);
    if (robe) rect(-6, -14, 12, 2, white);
  } else if (bow) {
    box(-4, -31, 9, 5, dark, bright);
    rect(-5, -27, 9, 4, cloth);
    rect(-6, -25, 2, 3, bright);
    rect(-7, -22, 14, 1, gold);
  } else {
    rect(-5, -26, 10, 1, '#657891');
    rect(-3, -28, 3, 4, white);
    for (const x of [-7, 5]) rect(x, -19, 2, 4, '#546482');
  }
  if (back) {
    rect(-7, -18, 14, 2, dark);
    rect(-7, -18, 12, 1, bright);
    const drift = Math.round(wave * 2);
    for (let i = 0; i < 8; i++) {
      const x = -6 - Math.round((i * (4 + drift)) / 8);
      rect(x, -17 + i, 5, 1, ink);
      rect(x + 1, -17 + i, 3, 1, i < 6 ? cloth : gold);
    }
  }
  const hand = back ? 1 : -1;
  c.save();
  c.scale(hand, 1);
  c.translate(0, back ? -punch : punch);
  if (bow) {
    for (let i = -9; i <= 9; i++) {
      const x = 10 + Math.round(4 * (1 - (i * i) / 81));
      rect(x - 1, i - 15, 3, 2, ink);
      rect(x, i - 15, 1, 1, gold);
    }
    rect(10, -23, 1, 17, white);
    if (back) {
      box(-8, -17, 6, 11, wood, gold);
      for (const x of [-8, -5]) rect(x, -20, 2, 6, sun);
    }
  } else if (robe || spear) {
    box(10, -26, 3, 23, wood, gold);
    if (robe) {
      box(7, -29, 9, 9, '#159183', '#63ffd4');
      rect(10, -27, 3, 4, white);
    } else {
      box(9, -32, 5, 10, steel, white);
      rect(11, -34, 1, 9, white);
      rect(8, -24, 7, 2, gold);
    }
  } else {
    c.translate(10, -12);
    c.rotate(0.32 + punch * (back ? -0.18 : 0.36));
    box(-2, -15, 5, 15, steel, white);
    rect(-3, -3, 8, 2, gold);
    rect(0, -1, 2, 4, wood);
  }
  c.restore();
  if (role === 'swordsman' || spear) {
    const x = -hand * 10;
    for (let y = -7; y <= 7; y++) {
      const r = Math.floor(Math.sqrt(52 - y * y));
      rect(x - r, -9 + y, 2 * r + 1, 1, ink);
      if (Math.abs(y) < 7) rect(x - r + 1, -9 + y, 2 * r - 1, 1, y < 0 ? sun : gold);
      if (Math.abs(y) < 5) rect(x - r + 3, -9 + y, 2 * r - 5, 1, y < 0 ? cloth : dark);
    }
    box(x - 2, -11, 5, 5, gold, sun);
  }
  if (horse && !back) {
    for (const x of [-5, 3]) box(x, -20, 4, 8, wood, gold);
    box(-6, -17, 13, 13, wood, gold);
    rect(-4, -14, 9, 2, cloth);
    for (const x of [-4, 3]) rect(x, -12, 2, 2, ink);
    box(-4, -9, 9, 6, '#77403b', skin);
  }
}
