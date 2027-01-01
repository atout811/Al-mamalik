/** Which upgrade he saves for. */
import type Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import { countdown } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { COLORS } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import { cross, resources, sayOn } from './draw.ts';
import { goalUnit, percentOf, pinGoal, pinnable, savedFor } from './goal.ts';
import type { CampsHost } from './host.ts';
import { unitName } from './words.ts';

const WIDTH = 390;

export function askGoal(scene: Phaser.Scene, h: number, host: CampsHost): Promise<void> {
  return new Promise((done) => {
    const say = sayOn(scene);
    const box = scene.add.container(0, 0);
    const end = () => {
      play('tap');
      box.destroy();
      done();
    };
    box.add(scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 1).setOrigin(0).setInteractive());
    box.add(say(WIDTH / 2, 34, 'هدفك', 34, COLORS.cream, { display: true }));
    box.add(cross(scene, end));
    box.add(say(WIDTH / 2, 72, 'اختار ترقية، وكل معسكر هيقولك هيقرّبك قد إيه', 16, COLORS.cream));
    const { rows, have } = host.upgrades();
    const list = pinnable(rows);
    const step = Math.min(88, (h - 110) / Math.max(1, list.length));
    const pinned = goalUnit();
    list.forEach((r, i) => {
      const y = 96 + i * step;
      const tall = step - 6;
      const g = scene.add.graphics();
      g.fillStyle(0xf4e4c4, 1).fillRoundedRect(12, y, WIDTH - 24, tall, 12);
      g.lineStyle(3, r.unit === pinned ? 0x1f8a70 : 0xb98a3c, 1);
      g.strokeRoundedRect(12, y, WIDTH - 24, tall, 12);
      const token = drawFighterToken(scene, r.unit, r.level, { r: 22, badge: false });
      token.setPosition(WIDTH - 46, y + tall / 2 + 2);
      const row = scene.add.container(0, 0, [
        g,
        token,
        say(WIDTH - 82, y + tall * 0.3, `${unitName(r.unit)} لمستوى ${arDigits(r.toLevel)}`, 18, COLORS.ink, {
          align: 'start',
        }),
        say(
          62,
          y + tall * 0.3,
          r.state === 'running'
            ? 'شغالة'
            : r.opensAt
              ? `بعد ${countdown(r.opensAt - gameNow())}`
              : arDigits(`${percentOf(savedFor(r.cost, have))}%`),
          16,
          r.opensAt ? '#a32a20' : '#14716a',
        ),
      ]);
      resources(scene, row, WIDTH - 82, y + tall * 0.7, r.cost, 0.8);
      const hit = scene.add
        .zone(WIDTH / 2, y + tall / 2, WIDTH - 24, tall)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        pinGoal(r.unit);
        end();
      });
      row.add(hit);
      box.add(row);
    });
  });
}
