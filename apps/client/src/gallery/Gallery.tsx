import { MovesScene } from './MovesScene.ts';
import Phaser from 'phaser';
import { useEffect, useRef } from 'react';
import { BATTLE_SIM } from '@mamalik/shared';
import { destroyGame } from '../ui/gameLife.ts';
import {
  PLAYER_FACTIONS,
  UNIT_DEFS,
  loadTsAssets,
  PIXEL_ART_CONFIG,
  unitTexture,
  spriteForUnit,
} from '../ui/tsAssets.ts';
import {
  kitBanner,
  kitPanel,
  kitText,
  setKitText,
  prepareKit,
  COLORS,
  kitButton,
  playerColor,
} from '../ui/kit/index.ts';
import { cavalryFrameKey, ensureCavalryArt } from '../ui/cavalryArt.ts';
import { ensureCatapultArt, catapultIconKey } from '../ui/catapultArt.ts';
import { arenaLayout } from '../arena/layout.ts';
import { formationLayout } from '../formation/layout.ts';
import { drawGround } from './ground.ts';

import { baseline, frames, gait, soldierAtlas, stepDistance, loopDistance, type Role } from './atlas.ts';
import { MAMLUK_FRAMES, mamlukWarriorTexture } from './mamlukTexture.ts';

// Swordsman trial: the Tiny Swords warrior with a Mamluk pass ('mamluk') or the first study ('study').
type Look = 'mamluk' | 'study';

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new RangeError('Missing gallery item ' + index);
  return item;
}
const roster = [
  ['swordsman', 'سياف'],
  ['cavalry', 'فارس'],
  ['levy', 'مجند'],
  ['spearman', 'رمّاح'],
  ['archer', 'رامي'],
  ['healer', 'معالج'],
  ['catapult', 'منجنيق'],
] as const;
const speeds = [1, 1.5, 2, 0.25, 0.5];
class GalleryScene extends Phaser.Scene {
  constructor(
    private w: number,
    private h: number,
    private dpr: number,
  ) {
    super('gallery');
  }
  private tick?: (dt: number) => void;
  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'units'],
      factions: PLAYER_FACTIONS,
      anims: ['run'],
      arrows: false,
    });
    loadTsAssets(this, {
      groups: ['units'],
      units: ['lancer'],
      anims: ['idle'],
      arrows: false,
      factions: PLAYER_FACTIONS,
    });
  }
  create() {
    const { w, h } = this;
    this.cameras.main.setOrigin(0, 0).setZoom(this.dpr).setBackgroundColor('#382619');
    prepareKit(this);
    const params = new URLSearchParams(location.search);
    const trial = params.has('trial');
    const first = trial || params.has('first');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const requested = roster.findIndex(([id]) => id === params.get('unit'));
    let playing = !reduced.matches,
      speed = 0,
      selected = requested >= 0 ? requested : params.has('rider') ? 1 : 0,
      faction = 0,
      pair = requested < 0 && !params.has('sword'),
      distance = 0;
    const top = Math.min(w * 0.735, h - 392);
    const scale = Math.max(w / 240, top / 160);
    const world = this.add.container((w - 240 * scale) / 2, top - 160 * scale).setScale(scale);
    const ground = this.textures.createCanvas('bank', 240, 160);
    if (!ground) throw new Error('Duplicate bank texture');
    drawGround(ground.context);
    ground.refresh();
    world.add(this.add.image(0, 0, 'bank').setOrigin(0));
    const road = [0, 1].map(() => {
      const strip = this.add.image(0, 0, 'bank').setOrigin(0).setCrop(0, 108, 240, 29);
      world.add(strip);
      return strip;
    });
    const glints = Array.from({ length: 18 }, (_, i) => {
      const s = this.add.rectangle(9 + i * 13, 14 + ((i * 13) % 27), 2 + (i % 4), 1, 0xe3fffb);
      world.add(s);
      return s;
    });
    kitBanner(this, w / 2, 34, 358, 'ديوان الجند', 'blue', 36).setScale(0.64);
    const label = (x: number, y: number, value: string, size = 14, light = false) =>
      kitText(this, x, y, value, {
        size,
        align: 'center',
        bold: true,
        ...(light ? { color: COLORS.cream, stroke: '#382115' } : {}),
      });
    const positions = [w * 0.72, w * 0.28];
    const headings = positions.map((x) => label(x, top - 22, '', 16, true));
    const base = top - 39 * scale;
    const shadows = positions.map((x) => this.add.ellipse(x + 3, base, 55, 10, 0x503619, 0.44));
    const actors = positions.map((x) => this.add.image(x, base, 'bank'));
    const rider = this.add.image(at(positions, 1), base, 'bank').setOrigin(0.5, 0.66).setVisible(false);
    // Swordsman trial: hero (new) | sharp first pass | Tiny Swords, side by side.
    const trioX = [w * 0.82, w * 0.18];
    const studyShadow = this.add.ellipse(w / 2 + 3, base, 21 * scale, 10, 0x503619, 0.44);
    const study = this.add.image(w / 2, base, 'bank');
    const studyHeading = label(w / 2, top - 22, 'الحاد', 16, true);
    const height = h - top;
    const y = (v: number) => top + (v * height) / 400;
    kitPanel(this, 2, top, w - 4, height);
    const row = (i: number, n: number, pad = 18) => w - pad - ((i + 0.5) * (w - 2 * pad)) / n;
    const rule = (v: number) => this.add.rectangle(w / 2, y(v), w - 52, 1, 0x946332, 0.48);
    const sizes = [
      ['الخريطة', 38],
      ['التشكيل', formationLayout(w, h).figure],
      ['المعركة', arenaLayout(w, h, BATTLE_SIM.board, true, true).figure],
    ] as const;
    const samples = sizes.map(([name, size], i) => {
      const x = row(i, 3);
      label(x, y(77), name + '  ' + Math.round(size));
      return this.add.image(x, y(60), 'bank');
    });
    rule(94);
    const slots = roster.map(([, name], i) => {
      const x = row(i, 7, 15);
      const bg = this.add
        .rectangle(x, y(136), (w - 35) / 7, height * 0.17, 0xb87528, 0.25)
        .setStrokeStyle(2, 0x95531f);
      const icon = this.add.image(x, y(122), 'bank');
      label(x, y(156), name, 12);
      this.add
        .zone(x, y(136), (w - 30) / 7, height * 0.18)
        .setInteractive({ useHandCursor: true })
        .on('pointerup', () => {
          selected = i;
          pair = false;
          refresh();
        });
      return { bg, icon };
    });
    rule(178);
    const rings = PLAYER_FACTIONS.map((_, i) => {
      const x = row(i, 4, w * 0.25),
        cy = y(205);
      const ring = this.add.circle(x, cy, 19, 0x623916);
      this.add.circle(x, cy, 15, playerColor(i)).setStrokeStyle(2, 0xffe7ac);
      this.add
        .zone(x, cy, 44, 44)
        .setInteractive({ useHandCursor: true })
        .on('pointerup', () => {
          faction = i;
          refresh();
        });
      return ring;
    });
    label(w * 0.825, y(205), 'المملكة');
    const mark = label(0, y(205), '◆', 15, true);
    const button = (
      x: number,
      v: number,
      width: number,
      title: string,
      action: () => void,
      primary = false,
    ) =>
      kitButton(this, {
        x,
        y: y(v),
        w: width / 0.56,
        h: 94,
        label: title,
        color: primary ? 'red' : 'blue',
        onTap: action,
      }).setScale(0.56);
    const movesButton = button(w * 0.69, 259, w * 0.51, 'حركات الفارس', () =>
      location.assign('?gallery&moves&unit=' + at(roster, selected)[0]),
    );
    const mode = button(w * 0.69, 259, w * 0.51, '', () => {
      pair = !pair;

      refresh();
    });
    const rate = button(w * 0.235, 259, w * 0.33, '', () => {
      speed = (speed + 1) % speeds.length;
      refresh();
    });
    const status = label(w / 2, y(302), '');
    const play = button(
      w / 2,
      352,
      w * 0.29,
      '',
      () => {
        playing = !playing;
        refresh();
      },
      true,
    );
    const roleAt = (index: number) => at(roster, index)[0];
    const companion = () => (selected === 0 ? 1 : 0);
    const step = (direction: 1 | -1) => {
      playing = false;
      distance = stepDistance(distance, roleAt(selected), direction);
      render();
      play.setLabel('شغّل');
    };
    button(row(0, 3), 352, w * 0.29, 'التالي', () => step(1));
    button(row(2, 3), 352, w * 0.29, 'السابق', () => step(-1));

    const nativeHeight = (role: Role) => (role === 'cavalry' ? 54 : role === 'catapult' ? 44 : 40);
    const paint = (
      img: Phaser.GameObjects.Image,
      role: Role,
      size: number,
      portrait = false,
      look: Look = trial ? 'mamluk' : 'study',
      original = false,
    ) => {
      if (role === 'swordsman' && look === 'mamluk') {
        tsFrames.add(img);
        img
          .setTexture(mamlukWarriorTexture(this, at(PLAYER_FACTIONS, faction)), 0)
          .setOrigin(0.5, 0.68)
          .setScale(size / 72);
        return;
      }
      tsFrames.delete(img);
      const key = soldierAtlas(
        this,
        role,
        '#' + playerColor(faction).toString(16).padStart(6, '0'),
        portrait,
        first || original,
      );
      img
        .setTexture(key, 0)
        .setOrigin(0.5, baseline)
        .setScale(size / (role === 'swordsman' && !first && !original ? 50 : nativeHeight(role)));
    };
    const tsFrames = new Set<Phaser.GameObjects.Image>();
    const pose = (img: Phaser.GameObjects.Image, frame: number) =>
      img.setFrame(tsFrames.has(img) ? Math.floor((frame * MAMLUK_FRAMES) / frames) : frame);
    const legacyUnit = (role: Role) => (role === 'levy' ? 'pawn' : spriteForUnit(role));
    const main = at(actors, 0),
      other = at(actors, 1);
    const render = () => {
      const role = roleAt(selected);
      const frame = gait(distance, role);
      for (const s of samples) pose(s, frame);
      pose(main, frame);
      if (study.visible) pose(study, frame);
      if (pair) pose(other, gait(distance, roleAt(companion())));
      else if (role === 'swordsman' && !first) pose(other, frame);
      else if (role === 'cavalry') {
        const key = cavalryFrameKey(at(PLAYER_FACTIONS, faction), Math.floor((frame * 5) / frames));
        if (other.texture.key !== key) other.setTexture(key);
      } else if (role !== 'catapult') {
        const unit = legacyUnit(role);
        other.setFrame(Math.floor((frame * UNIT_DEFS[unit].anims.run.frames) / frames));
      }
      if (!playing) setKitText(status, 'فريم  ' + (frame + 1) + ' من ' + frames);
      road.forEach(
        (s, i) => (s.x = 240 * i - ((distance * (!first && !pair && role === 'swordsman' ? 1.35 : 1)) % 240)),
      );
      glints.forEach((s, i) => (s.alpha = 0.45 + 0.32 * Math.sin((distance * Math.PI) / 30 + i)));
    };
    const refresh = () => {
      const f = at(PLAYER_FACTIONS, faction);
      const role = roleAt(selected);
      rings.forEach((r, i) => (r.visible = i === faction));
      mark.x = at(rings, faction).x;
      slots.forEach(({ icon, bg }, i) => {
        bg.visible = i === selected;
        paint(icon, roleAt(i), i === 6 ? 27 : i === 1 ? 34 : i === 3 ? 23 : 28, true);
        icon.y = y(141);
      });
      sizes.forEach(([, size], i) => paint(at(samples, i), role, size));
      rider.visible = !pair && role === 'cavalry';
      const trio = trial && !pair && role === 'swordsman';
      for (const item of [study, studyShadow, studyHeading]) item.setVisible(trio);
      if (trio) paint(study, role, nativeHeight(role) * scale, false, 'study');
      actors.forEach((img, i) => {
        const x = at(trio ? trioX : positions, i);
        img.x = x;
        at(shadows, i).x = x + 3;
        at(headings, i).x = x;
        const index = i && pair ? companion() : selected;
        const id = roleAt(index);
        const comparing = !pair && id === 'swordsman' && !first;
        const size = comparing ? 54 * scale : nativeHeight(id) * scale;
        at(shadows, i).displayWidth = (id === 'cavalry' ? 42 : id === 'catapult' ? 49 : 21) * scale;
        // Pack sheets contain a baked shadow. Only procedural sprites need a contact ellipse.
        at(shadows, i).visible =
          pair || !i ? !(trial && id === 'swordsman') : id === 'cavalry' || id === 'catapult';
        if (comparing) {
          at(shadows, i).visible = true;
          paint(img, id, size, false, 'study', i === 1);
        } else if (pair || !i) paint(img, id, size);
        else if (id === 'cavalry') {
          ensureCavalryArt(this, f);
          img
            .setTexture(cavalryFrameKey(f, 0))
            .setOrigin(0.5, 0.86)
            .setScale((size * 0.73) / 38);
          rider.setTexture(unitTexture(f, 'lancer', 'idle'), 0).setScale((size * 0.39) / 76);
          rider.y = base - size * 0.34;
        } else if (id === 'catapult') {
          ensureCatapultArt(this, f);
          img
            .setTexture(catapultIconKey(f))
            .setOrigin(0.5, 1)
            .setScale(size / img.height);
        } else {
          const unit = legacyUnit(id);
          img
            .setTexture(unitTexture(f, unit, 'run'), 0)
            .setOrigin(0.5, unit === 'lancer' ? 0.64 : 0.68)
            .setScale((size / 76) * (unit === 'lancer' ? 0.65 : 1));
        }
        setKitText(
          at(headings, i),
          pair ? at(roster, index)[1] : trio ? (i ? 'القديم' : 'الجديد') : i ? 'الحالي' : 'الجديد',
        );
      });
      movesButton.visible = !first && !pair;
      movesButton.setLabel('حركات ' + at(roster, selected)[1]);
      mode.visible = !movesButton.visible;
      mode.setLabel(pair ? 'قارن ' + at(roster, selected)[1] : 'مع ' + (companion() ? 'الفارس' : 'السياف'));
      rate.setLabel('× ' + at(speeds, speed));
      play.setLabel(playing ? 'وقّف' : 'شغّل');
      if (playing)
        setKitText(status, (role === 'catapult' ? 'دوران العجل' : 'دورة المشي') + '  •  ' + frames + ' فريم');
      render();
    };
    const preference = () => {
      if (reduced.matches) {
        playing = false;
        refresh();
      }
    };
    reduced.addEventListener('change', preference);
    this.events.once('shutdown', () => reduced.removeEventListener('change', preference));
    this.tick = (dt) => {
      if (playing) {
        const mounted = roleAt(selected) === 'cavalry' || (pair && selected === 0);
        const pixelsPerSecond = first ? 24 : mounted ? 34 : 24;
        distance =
          (distance + (Math.min(dt, 64) * pixelsPerSecond * at(speeds, speed)) / 1000) % loopDistance;
        render();
      }
    };
    refresh();
  }
  override update(_time: number, dt: number) {
    this.tick?.(dt);
  }
}
export default function Gallery() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (stopped) return;
      const h = Math.max(630, Math.min(932, el.clientHeight)),
        w = Math.min(el.clientWidth, 480);
      if (w <= 0) return;
      destroyGame(game);
      const dpr = Math.min(2, Math.ceil(window.devicePixelRatio));
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: new URLSearchParams(location.search).has('moves')
          ? new MovesScene(w, h, dpr)
          : new GalleryScene(w, h, dpr),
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
  return (
    <div ref={host} dir="ltr" style={{ height: '100%', overflow: 'auto', maxWidth: 480, margin: 'auto' }} />
  );
}
