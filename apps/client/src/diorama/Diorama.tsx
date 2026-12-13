import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import { destroyGame } from '../ui/gameLife.ts';
import { loadTsAssets, PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { kitBanner, kitPanel, kitText, setKitText, prepareKit, COLORS } from '../ui/kit/index.ts';
import { castle } from './castle.ts';
import { worker, boat } from './life.ts';
import { palm, quarry, farm, timber } from './sites.ts';
import { terrain } from './terrain.ts';
import { WALK_POSES, WIND_POSES, porterAt, pose } from './motion.ts';

const landmarks = [
  {
    key: 'castle',
    x: 99,
    y: 190,
    size: 120,
    name: 'قصر المملكة',
    note: 'من البوابة بيبدأ طريق المزرعة والورشة',
  },
  { key: 'quarry', x: 38, y: 78, size: 60, name: 'المحجر', note: 'الرافعة بترفع الحجر من بين الصخور' },
  { key: 'farm', x: 42, y: 311, size: 70, name: 'مزرعة القمح', note: 'تابع العامل من الحقل لحد باب القصر' },
  { key: 'timber', x: 149, y: 309, size: 65, name: 'ورشة الخشب', note: 'الجذوع متخزّنة جنب الطريق للمملكة' },
] as const;
type Place = (typeof landmarks)[number];
type Painter = (c: CanvasRenderingContext2D, frame: number) => void;

class Region extends Phaser.Scene {
  constructor(
    private w: number,
    private h: number,
    private dpr: number,
  ) {
    super('region');
  }
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  private elapsed = 0;
  private readonly animateWorld: ((seconds: number) => void)[] = [];

  preload() {
    loadTsAssets(this, { groups: ['ui'] });
  }
  private paint(key: string, width: number, height: number, draw: Painter, frames = 1) {
    for (let i = 0; i < frames; i++) {
      const texture = this.textures.createCanvas(key + i, width, height);
      if (!texture) throw new Error('Duplicate texture: ' + key);
      const c = texture.context;
      c.save();
      draw(c, i);
      c.restore();
      texture.refresh();
    }
  }
  create() {
    const { w, h } = this;
    this.cameras.main.setOrigin(0, 0).setZoom(this.dpr);
    prepareKit(this);
    const scale = Math.min(w / 240, (h - 100) / 315);
    const left = (w - 240 * scale) / 2;
    const top = Math.round((h - 100 - 315 * scale) / 2 + 8);
    const world = this.add.container(left, top).setScale(scale);
    const height = Math.ceil(h / scale) + 4;
    const offset = Math.ceil(top / scale) + 1;
    this.paint('land', 240, height, (c) => terrain(c, height, offset));
    world.add(this.add.image(0, -offset, 'land0').setOrigin(0));
    this.paint('castle', 128, 128, castle, WIND_POSES);
    this.paint('boat', 48, 48, boat, WIND_POSES);
    this.paint('worker', 24, 24, worker, WALK_POSES);
    this.paint('quarry', 64, 64, quarry, 9);
    this.paint('farm', 64, 64, farm, WIND_POSES);
    this.paint('palm', 64, 64, palm);
    this.paint('timber', 64, 64, timber);
    const sprite = (key: string, x: number, y: number, size: number) => {
      const img = this.add
        .image(x, y, key + '0')
        .setOrigin(0.5, 1)
        .setDisplaySize(size, size);
      world.add(img);
      return img;
    };
    const shadow = (x: number, y: number, width: number, depth: number) => {
      const e = this.add.ellipse(x, y, width, depth, 0x24451b, 0.42);
      world.add(e);
      return e;
    };
    for (let i = 0; i < 33; i++) {
      const y = (i * height) / 33 - offset;
      const x = 205 + ((i * 17) % 32);
      const wave = this.add.rectangle(x, y, 2 + (i % 5), 1, 0xdafdf1);
      world.add(wave);
      this.animateWorld.push((t) => {
        const phase = t * 1.9 + i * 7;
        wave.x = x + 2 * Math.sin(phase);
        wave.alpha = 0.43 + 0.25 * Math.cos(phase);
      });
    }
    const sail = sprite('boat', 219, 80, 38);
    this.animateWorld.push((t) => {
      sail.setTexture('boat' + pose(t / 1.6, WIND_POSES));
      sail.y = 90 + 42 * Math.sin(t * 0.21);
      sail.x = 218 + 2 * Math.cos(sail.y / 17);
    });
    for (const [x, y, size] of [
      [133, 63, 47],
      [163, 78, 33],
      [18, 164, 35],
      [181, 185, 28],
      [43, 364, 39],
      [66, 369, 27],
      [155, 369, 36],
      [17, -7, 34],
      [171, 1, 32],
    ] as const) {
      if (y > 315 && top + 370 * scale > h - 99) continue;
      if (y < 2 && top < 112) continue;
      shadow(x + 4, y - 2, size * 0.65, 6);
      sprite('palm', x, y, size);
    }
    const marker = this.add.graphics();
    world.add(marker);
    let current: Place | undefined;
    const display = (place?: Place) => {
      current = place;
      marker.clear();
      if (place) {
        marker
          .lineStyle(3, 0x6f461d)
          .strokeEllipse(place.x, place.y - 1, place.size * 1.06, 17)
          .lineStyle(1.5, 0xffdf71)
          .strokeEllipse(place.x, place.y - 1, place.size * 1.06, 17);
      }
      setKitText(title, place?.name ?? 'استكشف المملكة');
      setKitText(note, place?.note ?? 'المس القصر أو أي موقع على الخريطة');
    };
    for (const place of landmarks) {
      const { key, x, y, size } = place;
      shadow(x + 4, y - 5, size * 0.91, size * 0.19);
      const img = sprite(key, x, y, size).setInteractive({ useHandCursor: true });
      img.on('pointerup', () => display(current === place ? undefined : place));
      if (key === 'castle')
        this.animateWorld.push((t) => img.setTexture('castle' + pose(t / 1.2, WIND_POSES)));
      if (key === 'quarry')
        this.animateWorld.push((t) =>
          img.setTexture('quarry' + Math.round(4 - 4 * Math.cos((t * Math.PI) / 2))),
        );
      if (key === 'farm') this.animateWorld.push((t) => img.setTexture('farm' + pose(t / 2, WIND_POSES)));
    }
    for (const i of [0, 1] as const) {
      const shade = shadow(0, 0, 15, 4);
      const person = sprite('worker', 0, 0, 21);
      this.animateWorld.push((t) => {
        const { x, y, flip, frame, rise } = porterAt(t, i);
        person
          .setPosition(x, y - rise)
          .setFlipX(flip)
          .setTexture('worker' + frame);
        shade.setPosition(x + 1, y - 1);
      });
    }
    kitBanner(this, w / 2, 37, 340, 'مملكة النيل', 'blue', 33).setScale(0.64);
    kitPanel(this, 4, h - 96, w - 8, 96);
    const title = kitText(this, w / 2, h - 62, 'استكشف المملكة', {
      align: 'center',
      size: 25,
      font: 'display',
      color: COLORS.ink,
    });
    const note = kitText(this, w / 2, h - 32, 'المس القصر أو أي موقع على الخريطة', {
      align: 'center',
      size: 14,
      bold: true,
      color: COLORS.ink,
    });
    this.input.on('pointerup', (_p: Phaser.Input.Pointer, objects: Phaser.GameObjects.GameObject[]) => {
      if (!objects.length && current) display();
    });
    for (const fn of this.animateWorld) fn(2.7);
  }
  override update(_time: number, delta: number) {
    if (this.still.matches) return;
    this.elapsed += Math.min(delta, 80);
    for (const fn of this.animateWorld) fn(2.7 + this.elapsed / 1000);
  }
}

export default function Diorama() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (stopped) return;
      const h = el.clientHeight,
        w = Math.min(el.clientWidth, Math.floor(((h - 100) * 240) / 315));
      if (w <= 0) return;
      destroyGame(game);
      const dpr = Math.min(2, Math.ceil(window.devicePixelRatio));
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: new Region(w, h, dpr),
        banner: false,
        audio: { noAudio: true },
        ...PIXEL_ART_CONFIG,
        roundPixels: false,
        scale: { mode: Phaser.Scale.NONE, width: w * dpr, height: h * dpr },
      });
      game.canvas.style.cssText = 'width:' + w + 'px;height:' + h + 'px;display:block;margin:auto';
    };
    const observer = new ResizeObserver(start);
    void Promise.allSettled([
      document.fonts.load('bold 14px Cairo', 'المملكة'),
      document.fonts.load('25px Lalezar', 'المملكة'),
    ]).then(() => {
      if (!stopped) observer.observe(el);
    });
    return () => {
      stopped = true;
      observer.disconnect();
      destroyGame(game);
    };
  }, []);
  return <div ref={host} dir="ltr" style={{ height: '100%', maxWidth: 480, margin: 'auto' }} />;
}
