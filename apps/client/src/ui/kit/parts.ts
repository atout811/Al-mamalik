import Phaser from 'phaser';
import { Patch } from './patch.ts';
import { fitTextSize, isRtl, kitText, measureTextWidth, setKitText, viewSize } from './text.ts';
import { COLORS, type PatchName } from './theme.ts';

/* ------------------------------------------------------------------ panel */

export type PanelVariant = 'paper' | 'paper2' | 'banner' | 'table';

/** Parchment, scroll or wooden-table panel. `x`,`y` = top-left. Put content inside, padded by `PANEL_PAD`. */
export function kitPanel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: PanelVariant = 'paper',
): Patch {
  return scene.add.existing(new Patch(scene, variant, x, y, w, h));
}
export const PANEL_PAD = 24;

/* ----------------------------------------------------------------- banner */

export type BannerColor = 'blue' | 'red' | 'yellow' | 'purple' | 'black';
const RIBBON: Record<BannerColor, PatchName> = {
  blue: 'ribbonBlue',
  red: 'ribbonRed',
  yellow: 'ribbonYellow',
  purple: 'ribbonPurple',
  black: 'ribbonBlack',
};

/** Ribbon with a title. Centred on `x`,`y`; 103 px tall. */
export function kitBanner(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  title: string,
  color: BannerColor = 'blue',
  textSize = 30,
): Phaser.GameObjects.Container {
  const ribbon = new Patch(scene, RIBBON[color], -w / 2, -52, w, 0);
  const label = kitText(scene, 0, -6, title, {
    size: textSize,
    font: textSize < 30 ? 'body' : 'display',
    bold: true,
    color: COLORS.cream,
    align: 'center',
    stroke: '#2a3a4a',
  });
  // Long titles (a room or region name) shrink to fit comfortably inside the flat centre of the ribbon.
  if (label.width > w - 76) label.setScale((w - 76) / label.width);
  const c = scene.add.container(x, y, [ribbon, label]);
  c.setSize(ribbon.outW, ribbon.outH);
  return c;
}

/* ----------------------------------------------------------------- button */

export type ButtonOpts = {
  /** Centre. */
  x: number;
  y: number;
  w?: number;
  h?: number;
  label: string;
  /** red = the one primary action, blue = secondary, grey = tertiary (dark paper strip). */
  color?: 'blue' | 'red' | 'grey';
  onTap?: () => void;
  disabled?: boolean;
  holdMs?: number;
};

export class KitButton extends Phaser.GameObjects.Container {
  private readonly up: Patch;
  private readonly down: Patch;
  private readonly text: Phaser.GameObjects.Text;
  private readonly baseSize: number;
  private readonly maxLabelW: number;
  private enabled: boolean;
  private readonly onTap: (() => void) | undefined;

  constructor(scene: Phaser.Scene, o: ButtonOpts) {
    super(scene, o.x, o.y);
    const w = o.w ?? 220;
    const h = o.h ?? 96;
    const col = o.color ?? 'blue';
    const grey = col === 'grey';
    this.up = new Patch(scene, grey ? 'paper2' : col === 'blue' ? 'btnBlue' : 'btnRed', -w / 2, -h / 2, w, h);
    const bw = this.up.outW;
    const bh = this.up.outH;
    // Pressed art sits 9 px lower and is 9 px shorter, so the bottom edge stays put.
    this.down = grey
      ? new Patch(scene, 'paper2', -bw / 2, -bh / 2 + 9, bw, bh - 9)
      : new Patch(
          scene,
          col === 'blue' ? 'btnBluePressed' : 'btnRedPressed',
          -bw / 2,
          -bh / 2 + 9,
          bw,
          bh - 9,
        );
    this.down.setVisible(false);
    if (grey) this.down.setAlpha(0.8);
    this.baseSize = grey ? 24 : 26;
    this.maxLabelW = bw - 28;
    // Narrow phones: pre-measure the fitted size before creating the Phaser Text so only one texture is uploaded.
    const fit = fitTextSize(o.label, this.maxLabelW, this.baseSize, 18, {
      bold: true,
      stroke: '#1d2733',
    });
    this.text = kitText(scene, 0, -6, o.label, {
      size: fit,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1d2733',
      width: this.maxLabelW,
    });
    this.add([this.up, this.down, this.text]);
    this.setSize(bw, bh);
    this.enabled = !o.disabled;
    this.onTap = o.onTap;
    this.setInteractive({ useHandCursor: true });
    let heldBy: number | undefined;
    let startX = 0;
    let startY = 0;
    this.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.enabled) return;
      heldBy = p.id;
      startX = p.x;
      startY = p.y;
      this.press(true);
    });
    const cancel = () => {
      heldBy = undefined;
      this.press(false);
    };
    this.on('pointerout', cancel);
    this.on('pointercancel', cancel);
    this.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (
        o.holdMs &&
        p.id === heldBy &&
        Math.hypot(p.x - startX, p.y - startY) > 10 * scene.cameras.main.zoom
      )
        cancel();
    });
    this.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (heldBy !== p.id) return;
      cancel();
      if (this.enabled && !p.wasCanceled && p.getDuration() >= (o.holdMs ?? 0)) this.onTap?.();
    });
    this.setAlpha(this.enabled ? 1 : 0.5);
    scene.add.existing(this);
  }

  private press(on: boolean): void {
    this.up.setVisible(!on);
    this.down.setVisible(on);
    this.text.y = on ? 3 : -6;
  }

  setEnabled(on: boolean): this {
    this.enabled = on;
    this.setAlpha(on ? 1 : 0.5);
    return this;
  }

  setLabel(label: string): this {
    const opts = this.text.getData('opts') as { size?: number; bold?: boolean; stroke?: string };
    const fit = fitTextSize(label, this.maxLabelW, this.baseSize, 18, {
      bold: opts.bold ?? true,
      ...(opts.stroke ? { stroke: opts.stroke } : {}),
    });
    if (opts.size !== fit) {
      opts.size = fit;
      this.text.setFontSize(fit);
    }
    setKitText(this.text, label);
    return this;
  }
}

export const kitButton = (scene: Phaser.Scene, o: ButtonOpts): KitButton => new KitButton(scene, o);

/** 64 px square or round button with an icon (any texture key, e.g. `iconKey(3)`) on top. Centred on x,y. */
export function kitIconButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  icon: string,
  onTap?: () => void,
  opts: { color?: 'blue' | 'red'; shape?: 'square' | 'round' } = {},
): Phaser.GameObjects.Container {
  const shape = opts.shape === 'round' ? 'round' : 'sq';
  const col = opts.color === 'red' ? 'Red' : 'Blue';
  const up = scene.add.image(0, 0, `ts:ui:${shape}${col}`).setScale(0.5);
  const down = scene.add.image(0, 0, `ts:ui:${shape}${col}Pressed`).setScale(0.5).setVisible(false);
  const pic = scene.add.image(0, -2, icon).setScale(0.5);
  const c = scene.add.container(x, y, [up, down, pic]);
  c.setSize(64, 64).setInteractive({ useHandCursor: true });
  const set = (on: boolean) => {
    up.setVisible(!on);
    down.setVisible(on);
    pic.y = on ? 1 : -2;
  };
  c.on('pointerdown', () => set(true));
  c.on('pointerout', () => set(false));
  c.on('pointerup', () => {
    if (!down.visible) return;
    set(false);
    onTap?.();
  });
  return c;
}

/* --------------------------------------------------------------- list row */

export type RowOpts = {
  wrapTitle?: boolean;
  x: number;
  y: number;
  w: number;
  h?: number;
  title: string;
  subtitle?: string;
  /** Short text on the far side (a cost, a level, a time). */
  value?: string;
  icon?: string;
  onTap?: () => void;
};

const ROW_PAD_Y = 11;
const ROW_SUB_GAP = 3;

function rowValueReserve(value: string | undefined): number {
  if (!value) return 0;
  const measured = measureTextWidth(value, { size: 18, bold: true }) ?? value.length * 11;
  if (value === '‹' || value === '✓') return Math.max(24, Math.ceil(measured) + 12);
  return Math.max(52, Math.ceil(measured) + 16);
}

function layoutRowTexts(
  title: Phaser.GameObjects.Text,
  sub: Phaser.GameObjects.Text | null,
  h: number,
): number {
  const contentH = title.height + (sub ? ROW_SUB_GAP + sub.height : 0);
  const topY = (h - contentH) / 2;
  title.y = Math.round(topY + title.height / 2);
  if (sub) sub.y = Math.round(topY + title.height + ROW_SUB_GAP + sub.height / 2);
  return contentH;
}

type RowRefs = {
  title: Phaser.GameObjects.Text;
  subtitle: Phaser.GameObjects.Text | null;
  value: Phaser.GameObjects.Text | null;
  tw: number;
  valReserve: number;
  h: number;
  baseH: number;
  wrapTitle: boolean;
};
const rowRefs = new WeakMap<Phaser.GameObjects.Container, RowRefs>();

/** Update a `kitRow`'s texts in place without recreating its container or nine-patch. */
export function patchKitRow(
  c: Phaser.GameObjects.Container,
  next: Pick<RowOpts, 'title' | 'subtitle' | 'value'>,
): boolean {
  const refs = rowRefs.get(c);
  if (!refs) return false;
  if (!!next.subtitle !== !!refs.subtitle) return false;
  if (!!next.value !== !!refs.value) return false;
  if (refs.value && next.value !== undefined) {
    const nextW = measureTextWidth(next.value, { size: 18, bold: true }) ?? next.value.length * 11;
    if (Math.ceil(nextW) + 12 > refs.valReserve) return false;
  }
  if (!refs.wrapTitle) {
    const titleSize = fitTextSize(next.title, refs.tw, 18, 13, { bold: true });
    const opts = refs.title.getData('opts') as { size?: number };
    if (opts.size !== titleSize) {
      opts.size = titleSize;
      refs.title.setFontSize(titleSize);
    }
  }
  setKitText(refs.title, next.title);
  if (refs.subtitle && next.subtitle !== undefined) {
    const subSize = fitTextSize(next.subtitle, refs.tw, 14, 11, {});
    const opts = refs.subtitle.getData('opts') as { size?: number };
    if (opts.size !== subSize) {
      opts.size = subSize;
      refs.subtitle.setFontSize(subSize);
    }
    setKitText(refs.subtitle, next.subtitle);
  }
  if (refs.value && next.value !== undefined) {
    setKitText(refs.value, next.value);
  }
  const contentH = refs.title.height + (refs.subtitle ? ROW_SUB_GAP + refs.subtitle.height : 0);
  const neededH = Math.max(refs.baseH, Math.ceil(contentH + ROW_PAD_Y * 2));
  if (neededH !== refs.h) return false;
  layoutRowTexts(refs.title, refs.subtitle, refs.h);
  return true;
}

export function kitRow(scene: Phaser.Scene, o: RowOpts): Phaser.GameObjects.Container {
  const baseH = o.h ?? 56;
  const bg = new Patch(scene, 'paper', 0, 0, o.w, baseH, 0.5);
  const parts: Phaser.GameObjects.GameObject[] = [bg];
  const rtl = isRtl(o.title);
  const startX = rtl ? o.w - 18 : 18;
  let textX = startX;
  let iconImg: Phaser.GameObjects.Image | null = null;
  if (o.icon) {
    iconImg = scene.add.image(rtl ? startX - 16 : startX + 16, baseH / 2, o.icon).setScale(0.5);
    parts.push(iconImg);
    textX = rtl ? startX - 42 : startX + 42;
  }
  const iconReserve = o.icon ? 42 : 0;
  const valReserve = rowValueReserve(o.value);
  const tw = Math.max(80, o.w - 36 - iconReserve - valReserve);
  const titleSize = o.wrapTitle ? 18 : fitTextSize(o.title, tw, 18, 13, { bold: true });
  const title = kitText(scene, textX, baseH / 2, o.title, {
    size: titleSize,
    bold: true,
    width: tw,
  });
  parts.push(title);
  let sub: Phaser.GameObjects.Text | null = null;
  if (o.subtitle) {
    const subSize = fitTextSize(o.subtitle, tw, 14, 11, {});
    sub = kitText(scene, textX, baseH / 2, o.subtitle, {
      size: subSize,
      color: COLORS.inkSoft,
      width: tw,
    });
    parts.push(sub);
  }
  const contentH = title.height + (sub ? ROW_SUB_GAP + sub.height : 0);
  const h = Math.max(baseH, Math.ceil(contentH + ROW_PAD_Y * 2));
  if (h !== baseH) bg.resize(o.w, h);
  layoutRowTexts(title, sub, h);
  if (iconImg) iconImg.y = h / 2;
  let val: Phaser.GameObjects.Text | null = null;
  if (o.value) {
    const far = rtl ? 18 : o.w - 18;
    val = kitText(scene, far, h / 2, o.value, { size: 18, bold: true, align: 'end', color: COLORS.good });
    val.setOrigin(rtl ? 0 : 1, 0.5);
    parts.push(val);
  }
  const c = scene.add.container(o.x, o.y, parts);
  c.setSize(o.w, h);
  rowRefs.set(c, { title, subtitle: sub, value: val, tw, valReserve, h, baseH, wrapTitle: !!o.wrapTitle });
  if (o.onTap) {
    c.setInteractive(new Phaser.Geom.Rectangle(o.w / 2, h / 2, o.w, h), Phaser.Geom.Rectangle.Contains);
    c.on('pointerdown', () => c.setAlpha(0.75));
    c.on('pointerout', () => c.setAlpha(1));
    c.on('pointerup', () => {
      const hit = c.alpha < 1;
      c.setAlpha(1);
      if (hit) o.onTap?.();
    });
  }
  return c;
}

/* ---------------------------------------------------------- resource chip */

export type ChipHandle = Phaser.GameObjects.Container & { setValue(v: string): void };

/** Small parchment pill: icon + number. `x`,`y` = top-left, height 49. */
export function kitChip(
  scene: Phaser.Scene,
  x: number,
  y: number,
  icon: string,
  value: string,
  w = 120,
): ChipHandle {
  const bg = new Patch(scene, 'paper', 0, 0, w, 49, 0.5);
  const pic = scene.add.image(26, bg.outH / 2, icon).setScale(0.5);
  const txt = kitText(scene, 46, bg.outH / 2, value, { size: 17, bold: true });
  txt.setOrigin(0, 0.5).setAlign('left');
  const c = scene.add.container(x, y, [bg, pic, txt]) as ChipHandle;
  c.setSize(w, bg.outH);
  c.setValue = (v: string) => {
    txt.setText(v);
  };
  return c;
}

/* --------------------------------------------------------------- progress */

const barRefs = new WeakMap<Phaser.GameObjects.Container, { bar: Phaser.GameObjects.Image; inner: number }>();

/** Update a `kitBar`'s fill ratio `[0, 1]` in place without rebuilding the bar. */
export function patchKitBar(c: Phaser.GameObjects.Container, fill: number): boolean {
  const refs = barRefs.get(c);
  if (!refs) return false;
  refs.bar.setDisplaySize(Math.max(1, refs.inner * Phaser.Math.Clamp(fill, 0, 1)), 24).setVisible(fill > 0);
  return true;
}

/** Thick bar with fill 0–1. `x`,`y` = top-left, height 51. */
export function kitBar(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  fill: number,
): Phaser.GameObjects.Container {
  const base = new Patch(scene, 'bar', 0, 0, w, 51);
  const inner = w - 24 - 14;
  const bar = scene.add.image(20, 14, 'ts:ui:barFill').setOrigin(0, 0).setCrop(0, 20, 64, 24);
  bar.setDisplaySize(Math.max(1, inner * Phaser.Math.Clamp(fill, 0, 1)), 24).setVisible(fill > 0);
  const c = scene.add.container(x, y, [base, bar]).setSize(w, 51);
  barRefs.set(c, { bar, inner });
  return c;
}

/* ------------------------------------------------------------------ toast */

export type ToastKind = 'info' | 'good' | 'bad';
const TOAST_COLOR: Record<ToastKind, BannerColor> = { info: 'blue', good: 'yellow', bad: 'red' };

/** Slides a ribbon down from the top edge, holds, slides out. Several toasts stack. */
export function kitToast(
  scene: Phaser.Scene,
  text: string,
  kind: ToastKind = 'info',
  ms = 2200,
  y = 62,
): Phaser.GameObjects.Container {
  const { w } = viewSize(scene);
  const open = (scene.registry.get('kit:toasts') as number | undefined) ?? 0;
  scene.registry.set('kit:toasts', open + 1);
  const banner = kitBanner(
    scene,
    w / 2,
    -60,
    Math.min(w - 16, 360),
    text,
    TOAST_COLOR[kind],
    text.length > 24 ? 17 : 30,
  );
  banner.setDepth(10_000).setScrollFactor(0);
  scene.tweens.add({
    targets: banner,
    y: y + open * 84,
    duration: 260,
    ease: 'Back.easeOut',
    onComplete: () => {
      scene.time.delayedCall(ms, () => {
        // Replaced by a newer toast in the meantime.
        if (!banner.active) return;
        scene.tweens.add({
          targets: banner,
          y: -60,
          duration: 200,
          ease: 'Sine.easeIn',
          onComplete: () => {
            banner.destroy();
            scene.registry.set(
              'kit:toasts',
              Math.max(0, ((scene.registry.get('kit:toasts') as number) ?? 1) - 1),
            );
          },
        });
      });
    },
  });
  return banner;
}

/* ------------------------------------------------------------------ modal */

export type ModalOpts = {
  title: string;
  body: string;
  buttons: { label: string; color?: 'blue' | 'red'; onTap?: () => void }[];
  /** Closes when the dim area is tapped. Default false. */
  dismissable?: boolean;
};
export type ModalHandle = { close(): void };

/** Pinned to the screen (scroll factor 0). Dim screen, paper panel with a ribbon title, text and buttons. Any button closes it after its action. */
export function kitModal(scene: Phaser.Scene, o: ModalOpts): ModalHandle {
  const { w, h } = viewSize(scene);
  const pw = Math.min(w - 32, 340);
  const bodyTxt = kitText(scene, 0, 0, o.body, { size: 18, width: pw - 2 * PANEL_PAD - 8, align: 'center' });
  const bodyH = bodyTxt.height;
  const ph = Math.max(220, 60 + bodyH + 24 + 96 + 24);
  const top = (h - ph) / 2;
  const dim = scene.add.rectangle(0, 0, w, h, COLORS.shade, 0.6).setOrigin(0, 0).setInteractive();
  const panel = kitPanel(scene, (w - pw) / 2, top, pw, ph, 'paper');
  const title = kitBanner(scene, w / 2, top - 4, Math.min(pw + 24, w - 8), o.title, 'blue');
  bodyTxt.setPosition(w / 2, top + 70 + bodyH / 2);
  // Flat, not nested in one container: Phaser hit-tests children of a container against the world, so an
  // interactive child inside a scroll-factor-0 container would miss its clicks on a scrolled camera.
  const parts: Phaser.GameObjects.GameObject[] = [dim, panel, bodyTxt, title];
  const close = () => {
    for (const o of parts) o.destroy();
  };
  if (o.dismissable) dim.on('pointerup', close);
  const n = o.buttons.length;
  const bw = Math.min(160, (pw - 2 * PANEL_PAD - (n - 1) * 8) / n + 8);
  o.buttons.forEach((b, i) => {
    parts.push(
      new KitButton(scene, {
        x: w / 2 + (i - (n - 1) / 2) * (bw + 4),
        y: top + ph - 56,
        w: bw,
        label: b.label,
        color: b.color ?? 'blue',
        onTap: () => {
          close();
          b.onTap?.();
        },
      }),
    );
  });
  parts.forEach((o, i) => (o as Phaser.GameObjects.Image).setScrollFactor(0).setDepth(9_000 + i));
  return { close };
}
