/** Where the expedition leaves from, and by which road: what each costs, and what it may bring. */
import type Phaser from 'phaser';
import {
  EXPEDITION,
  EXPEDITION_ROADS,
  FINDS,
  expeditionPays,
  type ExpeditionRoad,
  type Find,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitButton, kitPanel } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import { cross, resources, sayOn } from './draw.ts';
import type { CampsHost } from './host.ts';
import { FIND_NAMES, ROAD_NAMES } from './words.ts';

const WIDTH = 390;
const CARD = 212;
const percent = (n: number) => arDigits(`${Math.round(n * 100)}%`);

/** Comes back with a word for the page before it: they left, or nothing. */
export function askRoad(scene: Phaser.Scene, h: number, host: CampsHost, prize: number): Promise<string> {
  return new Promise((done) => {
    let used = false;
    let busy = false;
    let word = '';
    let at = 0;
    const say = sayOn(scene);
    const lands = host.lands();
    const box = scene.add.container(0, 0);
    const end = (message: string) => {
      used = true;
      box.destroy();
      done(message);
    };
    box.add(scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 1).setOrigin(0).setInteractive());
    box.add(say(WIDTH / 2, 34, 'البعثة', 34, COLORS.cream, { display: true }));
    box.add(
      cross(scene, () => {
        if (used || busy) return;
        play('tap');
        end('');
      }),
    );
    box.add(
      say(WIDTH / 2, 72, `بيغيبوا ${arDigits(EXPEDITION.hours)} ساعات، وبيرجعوا بصندوق`, 16, COLORS.cream),
    );
    const body = scene.add.container(0, 0);
    box.add(body);

    const send = async (road: ExpeditionRoad) => {
      const land = lands[at];
      if (used || busy || !land) return;
      const need = EXPEDITION.roads[road].soldiers;
      if (land.soldiers < need) {
        play('error');
        word = `محتاج ${arDigits(need)} جندي في إقليم واحد`;
        draw();
        return;
      }
      busy = true;
      play('confirm');
      try {
        await host.send(land.id, road);
        await host.refresh().catch(() => undefined);
        if (!used && box.active) end('البعثة طلعت');
      } catch (err) {
        play('error');
        word = host.problem(err);
        busy = false;
        if (!used && box.active) draw();
      }
    };

    const card = (road: ExpeditionRoad, y: number) => {
      const r = EXPEDITION.roads[road];
      const dead = Math.round(r.soldiers * r.dies);
      body.add(kitPanel(scene, 10, y, WIDTH - 20, CARD, 'paper'));
      body.add(say(358, y + 36, ROAD_NAMES[road], 24, COLORS.ink, { display: true, align: 'start' }));
      body.add(
        say(
          358,
          y + 65,
          `${arDigits(r.soldiers)} جندي، ${dead ? `${arDigits(dead)} منهم مش هيرجعوا` : 'كلهم بيرجعوا'}`,
          16,
          dead ? '#a32a20' : '#14716a',
          { align: 'start' },
        ),
      );
      FINDS.forEach((f: Find, i) => {
        const x = 312 - i * 117;
        const g = scene.add.graphics();
        g.fillStyle(f === 'treasure' ? 0xf2c14e : 0xe2cfa4, f === 'treasure' ? 0.6 : 1);
        g.fillRoundedRect(x - 54, y + 82, 108, 52, 9);
        const each = expeditionPays(road, f, prize).food ?? 0;
        body.add([
          g,
          say(x, y + 96, `${FIND_NAMES[f]} ${percent(r.finds[f].chance)}`, 14, '#6a3f22'),
          say(x, y + 119, arDigits(each), 20, COLORS.ink),
        ]);
      });
      body.add(say(358, y + 150, 'من كل مورد', 13, '#7a4a2c', { align: 'start' }));
      body.add(say(358, y + 176, 'الزاد', 16, COLORS.ink, { align: 'start' }));
      resources(scene, body, 312, y + 176, r.costs);
      body.add(
        kitButton(scene, {
          x: 86,
          y: y + 168,
          w: 124,
          h: 60,
          label: 'ابعت',
          color: road === 'safe' ? 'blue' : 'red',
          onTap: () => void send(road),
        }),
      );
    };

    const draw = () => {
      body.removeAll(true);
      const land = lands[at];
      const y = 112;
      const g = scene.add.graphics();
      g.fillStyle(0x3a2010, 1).fillRoundedRect(10, y - 24, WIDTH - 20, 48, 10);
      g.lineStyle(2, 0xd9a441, 1).strokeRoundedRect(10, y - 24, WIDTH - 20, 48, 10);
      body.add(g);
      body.add(
        say(
          WIDTH / 2,
          y,
          land ? `من ${land.name}: ${arDigits(land.soldiers)} جندي` : 'مفيش إقليم فيه جنود',
          17,
          COLORS.cream,
          { width: 250 },
        ),
      );
      if (lands.length > 1)
        for (const side of [-1, 1] as const) {
          const x = WIDTH / 2 + side * 158;
          g.fillStyle(0xf2c14e, 1).fillTriangle(x + side * 9, y, x - side * 7, y - 11, x - side * 7, y + 11);
          const hit = scene.add.zone(x, y, 54, 48).setInteractive({ useHandCursor: true });
          hit.on('pointerdown', () => {
            if (used || busy) return;
            play('tap');
            // Right to left: the next one is on the left.
            at = (at - side + lands.length) % lands.length;
            word = '';
            draw();
          });
          body.add(hit);
        }
      EXPEDITION_ROADS.forEach((road, i) => card(road, 146 + i * (CARD + 8)));
      const foot = 146 + 2 * (CARD + 8) + 18;
      body.add(
        say(
          WIDTH / 2,
          Math.min(h - 22, foot),
          word || 'مكانهم في الإقليم محجوز لحد ما يرجعوا',
          16,
          '#ffd9a8',
          {
            width: 350,
          },
        ),
      );
    };
    draw();
  });
}
