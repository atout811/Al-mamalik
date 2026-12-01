import Phaser from 'phaser';
import { Patch } from './patch.ts';
import { isRtl, kitText, setKitText, viewSize } from './text.ts';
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
  // Long titles (a room or region name) shrink to fit the ribbon instead of spilling past its ends.
  if (label.width > w - 46) label.setScale((w - 46) / label.width);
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
  private enabled: boolean;
  private readonly onTap: (() => void) | undefined;

  private fitLabel(raw: string, size: number, maxW: number): void {
    const opts = this.text.getData('opts') as { size?: number };
    let sz = size;
    while (sz > 18 && (this.text.height > sz * 1.7 || this.text.width > maxW)) {
      sz -= 1;
      opts.size = sz;
      this.text.setFontSize(sz);
      setKitText(this.text, raw);
    }
  }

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
    this.text = kitText(scene, 0, -6, o.label, {
      size: grey ? 24 : 26,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#1d2733',
      width: bw - 28,
    });
    // A narrow button on a 360 px phone: step the label down until it sits on one line (or 18 px).
    this.fitLabel(o.label, grey ? 24 : 26, bw - 28);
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

/** One tappable row on parchment. `x`,`y` = top-left; reading starts at the right edge for Arabic. */
/** Narrow phones: a long title must stay on its plate's single line, so step the size down until it fits. */
function shrinkToLine(
  t: Phaser.GameObjects.Text,
  raw: string,
  size: number,
  min: number,
): Phaser.GameObjects.Text {
  const opts = t.getData('opts') as { size?: number };
  let sz = size;
  while (sz > min && t.height > sz * 1.7) {
    sz -= 1;
    opts.size = sz;
    t.setFontSize(sz);
    setKitText(t, raw);
  }
  return t;
}

export function kitRow(scene: Phaser.Scene, o: RowOpts): Phaser.GameObjects.Container {
  const h = o.h ?? 56;
  const bg = new Patch(scene, 'paper', 0, 0, o.w, h, 0.5);
  const parts: Phaser.GameObjects.GameObject[] = [bg];
  const rtl = isRtl(o.title);
  const startX = rtl ? o.w - 18 : 18;
  let textX = startX;
  if (o.icon) {
    parts.push(scene.add.image(rtl ? startX - 16 : startX + 16, h / 2, o.icon).setScale(0.5));
    textX = rtl ? startX - 42 : startX + 42;
  }
  const tw = o.w - (o.wrapTitle && !o.icon ? (o.value ? 88 : 36) : 140);
  const title = kitText(scene, textX, o.subtitle ? (h - 22) / 2 : h / 2, o.title, {
    size: 18,
    bold: true,
    width: tw,
  });
  parts.push(o.wrapTitle ? title : shrinkToLine(title, o.title, 18, 13));
  if (o.subtitle) {
    const sub = kitText(scene, textX, o.wrapTitle ? h - 15 : h / 2 + 11, o.subtitle, {
      size: 14,
      color: COLORS.inkSoft,
      width: tw,
    });
    parts.push(shrinkToLine(sub, o.subtitle, 14, 11));
  }
  if (o.value) {
    const far = rtl ? 18 : o.w - 18;
    const t = kitText(scene, far, h / 2, o.value, { size: 18, bold: true, align: 'end', color: COLORS.good });
    t.setOrigin(rtl ? 0 : 1, 0.5);
    parts.push(t);
  }
  const c = scene.add.container(o.x, o.y, parts);
  c.setSize(o.w, h);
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
  return scene.add.container(x, y, [base, bar]).setSize(w, 51);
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
