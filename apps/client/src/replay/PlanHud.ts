import Phaser from 'phaser';
import { COLORS, kitIconButton, kitText, Patch, prepareKit } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';

export const PLAN_FOOTER = 154;
export const PLAN_HEADER = 62;
/** Extra strip under the header for the four sides (attack boards). */
export const PLAN_SIDES = 52;
/** Extra strip under the sides for the attack goal (M5 step 8). */
export const PLAN_GOALS = 52;

export interface PlanHudButton {
  label: string;
  onTap: () => void;
  disabled?: boolean;
}

/** Everything the plan board's chrome shows. The scene sends a fresh model after every change. */
export interface PlanHudModel {
  title: string;
  hint: string;
  /** Attack boards: where the army comes from. */
  sides?: { label: string; on: boolean; onTap: () => void }[];
  /** Attack boards: what a won fight does (capture, plunder, burn, siege). */
  goals?: { label: string; on: boolean; onTap: () => void }[];
  /** Left of the second row: cycles a setting (withdraw rule, defence rule). */
  setting: PlanHudButton;
  auto: PlanHudButton;
  save: PlanHudButton;
  back: PlanHudButton;
  onClose: () => void;
}

/** Header, hint line and big thumb-reach buttons for the plan board. Drawn in Phaser like the rest of the game. */
export class PlanHud extends Phaser.Scene {
  private model: PlanHudModel | undefined;
  private w = 0;
  private h = 0;

  constructor(private readonly scaleFactor: number) {
    super('plan-hud');
  }

  create() {
    this.cameras.main.setZoom(this.scaleFactor).setOrigin(0, 0);
    prepareKit(this);
    this.layout();
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
    this.input.keyboard?.on('keydown-ESC', () => this.model?.onClose());
  }

  blocksPointer(x: number, y: number) {
    return (
      y <
        PLAN_HEADER +
          (this.model?.goals?.length ? PLAN_SIDES + PLAN_GOALS : this.model?.sides ? PLAN_SIDES : 0) ||
      y > this.h - PLAN_FOOTER ||
      x < 0 ||
      x > this.w
    );
  }

  set(model: PlanHudModel) {
    this.model = model;
    if (this.cameras?.main) this.layout();
  }

  private layout() {
    if (!this.model) return;
    const m = this.model;
    this.children.removeAll(true);
    this.w = this.scale.width / this.scaleFactor;
    this.h = this.scale.height / this.scaleFactor;
    const w = Math.min(this.w, 620);
    const inset = (this.w - w) / 2;
    const mid = this.w / 2;

    // Header: title on a paper strip, close on the left (away from the thumb that works the board below).
    this.add.existing(new Patch(this, 'paper2', inset + 8, 6, w - 16, 50, 0.5)).setDepth(-1);
    kitText(this, mid - 14, 31, m.title, {
      size: 17,
      font: 'display',
      bold: true,
      align: 'center',
      color: COLORS.cream,
      width: w - 96,
    });
    kitIconButton(this, inset + w - 32, 31, iconKey(ICON.close), this.tap(m.onClose), {
      color: 'blue',
    }).setScale(0.62);

    if (m.sides) {
      const gap = 6;
      const sw = (w - 16 - gap * 3) / 4;
      m.sides.forEach((s, i) => {
        const x = inset + 8 + sw / 2 + i * (sw + gap);
        this.button(x, PLAN_HEADER + 26, sw, { label: s.label, onTap: s.onTap }, s.on ? 'red' : 'grey');
      });
    }

    if (m.goals && m.goals.length > 0) {
      const gap = 6;
      const n = m.goals.length;
      const gw = (w - 16 - gap * (n - 1)) / n;
      m.goals.forEach((g, i) => {
        const x = inset + 8 + gw / 2 + i * (gw + gap);
        this.button(
          x,
          PLAN_HEADER + PLAN_SIDES + 26,
          gw,
          { label: g.label, onTap: g.onTap },
          g.on ? 'blue' : 'grey',
        );
      });
    }

    // Footer.
    const top = this.h - PLAN_FOOTER;
    this.add.existing(new Patch(this, 'table', inset + 8, top, w - 16, PLAN_FOOTER - 8, 0.5));
    kitText(this, mid, top + 24, m.hint, {
      size: 14,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#22311b',
      width: w - 48,
    });
    const half = (w - 16 - 24) / 2;
    this.button(inset + 20 + half / 2, top + 70, half, m.setting, 'blue');
    this.button(inset + w - 20 - half / 2, top + 70, half, m.auto, 'grey');
    const backW = 96;
    this.button(inset + 20 + backW / 2, top + 124, backW, m.back, 'grey');
    this.button(inset + w - 20 - (w - 40 - backW - 12) / 2, top + 124, w - 40 - backW - 12, m.save, 'red');
  }

  private tap(action: () => void) {
    return () => {
      play('tap');
      action();
    };
  }

  /** 48 px tall (44 is the floor), full-width of its slot. */
  private button(x: number, y: number, width: number, b: PlanHudButton, kind: 'blue' | 'red' | 'grey') {
    const patch = kind === 'grey' ? 'paper2' : kind === 'red' ? 'btnRed' : 'btnBlue';
    const up = this.add.existing(new Patch(this, patch, x - width / 2, y - 24, width, 48, 0.5));
    kitText(this, x, y - 2, b.label, {
      size: 15,
      bold: true,
      align: 'center',
      color: kind === 'grey' ? COLORS.ink : COLORS.cream,
      stroke: kind === 'grey' ? '#f4ead2' : '#1d2733',
      width: width - 16,
    });
    if (b.disabled) {
      up.setAlpha(0.5);
      return;
    }
    let down = false;
    const reset = () => {
      down = false;
      up.setAlpha(1);
    };
    this.add
      .zone(x, y, width, 52)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        down = true;
        up.setAlpha(0.8);
      })
      .on('pointerout', reset)
      .on('pointerup', () => {
        if (!down) return;
        reset();
        this.tap(b.onTap)();
      });
  }
}
