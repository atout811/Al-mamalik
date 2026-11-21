/**
 * Draws a `PanelModel` with the kit. One scene for pages, bottom sheets and modals.
 * Body content scrolls on its own camera (clipped by its viewport); the frame, dim and close seal are pinned.
 */
import Phaser from 'phaser';
import { ICON, iconKey, loadTsAssets } from '../tsAssets.ts';
import {
  COLORS,
  FONTS,
  KitButton,
  PANEL_PAD,
  Patch,
  TYPE,
  glyphSeal,
  isRtl,
  kitBanner,
  kitBar,
  kitIconButton,
  kitPanel,
  kitRow,
  kitText,
  prepareKit,
  viewSize,
} from '../kit/index.ts';
import { play } from '../sound.ts';
import {
  modelSig,
  resolveBlock,
  type Block,
  type InputRect,
  type PanelMode,
  type PanelModel,
  type Tone,
  type ToolGlyph,
} from './blocks.ts';

export type PanelHost = {
  /** The height the sheet wants (CSS px) so the DOM host can shrink to it. */
  onMeasure: (h: number) => void;
  onInputs: (rects: InputRect[]) => void;
  mapToolSeals: boolean;
};

const MAX_W = 430;
const PAD = 28;
const GAP = 10;
const MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const TONE: Record<Tone, string> = {
  ink: COLORS.ink,
  muted: COLORS.inkSoft,
  good: COLORS.good,
  bad: COLORS.bad,
  gold: '#9a6a10',
  cream: COLORS.cream,
};
type Path = readonly (string | number)[];

export class PanelScene extends Phaser.Scene {
  private model: PanelModel = { blocks: [] };
  private sig = '';
  private built = false;
  private content!: Phaser.GameObjects.Container;
  private fixed!: Phaser.GameObjects.Container;
  private body!: Phaser.Cameras.Scene2D.Camera;
  private scroll = 0;
  private contentH = 0;
  private view = { x: 0, y: 0, w: 0, h: 0 };
  private inputs: { id: string; x: number; y: number; w: number; h: number }[] = [];
  private lock = 0;
  private moved = false;
  private drag: { y: number; s: number } | null = null;
  private lastSize = '';
  private opened = false;
  private pending = false;

  constructor(
    private readonly zoom: number,
    private readonly mode: PanelMode,
    private readonly host: PanelHost,
  ) {
    super('panel');
  }

  preload(): void {
    loadTsAssets(this, { groups: ['ui'] });
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0);
    if (this.mode === 'page') cam.setBackgroundColor(0x2a2118);
    prepareKit(this);
    this.content = this.add.container(0, 0);
    this.fixed = this.add.container(0, 0);
    this.body = this.cameras.add(0, 0, 10, 10);
    this.body.setOrigin(0, 0).setZoom(this.zoom);
    cam.ignore(this.content);
    this.body.ignore(this.fixed);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.moved = false;
      if (this.inBody(p)) this.drag = { y: p.y, s: this.scroll };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag || !p.isDown) return;
      const dy = (p.y - this.drag.y) / this.zoom;
      if (Math.abs(dy) > 8) this.moved = true;
      if (this.moved && this.lock === 0) this.setScroll(this.drag.s - dy);
    });
    this.input.on('pointerup', () => {
      this.drag = null;
      if (this.pending) {
        this.pending = false;
        this.time.delayedCall(40, () => this.setModel(this.model));
      }
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      if (this.lock === 0) this.setScroll(this.scroll + dy);
    });
    this.scale.on('resize', () => this.relayoutIfSized());
    this.built = true;
    this.rebuild();
  }

  setModel(model: PanelModel): void {
    this.model = model;
    if (!this.built) return;
    // Never tear the page down under a finger that is mid-tap; redraw as soon as it lifts.
    if (this.input.activePointer.isDown) {
      this.pending = true;
      return;
    }
    const sig = `${modelSig(model)}|${model.blocks.map((b) => (b.k === 'custom' ? b.sig : '')).join('')}`;
    if (sig === this.sig) return;
    this.rebuild();
  }

  private inBody(p: Phaser.Input.Pointer): boolean {
    const x = p.x / this.zoom;
    const y = p.y / this.zoom;
    return (
      x >= this.view.x && x <= this.view.x + this.view.w && y >= this.view.y && y <= this.view.y + this.view.h
    );
  }

  private setScroll(v: number): void {
    const max = Math.max(0, this.contentH - this.view.h);
    this.scroll = Phaser.Math.Clamp(v, 0, max);
    this.body.setScroll(0, this.scroll);
    this.pushInputs();
  }

  private relayoutIfSized(): void {
    const key = `${this.scale.width}x${this.scale.height}`;
    if (this.built && key !== this.lastSize) this.rebuild();
  }

  private pushInputs(): void {
    if (this.inputs.length === 0) {
      this.host.onInputs([]);
      return;
    }
    this.host.onInputs(
      this.inputs.map((i) => {
        const top = this.view.y + i.y - this.scroll;
        return {
          id: i.id,
          left: this.view.x + i.x,
          top,
          width: i.w,
          height: i.h,
          visible: top >= this.view.y - 2 && top + i.h <= this.view.y + this.view.h + 2,
        };
      }),
    );
  }

  /* ------------------------------------------------------------- build */

  private rebuild(): void {
    this.sig = `${modelSig(this.model)}|${this.model.blocks
      .map((b) => (b.k === 'custom' ? b.sig : ''))
      .join('')}`;
    this.lastSize = `${this.scale.width}x${this.scale.height}`;
    this.content.removeAll(true);
    this.fixed.removeAll(true);
    this.inputs = [];
    this.lock = 0;
    const { w, h } = viewSize(this);

    if (this.mode === 'float') {
      this.view = { x: 0, y: 0, w, h };
      this.contentH = this.renderBlocks(this.model.blocks, 0, 0, w, this.content, []);
      this.host.onMeasure(Math.ceil(this.contentH));
      if (this.model.entrance && !this.opened) {
        this.opened = true;
        if (!window.matchMedia(MOTION_QUERY).matches) {
          this.content.setAlpha(0).setY(12);
          this.tweens.add({ targets: this.content, y: 0, alpha: 1, duration: 250, ease: 'Cubic.easeOut' });
        }
      }
    } else if (this.mode === 'page') {
      const cw = Math.min(w - 24, MAX_W);
      this.view = { x: (w - cw) / 2, y: 0, w: cw, h };
      this.contentH = this.renderBlocks(this.model.blocks, 0, 14, cw, this.content, []) + 14 + 24;
    } else {
      this.buildSheet(w, h);
    }
    this.body.setViewport(
      this.view.x * this.zoom,
      this.view.y * this.zoom,
      this.view.w * this.zoom,
      this.view.h * this.zoom,
    );
    this.setScroll(this.scroll);
    this.pushInputs();
  }

  private buildSheet(w: number, h: number): void {
    const sw = Math.min(w, MAX_W);
    const sx = (w - sw) / 2;
    const headH = 60;
    const inner = sw - 2 * PANEL_PAD;
    // Measure first on a throwaway container.
    const probe = this.add.container(0, 0);
    const bodyH = this.renderBlocks(this.model.blocks, 0, 0, inner, probe, []);
    probe.destroy(true);
    this.inputs = [];
    const needed = headH + bodyH + PANEL_PAD + 12;
    this.host.onMeasure(Math.ceil(needed));
    const panelH = Math.min(needed, h - (this.mode === 'modal' ? 40 : 0));
    const top = h - panelH;
    const vh = panelH - headH - PANEL_PAD;
    this.view = { x: sx + PANEL_PAD, y: top + headH, w: inner, h: vh };
    this.contentH = this.renderBlocks(this.model.blocks, 0, 0, inner, this.content, []);

    const group: Phaser.GameObjects.GameObject[] = [];
    if (this.mode === 'modal') {
      const dim = this.add.rectangle(0, 0, w, h, COLORS.shade, 0.55).setOrigin(0, 0).setInteractive();
      dim.on('pointerup', (pointer: Phaser.Input.Pointer) => {
        if (!this.moved && pointer.y / this.zoom < top + this.fixed.y) this.model.onClose?.();
      });
      this.fixed.add(dim);
      if (!this.opened && !window.matchMedia(MOTION_QUERY).matches) {
        dim.setAlpha(0);
        this.tweens.add({ targets: dim, alpha: 0.55, duration: 220 });
      }
    }
    const frame = kitPanel(this, sx, top, sw, panelH, 'paper');
    // Swallow taps on the frame so they do not reach the dim behind.
    frame.setSize(sw, panelH);
    this.fixed.add(frame);
    group.push(frame);
    const title = kitText(this, sx + sw - PANEL_PAD - 4, top + headH / 2 + 4, this.model.title ?? '', {
      size: 24,
      font: 'display',
      bold: true,
      width: sw - 2 * PANEL_PAD - 70,
    });
    this.fixed.add(title);
    group.push(title);
    if (this.model.onClose) {
      const close = kitIconButton(
        this,
        sx + PANEL_PAD + 22,
        top + headH / 2 + 2,
        iconKey(ICON.close),
        () => this.model.onClose?.(),
        { color: 'red', shape: 'round' },
      );
      close.setScale(0.8);
      this.fixed.add(close);
      group.push(close);
    }
    if (!this.opened) {
      this.opened = true;
      play('page');
      if (window.matchMedia(MOTION_QUERY).matches) return;
      // Slide the whole sheet up from below. The body camera follows through its viewport offset.
      const slide = h - top;
      this.fixed.y = slide;
      this.body.setViewport(
        this.view.x * this.zoom,
        (this.view.y + slide) * this.zoom,
        this.view.w * this.zoom,
        vh * this.zoom,
      );
      this.tweens.add({
        targets: this.fixed,
        y: 0,
        duration: 280,
        ease: 'Back.easeOut',
        onUpdate: () => {
          this.body.setViewport(
            this.view.x * this.zoom,
            (this.view.y + this.fixed.y) * this.zoom,
            this.view.w * this.zoom,
            vh * this.zoom,
          );
        },
      });
    }
  }

  /* ----------------------------------------------------------- blocks */

  private tapOf(path: Path): () => void {
    return () => {
      if (this.moved) return;
      const b = resolveBlock(this.model.blocks, path);
      const fn = b?.['onTap'] as (() => void) | undefined;
      fn?.();
    };
  }

  /** Draw blocks top to bottom; returns the height used. */
  private renderBlocks(
    blocks: readonly Block[],
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    base: Path,
  ): number {
    let cy = y;
    blocks.forEach((b, i) => {
      const path: Path = base.length === 0 ? [i] : [...base, i];
      cy += this.renderOne(b, x, cy, w, parent, path) + GAP;
    });
    return Math.max(0, cy - GAP - y);
  }

  private startX(text: string, x: number, w: number): number {
    return isRtl(text) ? x + w : x;
  }

  /** A round seal with a drawn glyph, a pack icon or a text label. 48 px wide. */
  private toolSeal(
    x: number,
    y: number,
    glyph: ToolGlyph | undefined,
    icon: string | undefined,
    label: string | undefined,
    onTap: () => void,
  ): Phaser.GameObjects.Container {
    if (this.host.mapToolSeals && glyph) return glyphSeal(this, x, y, TOOL_D / 2, glyph, onTap);
    const k = TOOL_D / 128;
    const up = this.add.image(0, 0, 'ts:ui:roundBlue').setScale(k);
    const down = this.add.image(0, 0, 'ts:ui:roundBluePressed').setScale(k).setVisible(false);
    const pic = icon
      ? this.add.image(0, -1, icon).setScale(0.4)
      : glyph
        ? drawToolGlyph(this, glyph)
        : kitText(this, 0, -1, label ?? '', { size: 20, bold: true, color: COLORS.cream, align: 'center' });
    const c = this.add.container(x, y, [up, down, pic]);
    c.setSize(TOOL_D, TOOL_D).setInteractive({ useHandCursor: true });
    const set = (on: boolean) => {
      up.setVisible(!on);
      down.setVisible(on);
      pic.y = on ? 1 : -1;
    };
    c.on('pointerdown', () => set(true));
    c.on('pointerout', () => set(false));
    c.on('pointerup', () => {
      if (!down.visible) return;
      set(false);
      onTap();
    });
    return c;
  }

  private renderOne(
    b: Block,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
  ): number {
    switch (b.k) {
      case 'gap':
        return b.h ?? 8;
      case 'tools': {
        // One coherent set: 48 px round seals (as in the tab bar), 10 px apart, centred in the host column.
        b.items.forEach((it, j) => {
          const cy = TOOL_D / 2 + j * (TOOL_D + TOOL_GAP);
          const tap = this.tapOf([...path, 'items', j]);
          parent.add(this.toolSeal(x + w / 2, y + cy, it.glyph, it.icon, it.label, tap));
        });
        return b.items.length * (TOOL_D + TOOL_GAP) - TOOL_GAP;
      }
      case 'title': {
        const ban = kitBanner(this, x + w / 2, y + 46, Math.min(w, 340), b.text, b.color ?? 'blue');
        parent.add(ban);
        return 92;
      }
      case 'heading': {
        const t = kitText(this, this.startX(b.text, x, w), y + 16, b.text, {
          size: TYPE.title.size,
          font: 'display',
          bold: true,
          color: TONE[b.tone ?? 'ink'],
          width: w,
        });
        parent.add(t);
        return Math.max(32, t.height);
      }
      case 'text': {
        const t = kitText(this, b.center ? x + w / 2 : this.startX(b.text, x, w), y, b.text, {
          size: b.size ?? 17,
          color: TONE[b.tone ?? 'ink'],
          width: w,
          align: b.center ? 'center' : 'start',
        });
        t.setOrigin(t.originX, 0);
        parent.add(t);
        return Math.max(20, t.height);
      }
      case 'row': {
        const rowH = b.h ?? (b.subtitle ? 66 : 56);
        const row = kitRow(this, {
          x,
          y,
          w,
          h: rowH,
          title: b.title,
          ...(b.subtitle ? { subtitle: b.subtitle } : {}),
          ...(b.value ? { value: b.value } : {}),
          ...(b.icon ? { icon: b.icon } : {}),
          ...(b.onTap ? { onTap: this.tapOf(path) } : {}),
        });
        parent.add(row);
        return rowH;
      }
      case 'button': {
        const bw = b.w ?? Math.min(w, 240);
        const btn = new KitButton(this, {
          x: x + w / 2,
          y: y + 48,
          w: bw,
          h: 96,
          label: b.label,
          color: b.color ?? 'blue',
          disabled: !!b.disabled,
          onTap: this.tapOf(path),
        });
        parent.add(btn);
        btn.y = y + btn.height / 2;
        return btn.height;
      }
      case 'buttons': {
        const n = b.items.length;
        const gap = 8;
        const bw = Math.min(200, (w - gap * (n - 1)) / n);
        // First item at the right edge (RTL reading order).
        let rowH = 96;
        b.items.forEach((it, j) => {
          const btn = new KitButton(this, {
            x: x + w - bw / 2 - j * (bw + gap),
            y: y + 48,
            w: bw,
            h: 96,
            label: it.label,
            color: it.color ?? 'blue',
            disabled: !!it.disabled,
            onTap: this.tapOf([...path, 'items', j]),
          });
          parent.add(btn);
          rowH = Math.max(rowH, btn.height);
        });
        return rowH;
      }
      case 'chips':
        return this.renderChips(b, x, y, w, parent, path);
      case 'bar': {
        const bar = kitBar(this, x, y, w, b.fill);
        parent.add(bar);
        if (b.label) {
          const t = kitText(this, x + w / 2, y + 25, b.label, {
            size: 15,
            bold: true,
            color: COLORS.cream,
            align: 'center',
            stroke: '#2a1c10',
          });
          parent.add(t);
        }
        return 51;
      }
      case 'stepper':
        return this.renderStepper(b, x, y, w, parent, path);
      case 'input': {
        const l = kitText(this, this.startX(b.label, x, w), y + 12, b.label, {
          size: TYPE.body.size,
          bold: true,
          width: w,
        });
        parent.add(l);
        const g = this.add.graphics();
        g.fillStyle(0xfbf3df, 1).fillRoundedRect(x, y + 28, w, 50, 8);
        g.lineStyle(3, 0x8a6a3b, 1).strokeRoundedRect(x, y + 28, w, 50, 8);
        parent.add(g);
        const m = parent.getWorldTransformMatrix();
        this.inputs.push({ id: b.id, x: m.tx + x + 4, y: m.ty + y + 32, w: w - 8, h: 42 });
        return 80;
      }
      case 'card':
        return this.renderCard(b, x, y, w, parent, path);
      case 'custom': {
        const sub = this.add.container(x, y);
        parent.add(sub);
        b.draw({
          scene: this,
          parent: sub,
          w,
          lockScroll: (on) => {
            this.lock = Math.max(0, this.lock + (on ? 1 : -1));
          },
          scrolled: () => this.moved,
          toLocal: (p) => {
            const wp = p.positionToCamera(this.body) as { x: number; y: number };
            const pt = sub.getWorldTransformMatrix().applyInverse(wp.x, wp.y);
            return { x: pt.x, y: pt.y };
          },
          tick: () => this.setModelSigDirty(),
        });
        return b.h;
      }
    }
  }

  private setModelSigDirty(): void {
    this.sig = '';
  }

  private renderCard(
    b: Extract<Block, { k: 'card' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
  ): number {
    const sub = this.add.container(x, y);
    parent.add(sub);
    let cy = PAD;
    if (b.title) {
      const t = kitText(this, this.startX(b.title, PAD, w - 2 * PAD), cy + 14, b.title, {
        size: 21,
        font: 'display',
        bold: true,
        width: w - 2 * PAD,
      });
      sub.add(t);
      cy += Math.max(30, t.height) + 6;
    }
    cy += this.renderBlocks(b.children, PAD, cy, w - 2 * PAD, sub, [...path, 'children']);
    const total = cy + PAD;
    const bg = new Patch(this, 'paper', 0, 0, w, total, 1);
    sub.addAt(bg, 0);
    return Math.max(total, bg.outH);
  }

  private renderChips(
    b: Extract<Block, { k: 'chips' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
  ): number {
    const rowH = 46;
    let cx = x + w;
    let cy = y;
    const tap = (j: number) => this.tapOf([...path, 'items', j]);
    b.items.forEach((it, j) => {
      const label = kitText(this, 0, 0, it.label, { size: 16, bold: true, align: 'center' });
      const cw = Math.min(w, Math.max(64, label.width + 28));
      if (cx - cw < x - 0.5 && cx !== x + w) {
        cx = x + w;
        cy += rowH + 8;
      }
      const left = cx - cw;
      const g = this.add.graphics();
      g.fillStyle(it.on ? 0x3d6fa5 : 0xe8dcc0, 1).fillRoundedRect(0, 0, cw, rowH, 10);
      g.lineStyle(3, it.on ? 0x1f3d63 : 0x8a6a3b, 1).strokeRoundedRect(0, 0, cw, rowH, 10);
      label.setPosition(cw / 2, rowH / 2).setColor(it.on ? COLORS.cream : COLORS.ink);
      const c = this.add.container(left, cy, [g, label]);
      c.setSize(cw, rowH);
      if (!it.disabled && it.onTap) {
        c.setInteractive(
          new Phaser.Geom.Rectangle(cw / 2, rowH / 2, cw, rowH),
          Phaser.Geom.Rectangle.Contains,
        );
        c.on('pointerup', tap(j));
      } else if (it.disabled) c.setAlpha(0.5);
      parent.add(c);
      cx = left - 8;
    });
    return cy + rowH - y;
  }

  private renderStepper(
    b: Extract<Block, { k: 'stepper' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
  ): number {
    const l = kitText(this, this.startX(b.label, x, w), y + 12, b.label, { size: 16, bold: true, width: w });
    parent.add(l);
    const step = b.step ?? 1;
    const mk = (cx: number, label: string, delta: number) => {
      const bw = 56;
      const off = delta < 0 ? b.value <= b.min : b.value >= b.max;
      const g0 = this.add.graphics();
      g0.fillStyle(delta < 0 ? 0xb8453b : 0x3d6fa5, 1).fillRoundedRect(0, 0, bw, 52, 10);
      g0.lineStyle(3, delta < 0 ? 0x6e2a24 : 0x1f3d63, 1).strokeRoundedRect(0, 0, bw, 52, 10);
      const t0 = kitText(this, bw / 2, 26, label, {
        size: 20,
        bold: true,
        align: 'center',
        color: COLORS.cream,
      });
      const c0 = this.add.container(cx - bw / 2, y + 32, [g0, t0]);
      c0.setSize(bw, 52).setAlpha(off ? 0.4 : 1);
      if (!off) {
        c0.setInteractive(new Phaser.Geom.Rectangle(bw / 2, 26, bw, 52), Phaser.Geom.Rectangle.Contains);
        c0.on('pointerup', () => {
          if (this.moved) return;
          const cur = resolveBlock(this.model.blocks, path) as typeof b | undefined;
          const cv = cur?.value ?? b.value;
          (cur?.onChange ?? b.onChange)(Phaser.Math.Clamp(cv + delta, b.min, b.max));
        });
      }
      parent.add(c0);
    };
    const mid = x + w / 2;
    const g = this.add.graphics();
    g.fillStyle(0xfbf3df, 1).fillRoundedRect(mid - 44, y + 32, 88, 52, 8);
    g.lineStyle(3, 0x8a6a3b, 1).strokeRoundedRect(mid - 44, y + 32, 88, 52, 8);
    parent.add(g);
    parent.add(kitText(this, mid, y + 58, String(b.value), { size: 24, bold: true, align: 'center' }));
    mk(mid - 44 - 8 - 28, '−', -step);
    mk(mid + 44 + 8 + 28, '+', step);
    if (step === 1 && b.max - b.min >= 20) {
      mk(mid - 44 - 8 - 56 - 8 - 28, '−10', -10);
      mk(mid + 44 + 8 + 56 + 8 + 28, '+10', 10);
    }
    return 88;
  }
}

export const PANEL_FONT = FONTS.body;

const TOOL_D = 48;
const TOOL_GAP = 10;

function drawToolGlyph(scene: Phaser.Scene, g: ToolGlyph): Phaser.GameObjects.Graphics {
  const gr = scene.add.graphics();
  const P = (x: number, y: number) => new Phaser.Math.Vector2(x, y);
  gr.fillStyle(0xf4ead2, 1);
  gr.lineStyle(3, 0xf4ead2, 1);
  if (g === 'fit') {
    // Four corner brackets: "fit the whole map".
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        gr.strokePoints([P(sx * 4, sy * 10), P(sx * 10, sy * 10), P(sx * 10, sy * 4)], false);
  } else if (g === 'list') {
    for (const y of [-7, 0, 7]) gr.fillRoundedRect(-10, y - 1.75, 20, 3.5, 1.5);
  } else if (g === 'plus') {
    gr.fillRect(-9, -1.75, 18, 3.5).fillRect(-1.75, -9, 3.5, 18);
  } else if (g === 'minus') {
    gr.fillRect(-9, -1.75, 18, 3.5);
  } else {
    // A folded map: three panels.
    for (const a of [-10, -3, 4]) gr.fillPoints([P(a, -6), P(a + 6, -9), P(a + 6, 8), P(a, 11)], true);
  }
  return gr;
}
