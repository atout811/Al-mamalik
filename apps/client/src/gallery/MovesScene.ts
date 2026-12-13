import Phaser from 'phaser';
import {
  kitBanner,
  kitPanel,
  kitText,
  setKitText,
  prepareKit,
  kitButton,
  playerColor,
} from '../ui/kit/index.ts';
import { loadTsAssets } from '../ui/tsAssets.ts';
import { drawGround } from './ground.ts';

import { clipsFor, drawAction } from './actions.ts';
import { guardPose, guardMoves } from './guardMotion.ts';
import { moves as horseMoves, horsePose } from './horseMotion.ts';
import { frames, roles } from './atlas.ts';

export class MovesScene extends Phaser.Scene {
  constructor(
    private w: number,
    private h: number,
    private dpr: number,
  ) {
    super('riderMoves');
  }
  private tick?: (delta: number) => void;
  preload() {
    loadTsAssets(this, { groups: ['ui'] });
  }
  create() {
    const { w, h } = this;

    const params = new URLSearchParams(location.search);
    const role =
      roles.find((u) => u === params.get('unit')) ?? (params.has('sword') ? 'swordsman' : 'cavalry');
    const sword = role === 'swordsman';
    const foot = role !== 'cavalry' && role !== 'catapult';
    const names = {
      swordsman: 'السياف',
      cavalry: 'الفارس',
      archer: 'الرامي',
      healer: 'المعالج',
      levy: 'المجند',
      spearman: 'الرمّاح',
      catapult: 'المنجنيق',
    };
    const moves = clipsFor(role);
    const fallback = moves[0] ?? guardMoves[0];
    this.cameras.main.setOrigin(0, 0).setZoom(this.dpr).setBackgroundColor('#382619');
    prepareKit(this);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let playing = !reduce.matches,
      all = true,
      index = 0,
      time = 0,
      distance = 0,
      speed = 1,
      team = 0;
    const top = Math.min(w * 0.88, h - 366),
      scale = top / 160;
    const world = this.add.container((w - 240 * scale) / 2, 0).setScale(scale);
    const ground = this.textures.createCanvas('course', 240, 160);
    const texture = this.textures.createCanvas('rider', 128, 88);
    if (!ground || !texture) throw Error('Missing rider canvas');
    drawGround(ground.context);
    ground.refresh();
    world.add(this.add.image(0, 0, 'course').setOrigin(0));
    const road = [0, 1].map(() => {
      const strip = this.add.image(0, 0, 'course').setOrigin(0).setCrop(0, 108, 240, 29);
      world.add(strip);
      return strip;
    });
    const shadow = this.add.ellipse(121, 122, 63, 7, 0x482315, 0.42);
    const hero = this.add
      .image(120, 121, 'rider')
      .setOrigin(0.5, 78 / 88)
      .setScale(1.44);
    const fx = this.add.graphics();
    world.add([shadow, hero, fx]);
    kitBanner(this, w / 2, 35, 372, 'حركات ' + names[role], 'blue', 35).setScale(0.64);
    const title = kitText(this, w / 2, top - 22, '', {
      align: 'center',
      bold: true,
      size: 18,
      stroke: '#372319',
      color: '#fff4ce',
    });
    kitPanel(this, 2, top, w - 4, h - top);
    const y = (v: number) => top + (v * (h - top)) / 370;
    const btn = (x: number, v: number, width: number, label: string, tap: () => void, red = false) =>
      kitButton(this, {
        x,
        y: y(v),
        w: width / 0.54,
        h: 92,
        label,
        onTap: tap,
        color: red ? 'red' : 'blue',
      }).setScale(0.54);
    const col = (i: number, n: number) => w - 14 - ((i + 0.5) * (w - 28)) / n;
    const buttons = moves.map(([, name], i) =>
      btn(col(i % 4, 4), 47 + Math.floor(i / 4) * 56, (w - 40) / 4, name, () => {
        index = i;
        time = 0;
        all = false;
        playing = !reduce.matches;
        refresh();
      }),
    );
    const marker = this.add.rectangle(0, 0, 45, 3, 0x985d1d);
    const auto = btn(
      col(0, 2),
      164,
      (w - 40) / 2,
      'عرض الكل',
      () => {
        index = 0;
        time = 0;
        playing = true;
        all = true;
        refresh();
      },
      true,
    );
    const rate = btn(col(1, 2), 164, (w - 40) / 2, '', () => {
      speed = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : speed === 0.25 ? 2 : 1;
      refresh();
    });
    const info = kitText(this, w / 2, y(206), '', { size: 14, bold: true, align: 'center' });
    const step = (d: number) => {
      playing = false;
      all = false;
      const [, , duration, stepLength] = moves[index] ?? fallback;
      distance = (distance + 240 + (d * stepLength * 1.44) / frames) % 240;
      time = (((Math.floor((time * frames) / duration + 1e-7) + d + frames) % frames) * duration) / frames;
      refresh();
    };
    btn(col(0, 3), 248, (w - 38) / 3, 'التالي', () => step(1));
    const play = btn(
      w / 2,
      248,
      (w - 38) / 3,
      '',
      () => {
        if (
          !playing &&
          index === moves.length - 1 &&
          time >= ((moves[7] ?? fallback)[2] * (frames - 1)) / frames
        )
          time = 0;
        playing = !playing;
        refresh();
      },
      true,
    );
    btn(col(2, 3), 248, (w - 38) / 3, 'السابق', () => step(-1));
    btn(w * 0.29, 312, w * 0.44, 'ديوان الجند', () => location.assign('?gallery&unit=' + role));
    const rings = Array.from({ length: 4 }, (_, i) => {
      const x = w * 0.9 - i * w * 0.117;
      const ring = this.add.circle(x, y(312), 18, 0x41231b);
      this.add.circle(x, y(312), 14, playerColor(i)).setStrokeStyle(2, 0xffefbd);
      this.add
        .zone(x, y(312), w * 0.116, 44)
        .setInteractive({ useHandCursor: true })
        .on('pointerup', () => {
          team = i;
          refresh();
        });
      return ring;
    });
    let last = -1;
    const render = () => {
      const [move, , duration] = moves[index] ?? fallback;
      const frame = Math.floor((time * frames) / duration + 1e-7) % frames;
      road.forEach((s, i) => (s.x = i * 240 - (distance % 240)));
      if (frame === last) return;
      last = frame;
      const p = frame / frames;
      const m =
        role === 'cavalry'
          ? horsePose((horseMoves[index] ?? horseMoves[0])[0], p)
          : guardPose(
              move === 'trot' || move === 'cast' || move === 'heal' || move === 'ready' || move === 'shoot'
                ? 'idle'
                : move,
              p,
            );
      const c = texture.context;
      c.clearRect(0, 0, 128, 88);
      c.save();
      c.translate(32, 20);
      drawAction(c, role, '#' + playerColor(team).toString(16).padStart(6, '0'), move, p);
      c.restore();
      texture.refresh();
      hero.x = role !== 'cavalry' ? 120 : 120 + 9 * m.strike - 4 * m.wind - 7 * m.hit;
      shadow.x = hero.x + 2;
      shadow.scaleX = foot ? 0.58 + m.fall * 0.88 : 1 + m.fall * 0.35;
      fx.clear();
      if (m.running || m.fall > 0) {
        for (let j = 0; j < 8; j++) {
          const q = m.running ? (p + j * 0.125) % 1 : (p - 0.43) * 2.2 - j * 0.018;
          if (q <= 0 || q >= 1) continue;
          fx.fillStyle(j % 2 ? 0xffe1a0 : 0xc68e42, 0.7 * (1 - q)).fillRect(
            hero.x - 22 - q * 42,
            121 - Math.sin(q * Math.PI) * (4 + (j % 4)),
            3 + (j % 3),
            2,
          );
        }
      }
      if ((role === 'swordsman' || role === 'cavalry') && move === 'strike' && p > 0.25 && p < 0.55) {
        const a = sword ? -1.75 + 2.25 * m.strike : -1.74 + 2.65 * m.strike;
        fx.lineStyle(3, 0xfff6bb, 0.86 * (1 - Math.max(0, p - 0.4) * 6))
          .beginPath()
          .arc(hero.x + (sword ? 24 : 15), sword ? 84 : 78, sword ? 50 : 42, a - 0.85, a, false)
          .strokePath();
      }
      if ((move === 'block' && p > 0.3 && p < 0.53) || (move === 'hit' && p > 0.06 && p < 0.29)) {
        const q = (p - (move === 'block' ? 0.3 : 0.06)) / 0.23;
        const spark = move === 'block' ? 150 : 113;
        for (let i = 0; i < 9; i++) {
          const a = (i * 2 * Math.PI) / 9;
          fx.lineStyle(2, 0xffe27a, 1 - q).lineBetween(
            spark + q * 15 * Math.cos(a),
            77 + q * 15 * Math.sin(a),
            spark + (6 + q * 15) * Math.cos(a),
            77 + (6 + q * 15) * Math.sin(a),
          );
        }
      }
      if (!playing) setKitText(info, 'فريم ' + (frame + 1) + ' من ' + frames);
    };
    const refresh = () => {
      const item = moves[index] ?? fallback;
      const choice = buttons[index];
      if (choice) marker.setPosition(choice.x, choice.y + 25);
      setKitText(title, item[1]);
      rings.forEach((r, i) => (r.visible = i === team));
      rate.setLabel('السرعة  × ' + speed);
      play.setLabel(playing ? 'وقّف' : 'شغّل');
      auto.setLabel(all ? 'من الأول' : 'عرض الكل');
      if (playing)
        setKitText(
          info,
          all ? 'عرض الكل  •  ' + (index + 1) + ' من ' + moves.length : 'حركة واحدة  •  ' + frames + ' فريم',
        );
      last = -1;
      render();
    };
    const preference = () => {
      if (reduce.matches) {
        playing = false;
        refresh();
      }
    };
    reduce.addEventListener('change', preference);
    this.events.once('shutdown', () => reduce.removeEventListener('change', preference));
    this.tick = (delta) => {
      if (!playing) return;
      const [move, , duration, length, repeats] = moves[index] ?? fallback;
      const dt = (Math.min(64, delta) * speed) / 1000;
      distance = (distance + (dt * length * 1.44) / duration) % 240;
      time += dt;
      if (time >= duration * (all ? repeats : 1)) {
        if (move === 'fall') {
          playing = false;
          time = (duration * (frames - 1)) / frames;
          all = false;
        } else {
          time -= duration * (all ? repeats : 1);
          if (all) index++;
        }
        refresh();
      } else render();
    };
    refresh();
  }
  override update(_time: number, delta: number) {
    this.tick?.(delta);
  }
}
