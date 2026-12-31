/**
 * The player's hand in the wings trial: the field is three upright strips. A swipe anywhere on a strip, or on its plate
 * under the field, orders that wing; a tap makes it stand firm. The reserve is dragged from where it stands into a strip.
 */
import Phaser from 'phaser';
import { BEAST, V6X_TYPES, V6_UNIT_NAMES, type BeastFight, type V6xType } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { battleUiKey, LIVE_HEADER } from '../../replayV6/liveHud.ts';
import type { Point } from '../../replayV6/ranksLayout.ts';
import type { ReplayLive } from '../../replayV6/ReplaySceneRanks.ts';
import type { ResultCardV6 } from '../../replayV6/resultV6.ts';
import { kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { BeastControls } from '../beastControls.ts';
import { laneOf, stepWings, Wings, type Doing, type Lane, type Sign } from './wings.ts';

const WING_NAMES = ['الميسرة', 'القلب', 'الميمنة'] as const;
const LANES = [0, 1, 2] as const;
/** Screen px a finger must travel before it is a swipe. */
const SWIPE = 24;
const THIRD = 400 / 3;
const DOING: Record<Doing, readonly [text: string, color: number, css: string]> = {
  wait: ['مستنيين', 0xd9c594, '#efe0b8'],
  attack: ['بيهجموا', 0xff6a48, '#ffb09c'],
  hold: ['ثابتين', 0xffdc7b, '#ffe9a8'],
  back: ['رجعوا', 0x8ff3ff, '#c4f8ff'],
  cover: ['بيغطّوا', 0x7dff8a, '#c0ffc7'],
};
const SAID: Record<Doing, string> = {
  wait: '',
  attack: 'اهجموا!',
  hold: 'اثبتوا!',
  back: 'ارجعوا!',
  cover: 'غطّوهم!',
};
const skillKey = (u: V6xType) => battleUiKey(`skill-${u}`);

interface Finger {
  readonly id: number;
  readonly from: Point;
  /** The same place on the screen. */
  readonly px: Point;
  readonly lane: Lane;
  readonly reserve: boolean;
  now: Point;
}
interface Face {
  readonly dark: Phaser.GameObjects.Image;
  readonly icon: Phaser.GameObjects.Image;
}
interface Plate {
  readonly root: Phaser.GameObjects.Container;
  readonly back: Phaser.GameObjects.Graphics;
  readonly faces: Map<number, Face>;
  readonly men: Phaser.GameObjects.Text;
  readonly doing: Phaser.GameObjects.Text;
  readonly w: number;
  readonly h: number;
  sig: string;
}

export class WingsControls implements ReplayLive {
  readonly controls: number = 118;
  readonly emblems: ReplayLive['emblems'];
  readonly pictures: ReplayLive['pictures'];
  readonly wings: Wings;
  private readonly old: BeastControls;
  private ground!: Phaser.GameObjects.Graphics;
  private plates: Plate[] = [];
  private fingers = new Map<number, Finger>();
  private flash: { lane: Lane; sign: Sign; ok: boolean; ms: number } | null = null;
  private said: { text: Phaser.GameObjects.Text; ms: number; y: number }[] = [];
  private tag!: Phaser.GameObjects.Text;
  private hornRoot!: Phaser.GameObjects.Container;
  private hornMs = -9999;
  private onScreen: (p: Point) => Point = (p) => p;
  private scene!: Phaser.Scene;
  /** Orders given, for the end of a trial. */
  given = 0;

  constructor(
    private readonly fight: BeastFight,
    private readonly result: () => ResultCardV6,
  ) {
    this.wings = new Wings(fight);
    this.old = new BeastControls(fight, result);
    this.emblems = this.old.emblems;
    this.pictures = this.old.pictures;
  }

  advance(tick: number): boolean {
    while (!this.fight.done && this.fight.tick < tick) stepWings(this.fight, this.wings);
    return this.fight.done;
  }
  cues(from: number, to: number) {
    return this.old.cues(from, to);
  }
  card() {
    return this.result();
  }
  title(tick: number) {
    return this.old.title(tick);
  }
  /** Fingers are followed here, one on each strip at once if he likes. */
  touch() {}

  create({ scene, ox, put, band, place, onScreen }: Parameters<ReplayLive['create']>[0]) {
    this.scene = scene;
    this.onScreen = onScreen;
    this.fingers.clear();
    this.said = [];
    this.flash = null;
    scene.input.addPointer(1);
    this.ground = put(new Phaser.GameObjects.Graphics(scene, { x: ox, y: 0 })).setDepth(4.8);

    const edge = [0, THIRD, THIRD * 2, 400].map((x) => onScreen({ x, y: 0 }).x);
    this.plates = LANES.map((lane) => {
      const [l = 0, r = 0] = [edge[lane], edge[lane + 1]];
      const [w, h] = [r - l - 6, band.h - 14];
      const back = scene.add.graphics();
      const words = (y: number, size: number, color: string, text = '') =>
        kitText(scene, 0, y, text, {
          size,
          bold: true,
          color,
          align: 'center',
          stroke: '#1a0f08',
        }).setOrigin(0.5);
      const name = words(-h / 2 + 13, 14, '#ffe9b0', WING_NAMES[lane]);
      const men = words(h / 2 - 32, 13, '#fff6df');
      const doing = words(h / 2 - 14, 14, '#fff6df');
      const faces = new Map<number, Face>();
      for (const c of this.wings.captains) {
        const pic = () =>
          scene.add
            .image(0, -h * 0.1, skillKey(c.unit))
            .setDisplaySize(44, 44)
            .setVisible(false);
        faces.set(c.i, { dark: pic().setTint(0x4a4038), icon: pic() });
      }
      const root = scene.add
        .container((l + r) / 2, band.y + band.h / 2 + 2, [
          back,
          ...[...faces.values()].flatMap((f) => [f.dark, f.icon]),
          name,
          men,
          doing,
        ])
        .setDepth(35);
      return { root, back, faces, men, doing, w, h, sig: '' };
    });

    const rest = onScreen({ x: 200, y: 524 });
    this.tag = kitText(scene, rest.x, rest.y, 'الاحتياط: اسحبه لجناح', {
      size: 13,
      bold: true,
      color: '#fff6df',
      align: 'center',
      stroke: '#1a0f08',
    })
      .setOrigin(0.5)
      .setDepth(29);
    this.createHorn(scene, onScreen({ x: 352, y: 484 }));

    /** Canvas px to screen units. */
    const k = scene.scale.width / band.w;
    const screen = (p: Phaser.Input.Pointer): Point => ({ x: p.x / k, y: p.y / k });
    scene.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const at = screen(p);
      if (this.fight.done || at.y < LIVE_HEADER || this.onHorn(at)) return;
      const from = place(p);
      const [r] = this.wings.at(3);
      const s = r && this.fight.view()[r.i];
      const reserve = !!s && Math.abs(from.x - s.x) < 72 && Math.abs(from.y - s.y) < 48;
      const lane = laneOf(from.x);
      this.fingers.set(p.id, { id: p.id, from, px: at, lane, reserve, now: from });
    });
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const f = this.fingers.get(p.id);
      if (!f) return;
      f.now = place(p);
      if (f.reserve) return;
      const at = screen(p);
      const [dx, dy] = [at.x - f.px.x, at.y - f.px.y];
      if (Math.hypot(dx, dy) < SWIPE) return;
      // At once, not when the finger is lifted: an order is a matter of moments.
      this.fingers.delete(p.id);
      this.give(f.lane, Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down');
    });
    const lift = (p: Phaser.Input.Pointer) => {
      const f = this.fingers.get(p.id);
      if (!f) return;
      this.fingers.delete(p.id);
      if (!f.reserve) return this.give(f.lane, 'tap');
      f.now = place(p);
      const lane = this.reserveTo(f);
      if (lane !== null && !this.fight.done && this.wings.commit(lane)) this.after(lane, 'up', true);
    };
    scene.input.on('pointerup', lift).on('pointerupoutside', lift);
  }

  /** The strip the reserve would go to if the finger lifted now. */
  private reserveTo(f: Finger): Lane | null {
    const far = Math.hypot(f.now.x - f.from.x, f.now.y - f.from.y);
    return far > 40 && f.now.y < f.from.y - 20 ? laneOf(f.now.x) : null;
  }

  private createHorn(scene: Phaser.Scene, at: Point) {
    const g = scene.add.graphics();
    g.fillStyle(0x241710, 0.55).fillCircle(0, 3, 32);
    g.fillStyle(0x8c2f22, 1).fillCircle(0, 0, 31);
    g.lineStyle(3, 0xffdc7b, 1).strokeCircle(0, 0, 31);
    const label = (y: number, text: string, size: number) =>
      kitText(scene, 0, y, text, { size, bold: true, color: '#fff6df', align: 'center' }).setOrigin(0.5);
    const zone = scene.add
      .zone(0, 0, 70, 70)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        if (this.fight.done || !this.wings.horn()) return;
        this.given += 1;
        this.hornMs = performance.now();
        play('horn');
        this.buzz(30);
      });
    this.hornRoot = scene.add
      .container(at.x, at.y, [g, label(-8, 'البوق', 15), label(11, 'كله يرجع', 11.5), zone])
      .setDepth(36);
  }
  private onHorn(at: Point) {
    return Math.hypot(at.x - this.hornRoot.x, at.y - this.hornRoot.y) < 38;
  }

  private buzz(ms: number) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* not supported */
    }
  }

  private give(lane: Lane, sign: Sign) {
    if (this.fight.done) return;
    this.after(lane, sign, this.wings.command(lane, sign));
  }

  private after(lane: Lane, sign: Sign, ok: boolean) {
    this.flash = { lane, sign, ok, ms: performance.now() };
    if (!ok) return play('error');
    this.given += 1;
    this.buzz(14);
    const squads = this.fight.view();
    const men = this.wings.at(lane);
    play(men.some((c) => c.doing === 'attack') ? 'march' : 'tap');
    for (const c of men) {
      const s = squads[c.i];
      if (!s) continue;
      const at = this.onScreen({ x: s.x, y: s.y - s.halfD - 20 });
      const text = kitText(this.scene, at.x, at.y, SAID[c.doing], {
        size: 19,
        bold: true,
        color: DOING[c.doing][2],
        align: 'center',
        stroke: '#1a0f08',
      })
        .setOrigin(0.5)
        .setDepth(34);
      this.said.push({ text, ms: performance.now(), y: at.y });
    }
  }

  draw({ over, still }: Parameters<ReplayLive['draw']>[0]) {
    const g = this.ground.clear();
    const now = performance.now();
    this.said = this.said.filter((t) => {
      const age = (now - t.ms) / 900;
      if (age >= 1) t.text.destroy();
      else t.text.setY(t.y - (still ? 0 : age * 16)).setAlpha(Math.min(1, (1 - age) * 2.5));
      return age < 1;
    });
    this.drawPlates(over);
    const waits = !over && this.wings.at(3).length > 0;
    this.tag.setVisible(waits);
    this.hornRoot.setVisible(!over);
    const press = Math.max(0, 1 - (now - this.hornMs) / 260);
    const call = this.wings.claws && !still ? Math.sin(now / 70) * 0.05 + 0.05 : 0;
    this.hornRoot.setScale(1 - press * 0.12 + call);
    if (over) return;

    // The strips: hardly there, and lit under a finger.
    for (const x of [THIRD, THIRD * 2])
      for (let y = 210; y < 535; y += 18) g.fillStyle(0xfff3cc, 0.2).fillRect(x - 1, y, 2, 9);
    const lit = (lane: Lane, color: number, alpha: number) =>
      g.fillStyle(color, alpha).fillRect(lane * THIRD + 2, 4, THIRD - 4, 532);
    for (const f of this.fingers.values()) {
      if (!f.reserve) lit(f.lane, 0xffffff, 0.09);
      else {
        const lane = this.reserveTo(f);
        if (lane !== null) lit(lane, 0x7dff8a, 0.2);
        g.lineStyle(10, 0x241710, 0.55).lineBetween(f.from.x, f.from.y, f.now.x, f.now.y);
        g.lineStyle(5, 0x7dff8a, 1).lineBetween(f.from.x, f.from.y, f.now.x, f.now.y);
        g.fillStyle(0x7dff8a, 1).fillCircle(f.now.x, f.now.y, 9);
      }
    }
    if (this.flash) {
      const age = (now - this.flash.ms) / 480;
      if (age >= 1) this.flash = null;
      else {
        const { lane, sign, ok } = this.flash;
        lit(lane, ok ? 0xffdc7b : 0xff3b28, 0.2 * (1 - age));
        if (ok) this.arrow(g, lane, sign, still ? 0.3 : age);
      }
    }
    const squads = this.fight.view();
    for (const c of this.wings.captains) {
      const s = squads[c.i];
      if (!s || s.n <= 0) continue;
      const [, color] = DOING[c.doing];
      const [w, h] = [s.halfW * 2 + 20, s.halfD * 2 + 18];
      g.fillStyle(color, 0.12).fillEllipse(s.x, s.y + 4, w, h);
      g.lineStyle(2, color, 0.75).strokeEllipse(s.x, s.y + 4, w, h);
      if (s.goal && c.doing !== 'attack') {
        g.lineStyle(2, color, 0.6).lineBetween(s.x, s.y, s.goal.x, s.goal.y);
        g.strokeCircle(s.goal.x, s.goal.y, 8);
      }
      if (s.skillOn && s.unit !== 'sapper')
        g.lineStyle(4, 0xffffff, 0.9).strokeEllipse(s.x, s.y + 4, w + 10, h + 10);
    }
  }

  /** The order itself, drawn large on its strip. */
  private arrow(g: Phaser.GameObjects.Graphics, lane: Lane, sign: Sign, age: number) {
    const x = (lane + 0.5) * THIRD;
    const y = 385;
    const alpha = 1 - age;
    if (sign === 'tap') {
      g.lineStyle(6 * alpha + 1, 0xffdc7b, alpha).strokeCircle(x, y, 20 + age * 30);
      return;
    }
    const [ux, uy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[sign] as [number, number];
    const push = age * 34;
    const at = (a: number, b: number) =>
      new Phaser.Math.Vector2(x + ux * (a + push) - uy * b, y + uy * (a + push) + ux * b);
    const shape = [at(-34, 9), at(4, 9), at(4, 24), at(38, 0), at(4, -24), at(4, -9), at(-34, -9)];
    g.fillStyle(0xffdc7b, alpha).fillPoints(shape, true);
    g.lineStyle(3, 0x241710, alpha * 0.8).strokePoints(shape, true);
  }

  private drawPlates(over: boolean) {
    const squads = this.fight.view();
    this.plates.forEach((p, k) => {
      const lane = k as Lane;
      const men = this.wings.captains.filter((c) => c.post === lane);
      const alive = men.filter((c) => (squads[c.i]?.n ?? 0) > 0);
      const lead = alive[0];
      const count = alive.reduce((n, c) => n + (squads[c.i]?.n ?? 0), 0);
      const touched = [...this.fingers.values()].some((f) => !f.reserve && f.lane === lane);
      const waits = men.map((c) => {
        const s = squads[c.i];
        return !s || s.n <= 0 ? 1 : s.skillOn ? 0 : Math.ceil(s.wait * 40) / 40;
      });
      const sig = [count, lead?.doing, touched, over, men.map((c) => c.i), waits].join('|');
      if (sig === p.sig) return;
      p.sig = sig;
      const [text, color, css] = lead ? DOING[lead.doing] : (['وقعوا', 0x6b625a, '#b8aea2'] as const);
      p.back.clear();
      p.back.fillStyle(0x140b06, 0.6).fillRoundedRect(-p.w / 2, -p.h / 2 + 3, p.w, p.h, 12);
      p.back.fillStyle(touched ? 0x6d4a2c : 0x4a3120, 1).fillRoundedRect(-p.w / 2, -p.h / 2, p.w, p.h, 12);
      p.back.lineStyle(3, color, 1).strokeRoundedRect(-p.w / 2, -p.h / 2, p.w, p.h, 12);
      for (const f of p.faces.values()) {
        f.dark.setVisible(false);
        f.icon.setVisible(false);
      }
      men.forEach((c, i) => {
        const f = p.faces.get(c.i);
        if (!f) return;
        const x = men.length > 1 ? (i - 0.5) * Math.min(48, p.w / 2 - 4) : 0;
        const { width, height } = f.icon;
        const gone = waits[i] ?? 0;
        f.dark.setVisible(true).setX(x);
        f.icon
          .setVisible(true)
          .setX(x)
          .setCrop(0, height * gone, width, height * (1 - gone));
      });
      setKitText(p.men, count ? `${arDigits(count)} جندي` : '');
      setKitText(p.doing, text);
      p.doing.setColor(css);
    });
  }
}

export const unitLine: Record<V6xType, string> = {
  shieldbearer: 'لما يثبتوا يرفعوا حيطة دروع',
  halberdier: 'لما يثبتوا يغرسوا الرماح',
  cavalry: 'هجومهم انقضاض سريع',
  swordsman: 'ضربهم بيعدّي من الدرع',
  archer: 'بيضربوا من بعيد',
  sapper: 'بيولّعوا الأرض',
  hakim: 'بيعالج اللي حواليه',
};
export const unitName = (u: V6xType) => V6_UNIT_NAMES[u].nameAr;
export const ALL = V6X_TYPES;
export const SECONDS = (BEAST.maxTicks * BEAST.tickMs) / 1000;
