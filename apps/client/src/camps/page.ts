/** The camps on one page: how many tries he has, the four camps and what each pays, and the chests that wait. */
import type Phaser from 'phaser';
import { CAMPS, campSetup, type CampOffer, type CampGoal, type ChestView } from '@mamalik/shared';
import { foeArt, kindArt } from '../beast/den/camp.ts';
import { arDigits } from '../digits.ts';
import { countdown } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { COLORS, kitButton, kitPanel, setKitText } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import type { CampsHost } from './host.ts';
import { askRoad } from './expeditionPage.ts';
import { cross, resources, sayOn } from './draw.ts';
import { backText, GOALS, KINDS, goods, holdsText, triesText } from './words.ts';

const WIDTH = 390;
const PICTURES: Record<CampGoal, string> = {
  convoy: kindArt('pen'),
  shields: foeArt('chief'),
  swarm: foeArt('raider'),
  carts: kindArt('pen'),
};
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
    // Short phones: everything still fits above the edge.
    const ROW = h > 760 ? 96 : 88;
    const STEP = ROW + (h > 760 ? 3 : 1);
    let used = false;
    let word = message;
    const box = scene.add.container(0, 0);
    const parts: { rows: Phaser.GameObjects.Container; ticks: (() => void)[] } = {
      rows: scene.add.container(0, 0),
      ticks: [],
    };
    const text = sayOn(scene);
    box.add(scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.72).setOrigin(0).setInteractive());
    box.add(text(WIDTH / 2, 34, 'المعسكرات', 34, COLORS.cream, { display: true }));
    box.add([
      ...cross(scene, () => {
        if (used) return;
        used = true;
        play('tap');
        host.close();
      }),
      parts.rows,
    ]);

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
          text(WIDTH - 100, y + ROW * 0.35, GOALS[c.goal].name, 23, COLORS.ink, {
            display: true,
            align: 'start',
          }),
        );
        if (gone) {
          const back = text(WIDTH - 100, y + ROW * 0.68, ' ', 16, '#7a4a2c', { align: 'start' });
          row.add(back);
          parts.ticks.push(() => {
            const words = `كسبته النهارده. بيرجع بعد ${countdown((c.backAt ?? 0) - gameNow())}`;
            if (back.text !== words) setKitText(back, words);
            if (gameNow() >= (c.backAt ?? 0) + 1500) again();
          });
        } else resources(scene, row, WIDTH - 100, y + ROW * 0.68, c.pays);
        const tag = scene.add.graphics();
        tag
          .fillStyle(gone || poor ? 0x8a7a68 : 0xa32a20, 1)
          .fillRoundedRect(32, y + ROW * 0.65 - 14.5, 92, 29, 10);
        row.add([
          tag,
          text(78, y + ROW * 0.65 - 0.5, triesText(c.tries), 16, COLORS.cream),
          text(78, y + ROW * 0.33, KINDS[c.kind], 16, '#7a4a2c'),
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

      let foot = top + camps.length * STEP;
      const line = (name: string, more: string, label: string | null, go: () => void) => {
        const y = foot;
        foot += 89;
        put(kitPanel(scene, 10, y, WIDTH - 20, 88, 'paper'));
        put(text(WIDTH - 32, y + 31, name, 20, COLORS.ink, { display: true, align: 'start' }));
        const t = text(WIDTH - 32, y + 59, more, 15, '#7a4a2c', { align: 'start', width: label ? 225 : 320 });
        put(t);
        if (label)
          put(kitButton(scene, { x: 82, y: y + 44, w: 108, h: 64, label, color: 'blue', onTap: go }));
        return t;
      };
      const [chest, ...more] = host.chests();
      if (chest)
        line(
          chest.from === 'expedition'
            ? 'صندوق البعثة'
            : more.length
              ? `معاك ${arDigits(more.length + 1)} صناديق`
              : 'معاك صندوق',
          holdsText(chest.holds),
          'افتح',
          () => void unlock(chest),
        );
      const trip = host.expedition();
      if (trip) {
        const wait = trip.away?.backAt ?? trip.nextAt;
        const t = line(
          trip.away ? 'البعثة في الطريق' : trip.nextAt && trip.last ? backText(trip.last) : 'البعثة',
          wait === null ? 'ابعت جنود يرجعوا بصندوق' : ' ',
          wait === null ? 'ابعت' : null,
          () => void leave(trip.prize),
        );
        if (wait !== null)
          parts.ticks.push(() => {
            const left = countdown(wait - gameNow());
            const words = trip.away ? `بيرجعوا بعد ${left}` : `تقدر تبعت تاني بعد ${left}`;
            if (t.text !== words) setKitText(t, words);
            if (gameNow() >= wait + 1500) again();
          });
      }
      if (!chest)
        put(
          text(
            WIDTH / 2,
            foot + 14,
            `اكسب بـ${triesText(tries.untilChest)} كمان وهيتملى لك صندوق`,
            16,
            COLORS.cream,
          ),
        );
      const note = text(WIDTH / 2, Math.min(h - 16, foot + (chest ? 14 : 40)), ' ', 16, '#ffd9a8', {
        width: 360,
      });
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
    const leave = async (prize: number) => {
      if (used || asking) return;
      used = true;
      play('tap');
      word = await askRoad(scene, h, host, prize);
      used = false;
      if (box.active) draw();
    };
    let opening = false;
    const unlock = async (chest: ChestView) => {
      if (opening || used) return;
      opening = true;
      let opened = false;
      try {
        await host.openChest(chest.id);
        play('win');
        opened = true;
      } catch (err) {
        play('error');
        word = host.problem(err);
      }
      await host.refresh().catch(() => undefined);
      if (opened) {
        const left = host.chests().find((c) => c.id === chest.id);
        word = left ? 'دخل اللي المخزن شاله، والباقي مستنيك' : `دخل المخزن: ${goods(chest.holds)}`;
      }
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
