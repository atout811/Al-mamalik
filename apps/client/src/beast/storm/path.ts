/** The way to the beast: five steps on one page, from the bottom up. How far the player came is remembered here. */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import { STAGES, SAYS } from './words.ts';
import { STORM } from './storm.ts';

const WIDTH = 390;
const KEY = 'storm-path';
export const LAST = STAGES.length - 1;

/** Steps that are behind him; with `?all` in the address every step is open. */
export function wayDone(): number {
  try {
    return Math.max(0, Math.min(STAGES.length, Number(localStorage.getItem(KEY)) || 0));
  } catch {
    return 0;
  }
}
export function keepWay(done: number): void {
  try {
    localStorage.setItem(KEY, String(Math.max(wayDone(), done)));
  } catch {
    // He starts from the door next time.
  }
}
export const wayOpen = (done: number): number =>
  new URLSearchParams(location.search).has('all') ? LAST : Math.min(LAST, done);

/** Where each step lies, in shares of the room between the title and the paper. */
const AT = [
  [0.27, 0.93],
  [0.7, 0.75],
  [0.29, 0.56],
  [0.7, 0.38],
  [0.44, 0.12],
] as const;
/** What stands on each step. */
const PICTURES = [kindArt('barricade'), foeArt('raider'), kindArt('pen'), foeArt('chief'), 'beast-body'];

export function choosePath(
  scene: Phaser.Scene,
  h: number,
  before: number,
  /** The place behind the page follows the choice. */
  onChange: (n: number) => void,
): Promise<number> {
  return new Promise((go) => {
    const done = wayDone();
    const open = wayOpen(done);
    let at = Math.min(before, open);
    let used = false;
    const box = scene.add.container(0, 0);
    const paper = h - 238;
    const top = 92;
    const spots = AT.map(([x, y]) => ({ x: x * WIDTH, y: top + 30 + y * (paper - top - 82) }));
    const way = scene.add.graphics();
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, 0x0e1230, 0.72).setOrigin(0).setInteractive(),
      kitText(scene, WIDTH / 2, 40, SAYS.path, {
        size: 34,
        font: 'display',
        color: COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      }),
      way,
    ]);
    // Stones on the ground from one step to the next.
    spots.slice(1).forEach((b, i) => {
      const a = spots[i] as { x: number; y: number };
      const n = 7;
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * 9;
        way.fillStyle(0x2a1206, 0.9).fillEllipse(x, y, 15, 10);
        way.fillStyle(i < done ? 0xf2c14e : 0x7d86b8, 1).fillEllipse(x, y - 1, 11, 7);
      }
    });
    const nodes = spots.map(({ x, y }, i) => {
      const r = i === LAST ? 48 : 33;
      const shut = i > open;
      const back = scene.add.graphics();
      const im = scene.add.image(0, 0, PICTURES[i] as string);
      im.setScale(((i === LAST ? 1.72 : 1.42) * r) / Math.max(im.width, im.height));
      if (shut) im.setTint(0x3a4474).setAlpha(0.75);
      const mark = kitText(scene, r * 0.8, -r * 0.72, i < done ? '✓' : arDigits(i + 1), {
        size: 17,
        bold: true,
        color: COLORS.cream,
        align: 'center',
      });
      const badge = scene.add.graphics();
      badge.fillStyle(0x2a1206, 1).fillCircle(r * 0.8, -r * 0.72, 14);
      badge
        .fillStyle(i < done ? 0x1f7a52 : shut ? 0x4a5278 : 0xa32a20, 1)
        .fillCircle(r * 0.8, -r * 0.72, 11.5);
      const name = kitText(scene, 0, r + 14, STAGES[i]?.name ?? '', {
        size: 17,
        font: 'display',
        color: shut ? '#a9b2dc' : COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      });
      const hit = scene.add.zone(0, 6, r * 2 + 24, r * 2 + 30).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (used || i === at) return;
        if (shut) {
          play('error');
          scene.tweens.add({ targets: node, x: x + 5, duration: 45, yoyo: true, repeat: 2 });
          return;
        }
        at = i;
        play('tap');
        onChange(i);
        draw();
      });
      const node = scene.add.container(x, y, [back, im, badge, mark, name, hit]);
      box.add(node);
      return { back, r, shut };
    });
    box.add(kitPanel(scene, 12, paper, WIDTH - 24, 226, 'paper'));
    const line = (y: number, size: number, color: string, display = false) => {
      const t = kitText(scene, WIDTH / 2, paper + y, ' ', {
        size,
        color,
        align: 'center',
        width: WIDTH - 60,
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
      // Room for the dots under the last letters.
      if (!display) t.setPadding(0, 0, 0, 5);
      box.add(t);
      return t;
    };
    const title = line(32, 27, COLORS.ink, true);
    const goal = line(68, 17, COLORS.ink);
    const rule = line(110, 17, '#23429a');
    const draw = () => {
      const words = STAGES[at];
      if (!words) return;
      setKitText(title, words.name);
      setKitText(goal, words.goal.replace('#', arDigits(STORM.stages[at]?.cull ?? 0)));
      setKitText(rule, words.rule);
      nodes.forEach(({ back, r, shut }, i) => {
        const on = i === at;
        back.clear();
        if (on) back.fillStyle(0x9fc4ff, 0.35).fillCircle(0, 0, r + 10);
        back.fillStyle(0x2a1206, 1).fillCircle(0, 0, r + 3);
        back.fillStyle(shut ? 0x262d55 : on ? 0xfff3d6 : 0xe2cda4, 1).fillCircle(0, 0, r);
        back.lineStyle(3, on ? 0xffd257 : shut ? 0x4a5278 : 0xb9822e, 1).strokeCircle(0, 0, r);
      });
    };
    box.add(
      kitButton(scene, {
        x: WIDTH / 2,
        y: paper + 176,
        w: 190,
        label: 'رتّب الجيش',
        color: 'red',
        onTap: () => {
          if (used) return;
          used = true;
          scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
          go(at);
        },
      }),
    );
    onChange(at);
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
