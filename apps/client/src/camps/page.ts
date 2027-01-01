/** The camps on one page: how many tries he has, the four camps and what each pays, and the chests that wait. */
import type Phaser from 'phaser';
import {
  CAMPS,
  STOCK_RESOURCES,
  campSetup,
  type CampOffer,
  type CampGoal,
  type ChestView,
  type StockCost,
} from '@mamalik/shared';
import { foeArt, kindArt } from '../beast/den/camp.ts';
import { arDigits } from '../digits.ts';
import { countdown } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { RESOURCE_ICONS } from '../ui/gameArt.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import type { CampsHost } from './host.ts';
import { GOALS, KINDS, goods, triesText } from './words.ts';

const WIDTH = 390;
const ROW = 96;
const PICTURES: Record<CampGoal, string> = {
  convoy: kindArt('pen'),
  shields: foeArt('chief'),
  swarm: foeArt('raider'),
  carts: kindArt('pen'),
};
/** The next row begins here. */
const STEP = ROW + 3;
const culls = (c: CampOffer): number => CAMPS.stages.swarm[c.kind].cull;
export const ruleOf = (c: Pick<CampOffer, 'goal' | 'kind'>): string =>
  GOALS[c.goal].rule.replace('#', arDigits(culls(c as CampOffer)));

/** Comes back with the camp he goes to. */
export function chooseCamp(
  scene: Phaser.Scene,
  h: number,
  host: CampsHost,
  message: string,
): Promise<CampOffer> {
  return new Promise((go) => {
    let used = false;
    let word = message;
    const box = scene.add.container(0, 0);
    const parts: { rows: Phaser.GameObjects.Container; ticks: (() => void)[] } = {
      rows: scene.add.container(0, 0),
      ticks: [],
    };
    const text = (
      x: number,
      y: number,
      s: string,
      size: number,
      color: string,
      o: { display?: boolean; align?: 'start' | 'center'; width?: number } = {},
    ) => {
      const t = kitText(scene, x, y, s, {
        size,
        color,
        align: o.align ?? 'center',
        ...(o.width ? { width: o.width } : {}),
        ...(o.display ? { font: 'display' as const } : { bold: true }),
      });
      // Room for the dots under the last letters.
      if (!o.display) t.setPadding(0, 0, 0, 5);
      return t;
    };
    box.add(scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.72).setOrigin(0).setInteractive());
    box.add(text(WIDTH / 2, 34, 'المعسكرات', 34, COLORS.cream, { display: true }));
    const shut = scene.add.zone(34, 34, 60, 56).setInteractive({ useHandCursor: true });
    shut.on('pointerdown', () => {
      if (used) return;
      used = true;
      play('tap');
      host.close();
    });
    const cross = scene.add.graphics();
    cross.fillStyle(0xa32a20, 1).fillCircle(34, 34, 19).lineStyle(2, 0xf2c14e, 1).strokeCircle(34, 34, 19);
    cross.lineStyle(4, 0xfff3d6, 1).lineBetween(27, 27, 41, 41).lineBetween(41, 27, 27, 41);
    box.add([cross, shut, parts.rows]);

    /** Icon and number, from the right; gives back where the next one may begin. */
    const prize = (into: Phaser.GameObjects.Container, x: number, y: number, a: StockCost): void => {
      const have = STOCK_RESOURCES.filter((r) => (a[r] ?? 0) > 0);
      const every = have.length === STOCK_RESOURCES.length;
      let at = x;
      const put = (r: (typeof STOCK_RESOURCES)[number], size: number) => {
        const im = scene.add.image(at - size / 2, y, RESOURCE_ICONS[r]);
        into.add(im.setScale(size / Math.max(im.width, im.height)));
        at -= size + 3;
      };
      if (every) {
        for (const r of have) put(r, 23);
        const t = text(at - 2, y, arDigits(a[have[0] ?? 'food'] ?? 0), 18, COLORS.ink, { align: 'start' });
        into.add(t);
        return;
      }
      for (const r of have) {
        put(r, 28);
        const t = text(at - 2, y, arDigits(a[r] ?? 0), 19, COLORS.ink, { align: 'start' });
        into.add(t);
        at -= t.width + 12;
      }
    };

    if (host.corridors) {
      const { corridors } = host;
      // Beside the camps: they take the same tries.
      box.add(
        kitButton(scene, {
          x: WIDTH / 2,
          y: h - 38,
          w: 230,
          label: 'دهاليز القدرات',
          color: 'blue',
          onTap: () => {
            if (used) return;
            used = true;
            corridors();
          },
        }),
      );
    }

    const draw = () => {
      const view = host.view();
      parts.rows.removeAll(true);
      parts.ticks = [];
      if (!view) return;
      const { tries, camps } = view;
      const put = (o: Phaser.GameObjects.GameObject) => parts.rows.add(o);
      const pips = scene.add.graphics();
      const gap = 24;
      const from = WIDTH / 2 + (gap * (tries.most - 1)) / 2;
      for (let i = 0; i < tries.most; i++) {
        pips.fillStyle(0x2a1206, 1).fillCircle(from - i * gap, 74, 9);
        pips.fillStyle(i < tries.amount ? 0xf2c14e : 0x6a5140, 1).fillCircle(from - i * gap, 74, 6.5);
      }
      put(pips);
      const left = text(WIDTH / 2, 99, ' ', 16, COLORS.cream);
      put(left);
      parts.ticks.push(() => {
        const wait = tries.nextAt === null ? '' : ` · واحدة كمان بعد ${countdown(tries.nextAt - gameNow())}`;
        const words = `معاك ${arDigits(tries.amount)} من ${arDigits(tries.most)}${wait}`;
        if (left.text !== words) setKitText(left, words);
        if (tries.nextAt !== null && gameNow() >= tries.nextAt + 1500) again();
      });

      const top = 118;
      camps.forEach((c, i) => {
        const y = top + i * STEP;
        const row = scene.add.container(0, 0);
        const gone = c.backAt !== null;
        const poor = !gone && tries.amount < c.tries;
        row.add(kitPanel(scene, 10, y, WIDTH - 20, ROW, 'paper'));
        const im = scene.add.image(WIDTH - 56, y + ROW / 2, PICTURES[c.goal]);
        const two = c.goal === 'carts';
        im.setScale((two ? 44 : 58) / Math.max(im.width, im.height));
        row.add(im);
        if (two) {
          im.setPosition(WIDTH - 48, y + ROW / 2 + 12);
          row.add(scene.add.image(WIDTH - 66, y + ROW / 2 - 12, PICTURES.carts).setScale(im.scaleX));
        }
        row.add(
          text(WIDTH - 100, y + 34, GOALS[c.goal].name, 23, COLORS.ink, { display: true, align: 'start' }),
        );
        if (gone) {
          const back = text(WIDTH - 100, y + 66, ' ', 16, '#7a4a2c', { align: 'start' });
          row.add(back);
          parts.ticks.push(() => {
            const words = `كسبته النهارده. بيرجع بعد ${countdown((c.backAt ?? 0) - gameNow())}`;
            if (back.text !== words) setKitText(back, words);
            if (gameNow() >= (c.backAt ?? 0) + 1500) again();
          });
        } else prize(row, WIDTH - 100, y + 65, c.pays);
        const tag = scene.add.graphics();
        tag.fillStyle(gone || poor ? 0x8a7a68 : 0xa32a20, 1).fillRoundedRect(32, y + 48, 92, 29, 10);
        row.add([
          tag,
          text(78, y + 62, triesText(c.tries), 16, COLORS.cream),
          text(78, y + 33, KINDS[c.kind], 16, '#7a4a2c'),
        ]);
        const hit = scene.add
          .zone(WIDTH / 2, y + ROW / 2, WIDTH - 20, ROW)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (used) return;
          if (gone || poor) {
            play('error');
            word = gone ? 'المعسكر الجامد مرة واحدة في اليوم' : `محتاج ${triesText(c.tries)}`;
            scene.tweens.add({ targets: row, x: 5, duration: 45, yoyo: true, repeat: 2 });
            tell();
            return;
          }
          used = true;
          play('tap');
          clock.remove();
          scene.tweens.add({ targets: box, alpha: 0, duration: 160, onComplete: () => box.destroy() });
          go(c);
        });
        row.add(hit);
        if (gone || poor) row.setAlpha(0.72);
        put(row);
      });

      const foot = top + camps.length * STEP + 4;
      const [chest, ...more] = host.chests();
      if (chest) {
        const y = foot;
        put(kitPanel(scene, 10, y, WIDTH - 20, 88, 'paper'));
        put(
          text(
            WIDTH - 32,
            y + 32,
            more.length ? `معاك ${arDigits(more.length + 1)} صناديق` : 'معاك صندوق',
            20,
            COLORS.ink,
            {
              display: true,
              align: 'start',
            },
          ),
        );
        put(text(WIDTH - 32, y + 60, goods(chest.holds), 15, COLORS.ink, { align: 'start', width: 225 }));
        put(
          kitButton(scene, {
            x: 76,
            y: y + 42,
            w: 108,
            label: 'افتح',
            color: 'blue',
            onTap: () => void unlock(chest),
          }),
        );
      } else
        put(
          text(
            WIDTH / 2,
            foot + 16,
            `اكسب بـ${triesText(tries.untilChest)} كمان وهيتملى لك صندوق`,
            16,
            COLORS.cream,
          ),
        );
      const note = text(
        WIDTH / 2,
        Math.min(h - (host.corridors ? 76 : 18), foot + (chest ? 104 : 44)),
        ' ',
        16,
        '#ffd9a8',
        {
          width: 350,
        },
      );
      put(note);
      tell = () => {
        if (word) setKitText(note, word);
      };
      tell();
      for (const t of parts.ticks) t();
    };
    let tell: () => void = () => undefined;
    let asking = false;
    const again = () => {
      if (asking || used) return;
      asking = true;
      void host.refresh().finally(() => {
        asking = false;
        if (!used && box.active) draw();
      });
    };
    let opening = false;
    const unlock = async (chest: ChestView) => {
      if (opening || used) return;
      opening = true;
      try {
        await host.openChest(chest.id);
        play('win');
        word = `دخل المخزن: ${goods(chest.holds)}`;
      } catch (err) {
        play('error');
        word = host.problem(err);
      }
      await host.refresh().catch(() => undefined);
      opening = false;
      if (!used && box.active) draw();
    };
    const clock = scene.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => parts.ticks.forEach((t) => t()),
    });
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 200 });
  });
}

/** For the place behind the page, before anything counts. */
export const preview = (c: Pick<CampOffer, 'goal' | 'kind'>, army: Parameters<typeof campSetup>[2]) =>
  campSetup(c.goal, c.kind, army, {} as Parameters<typeof campSetup>[3]);
