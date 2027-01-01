/**
 * The controls that float on the season map itself: the "ابني" button (only while a builder is free and
 * something can be paid for), the world / my-kingdom toggle under it, and the rank and time-left chip under the
 * resource bar. Drawn in the map scene like the work dock, so the phone does not run one more canvas for them.
 */
import type Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import { ICON, iconKey, NAV_ICONS } from '../ui/gameArt.ts';

export type HomeUiState = {
  /** Free builders on the badge; 0 hides the button. */
  builders: number;
  /** Tries on the camps' badge; null: a season without camps. */
  tries?: number | null;
  /** "المركز 1 · باقي 5 أيام"; null hides the chip. */
  season: string | null;
  /** Bottom of the resource bar, CSS px. */
  top: number;
};
export type HomeUiHandlers = {
  onCamps: () => void;
  onBuild: () => void;
  onWorld: () => void;
  onSeason: () => void;
};

const D = 54;
/** Disc plus its name tag. */
export const HOME_BTN_H = 70;
const GAP = 8;
const EDGE = 8;
const CHIP_H = 28;

type Box = { x: number; y: number; w: number; h: number };
const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** Where the controls stand on a `w`×`h` screen; `lift` is the bottom space taken by the bars and the dock. */
export function homeUiLayout(w: number, h: number, lift: number, top: number) {
  const x = w - EDGE - D - 4;
  const world: Box = { x, y: h - lift - GAP - HOME_BTN_H, w: D + 4, h: HOME_BTN_H };
  const up = (n: number): Box => ({ ...world, y: world.y - n * (GAP + HOME_BTN_H) });
  return { world, build: up(1), camps: up(2), chip: { x: EDGE, y: top + 6 } };
}

export class MapHomeUi {
  private readonly build: Phaser.GameObjects.Container;
  private readonly camps: Phaser.GameObjects.Container;
  private readonly left: Phaser.GameObjects.Text;
  private readonly world: Phaser.GameObjects.Container;
  private readonly chip: Phaser.GameObjects.Container;
  private readonly badge: Phaser.GameObjects.Text;
  private readonly worldName: { tag: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text };
  private readonly chipBg: Phaser.GameObjects.Graphics;
  private readonly chipText: Phaser.GameObjects.Text;
  private chipW = 0;
  private state: HomeUiState = { builders: 0, season: null, top: 52 };
  private hidden = false;
  private lift = 74;
  private far: boolean | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    hud: Phaser.GameObjects.Layer,
    private readonly dpr: number,
    private readonly size: () => { w: number; h: number },
    private readonly on: () => HomeUiHandlers | null,
  ) {
    const build = this.button(iconKey(ICON.hammer), 'ابني');
    const disc = scene.add.circle(9, 9, 10, 0xb8453b).setStrokeStyle(2, 0xf4ead2);
    this.badge = this.text(9, 9, '', 12, COLORS.cream);
    build.c.add([disc, this.badge]);
    this.build = build.c;
    const camps = this.button(iconKey(ICON.sword), 'معسكرات');
    this.left = this.text(9, 9, '', 12, COLORS.cream);
    camps.c.add([scene.add.circle(9, 9, 11, 0xb8453b).setStrokeStyle(2, 0xf4ead2), this.left]);
    this.camps = camps.c;
    const world = this.button(NAV_ICONS.map, 'العالم');
    this.world = world.c;
    this.worldName = world;
    this.chipBg = scene.add.graphics();
    this.chipText = this.text(0, CHIP_H / 2, '', 13, COLORS.ink);
    this.chip = scene.add.container(0, 0, [this.chipBg, this.chipText]);
    for (const c of [this.build, this.camps, this.world, this.chip]) {
      c.setDepth(5000);
      hud.add(c);
    }
    this.layout();
  }

  private text(x: number, y: number, str: string, size: number, color: string) {
    return kitText(this.scene, x, y, str, { size, bold: true, color, align: 'center' })
      .setOrigin(0.5)
      .setResolution(Math.min(2, Math.max(1, this.dpr)));
  }

  private button(icon: string, name: string) {
    const s = this.scene;
    const cx = (D + 4) / 2;
    const cy = D / 2;
    const parts: Phaser.GameObjects.GameObject[] = [
      s.add.circle(cx, cy + 3, D / 2, 0x000000, 0.25),
      s.add.circle(cx, cy, D / 2 - 2, 0x4a2d18).setStrokeStyle(3, 0xd2a546),
    ];
    if (s.textures.exists(icon)) {
      const img = s.add.image(cx, cy - 3, icon);
      parts.push(img.setScale(35 / Math.max(img.width, img.height)));
    }
    const tag = s.add.graphics();
    const text = this.text(cx, HOME_BTN_H - 11, '', 12, COLORS.ink);
    parts.push(tag, text);
    const handle = { c: s.add.container(0, 0, parts), tag, text };
    this.nameTag(handle, name);
    return handle;
  }

  private nameTag(b: { tag: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text }, name: string) {
    setKitText(b.text, name);
    const w = Math.max(40, Math.ceil(b.text.width) + 14);
    b.tag.clear();
    b.tag.fillStyle(WORLD.paper, 1).fillRoundedRect((D + 4 - w) / 2, HOME_BTN_H - 21, w, 20, 9);
    b.tag.lineStyle(2, WORLD.ink, 1).strokeRoundedRect((D + 4 - w) / 2, HOME_BTN_H - 21, w, 20, 9);
  }

  set(state: HomeUiState) {
    if (state.season !== null && state.season !== this.state.season) {
      setKitText(this.chipText, state.season);
      this.chipW = Math.ceil(this.chipText.width) + 24;
      this.chipText.setX(this.chipW / 2);
      this.chipBg.clear();
      this.chipBg.fillStyle(WORLD.paper, 0.96).fillRoundedRect(0, 0, this.chipW, CHIP_H, CHIP_H / 2);
      this.chipBg.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(0, 0, this.chipW, CHIP_H, CHIP_H / 2);
    }
    if (state.builders > 0 && state.builders !== this.state.builders)
      setKitText(this.badge, arDigits(state.builders));
    if (typeof state.tries === 'number' && state.tries !== this.state.tries)
      setKitText(this.left, arDigits(state.tries));
    this.state = state;
    this.layout();
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.layout();
  }

  setLift(px: number) {
    if (px === this.lift) return;
    this.lift = px;
    this.layout();
  }

  setFar(far: boolean) {
    if (far === this.far) return;
    this.far = far;
    this.nameTag(this.worldName, far ? 'مملكتي' : 'العالم');
  }

  private boxes() {
    const { w, h } = this.size();
    return homeUiLayout(w, h, this.lift, this.state.top);
  }

  layout() {
    const at = this.boxes();
    this.build.setPosition(at.build.x, at.build.y).setVisible(!this.hidden && this.state.builders > 0);
    this.camps
      .setPosition(at.camps.x, at.camps.y)
      .setVisible(!this.hidden && typeof this.state.tries === 'number');
    this.world.setPosition(at.world.x, at.world.y).setVisible(!this.hidden);
    this.chip.setPosition(at.chip.x, at.chip.y).setVisible(!this.hidden && this.state.season !== null);
  }

  /** True when the tap was on one of the controls (screen px). */
  tap(sx: number, sy: number): boolean {
    if (this.hidden) return false;
    const on = this.on();
    const at = this.boxes();
    if (this.state.builders > 0 && inside(at.build, sx, sy)) on?.onBuild();
    else if (typeof this.state.tries === 'number' && inside(at.camps, sx, sy)) on?.onCamps();
    else if (inside(at.world, sx, sy)) on?.onWorld();
    else if (
      this.state.season !== null &&
      inside({ x: 0, y: at.chip.y - 6, w: this.chipW + EDGE * 2, h: 44 }, sx, sy)
    )
      on?.onSeason();
    else return false;
    return true;
  }
}
