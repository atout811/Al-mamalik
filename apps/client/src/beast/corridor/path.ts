/** The way to the beast: five steps on one page, from the bottom up, and the doors of the one he stands before. */
import type Phaser from 'phaser';
import { CORRIDOR, type Door, type DoorKind, type DoorView, type StockCost } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { NAMES } from '../turns/words.ts';
import type { WalkHost } from './host.ts';
import { BEAST_STAGE as LAST, wayOf } from './corridor.ts';
import type { Look } from './look.ts';

const WIDTH = 390;

const GOODS = { food: 'أكل', wood: 'خشب', stone: 'حجر', iron: 'حديد', gold: 'دهب' } as const;
/** A prize in a few words: the same of every kind, or all of it in one. */
export function prizeText(prize: StockCost): string {
  const all = Object.entries(prize).filter(([, n]) => n > 0) as [keyof typeof GOODS, number][];
  const [first] = all;
  if (!first) return '';
  return all.length === 1 ? `${arDigits(first[1])} ${GOODS[first[0]]}` : `${arDigits(first[1])} من كل مورد`;
}
export const triesText = (n: number): string =>
  n === 1 ? 'محاولة' : n === 2 ? 'محاولتين' : `${arDigits(n)} محاولات`;
const DOOR: Record<DoorKind, string> = { risk: 'باب الخطر', need: 'باب الخزنة', hero: 'باب البطل' };
const doorText = (d: Door): string =>
  d.kind === 'risk'
    ? 'ضربتهم أقوى، بس أوفر لك.'
    : d.kind === 'need'
      ? 'الجايزة كلها من أكتر مورد ناقصك.'
      : d.hero
        ? `${NAMES[d.hero]} هنا أقوى من العادي.`
        : '';

/** Where each step lies, in shares of the room between the title and the paper. */
const AT = [
  [0.27, 0.93],
  [0.7, 0.75],
  [0.29, 0.56],
  [0.7, 0.38],
  [0.44, 0.12],
] as const;

export interface Way {
  readonly stage: number;
  readonly door: DoorKind | null;
}
export function choosePath(
  scene: Phaser.Scene,
  h: number,
  host: WalkHost,
  look: Look,
  /** The place behind the page follows the choice. */
  onChange: (n: number) => void,
): Promise<Way> {
  return new Promise((go) => {
    const done = host.stage();
    const left = host.open();
    const reach = host.trial?.all ? LAST : Math.min(LAST, done);
    // In a season nobody goes back to a stage that is behind him; on the trial page he may.
    const mayGo = (i: number) => (host.trial ? i <= reach : i === reach);
    let at = left ?? reach;
    const doors: readonly DoorView[] = host.doors();
    let door = 0;
    let used = false;
    const box = scene.add.container(0, 0);
    const many = doors.length > 1 && left === null;
    const tall = host.trial ? 226 : many ? 306 : 264;
    const paper = h - tall - 12;
    const top = 92;
    /** Too little room between the steps for a name under each: then only where he stands, and at the end. */
    const tight = (paper - top - 76) * 0.19 < 52;
    const small = tight ? 0.82 : 1;
    const spots = AT.map(([x, y]) => ({ x: x * WIDTH, y: top + 26 + y * (paper - top - 76) }));
    const way = scene.add.graphics();
    const tries = host.tries();
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, look.shade, 0.72).setOrigin(0).setInteractive(),
      kitText(scene, WIDTH / 2, 36, look.path, {
        size: 34,
        font: 'display',
        color: COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      }),
      way,
    ]);
    if (tries !== null)
      box.add(
        kitText(scene, WIDTH / 2, 70, tries ? `معاك ${triesText(tries)}` : 'محاولاتك خلصت', {
          size: 17,
          bold: true,
          color: tries ? '#ffe27a' : '#ffb9a0',
          align: 'center',
          stroke: '#2a1206',
        }),
      );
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
      const r = (i === LAST ? 48 : 33) * small;
      // Its day has not come: it is dark, and says which day it is.
      const later = i >= reach && left === null && host.opensIn(i) !== null;
      const shut = i > reach || later;
      const back = scene.add.graphics();
      const im = scene.add.image(0, 0, look.pictures[i] as string);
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
      const name = kitText(scene, 0, r + 14, look.stages[i]?.name ?? '', {
        size: 17,
        font: 'display',
        color: shut ? '#a9b2dc' : COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      });
      name.setVisible(!tight || i === at || i === LAST);
      const hit = scene.add.zone(0, 6, r * 2 + 24, r * 2 + 30).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (used || i === at) return;
        if (!mayGo(i)) {
          play('error');
          scene.tweens.add({ targets: node, x: x + 5, duration: 45, yoyo: true, repeat: 2 });
          return;
        }
        at = i;
        play('tap');
        onChange(i);
        draw();
      });
      const day: Phaser.GameObjects.GameObject[] = [];
      if (later) {
        const plate = scene.add.graphics();
        plate.fillStyle(0x2a1206, 1).fillRoundedRect(-27, r * 0.52 - 12, 54, 24, 10);
        plate.lineStyle(1.5, 0xffd257, 1).strokeRoundedRect(-27, r * 0.52 - 12, 54, 24, 10);
        day.push(
          plate,
          kitText(scene, 0, r * 0.52, `يوم ${arDigits(CORRIDOR.opensOn[i] ?? 1)}`, {
            size: 15,
            bold: true,
            color: '#ffe27a',
            align: 'center',
          }),
        );
      }
      const node = scene.add.container(x, y, [back, im, badge, mark, ...day, name, hit]);
      box.add(node);
      return { back, r, shut };
    });
    box.add(kitPanel(scene, 12, paper, WIDTH - 24, tall, 'paper'));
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
    const title = line(30, 27, COLORS.ink, true);
    const goal = line(host.trial ? 62 : 60, 17, COLORS.ink);
    const rule = line(host.trial ? 100 : many ? 90 : 102, 17, '#23429a');
    const ways = scene.add.container(0, 0);
    box.add(ways);
    const what = line(host.trial ? 140 : many ? 175 : 140, 16, COLORS.ink);
    const pays = line(host.trial ? 140 : many ? 199 : 146, 17, '#14716a');
    /** Two doors side by side; a stage with one way in shows none. */
    const drawDoors = () => {
      ways.removeAll(true);
      if (!many) return;
      doors.forEach((d, i) => {
        const x = WIDTH / 2 + (0.5 - i) * 164;
        const y = paper + 135;
        const on = i === door;
        const g = scene.add.graphics();
        g.fillStyle(0x2a1206, 1).fillRoundedRect(x - 78, y - 26, 156, 52, 12);
        g.fillStyle(on ? 0x23429a : 0xe2cda4, 1).fillRoundedRect(x - 75, y - 23, 150, 46, 10);
        if (on) g.lineStyle(3, 0xffd257, 1).strokeRoundedRect(x - 77, y - 25, 154, 50, 11);
        const hit = scene.add.zone(x, y, 160, 56).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (used || door === i) return;
          door = i;
          play('tap');
          draw();
        });
        ways.add([
          g,
          kitText(scene, x, y, d.kind ? DOOR[d.kind] : '', {
            size: 20,
            font: 'display',
            color: on ? COLORS.cream : COLORS.ink,
            align: 'center',
          }),
          hit,
        ]);
      });
    };
    let button: ReturnType<typeof kitButton> | null = null;
    const drawButtons = (can: boolean) => {
      button?.destroy();
      const y = paper + tall - 52;
      button = kitButton(scene, {
        x: WIDTH / 2 + (host.back ? 66 : 0),
        y,
        w: host.back ? 180 : 190,
        label: left !== null ? 'كمّل' : 'رتّب الجيش',
        color: can ? 'red' : 'grey',
        onTap: () => {
          if (used) return;
          if (!can) {
            play('error');
            return;
          }
          used = true;
          scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
          go({ stage: at, door: doors[door]?.kind ?? null });
        },
      });
      box.add(button);
    };
    const draw = () => {
      const words = look.stages[at];
      if (!words) return;
      const d = doors[door];
      // A fight he is in the middle of is open, whatever the day.
      const wait = left !== null ? null : host.opensIn(at);
      const own = host.trial ? false : done > LAST;
      setKitText(title, words.name);
      setKitText(goal, words.goal.replace('#', arDigits(wayOf(look.power).numbers.stages[at]?.cull ?? 0)));
      setKitText(rule, left !== null ? 'المعركة دي لسه مفتوحة. هتكمّل من مكانك.' : words.rule);
      drawDoors();
      const cost = tries !== null && d && left === null ? d.tries : 0;
      setKitText(
        what,
        own
          ? 'القدرة معاك لآخر الموسم.'
          : wait
            ? at === LAST
              ? `الوحش بيظهر ${wait}.`
              : `المرحلة دي بتفتح ${wait}.`
            : d && left === null
              ? doorText(d) || ' '
              : ' ',
      );
      const prize = d && left === null && cost ? prizeText(d.prize) : '';
      setKitText(pays, cost && !own ? `بـ${triesText(cost)}${prize ? `، والجايزة ${prize}` : ''}` : ' ');
      drawButtons(!own && !wait && (tries === null || cost <= tries));
      nodes.forEach(({ back, r, shut }, i) => {
        const on = i === at;
        back.clear();
        if (on) back.fillStyle(0x9fc4ff, 0.35).fillCircle(0, 0, r + 10);
        back.fillStyle(0x2a1206, 1).fillCircle(0, 0, r + 3);
        back.fillStyle(shut ? 0x262d55 : on ? 0xfff3d6 : 0xe2cda4, 1).fillCircle(0, 0, r);
        back.lineStyle(3, on ? 0xffd257 : shut ? 0x4a5278 : 0xb9822e, 1).strokeCircle(0, 0, r);
      });
    };
    if (host.back) {
      const { back } = host;
      box.add(
        kitButton(scene, {
          x: WIDTH / 2 - 98,
          y: paper + tall - 52,
          w: 128,
          label: 'الخريطة',
          color: 'blue',
          onTap: () => {
            if (used) return;
            used = true;
            back();
          },
        }),
      );
    }
    onChange(at);
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
