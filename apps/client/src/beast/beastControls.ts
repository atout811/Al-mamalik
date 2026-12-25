/**
 * The player's hand in the live scorpion fight: drag a squad to a place or onto her, and one skill per squad on the
 * band under the field. Fire, arrows, charge and cure are pointed: swipe from their button to the place, or tap it and then the place. It only passes orders to the fight and shows what the fight says back.
 */
import Phaser from 'phaser';
import {
  BEAST,
  BEAST_AIM,
  V6X_TYPES,
  V6_UNIT_NAMES,
  type BeastFight,
  type BeastSquadView,
  type V6xType,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { battleUiKey } from '../replayV6/liveHud.ts';
import type { Point } from '../replayV6/ranksLayout.ts';
import type { ReplayLive } from '../replayV6/ReplaySceneRanks.ts';
import type { ResultCardV6 } from '../replayV6/resultV6.ts';
import { kitText, setKitText } from '../ui/kit/index.ts';
import { beastArt, beastSounds } from './beastLayer.ts';

export const BAND = 124;
const GOLD = 0xffdc7b;
const RED = 0xff5a3c;
const FLAME = 0xff8a2c;
const LEAF = 0x7dff8a;
const ARROWS = 0x8ff3ff;
/** A finger this close to a squad's edge takes hold of it, in field units. */
const GRAB = 20;
/** Shorter than this a drag is a tap. */
const TAP = 12;

/** The living squad under a finger: the nearest whose box, with a margin, holds the point. */
export function squadAt(squads: readonly BeastSquadView[], p: Point): number | null {
  let best: number | null = null;
  let near = Infinity;
  squads.forEach((s, i) => {
    if (s.n <= 0) return;
    if (Math.abs(p.x - s.x) > s.halfW + GRAB || Math.abs(p.y - s.y) > s.halfD + GRAB) return;
    const far = Math.hypot(p.x - s.x, p.y - s.y);
    if (far < near) [best, near] = [i, far];
  });
  return best;
}

/** Minutes and seconds left. */
export function clockText(tick: number): string {
  const left = Math.max(0, Math.ceil(((BEAST.maxTicks - tick) * BEAST.tickMs) / 1000));
  return arDigits(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
}

interface Button {
  readonly root: Phaser.GameObjects.Container;
  readonly plate: Phaser.GameObjects.Image;
  /** Its own outline, wider and in one colour, behind it. */
  readonly glow: readonly Phaser.GameObjects.Image[];
  /** The icon twice: dark below, and in full colour from the bottom up as the skill comes back. */
  readonly dark: Phaser.GameObjects.Image;
  readonly icon: Phaser.GameObjects.Image;
  readonly wait: Phaser.GameObjects.Text;
  readonly texts: readonly Phaser.GameObjects.Text[];
  sig: string;
  ready: boolean;
  /** When it was last pressed and when its skill last came back. */
  pressed: number;
  back: number;
}

const skillKey = (u: V6xType) => battleUiKey(`skill-${u}`);

export class BeastControls implements ReplayLive {
  readonly controls: number = BAND;
  readonly emblems = { mine: battleUiKey('mine'), foe: battleUiKey('foe') };
  readonly pictures = [
    ...V6X_TYPES.map((u) => [skillKey(u), `/assets/ui/painted/battle/skills/${u}.webp`] as const),
    [this.emblems.mine, '/assets/ui/painted/orders/protect.png'] as const,
    [this.emblems.foe, beastArt('pose')] as const,
  ];
  private ground!: Phaser.GameObjects.Graphics;
  protected buttons: Button[] = [];
  private chosen: number | null = null;
  private drag: { squad: number; from: Point; to: Point; held: boolean } | null = null;
  /** Where the last order went, so it is seen after the finger has left. */
  private sent: { at: Point; hostile: boolean; ms: number } | null = null;

  /** A pointed skill under way: `at` is null until the finger comes onto the field; `id` null: waiting for a second tap; `out`: it
   * has been there, so lifting on the band lets the skill go. */
  private aim: { squad: number; id: number | null; at: Point | null; out: boolean } | null = null;

  constructor(
    protected readonly fight: BeastFight,
    private readonly result: () => ResultCardV6,
  ) {}

  advance(tick: number): boolean {
    while (!this.fight.done && this.fight.tick < tick) this.fight.step();
    return this.fight.done;
  }

  cues(from: number, to: number) {
    const { acts, fires, cures, rains } = this.fight.log.beast;
    // An order is written on the tick already shown, so its sounds start on the next one.
    const thrown = [
      ...fires.flatMap((f) => [
        { tick: f.from + 1, name: 'potThrow' as const },
        { tick: f.from + 3, name: 'potSmash' as const },
      ]),
      ...rains.flatMap((r) => [
        { tick: r.from + 1, name: 'arrows' as const },
        { tick: r.until, name: 'arrowsHit' as const },
      ]),
      ...cures.map((c) => ({ tick: c.tick + 3, name: 'heal' as const })),
    ].filter((c) => c.tick > from && c.tick <= to);
    return [...beastSounds(acts, from, to), ...thrown];
  }

  card() {
    return this.result();
  }

  title(tick: number) {
    return clockText(tick);
  }

  create({ scene, ox, put, band, place }: Parameters<ReplayLive['create']>[0]) {
    this.drag = null;
    this.aim = null;
    const low = band.y * scene.cameras.main.zoom;
    scene.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.aim?.id !== p.id) return;
      this.aim.at = p.y < low ? place(p) : null;
      this.aim.out ||= p.y < low;
    });
    const lift = (p: Phaser.Input.Pointer) => {
      const { aim } = this;
      if (aim?.id !== p.id) return;
      // Lifted on the band: a tap keeps the skill in hand for a second tap; a finger brought back lets it go.
      if (aim.at) this.cast(aim.squad, aim.at);
      else this.aim = aim.out ? null : { ...aim, id: null };
    };
    scene.input.on('pointerup', lift).on('pointerupoutside', lift);
    this.ground = put(new Phaser.GameObjects.Graphics(scene, { x: ox, y: 0 })).setDepth(4.8);
    const gap = 4;
    const w = Math.min(96, Math.floor((band.w - 8 - gap * (BEAST.squads - 1)) / BEAST.squads));
    const h = Math.min(band.h - 12, w * 1.14);
    const left = (band.w - (w * BEAST.squads + gap * (BEAST.squads - 1))) / 2;
    this.buttons = this.fight.view().map((s, i) => {
      const x = left + i * (w + gap) + w / 2;
      const y = band.y + band.h / 2 + 2;
      const glow = [
        [11, 0.35],
        [5, 1],
      ].map(([grow = 0, alpha = 1]) =>
        scene.add
          .image(0, 0, battleUiKey('skill'))
          .setDisplaySize(w + grow, h + grow)
          .setAlpha(alpha)
          .setTintMode(Phaser.TintModes.FILL),
      );
      const plate = scene.add.image(0, 0, battleUiKey('skill')).setDisplaySize(w, h);
      const at = -h * 0.04;
      const picture = () => scene.add.image(0, at, skillKey(s.unit)).setDisplaySize(w * 0.55, w * 0.55);
      const dark = picture().setTint(0x4a4038);
      const icon = picture();
      const label = (text: string, dy: number, size: number, color: string, most: number) => {
        const t = kitText(scene, 0, dy, text, {
          size,
          bold: true,
          color,
          align: 'center',
          stroke: '#1a0f08',
        });
        t.setOrigin(0.5);
        return t.width > most ? t.setScale(most / t.width) : t;
      };
      const wait = label('', at, 24, '#fff6df', w);
      const texts = [
        label(BEAST.skills[s.unit].nameAr, h * 0.395, 14, '#ffe9b0', w * 0.84),
        label(V6_UNIT_NAMES[s.unit].nameAr, h * 0.205, 12, '#fff6df', w * 0.68),
      ];
      const root = scene.add.container(x, y, [...glow, plate, dark, icon, ...texts, wait]).setDepth(35);
      const button: Button = {
        root,
        plate,
        glow,
        dark,
        icon,
        wait,
        texts,
        sig: '',
        ready: true,
        pressed: -9999,
        back: -9999,
      };
      scene.add
        .zone(x, y, w + gap, band.h)
        .setInteractive({ useHandCursor: true })
        .setDepth(38)
        // On touch, not on release: a skill is a matter of moments.
        .on('pointerdown', (p: Phaser.Input.Pointer) => {
          const again = this.aim?.squad === i && this.aim.id === null;
          this.chosen = i;
          this.aim = null;
          button.pressed = performance.now();
          const now = this.fight.view()[i];
          if (BEAST_AIM[s.unit] === undefined) this.fight.order(i, { kind: 'skill' });
          else if (now && now.n > 0 && now.wait === 0 && !again)
            this.aim = { squad: i, id: p.id, at: null, out: false };
        });
      return button;
    });
  }

  /** Lets a pointed skill go. Nobody there to cure: nothing is spent. */
  private cast(squad: number, at: Point) {
    this.aim = null;
    const cure = this.fight.view()[squad]?.unit === 'hakim';
    if (this.fight.order(squad, { kind: 'skill', at }) || !cure) return;
    this.sent = { at, hostile: true, ms: performance.now() };
  }

  touch(kind: 'down' | 'move' | 'up', at: Point) {
    // The second tap of a pointed skill; it can still be slid into place.
    if (this.aim?.id === null) {
      if (kind === 'up') this.cast(this.aim.squad, at);
      else this.aim.at = at;
      return;
    }
    if (kind === 'down') {
      const hit = squadAt(this.fight.view(), at);
      if (hit !== null) this.chosen = hit;
      this.drag = this.chosen === null ? null : { squad: this.chosen, from: at, to: at, held: hit !== null };
      return;
    }
    const { drag } = this;
    if (!drag) return;
    drag.to = at;
    if (kind !== 'up') return;
    this.drag = null;
    // Touching a squad only chooses it; touching the ground or her sends the chosen one.
    if (drag.held && Math.hypot(at.x - drag.from.x, at.y - drag.from.y) < TAP) return;
    const hostile = this.fight.onBody(at.x, at.y);
    const done = this.fight.order(
      drag.squad,
      hostile ? { kind: 'attack', side: this.fight.sideOf(at.x, at.y) } : { kind: 'move', x: at.x, y: at.y },
    );
    if (done) this.sent = { at, hostile, ms: performance.now() };
  }

  draw({ over, still }: Parameters<ReplayLive['draw']>[0]) {
    const g = this.ground.clear();
    const squads = this.fight.view();
    this.drawButtons(squads, over, still);
    if (over) return;
    if (this.chosen !== null && (squads[this.chosen]?.n ?? 0) <= 0) {
      this.chosen = null;
      this.drag = null;
    }
    if (this.aim && (squads[this.aim.squad]?.n ?? 0) <= 0) this.aim = null;
    squads.forEach((s, i) => {
      if (s.n <= 0) return;
      const chosen = i === this.chosen;
      if (chosen) this.corners(g, s.x, s.y + 1, s.halfW + 9, s.halfD + 9);
      if (s.goal && !s.attacking) {
        g.lineStyle(2, 0x8ff3ff, chosen ? 0.8 : 0.4).lineBetween(s.x, s.y, s.goal.x, s.goal.y);
        g.strokeCircle(s.goal.x, s.goal.y, 9);
      }
      if (s.skillOn && s.unit !== 'sapper') {
        const beat = still ? 0 : Math.sin(performance.now() / 90) * 2;
        g.lineStyle(3, 0xffffff, 0.85).strokeEllipse(
          s.x,
          s.y + 4,
          s.halfW * 2 + 26 + beat,
          s.halfD * 2 + 24 + beat,
        );
      }
    });
    const { drag } = this;
    const s = drag ? squads[drag.squad] : undefined;
    if (drag && s && s.n > 0 && Math.hypot(drag.to.x - drag.from.x, drag.to.y - drag.from.y) >= TAP)
      this.arrow(g, s, drag.to, this.fight.onBody(drag.to.x, drag.to.y));
    if (this.aim) this.drawAim(g, squads, this.aim, still);
    if (this.sent) {
      const age = (performance.now() - this.sent.ms) / 420;
      if (age >= 1) this.sent = null;
      else
        g.lineStyle(4 * (1 - age), this.sent.hostile ? RED : GOLD, 1 - age).strokeCircle(
          this.sent.at.x,
          this.sent.at.y,
          16 + age * 26,
        );
    }
  }

  /** How far the skill reaches, and what it will fall on if the finger lifts now. */
  private drawAim(
    g: Phaser.GameObjects.Graphics,
    squads: readonly BeastSquadView[],
    aim: { readonly squad: number; readonly at: Point | null },
    still: boolean,
  ) {
    const s = squads[aim.squad];
    const reach = s && BEAST_AIM[s.unit];
    if (!s || reach === undefined) return;
    const color = { hakim: LEAF, sapper: FLAME, archer: ARROWS }[s.unit as string] ?? GOLD;
    // A skill that goes anywhere needs no ring.
    if (reach < 400) {
      g.fillStyle(color, 0.07).fillCircle(s.x, s.y, reach);
      g.lineStyle(2, color, 0.55).strokeCircle(s.x, s.y, reach);
    }
    const beat = still ? 0 : Math.sin(performance.now() / 110) * 2;
    if (s.unit === 'cavalry') {
      if (aim.at) this.drawCharge(g, s, aim.squad, aim.at);
      return;
    }
    if (s.unit !== 'hakim') {
      if (!aim.at) return;
      const spot = this.fight.spot(aim.squad, aim.at);
      const radius = s.unit === 'archer' ? BEAST.rain.radius : BEAST.fire.radius;
      this.shaft(g, s, spot, color, radius * 0.5);
      g.fillStyle(color, 0.3).fillCircle(spot.x, spot.y, radius);
      g.lineStyle(3.5, s.unit === 'archer' ? 0xffffff : 0xffe07a, 1).strokeCircle(
        spot.x,
        spot.y,
        radius + beat,
      );
      return;
    }
    const ward = aim.at ? this.fight.cureTarget(aim.squad, aim.at) : null;
    squads.forEach((o, i) => {
      if (o.n <= 0 || Math.hypot(o.x - s.x, o.y - s.y) > reach) return;
      const on = i === ward;
      if (on && i !== aim.squad) this.shaft(g, s, o, color, o.halfD + 14);
      if (on) g.fillStyle(color, 0.28).fillEllipse(o.x, o.y + 3, o.halfW * 2 + 26, o.halfD * 2 + 26);
      g.lineStyle(on ? 4 : 2, color, on ? 1 : 0.6).strokeEllipse(
        o.x,
        o.y + 3,
        o.halfW * 2 + 26 + (on ? beat : 0),
        o.halfD * 2 + 26 + (on ? beat : 0),
      );
    });
  }

  /** The ground the horses will ride over, corner by corner; red where it ends in her. */
  private drawCharge(g: Phaser.GameObjects.Graphics, s: BeastSquadView, squad: number, at: Point) {
    const path = this.fight.chargePath(squad, at);
    const hostile = this.fight.onBody(at.x, at.y);
    const color = hostile ? RED : GOLD;
    const wide = s.halfW * 2;
    let from: Point = s;
    path.forEach((to, i) => {
      g.lineStyle(wide, color, 0.2).lineBetween(from.x, from.y, to.x, to.y);
      if (i < path.length - 1) {
        g.lineStyle(9, 0x241710, 0.7).lineBetween(from.x, from.y, to.x, to.y);
        g.lineStyle(5, color, 1).lineBetween(from.x, from.y, to.x, to.y);
        g.fillStyle(color, 1).fillCircle(to.x, to.y, 5);
      } else this.shaft(g, from, to, color, 4);
      from = to;
    });
    g.lineStyle(3.5, color, 1).strokeEllipse(from.x, from.y, s.halfW * 2 + 12, s.halfD * 2 + 12);
  }

  /** Four brass corners round the chosen squad. */
  private corners(g: Phaser.GameObjects.Graphics, x: number, y: number, hw: number, hh: number) {
    const leg = 13;
    for (const [width, color] of [
      [6, 0x241710],
      [3, GOLD],
    ] as const)
      for (const sx of [-1, 1])
        for (const sy of [-1, 1])
          g.lineStyle(width, color, 1).strokePoints(
            [
              new Phaser.Math.Vector2(x + sx * (hw - leg), y + sy * hh),
              new Phaser.Math.Vector2(x + sx * (hw - 3), y + sy * hh),
              new Phaser.Math.Vector2(x + sx * hw, y + sy * (hh - 3)),
              new Phaser.Math.Vector2(x + sx * hw, y + sy * (hh - leg)),
            ],
            false,
          );
  }

  /** A tapering shaft and its head, ending `stop` short of the place it points at. */
  private shaft(g: Phaser.GameObjects.Graphics, from: Point, to: Point, color: number, stop: number) {
    const far = Math.hypot(to.x - from.x, to.y - from.y);
    if (far < stop + 24) return;
    const ux = (to.x - from.x) / far;
    const uy = (to.y - from.y) / far;
    const head = far - stop;
    const end = head - 18;
    const at = (along: number, side: number) =>
      new Phaser.Math.Vector2(from.x + ux * along - uy * side, from.y + uy * along + ux * side);
    for (const [wide, c, alpha] of [
      [6.5, 0x241710, 0.7],
      [4, color, 1],
    ] as const)
      g.fillStyle(c, alpha).fillPoints(
        [
          at(0, wide * 0.35),
          at(end, wide),
          at(end, wide * 2.6),
          at(head + wide, 0),
          at(end, -wide * 2.6),
          at(end, -wide),
          at(0, -wide * 0.35),
        ],
        true,
      );
  }

  /** From the squad to the finger; the end is drawn wide enough to be seen round it. */
  private arrow(g: Phaser.GameObjects.Graphics, from: Point, to: Point, hostile: boolean) {
    const color = hostile ? RED : GOLD;
    this.shaft(g, from, to, color, 26);
    g.fillStyle(color, 0.22).fillCircle(to.x, to.y, 34);
    g.lineStyle(3.5, color, 1).strokeCircle(to.x, to.y, 34);
    if (hostile)
      for (const turn of [0, 1, 2, 3]) {
        const a = (turn * Math.PI) / 2;
        g.lineBetween(
          to.x + Math.cos(a) * 28,
          to.y + Math.sin(a) * 28,
          to.x + Math.cos(a) * 44,
          to.y + Math.sin(a) * 44,
        );
      }
  }

  private drawButtons(squads: readonly BeastSquadView[], over: boolean, still: boolean) {
    const now = performance.now();
    this.buttons.forEach((b, i) => {
      const s = squads[i];
      if (!s) return;
      const dead = s.n <= 0;
      const chosen = i === this.chosen && !over;
      const ready = !dead && s.wait === 0;
      if (ready && !b.ready) b.back = now;
      b.ready = ready;
      // A dip under the finger, and a small jump when the skill is back.
      const dip = Math.max(0, 1 - (now - b.pressed) / 160);
      const jump = Math.max(0, 1 - (now - b.back) / 320);
      b.root.setScale(still ? 1 : 1 - dip * 0.07 + Math.sin(jump * Math.PI) * 0.07);
      const left = dead ? 0 : Math.ceil((s.wait * BEAST.skills[s.unit].again * BEAST.tickMs) / 1000);
      const sig = `${dead}:${chosen}:${s.skillOn}:${left}:${Math.ceil(s.wait * 60)}`;
      if (sig === b.sig) return;
      b.sig = sig;
      const { width, height } = b.icon;
      // While its skill runs the icon stays lit.
      const gone = s.skillOn ? 0 : s.wait;
      b.icon.setVisible(!dead).setCrop(0, height * gone, width, height * (1 - gone));
      b.dark.setAlpha(dead ? 0.5 : 1);
      if (ready || s.skillOn) b.plate.clearTint();
      else b.plate.setTint(dead ? 0x6b625a : 0xa89c8e);
      b.texts.forEach((t) => t.setAlpha(dead ? 0.4 : ready || s.skillOn ? 1 : 0.75));
      const text = left > 0 && !s.skillOn ? arDigits(left) : '';
      if (b.wait.getData('t') !== text) {
        b.wait.setData('t', text);
        setKitText(b.wait, text);
      }
      const color = s.skillOn ? 0x7ff6ea : GOLD;
      for (const g of b.glow) g.setVisible(s.skillOn || chosen).setTint(color);
    });
  }
}
