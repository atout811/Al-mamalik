import { loadSeasonBuildings } from '../../season/seasonBuildings.ts';
/**
 * Draws a `PanelModel` with the kit. One scene for pages, bottom sheets and modals.
 * Body content scrolls on its own camera (clipped by its viewport); the frame, dim and close seal are pinned.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { ICON, iconKey, loadTsAssets, RESOURCE_ICONS } from '../tsAssets.ts';
import { loadLandmarkArt } from '../../season/landmarkArt.ts';
import { loadBuffIcons } from '../buffIcons.ts';
import { SITE_TEXTURES } from '../../season/siteArt.ts';
import {
  COLORS,
  FONTS,
  KitButton,
  Patch,
  TYPE,
  glyphSeal,
  isRtl,
  kitBanner,
  kitBar,
  kitIconButton,
  kitRow,
  kitText,
  kitToast,
  poolKitTexts,
  prepareKit,
  recycleKitTexts,
  setKitText,
  viewSize,
  WORLD,
} from '../kit/index.ts';
import { patchKitBar, patchKitRow } from '../kit/parts.ts';
import { drawSpot, type SpotRect } from '../kit/guideSpot.ts';
import { play } from '../sound.ts';
import { drawOnTimers, markDirty } from '../gameLife.ts';
import { loadCharacterArt } from '../../formation/characterArt.ts';
import { TOOL_D, TOOL_GAP, toolSeal } from '../kit/toolSeal.ts';
import {
  panelSignature,
  resolveBlock,
  samePanelModel,
  type Block,
  type CustomBlock,
  type CustomCtx,
  type InputRect,
  type PanelMode,
  type PanelModel,
  type Tone,
} from './blocks.ts';

export type PanelHost = {
  /** The height the sheet wants (CSS px) so the DOM host can shrink to it. */
  onMeasure: (h: number) => void;
  onInputs: (rects: InputRect[]) => void;
  mapToolSeals: boolean;
};

const MAX_W = 430;
const TOP_BASE = 1000;
const BOTTOM_BASE = 2000;
const PAD = 28;
const GAP = 10;
const SCRIM_ALPHA = 0.25;
/** Toast centre: clear of the season HUD bar at the top of the screen. */
const TOAST_Y = 96;
const DISMISS_DRAG = 64;
/** Momentum after a flick: px/ms cap, decay time (ms) and the speed under which it stops. */
const FLING_MAX = 4;
const FLING_DECAY = 325;
const FLING_STOP = 0.02;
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

type PatchHandle =
  | { k: 'gap'; block: Extract<Block, { k: 'gap' }> }
  | { k: 'title'; block: Extract<Block, { k: 'title' }> }
  | {
      k: 'heading';
      block: Extract<Block, { k: 'heading' }>;
      text: Phaser.GameObjects.Text;
      h: number;
    }
  | {
      k: 'text';
      block: Extract<Block, { k: 'text' }>;
      text: Phaser.GameObjects.Text;
      x: number;
      w: number;
      h: number;
    }
  | { k: 'row'; block: Extract<Block, { k: 'row' }>; row: Phaser.GameObjects.Container }
  | { k: 'button'; block: Extract<Block, { k: 'button' }>; btn: KitButton }
  | { k: 'buttons'; block: Extract<Block, { k: 'buttons' }>; btns: KitButton[] }
  | {
      k: 'chips';
      block: Extract<Block, { k: 'chips' }>;
      chips: { bgOn: Patch; bgOff: Patch; label: Phaser.GameObjects.Text; cw: number; rowH: number }[];
    }
  | {
      k: 'bar';
      block: Extract<Block, { k: 'bar' }>;
      bar: Phaser.GameObjects.Container;
      labelText: Phaser.GameObjects.Text | null;
      parent: Phaser.GameObjects.Container;
      x: number;
      y: number;
      w: number;
    }
  | {
      k: 'steps';
      block: Extract<Block, { k: 'steps' }>;
      labelText: Phaser.GameObjects.Text;
      gfx: Phaser.GameObjects.Graphics;
      x: number;
      y: number;
      w: number;
    }
  | {
      k: 'stepper';
      block: Extract<Block, { k: 'stepper' }>;
      labelText: Phaser.GameObjects.Text;
      valueText: Phaser.GameObjects.Text;
      buttons: { c: Phaser.GameObjects.Container; delta: number }[];
      x: number;
      w: number;
    }
  | {
      k: 'input';
      block: Extract<Block, { k: 'input' }>;
      labelText: Phaser.GameObjects.Text;
      x: number;
      w: number;
    }
  | { k: 'tools'; block: Extract<Block, { k: 'tools' }> }
  | { k: 'bubble'; block: Extract<Block, { k: 'bubble' }> }
  | { k: 'card'; block: Extract<Block, { k: 'card' }>; children: PatchHandle[] }
  | { k: 'custom'; block: CustomBlock; ctx: CustomCtx };

export class PanelScene extends Phaser.Scene {
  private model: PanelModel = { blocks: [] };
  private renderedModel: PanelModel | null = null;
  private sig = '';
  private built = false;
  private content!: Phaser.GameObjects.Container;
  private fixed!: Phaser.GameObjects.Container;
  private body!: Phaser.Cameras.Scene2D.Camera;
  private scroll = 0;
  private focusedInput: string | null = null;
  private contentH = 0;
  private view = { x: 0, y: 0, w: 0, h: 0 };
  /** `pinned`: in the bottom bar, so it never scrolls. */
  private inputs: { id: string; x: number; y: number; w: number; h: number; pinned?: boolean }[] = [];
  private lock = 0;
  private anchors = new Map<string, number>();
  private scrolledTo = 0;
  private lastScrollKey: string | undefined = undefined;
  private moved = false;
  private drag: { y: number; s: number } | null = null;
  /** Fling after the finger lifts (content px per ms; + scrolls down the page) and the last move it came from. */
  private fling = 0;
  private lastMove = { y: 0, at: 0 };
  private frame: Phaser.Geom.Rectangle | null = null;
  private scrim: Phaser.GameObjects.Rectangle | null = null;
  private dismissGesture: { id: number; x: number; y: number; handle: boolean } | null = null;
  private lastSize = '';
  private opened = false;
  private pending = false;
  private characterArtAsked = false;
  private bodyHandles: PatchHandle[] = [];
  private topHandles: PatchHandle[] = [];
  private bottomHandles: PatchHandle[] = [];
  /** Where each top-level block stands, for the guide's spotlight. */
  private bodyRects: SpotRect[] = [];
  private bottomRects: SpotRect[] = [];
  private bottomBarBox: Phaser.GameObjects.Container | null = null;
  private topRects: SpotRect[] = [];
  private topBarBox: Phaser.GameObjects.Container | null = null;
  private spotLayers: Phaser.GameObjects.Container[] = [];
  private spotKey: string | null = null;
  private lastPushedScroll = NaN;
  private lastPushedFixedY = NaN;

  constructor(
    private readonly zoom: number,
    private readonly mode: PanelMode,
    private host: PanelHost,
  ) {
    super('panel');
  }

  preload(): void {
    // The common art up front (UI, resource icons, site art), so a pooled panel rarely loads on open.
    loadTsAssets(this, {
      groups: ['ui', 'terrain'],
      terrainKeys: [
        RESOURCE_ICONS.stone,
        RESOURCE_ICONS.iron,
        RESOURCE_ICONS.horses,
        // The strips over the map never show sites, and each strip holds its own copy of what it loads.
        ...(this.mode === 'float' ? [] : SITE_TEXTURES),
      ],
    });
    this.queueArt(this.model);
  }

  /** Queue what this model needs beyond the common art; files already in the texture cache are skipped. */
  private queueArt(model: PanelModel): void {
    if (model.landmarkArt) loadLandmarkArt(this);
    if (model.buffArt) loadBuffIcons(this);
    if (model.regionDefenceArt) {
      loadTsAssets(this, { groups: ['terrain'], tilesets: [1] });
      loadTsAssets(this, { groups: ['buildings'], factions: ['blue'] });
    }
    if (model.unitArt) loadTsAssets(this, { groups: ['units'], factions: [model.unitArt], anims: ['idle'] });
    if (model.buildingArt) {
      loadSeasonBuildings(this);
      loadTsAssets(this, { groups: ['buildings'], factions: [model.buildingArt] });
    }
  }

  /**
   * Reuse this (pooled) scene for a new host: same game and textures, a fresh sheet. Missing art loads first,
   * from the browser cache.
   */
  attach(host: PanelHost, model: PanelModel): void {
    this.quiet = false;
    this.host = host;
    this.model = model;
    this.resetState();
    if (this.built) this.showWhenArtIsIn();
    else this.attached = true;
  }

  /** Load any art the current model still lacks, then draw it. */
  private showWhenArtIsIn(): void {
    const host = this.host;
    this.queueArt(this.model);
    // Files an earlier host asked for may still be on the way: they are no longer in the list, so wait for them too.
    const loading = this.load.isLoading();
    if (this.load.list.size === 0 && !loading) {
      this.attached = true;
      this.rebuild();
      this.showToast();
      return;
    }
    this.attached = false;
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      if (this.host !== host) return;
      this.attached = true;
      this.rebuild();
      this.showToast();
    });
    if (!loading) this.load.start();
  }

  /**
   * A spare game draws this page once off screen while it waits in the pool: the art it names is loaded, the
   * GPU programs it needs are compiled and its texts are kept for reuse, so the first real sheet opens fast.
   */
  prewarm(model: PanelModel): void {
    this.model = model;
    this.attached = true;
    this.quiet = true;
  }

  /** Warming up: no sound and no slide for the off-screen page. */
  private quiet = false;

  /** Back to the pool: drop everything drawn, keep the game, cameras and textures. */
  detach(host: PanelHost): void {
    if (this.host !== host) return;
    this.attached = false;
    this.host = { onMeasure: () => undefined, onInputs: () => undefined, mapToolSeals: host.mapToolSeals };
    this.model = { blocks: [] };
    this.resetState();
    if (!this.built) return;
    this.tweens.killAll();
    recycleKitTexts(this, [this.content, this.fixed]);
    this.content.removeAll(true);
    this.fixed.removeAll(true);
    for (const o of [...this.children.list]) if (o !== this.content && o !== this.fixed) o.destroy();
    this.registry.set('kit:toasts', 0);
    this.content.setAlpha(1).setY(0);
    this.positionSheet(0);
  }

  private resetState(): void {
    this.renderedModel = null;
    this.sig = '';
    this.scroll = 0;
    this.focusedInput = null;
    this.inputs = [];
    this.lock = 0;
    this.anchors.clear();
    this.scrolledTo = 0;
    this.lastScrollKey = undefined;
    this.moved = false;
    this.drag = null;
    this.fling = 0;
    this.frame = null;
    this.scrim = null;
    this.dismissGesture = null;
    this.opened = false;
    this.pending = false;
    this.toastId = null;
    this.toastBanner = null;
    this.lastSize = '';
    this.bodyHandles = [];
    this.topHandles = [];
    this.spotLayers = [];
    this.spotKey = null;
    this.lastPushedScroll = NaN;
    this.lastPushedFixedY = NaN;
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setZoom(this.zoom).setOrigin(0, 0).setScroll(0, 0);
    if (this.mode === 'page') cam.setBackgroundColor(0x2a2118);
    prepareKit(this);
    poolKitTexts(this);
    drawOnTimers(this);
    this.content = this.add.container(0, 0);
    this.fixed = this.add.container(0, 0);
    this.body = this.cameras.add(0, 0, 10, 10);
    this.body.setOrigin(0, 0).setZoom(this.zoom);
    cam.ignore(this.content);
    this.body.ignore(this.fixed);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.dismissGesture) return;
      this.moved = false;
      const x = p.x / this.zoom;
      const y = p.y / this.zoom;
      const frame = this.frame;
      if (frame && this.model.onClose) {
        const localY = y - this.fixed.y;
        const handle = Math.abs(x - frame.centerX) <= 36 && localY >= frame.top && localY <= frame.top + 26;
        if (handle || !frame.contains(x, localY)) {
          this.dismissGesture = { id: p.id, x, y, handle };
          this.moved = true;
          return;
        }
      }
      // A finger that catches a moving page only stops it: that touch is not a tap on what lies under it.
      if (Math.abs(this.fling) > FLING_STOP) this.moved = true;
      this.fling = 0;
      if (this.inBody(p)) {
        this.drag = { y: p.y, s: this.scroll };
        this.lastMove = { y: p.y, at: performance.now() };
      }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const gesture = this.dismissGesture;
      if (gesture?.id === p.id && gesture.handle && p.isDown) {
        this.positionSheet(Math.max(0, p.y / this.zoom - gesture.y));
        return;
      }
      if (!this.drag || !p.isDown) return;
      const dy = (p.y - this.drag.y) / this.zoom;
      if (Math.abs(dy) > 8) this.moved = true;
      if (this.moved && this.lock === 0) {
        this.setScroll(this.drag.s - dy);
        const now = performance.now();
        const dt = Math.max(8, now - this.lastMove.at);
        const v = -(p.y - this.lastMove.y) / this.zoom / dt;
        this.fling = this.fling * 0.35 + v * 0.65;
      }
      this.lastMove = { y: p.y, at: performance.now() };
    });
    const finish = (p: Phaser.Input.Pointer) => {
      const gesture = this.dismissGesture;
      if (gesture && gesture.id !== p.id) return;
      if (gesture) {
        this.dismissGesture = null;
        const x = p.x / this.zoom;
        const y = p.y / this.zoom;
        const dismiss =
          !p.wasCanceled &&
          (gesture.handle
            ? y - gesture.y >= DISMISS_DRAG
            : Math.hypot(x - gesture.x, y - gesture.y) < 10 && !this.frame?.contains(x, y - this.fixed.y));
        if (dismiss) {
          this.model.onClose?.();
          return;
        }
        if (gesture.handle) this.positionSheet(0);
      }
      // A flick keeps the page moving (and drawing) for a moment; a finger that stopped before lifting does not.
      const flick =
        !p.wasCanceled &&
        !!this.drag &&
        this.moved &&
        this.lock === 0 &&
        performance.now() - this.lastMove.at < 80 &&
        !window.matchMedia(MOTION_QUERY).matches;
      this.fling = flick ? Phaser.Math.Clamp(this.fling, -FLING_MAX, FLING_MAX) : 0;
      this.drag = null;
      if (this.pending) {
        this.pending = false;
        this.time.delayedCall(40, () => this.setModel(this.model));
      }
    };
    const cancel = () => {
      const gesture = this.dismissGesture;
      this.drag = null;
      this.dismissGesture = null;
      this.fling = 0;
      this.moved = false;
      if (gesture?.handle) this.positionSheet(0);
      if (this.pending) {
        this.pending = false;
        this.time.delayedCall(40, () => this.setModel(this.model));
      }
    };
    this.input.on('pointerup', finish);
    this.input.on('pointerupoutside', finish);
    this.input.on('pointercancel', cancel);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      if (this.lock === 0) this.setScroll(this.scroll + dy);
    });
    this.scale.on('resize', () => this.relayoutIfSized());
    this.built = true;
    // A pooled scene may have been handed a model with extra art while it was still loading the common set.
    if (this.attached) this.showWhenArtIsIn();
    const ready = this.onCreated;
    this.onCreated = null;
    ready?.();
  }

  override update(_time: number, delta: number): void {
    if (!this.fling) return;
    const dt = Math.min(delta, 40);
    const before = this.scroll;
    const nextScroll = this.scroll + this.fling * dt;
    this.fling *= Math.exp(-dt / FLING_DECAY);
    const max = Math.max(0, this.contentH - this.view.h);
    const clamped = Phaser.Math.Clamp(nextScroll, 0, max);
    const stopping = clamped === before || Math.abs(this.fling) < FLING_STOP;
    if (stopping) this.fling = 0;
    this.setScroll(nextScroll, stopping);
  }

  /** False while the scene waits in the panel pool with nothing to show. */
  private attached = true;
  private onCreated: (() => void) | null = null;

  /** Run once the scene has built its containers (now, if it already has). */
  whenCreated(fn: () => void): void {
    if (this.built) fn();
    else this.onCreated = fn;
  }

  private toastId: number | null = null;
  private toastBanner: Phaser.GameObjects.Container | null = null;

  /**
   * The model's toast, once per id: below the season HUD (≈52 px + safe area), about 2.5 s in all, and a new
   * toast replaces the one showing. The body camera never draws it.
   */
  private showToast(): void {
    const t = this.model.toast;
    if (!t || t.id === this.toastId) return;
    this.toastId = t.id;
    if (this.toastBanner?.active) {
      this.tweens.killTweensOf(this.toastBanner);
      this.toastBanner.destroy();
      this.registry.set('kit:toasts', 0);
    }
    const banner = kitToast(this, t.text, t.kind ?? 'info', 2000, TOAST_Y);
    this.toastBanner = banner;
    this.body.ignore(banner);
  }

  /**
   * A V6 fighter token was drawn without its character art: load the seven atlases once (about 1.5 MB, browser
   * cached afterwards) and redraw the page when they are in. Until then the token is the placeholder disc.
   */
  requestCharacterArt(): void {
    if (this.characterArtAsked) return;
    this.characterArtAsked = true;
    loadCharacterArt(this);
    if (this.load.list.size === 0) return;
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      if (!this.built || !this.attached) return;
      // Never tear the page down under a finger: redraw once it lifts.
      if (this.input.activePointer.isDown)
        this.input.once(Phaser.Input.Events.POINTER_UP, () => this.rebuild());
      else this.rebuild();
    });
    if (!this.load.isLoading()) this.load.start();
  }

  setModel(model: PanelModel): void {
    const prevModel = this.renderedModel;
    this.model = model;
    if (!this.built || !this.attached) return;
    this.showToast();
    // Never tear the page down under a finger that is mid-tap; redraw as soon as it lifts.
    if (this.input.activePointer.isDown) {
      this.pending = true;
      return;
    }
    this.pending = false;
    if (prevModel && this.sig !== '' && samePanelModel(prevModel, model)) {
      if (!this.tryUpdateCustomData(prevModel, model)) this.rebuild();
      return;
    }
    const sig = panelSignature(model);
    if (prevModel && sig === this.sig) {
      if (!this.tryUpdateCustomData(prevModel, model)) this.rebuild();
      return;
    }
    if (prevModel && this.sig !== '' && this.tryPatch(prevModel, model, sig)) return;
    this.rebuild();
  }

  setFocusedInput(id: string | null): void {
    this.focusedInput = id;
    if (this.built) this.setScroll(this.scrollForFocusedInput());
  }

  private scrollForFocusedInput(): number {
    const input = this.inputs.find((rect) => rect.id === this.focusedInput);
    if (!input || input.pinned) return this.scroll;
    return Math.min(input.y, Math.max(this.scroll, input.y + input.h - this.view.h));
  }

  private inBody(p: Phaser.Input.Pointer): boolean {
    const x = p.x / this.zoom;
    const y = p.y / this.zoom - this.fixed.y;
    return (
      x >= this.view.x && x <= this.view.x + this.view.w && y >= this.view.y && y <= this.view.y + this.view.h
    );
  }

  private setScroll(v: number, forceInputs = false): void {
    const max = Math.max(0, this.contentH - this.view.h);
    this.scroll = Phaser.Math.Clamp(v, 0, max);
    this.body.setScroll(0, this.scroll);
    markDirty(this.game);
    if (
      this.inputs.length > 0 &&
      (forceInputs ||
        Number.isNaN(this.lastPushedScroll) ||
        Math.abs(this.scroll - this.lastPushedScroll) >= 1)
    ) {
      this.pushInputs();
    }
  }

  private atEnd(): boolean {
    return this.scroll >= this.contentH - this.view.h - 8;
  }

  private relayoutIfSized(): void {
    const key = `${this.scale.width}x${this.scale.height}`;
    if (this.built && this.attached && key !== this.lastSize) this.rebuild();
  }

  private pushInputs(): void {
    this.lastPushedScroll = this.scroll;
    this.lastPushedFixedY = this.fixed.y;
    if (this.inputs.length === 0) {
      this.host.onInputs([]);
      return;
    }
    this.host.onInputs(
      this.inputs.map((i) => {
        const top = i.pinned ? i.y : this.view.y + i.y - this.scroll;
        return {
          id: i.id,
          left: i.pinned ? i.x : this.view.x + i.x,
          top: top + this.fixed.y,
          width: i.w,
          height: i.h,
          visible:
            i.pinned ||
            i.id === this.focusedInput ||
            (top >= this.view.y - 2 && top + i.h <= this.view.y + this.view.h + 2),
        };
      }),
    );
  }

  /* ------------------------------------------------------------- build */

  private rebuild(): void {
    markDirty(this.game);
    this.pending = false;
    this.renderedModel = this.model;
    this.sig = panelSignature(this.model);
    this.lastSize = `${this.scale.width}x${this.scale.height}`;
    // Measured on the page being replaced: a shorter view (keyboard) or a new line must not hide the end.
    let toEnd = !!this.model.stickToEnd && this.atEnd();
    if (this.model.scrollKey !== this.lastScrollKey) {
      this.lastScrollKey = this.model.scrollKey;
      this.scroll = 0;
      toEnd = !!this.model.stickToEnd;
    }
    // The old page's texts go back to the pool: most of the new page reuses them instead of drawing again.
    recycleKitTexts(this, [this.content, this.fixed]);
    this.content.removeAll(true);
    this.fixed.removeAll(true);
    this.scrim = null;
    this.inputs = [];
    this.anchors.clear();
    this.lock = 0;
    this.bodyHandles = [];
    this.topHandles = [];
    this.bottomHandles = [];
    this.bodyRects = [];
    this.bottomRects = [];
    this.bottomBarBox = null;
    this.topRects = [];
    this.topBarBox = null;
    this.spotLayers = [];
    this.lastPushedScroll = NaN;
    this.lastPushedFixedY = NaN;
    const { w, h } = viewSize(this);

    if (this.mode === 'float') {
      this.view = { x: 0, y: 0, w, h };
      this.contentH = this.renderBlocks(this.model.blocks, 0, 0, w, this.content, [], 0, this.bodyHandles);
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
      this.contentH =
        this.renderBlocks(this.model.blocks, 0, 14, cw, this.content, [], 0, this.bodyHandles) + 14 + 24;
    } else {
      this.buildSheet(w, h);
    }
    this.positionSheet(this.fixed.y);
    // The mobile keyboard can resize the panel while its native input still has focus.
    this.setScroll(toEnd ? this.contentH : this.scrollForFocusedInput(), true);
    const jump = this.model.scrollTo;
    if (jump && jump.n !== this.scrolledTo) {
      this.scrolledTo = jump.n;
      const at = this.anchors.get(jump.id);
      if (at !== undefined) this.setScroll(at, true);
    }
    this.showSpot();
    this.pushInputs();
  }

  /** The control `spot` names, in the coordinates of the container its block was drawn in. */
  private spotRect(): SpotRect | null {
    const spot = this.model.spot;
    if (!spot) return null;
    const box = (spot.foot ? this.bottomRects : spot.bar ? this.topRects : this.bodyRects)[spot.block];
    const handle = (spot.foot ? this.bottomHandles : spot.bar ? this.topHandles : this.bodyHandles)[
      spot.block
    ];
    if (!box) return null;
    if (spot.part) {
      const p = spot.part(box.w);
      return { x: box.x + p.x, y: box.y + p.y, w: p.w, h: p.h };
    }
    if (spot.item !== undefined && handle?.k === 'buttons') {
      const btn = handle.btns[spot.item];
      if (btn) return { x: btn.x - btn.width / 2, y: btn.y - btn.height / 2, w: btn.width, h: btn.height };
    }
    if (spot.item !== undefined && handle?.k === 'chips') {
      const chip = handle.chips[spot.item];
      const at = chip?.label.parentContainer;
      if (chip && at) return { x: at.x, y: at.y, w: chip.cw, h: chip.rowH };
    }
    if (handle?.k === 'button') {
      const btn = handle.btn;
      return { x: btn.x - btn.width / 2, y: btn.y - btn.height / 2, w: btn.width, h: btn.height };
    }
    return box;
  }

  /** Dim the panel around the control the guide points at; scroll to it once per step. */
  private showSpot(): void {
    for (const c of this.spotLayers) {
      this.tweens.killTweensOf(c.list);
      c.destroy();
    }
    this.spotLayers = [];
    const spot = this.model.spot;
    const hole = this.spotRect();
    if (!spot || !hole) {
      this.spotKey = null;
      return;
    }
    const page = { x: 0, y: 0, w: this.view.w, h: Math.max(this.contentH, this.view.h) };
    const pinned = spot.foot ? this.bottomBarBox : spot.bar ? this.topBarBox : null;
    if (pinned) {
      this.spotLayers.push(drawSpot(this, this.content, page, null));
      this.spotLayers.push(drawSpot(this, pinned, hole, hole));
    } else this.spotLayers.push(drawSpot(this, this.content, page, hole));
    // Once per step, and again when late content (a road preview) pushed the control away.
    const key = `${spot.key}@${Math.round(hole.y / 8)}`;
    if (this.spotKey !== key) {
      this.spotKey = key;
      if (!pinned) {
        const bottom = hole.y + hole.h + 44;
        if (hole.y < this.scroll || bottom > this.scroll + this.view.h)
          this.setScroll(hole.y - (this.view.h - hole.h) / 2, true);
      }
    }
    markDirty(this.game);
  }

  private positionSheet(offset: number): void {
    markDirty(this.game);
    this.fixed.y = offset;
    this.scrim?.setY(-offset);
    this.body.setViewport(
      this.view.x * this.zoom,
      (this.view.y + offset) * this.zoom,
      this.view.w * this.zoom,
      this.view.h * this.zoom,
    );
    if (
      this.inputs.length &&
      (Number.isNaN(this.lastPushedFixedY) || offset === 0 || Math.abs(offset - this.lastPushedFixedY) >= 1)
    ) {
      this.pushInputs();
    }
  }

  private buildSheet(w: number, h: number): void {
    const sw = Math.min(w, MAX_W);
    const sx = (w - sw) / 2;
    const dismissable = !!this.model.onClose;
    const sidePad = 30;
    const bottomPad = 50;
    const headH = dismissable ? 68 : 64;
    const inner = sw - 2 * sidePad;
    // Both body and topBar are built once; topBar is positioned and added after the frame for z-order.
    const bodyH = this.renderBlocks(this.model.blocks, 0, 0, inner, this.content, [], 0, this.bodyHandles);
    let topH = 0;
    let bar: Phaser.GameObjects.Container | null = null;
    if (this.model.topBar?.length) {
      const bodyInputs = this.inputs;
      this.inputs = [];
      bar = this.add.container(sx + sidePad, 0);
      this.topBarBox = bar;
      topH = this.renderBlocks(this.model.topBar, 0, 0, inner, bar, [], TOP_BASE, this.topHandles) + 8;
      this.inputs = bodyInputs;
    }
    let footH = 0;
    let foot: Phaser.GameObjects.Container | null = null;
    let footInputs: typeof this.inputs = [];
    if (this.model.bottomBar?.length) {
      const bodyInputs = this.inputs;
      this.inputs = [];
      foot = this.add.container(0, 0);
      this.bottomBarBox = foot;
      footH =
        this.renderBlocks(this.model.bottomBar, 0, 0, inner, foot, [], BOTTOM_BASE, this.bottomHandles) + 10;
      footInputs = this.inputs;
      this.inputs = bodyInputs;
    }
    const needed = headH + topH + bodyH + footH + bottomPad + 10;
    this.host.onMeasure(Math.ceil(needed));
    const cap = this.model.maxHeight ? Math.round(h * this.model.maxHeight) : h;
    const panelH = Math.min(needed, cap, h - (dismissable || this.mode === 'modal' ? 40 : 0));
    const top = h - panelH;
    const vh = Math.max(40, panelH - headH - topH - footH - bottomPad);
    this.frame = new Phaser.Geom.Rectangle(sx, top, sw, panelH);
    this.view = { x: sx + sidePad, y: top + headH + topH, w: inner, h: vh };
    this.contentH = bodyH;

    if (dismissable || this.mode === 'modal') {
      const dim = this.add.rectangle(0, 0, w, h, COLORS.shade, SCRIM_ALPHA).setOrigin(0, 0);
      this.scrim = dim;
      this.fixed.add(dim);
      if (!this.opened && !window.matchMedia(MOTION_QUERY).matches) {
        dim.setAlpha(0);
        this.tweens.add({ targets: dim, alpha: SCRIM_ALPHA, duration: 220 });
      }
    }
    const frame = new Patch(this, 'banner', sx, top, sw, panelH, 0.5);
    this.fixed.add(frame);
    if (this.model.title) {
      const ribW = Math.min(Math.round((sw - 2 * sidePad - (dismissable ? 56 : 0)) / 0.68), 380);
      const ribX = dismissable ? sx + sw / 2 + 18 : sx + sw / 2;
      const rib = kitBanner(this, ribX, top + headH / 2 + 3, ribW, this.model.title, 'blue', 24);
      rib.setScale(0.66);
      this.fixed.add(rib);
    }
    if (bar) {
      bar.setPosition(sx + sidePad, top + headH);
      this.fixed.add(bar);
    }
    if (foot) {
      const fx = sx + sidePad;
      const fy = this.view.y + vh + 10;
      foot.setPosition(fx, fy);
      this.fixed.add(foot);
      this.inputs.push(...footInputs.map((i) => ({ ...i, x: i.x + fx, y: i.y + fy, pinned: true })));
    }
    if (dismissable) {
      const close = kitIconButton(
        this,
        sx + sidePad + 16,
        top + headH / 2 + 2,
        iconKey(ICON.close),
        () => this.model.onClose?.(),
        { color: 'blue', shape: 'round' },
      );
      close.setScale(0.76);
      this.fixed.add(close);
    }
    if (!this.opened) {
      this.opened = true;
      if (this.quiet) return;
      play('page');
      if (window.matchMedia(MOTION_QUERY).matches) return;
      // Slide the whole sheet up from below. The body camera follows through its viewport offset.
      this.positionSheet(h - top);
      this.tweens.add({
        targets: this.fixed,
        y: 0,
        duration: 280,
        // No overshoot: the sheet lands at its final height (visual-language: nothing bounces).
        ease: 'Cubic.easeOut',
        onUpdate: () => this.positionSheet(this.fixed.y),
      });
    }
  }

  /* ----------------------------------------------------------- blocks */

  /** The latest block at a path; the pinned bars are numbered from TOP_BASE and BOTTOM_BASE, clear of the body. */
  private blockAt(path: Path): Record<string, unknown> | undefined {
    const first = path[0];
    if (typeof first === 'number' && first >= BOTTOM_BASE)
      return resolveBlock(this.model.bottomBar ?? [], [first - BOTTOM_BASE, ...path.slice(1)]);
    if (typeof first === 'number' && first >= TOP_BASE)
      return resolveBlock(this.model.topBar ?? [], [first - TOP_BASE, ...path.slice(1)]);
    return resolveBlock(this.model.blocks, path);
  }

  private tapOf(path: Path, holdMs?: number): () => void {
    return () => {
      if (this.moved) return;
      const b = this.blockAt(path);
      if (b?.['disabled'] || b?.['holdMs'] !== holdMs) return;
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
    offset = 0,
    handles?: PatchHandle[],
  ): number {
    let cy = y;
    blocks.forEach((b, i) => {
      const path: Path = base.length === 0 ? [i + offset] : [...base, i];
      const h = this.renderOne(b, x, cy, w, parent, path, handles);
      if (base.length === 0)
        (offset >= BOTTOM_BASE ? this.bottomRects : offset ? this.topRects : this.bodyRects).push({
          x,
          y: cy,
          w,
          h,
        });
      cy += h + GAP;
    });
    return Math.max(0, cy - GAP - y);
  }

  private startX(text: string, x: number, w: number): number {
    return isRtl(text) ? x + w : x;
  }

  private renderOne(
    b: Block,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
    handles?: PatchHandle[],
  ): number {
    switch (b.k) {
      case 'gap':
        handles?.push({ k: 'gap', block: b });
        return b.h ?? 8;
      case 'tools': {
        handles?.push({ k: 'tools', block: b });
        // One coherent set: 48 px round seals (as in the tab bar), 10 px apart, centred in the host column.
        b.items.forEach((it, j) => {
          const cy = TOOL_D / 2 + j * (TOOL_D + TOOL_GAP);
          const tap = this.tapOf([...path, 'items', j]);
          const badge = it.badge ?? 0;
          parent.add(
            this.host.mapToolSeals && it.glyph
              ? glyphSeal(this, x + w / 2, y + cy, TOOL_D / 2, it.glyph, tap, badge > 0)
              : toolSeal(this, x + w / 2, y + cy, it.glyph, it.icon, it.label, tap),
          );
          if (it.off) {
            // A small slashed disc on the lower corner: this bell is not set to warn you.
            const ox = x + w / 2 - TOOL_D / 2 + 6;
            const oy = y + cy + TOOL_D / 2 - 6;
            const mark = this.add.graphics();
            mark.fillStyle(0xf4ead2, 1).fillCircle(ox, oy, 10);
            mark.lineStyle(2, 0x1b1410, 1).strokeCircle(ox, oy, 10);
            mark.lineStyle(3, 0xb03a2e, 1).lineBetween(ox - 6, oy + 6, ox + 6, oy - 6);
            parent.add(mark);
          }
          if (badge > 0) {
            // A cream disc with the unseen count on the seal's upper corner (never intercepts the tap).
            const bx = x + w / 2 + TOOL_D / 2 - 6;
            const by = y + cy - TOOL_D / 2 + 6;
            const disc = this.add.graphics();
            disc.fillStyle(0xf4ead2, 1).fillCircle(bx, by, 11);
            disc.lineStyle(2, 0x1b1410, 1).strokeCircle(bx, by, 11);
            const n = kitText(this, bx, by, badge > 9 ? `${arDigits(9)}+` : arDigits(badge), {
              size: 14,
              bold: true,
              color: '#1b1410',
              align: 'center',
            }).setOrigin(0.5, 0.5);
            parent.add([disc, n]);
          }
        });
        return b.items.length * (TOOL_D + TOOL_GAP) - TOOL_GAP;
      }
      case 'title': {
        handles?.push({ k: 'title', block: b });
        const ban = kitBanner(this, x + w / 2, y + 46, Math.min(w, 340), b.text, b.color ?? 'blue');
        parent.add(ban);
        return 92;
      }
      case 'heading': {
        // Section headings: display font at display size, hung from the top so tall letters aren't clipped.
        const t = kitText(this, this.startX(b.text, x, w), y, b.text, {
          size: TYPE.display.size,
          font: 'display',
          color: TONE[b.tone ?? 'ink'],
          width: w,
        });
        t.setOrigin(t.originX, 0);
        parent.add(t);
        if (b.anchor && parent === this.content) this.anchors.set(b.anchor, y);
        handles?.push({ k: 'heading', block: b, text: t, h: t.height });
        return t.height;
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
        const h = Math.max(20, t.height);
        handles?.push({ k: 'text', block: b, text: t, x, w, h });
        return h;
      }
      case 'row': {
        const rowH = b.h ?? (b.subtitle ? 66 : 56);
        const row = kitRow(this, {
          x,
          y,
          w,
          h: rowH,
          title: b.title,
          ...(b.wrapTitle ? { wrapTitle: true } : {}),
          ...(b.subtitle ? { subtitle: b.subtitle } : {}),
          ...(b.value ? { value: b.value } : {}),
          ...(b.icon ? { icon: b.icon } : {}),
          ...(b.onTap ? { onTap: this.tapOf(path) } : {}),
        });
        parent.add(row);
        handles?.push({ k: 'row', block: b, row });
        return row.height || rowH;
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
          ...(b.holdMs ? { holdMs: b.holdMs } : {}),
          onTap: this.tapOf(path, b.holdMs),
        });
        parent.add(btn);
        btn.y = y + btn.height / 2;
        handles?.push({ k: 'button', block: b, btn });
        return btn.height;
      }
      case 'buttons': {
        const n = b.items.length;
        const gap = 8;
        const bw = Math.min(200, (w - gap * (n - 1)) / n);
        // First item at the right edge (RTL reading order).
        let rowH = 96;
        const btns: KitButton[] = [];
        b.items.forEach((it, j) => {
          const btn = new KitButton(this, {
            x: x + w - bw / 2 - j * (bw + gap),
            y: y + 48,
            w: bw,
            h: 96,
            label: it.label,
            color: it.color ?? 'blue',
            disabled: !!it.disabled,
            ...(it.holdMs ? { holdMs: it.holdMs } : {}),
            onTap: this.tapOf([...path, 'items', j], it.holdMs),
          });
          parent.add(btn);
          btns.push(btn);
          rowH = Math.max(rowH, btn.height);
        });
        handles?.push({ k: 'buttons', block: b, btns });
        return rowH;
      }
      case 'chips':
        return this.renderChips(b, x, y, w, parent, path, handles);
      case 'bar': {
        const bar = kitBar(this, x, y, w, b.fill);
        parent.add(bar);
        let labelText: Phaser.GameObjects.Text | null = null;
        if (b.label) {
          labelText = kitText(this, x + w / 2, y + 25, b.label, {
            size: 15,
            bold: true,
            color: COLORS.cream,
            align: 'center',
            stroke: '#2a1c10',
          });
          parent.add(labelText);
        }
        handles?.push({ k: 'bar', block: b, bar, labelText, parent, x, y, w });
        return 51;
      }
      case 'steps': {
        const t = kitText(this, x + w, y, b.label, { size: 16, bold: true, color: TONE[b.tone ?? 'ink'] });
        t.setOrigin(1, 0);
        parent.add(t);
        const g = this.add.graphics();
        this.drawSteps(g, x, y, w, b);
        parent.add(g);
        handles?.push({ k: 'steps', block: b, labelText: t, gfx: g, x, y, w });
        return 32;
      }
      case 'stepper':
        return this.renderStepper(b, x, y, w, parent, path, handles);
      case 'bubble':
        handles?.push({ k: 'bubble', block: b });
        return this.renderBubble(b, x, y, w, parent);
      case 'input': {
        if (b.action) return this.renderInputRow(b, x, y, w, parent, path, handles);
        const l = kitText(this, this.startX(b.label, x, w), y + 12, b.label, {
          size: TYPE.body.size,
          bold: true,
          width: w,
        });
        parent.add(l);
        const inputBg = new Patch(this, 'paper2', x, y + 28, w, 50, 0.5);
        parent.add(inputBg);
        const m = parent.getWorldTransformMatrix();
        this.inputs.push({ id: b.id, x: m.tx + x + 4, y: m.ty + y + 32, w: w - 8, h: 42 });
        handles?.push({ k: 'input', block: b, labelText: l, x, w });
        return 80;
      }
      case 'card':
        return this.renderCard(b, x, y, w, parent, path, handles);
      case 'custom': {
        const sub = this.add.container(x, y);
        parent.add(sub);
        const ctx: CustomCtx = {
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
          latest: () => (this.blockAt(path) as CustomBlock | undefined) ?? b,
        };
        b.draw(ctx);
        handles?.push({ k: 'custom', block: b, ctx });
        return b.h;
      }
    }
  }

  private renderBubble(
    b: Extract<Block, { k: 'bubble' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
  ): number {
    const pad = 12;
    const room = Math.round(w * 0.82) - 2 * pad;
    const text = kitText(this, 0, 0, b.text, { size: 16, width: room });
    const meta = kitText(this, 0, 0, b.meta, { size: 12, color: COLORS.inkSoft });
    const bw = Math.min(w - 4, Math.max(text.width, meta.width, 48) + 2 * pad);
    const bh = text.height + meta.height + 16;
    // RTL: my own messages start from the right edge.
    // The outline needs 2 px of room or the scroll area cuts it.
    const left = b.mine ? x + w - bw - 2 : x + 2;
    const g = this.add.graphics();
    g.fillStyle(b.mine ? 0xf7ebd0 : WORLD.paper, 1).fillRoundedRect(left, y, bw, bh, 12);
    g.lineStyle(b.mine ? 2.5 : 1.5, WORLD.ink, b.mine ? 1 : 0.75).strokeRoundedRect(left, y, bw, bh, 12);
    text.setOrigin(text.originX, 0).setPosition(isRtl(b.text) ? left + bw - pad : left + pad, y + 7);
    meta.setOrigin(1, 0).setPosition(left + bw - pad, y + 9 + text.height);
    parent.add([g, text, meta]);
    return bh + 2;
  }

  private renderInputRow(
    b: Extract<Block, { k: 'input' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
    handles?: PatchHandle[],
  ): number {
    const h = 50;
    const bw = 72;
    const fw = w - bw - 8;
    parent.add(new Patch(this, 'paper2', x + bw + 8, y, fw, h, 0.5));
    const label = kitText(this, bw / 2, h / 2 - 2, b.action?.label ?? '', {
      size: 16,
      bold: true,
      align: 'center',
      color: COLORS.cream,
    });
    const btn = this.add.container(x, y, [new Patch(this, 'btnBlue', 0, 0, bw, h, 0.5), label]);
    btn.setSize(bw, h).setAlpha(b.action?.disabled ? 0.5 : 1);
    btn.setInteractive(new Phaser.Geom.Rectangle(bw / 2, h / 2, bw, h), Phaser.Geom.Rectangle.Contains);
    btn.on('pointerup', () => {
      const action = (this.blockAt(path) as typeof b | undefined)?.action;
      if (!this.moved && action && !action.disabled) action.onTap();
    });
    parent.add(btn);
    const m = parent.getWorldTransformMatrix();
    this.inputs.push({ id: b.id, x: m.tx + x + bw + 12, y: m.ty + y + 4, w: fw - 8, h: h - 8 });
    handles?.push({ k: 'input', block: b, labelText: label, x, w });
    return h;
  }

  private drawSteps(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    w: number,
    b: Extract<Block, { k: 'steps' }>,
  ): void {
    g.clear();
    const gap = 5;
    const width = (w - gap * (b.total - 1)) / b.total;
    const fill = b.tone === 'good' ? 0x497443 : b.tone === 'bad' ? 0xa44236 : 0xa77327;
    for (let i = 0; i < b.total; i++) {
      const left = x + w - width - i * (width + gap);
      g.fillStyle(i < b.filled ? fill : 0xd4c3a2).fillRoundedRect(left, y + 25, width, 7, 3);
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
    handles?: PatchHandle[],
  ): number {
    const sub = this.add.container(x, y);
    parent.add(sub);
    let cy = PAD;
    if (b.title) {
      const t = kitText(this, this.startX(b.title, PAD, w - 2 * PAD), cy, b.title, {
        size: 24,
        font: 'display',
        width: w - 2 * PAD,
      });
      t.setOrigin(t.originX, 0);
      sub.add(t);
      cy += t.height + 4;
    }
    const children: PatchHandle[] = [];
    cy += this.renderBlocks(b.children, PAD, cy, w - 2 * PAD, sub, [...path, 'children'], 0, children);
    handles?.push({ k: 'card', block: b, children });
    const total = cy + PAD;
    const bg = new Patch(this, 'paper', 0, 0, w, total, 0.5);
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
    handles?: PatchHandle[],
  ): number {
    const rowH = b.tiles ? 62 : 48;
    let cx = x + w;
    let cy = y;
    const tap = (j: number) => this.tapOf([...path, 'items', j]);
    const chipHandles: {
      bgOn: Patch;
      bgOff: Patch;
      label: Phaser.GameObjects.Text;
      cw: number;
      rowH: number;
    }[] = [];
    b.items.forEach((it, j) => {
      const label = kitText(this, 0, 0, it.label, { size: 16, bold: true, align: 'center' });
      const iconSpace = it.icon && !b.tiles ? 26 : 0;
      const cw =
        b.tiles || b.even
          ? (w - 8 * (b.items.length - 1)) / b.items.length
          : Math.min(w, Math.max(64, label.width + 28 + iconSpace));
      if (cx - cw < x - 0.5 && cx !== x + w) {
        cx = x + w;
        cy += rowH + 8;
      }
      const left = cx - cw;
      const on = !!it.on;
      const bgOn = new Patch(this, 'btnBlue', 0, 0, cw, rowH, 0.5);
      const bgOff = new Patch(this, 'paper2', 0, 0, cw, rowH, 0.5);
      bgOn.visible = on;
      bgOff.visible = !on;
      label.setPosition((cw - iconSpace) / 2, b.tiles ? 44 : rowH / 2 - (on ? 2 : 0)).setColor(COLORS.cream);
      const maxLabelW = cw - 16 - iconSpace;
      if (label.width > maxLabelW) label.setScale(maxLabelW / label.width);
      const c = this.add.container(left, cy, [bgOff, bgOn, label]);
      if (it.icon) {
        const icon = this.add.image(b.tiles ? cw / 2 : cw - 23, b.tiles ? 19 : rowH / 2, it.icon);
        icon.setScale(icon.width === 128 ? 0.36 : 23 / Math.max(icon.width, icon.height));
        c.add(icon);
      }
      if (it.badge) {
        c.add(this.add.circle(6, 4, 10, 0x8a2a20).setStrokeStyle(1.5, WORLD.ink));
        const count = it.badge > 9 ? `${arDigits(9)}+` : arDigits(it.badge);
        c.add(
          kitText(this, 6, 4, count, {
            size: 12,
            bold: true,
            color: COLORS.cream,
            align: 'center',
          }).setOrigin(0.5),
        );
      }
      if (it.symbol) c.add(kitText(this, cw / 2, 19, it.symbol, { size: 20, align: 'center' }));
      c.setSize(cw, rowH);
      if (!it.disabled && it.onTap) {
        c.setInteractive(
          new Phaser.Geom.Rectangle(cw / 2, rowH / 2, cw, rowH),
          Phaser.Geom.Rectangle.Contains,
        );
        c.on('pointerup', tap(j));
      } else if (it.disabled) c.setAlpha(0.5);
      parent.add(c);
      chipHandles.push({ bgOn, bgOff, label, cw, rowH });
      cx = left - 8;
    });
    handles?.push({ k: 'chips', block: b, chips: chipHandles });
    return cy + rowH - y;
  }

  private renderStepper(
    b: Extract<Block, { k: 'stepper' }>,
    x: number,
    y: number,
    w: number,
    parent: Phaser.GameObjects.Container,
    path: Path,
    handles?: PatchHandle[],
  ): number {
    const l = kitText(this, this.startX(b.label, x, w), y + 12, b.label, { size: 16, bold: true, width: w });
    parent.add(l);
    const step = b.step ?? 1;
    const hasTen = step === 1 && b.max - b.min >= 20;
    const gap = hasTen ? (w >= 344 ? 8 : w >= 316 ? 6 : 4) : 8;
    const valW = hasTen ? (w >= 344 ? 88 : Math.max(64, Math.min(82, Math.floor(w * 0.24)))) : 88;
    const bw = hasTen ? Math.min(56, Math.max(44, Math.floor((w - valW - gap * 4) / 4))) : 56;
    const btnFont = bw < 52 ? 17 : 20;
    const buttons: { c: Phaser.GameObjects.Container; delta: number }[] = [];
    const mk = (cx: number, label: string, delta: number) => {
      const off = delta < 0 ? b.value <= b.min : b.value >= b.max;
      const bg0 = new Patch(this, delta < 0 ? 'btnRed' : 'btnBlue', 0, 0, bw, 52, 0.5);
      const t0 = kitText(this, bw / 2, 24, label, {
        size: btnFont,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#1d2733',
      });
      const c0 = this.add.container(cx - bw / 2, y + 32, [bg0, t0]);
      c0.setSize(bw, 52).setAlpha(off ? 0.4 : 1);
      c0.setInteractive(new Phaser.Geom.Rectangle(bw / 2, 26, bw, 52), Phaser.Geom.Rectangle.Contains);
      if (c0.input) c0.input.enabled = !off;
      c0.on('pointerup', () => {
        if (this.moved) return;
        const cur = this.blockAt(path) as typeof b | undefined;
        const cv = cur?.value ?? b.value;
        const cmin = cur?.min ?? b.min;
        const cmax = cur?.max ?? b.max;
        if (delta < 0 ? cv <= cmin : cv >= cmax) return;
        (cur?.onChange ?? b.onChange)(Phaser.Math.Clamp(cv + delta, cmin, cmax));
      });
      parent.add(c0);
      buttons.push({ c: c0, delta });
    };
    const mid = x + w / 2;
    const halfVal = valW / 2;
    parent.add(new Patch(this, 'paper2', mid - halfVal, y + 32, valW, 52, 0.5));
    const valText = kitText(this, mid, y + 58, arDigits(b.value), {
      size: 24,
      bold: true,
      align: 'center',
      color: COLORS.cream,
    });
    parent.add(valText);
    mk(mid - halfVal - gap - bw / 2, '−', -step);
    mk(mid + halfVal + gap + bw / 2, '+', step);
    if (hasTen) {
      mk(mid - halfVal - gap - bw - gap - bw / 2, '−10', -10);
      mk(mid + halfVal + gap + bw + gap + bw / 2, '+10', 10);
    }
    handles?.push({ k: 'stepper', block: b, labelText: l, valueText: valText, buttons, x, w });
    return 88;
  }

  /* ----------------------------------------------------------- patch */

  private tryUpdateCustomData(prevModel: PanelModel, nextModel: PanelModel): boolean {
    if (
      !this.patchCustomDataList(this.topHandles, prevModel.topBar ?? [], nextModel.topBar ?? []) ||
      !this.patchCustomDataList(this.bodyHandles, prevModel.blocks, nextModel.blocks) ||
      !this.patchCustomDataList(this.bottomHandles, prevModel.bottomBar ?? [], nextModel.bottomBar ?? [])
    ) {
      return false;
    }
    this.renderedModel = nextModel;
    markDirty(this.game);
    return true;
  }

  private patchCustomDataList(
    handles: PatchHandle[],
    prevBlocks: readonly Block[],
    nextBlocks: readonly Block[],
  ): boolean {
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      const prev = prevBlocks[i];
      const next = nextBlocks[i];
      if (!h || !prev || !next) continue;
      if (h.k === 'card' && prev.k === 'card' && next.k === 'card') {
        if (!this.patchCustomDataList(h.children, prev.children, next.children)) return false;
        h.block = next;
        continue;
      }
      if (h.k === 'custom' && prev.k === 'custom' && next.k === 'custom') {
        if (next.patch && next.data !== undefined && next.data !== prev.data) {
          if (!next.patch({ ...h.ctx, prev })) return false;
          h.block = next;
        }
      }
    }
    return true;
  }

  private tryPatch(prevModel: PanelModel, nextModel: PanelModel, nextSig: string): boolean {
    if (!canPatchModel(prevModel, nextModel, this.mode)) return false;
    const nextTop = nextModel.topBar ?? [];
    const nextBottom = nextModel.bottomBar ?? [];
    if (
      !canPatchList(this.topHandles, nextTop) ||
      !canPatchList(this.bodyHandles, nextModel.blocks) ||
      !canPatchList(this.bottomHandles, nextBottom)
    ) {
      return false;
    }
    if (
      !this.applyPatchList(this.topHandles, nextTop) ||
      !this.applyPatchList(this.bodyHandles, nextModel.blocks) ||
      !this.applyPatchList(this.bottomHandles, nextBottom)
    ) {
      return false;
    }
    this.sig = nextSig;
    this.renderedModel = nextModel;
    if (prevModel.spot || nextModel.spot) this.showSpot();
    if (nextModel.scrollKey !== this.lastScrollKey) {
      this.lastScrollKey = nextModel.scrollKey;
      this.setScroll(nextModel.stickToEnd ? this.contentH : 0, true);
    }
    const jump = nextModel.scrollTo;
    if (jump && jump.n !== this.scrolledTo) {
      this.scrolledTo = jump.n;
      const at = this.anchors.get(jump.id);
      if (at !== undefined) this.setScroll(at, true);
    }
    markDirty(this.game);
    return true;
  }

  private applyPatchList(handles: PatchHandle[], nextBlocks: readonly Block[]): boolean {
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      const next = nextBlocks[i];
      if (!h || !next || !this.applyPatchOne(h, next)) return false;
    }
    return true;
  }

  private applyPatchOne(h: PatchHandle, next: Block): boolean {
    switch (h.k) {
      case 'gap':
      case 'title':
      case 'tools':
      case 'bubble':
        h.block = next as typeof h.block;
        return true;
      case 'heading': {
        const b = next as Extract<Block, { k: 'heading' }>;
        const prev = h.block;
        if (b.tone !== prev.tone) h.text.setColor(TONE[b.tone ?? 'ink']);
        if (b.text !== prev.text) {
          setKitText(h.text, b.text);
          h.text.setOrigin(h.text.originX, 0);
          if (Math.abs(h.text.height - h.h) > 0.5) return false;
        }
        h.block = b;
        return true;
      }
      case 'text': {
        const b = next as Extract<Block, { k: 'text' }>;
        const prev = h.block;
        if (b.tone !== prev.tone) h.text.setColor(TONE[b.tone ?? 'ink']);
        if (b.text !== prev.text) {
          h.text.setX(b.center ? h.x + h.w / 2 : this.startX(b.text, h.x, h.w));
          setKitText(h.text, b.text);
          h.text.setOrigin(h.text.originX, 0);
          if (Math.abs(Math.max(20, h.text.height) - h.h) > 0.5) return false;
        }
        h.block = b;
        return true;
      }
      case 'row': {
        const b = next as Extract<Block, { k: 'row' }>;
        const prev = h.block;
        if (b.title !== prev.title || b.subtitle !== prev.subtitle || b.value !== prev.value) {
          if (
            !patchKitRow(h.row, {
              title: b.title,
              ...(b.subtitle !== undefined ? { subtitle: b.subtitle } : {}),
              ...(b.value !== undefined ? { value: b.value } : {}),
            })
          )
            return false;
        }
        h.block = b;
        return true;
      }
      case 'button': {
        const b = next as Extract<Block, { k: 'button' }>;
        const prev = h.block;
        if (b.label !== prev.label) h.btn.setLabel(b.label);
        if (!!b.disabled !== !!prev.disabled) h.btn.setEnabled(!b.disabled);
        h.block = b;
        return true;
      }
      case 'buttons': {
        const b = next as Extract<Block, { k: 'buttons' }>;
        const prev = h.block;
        b.items.forEach((it, j) => {
          const btn = h.btns[j];
          const pit = prev.items[j];
          if (!btn || !pit) return;
          if (it.label !== pit.label) btn.setLabel(it.label);
          if (!!it.disabled !== !!pit.disabled) btn.setEnabled(!it.disabled);
        });
        h.block = b;
        return true;
      }
      case 'chips': {
        const b = next as Extract<Block, { k: 'chips' }>;
        const prev = h.block;
        b.items.forEach((it, j) => {
          const ch = h.chips[j];
          const pit = prev.items[j];
          if (!ch || !pit || !!it.on === !!pit.on) return;
          const on = !!it.on;
          ch.bgOn.visible = on;
          ch.bgOff.visible = !on;
          ch.label.setColor(COLORS.cream);
        });
        h.block = b;
        return true;
      }
      case 'bar': {
        const b = next as Extract<Block, { k: 'bar' }>;
        const prev = h.block;
        if (b.fill !== prev.fill) patchKitBar(h.bar, b.fill);
        if (b.label !== prev.label) {
          if (b.label) {
            if (h.labelText) {
              setKitText(h.labelText, b.label);
              h.labelText.setVisible(true);
            } else {
              h.labelText = kitText(this, h.x + h.w / 2, h.y + 25, b.label, {
                size: 15,
                bold: true,
                color: COLORS.cream,
                align: 'center',
                stroke: '#2a1c10',
              });
              const idx = h.parent.getIndex(h.bar);
              h.parent.addAt(h.labelText, idx + 1);
            }
          } else if (h.labelText) {
            h.labelText.setVisible(false);
          }
        }
        h.block = b;
        return true;
      }
      case 'steps': {
        const b = next as Extract<Block, { k: 'steps' }>;
        const prev = h.block;
        if (b.tone !== prev.tone) h.labelText.setColor(TONE[b.tone ?? 'ink']);
        if (b.label !== prev.label) setKitText(h.labelText, b.label);
        if (b.filled !== prev.filled || b.tone !== prev.tone) this.drawSteps(h.gfx, h.x, h.y, h.w, b);
        h.block = b;
        return true;
      }
      case 'stepper': {
        const b = next as Extract<Block, { k: 'stepper' }>;
        const prev = h.block;
        if (b.label !== prev.label) {
          h.labelText.setX(this.startX(b.label, h.x, h.w));
          setKitText(h.labelText, b.label);
        }
        if (b.value !== prev.value) {
          setKitText(h.valueText, arDigits(b.value));
          for (const btn of h.buttons) {
            const off = btn.delta < 0 ? b.value <= b.min : b.value >= b.max;
            btn.c.setAlpha(off ? 0.4 : 1);
            if (btn.c.input) btn.c.input.enabled = !off;
          }
        }
        h.block = b;
        return true;
      }
      case 'input': {
        const b = next as Extract<Block, { k: 'input' }>;
        if (!b.action && b.label !== h.block.label) {
          h.labelText.setX(this.startX(b.label, h.x, h.w));
          setKitText(h.labelText, b.label);
        }
        h.block = b;
        return true;
      }
      case 'card': {
        const b = next as Extract<Block, { k: 'card' }>;
        if (!this.applyPatchList(h.children, b.children)) return false;
        h.block = b;
        return true;
      }
      case 'custom': {
        const b = next as CustomBlock;
        const prev = h.block;
        if (b.sig === prev.sig && (b.data === undefined || b.data === prev.data || !b.patch)) {
          h.block = b;
          return true;
        }
        if (!b.patch || !b.patch({ ...h.ctx, prev })) return false;
        h.block = b;
        return true;
      }
    }
  }
}

export const PANEL_FONT = FONTS.body;

function canPatchModel(prev: PanelModel, next: PanelModel, mode: PanelMode): boolean {
  if (!!prev.onClose !== !!next.onClose) return false;
  if (mode !== 'float' && mode !== 'page' && prev.title !== next.title) return false;
  if (prev.maxHeight !== next.maxHeight) return false;
  if (!!prev.regionDefenceArt !== !!next.regionDefenceArt) return false;
  if (!!prev.siteArt !== !!next.siteArt) return false;
  if (!!prev.landmarkArt !== !!next.landmarkArt) return false;
  if (prev.buildingArt !== next.buildingArt || prev.unitArt !== next.unitArt) return false;
  if ((prev.topBar?.length ?? 0) !== (next.topBar?.length ?? 0)) return false;
  if ((prev.bottomBar?.length ?? 0) !== (next.bottomBar?.length ?? 0)) return false;
  if (prev.blocks.length !== next.blocks.length) return false;
  return true;
}

function canPatchList(handles: readonly PatchHandle[], nextBlocks: readonly Block[]): boolean {
  if (handles.length !== nextBlocks.length) return false;
  for (let i = 0; i < handles.length; i++) {
    const h = handles[i];
    const next = nextBlocks[i];
    if (!h || !next || !canPatchOne(h, next)) return false;
  }
  return true;
}

function canPatchOne(h: PatchHandle, next: Block): boolean {
  if (h.block.k !== next.k) return false;
  if ((h.block.liveKey ?? undefined) !== (next.liveKey ?? undefined)) return false;
  switch (h.k) {
    case 'gap': {
      const b = next as Extract<Block, { k: 'gap' }>;
      return (h.block.h ?? 8) === (b.h ?? 8);
    }
    case 'title': {
      const b = next as Extract<Block, { k: 'title' }>;
      return h.block.text === b.text && h.block.color === b.color;
    }
    case 'heading': {
      const b = next as Extract<Block, { k: 'heading' }>;
      return h.block.anchor === b.anchor && isRtl(h.block.text) === isRtl(b.text);
    }
    case 'text': {
      const b = next as Extract<Block, { k: 'text' }>;
      return h.block.size === b.size && !!h.block.center === !!b.center;
    }
    case 'row': {
      const b = next as Extract<Block, { k: 'row' }>;
      return (
        (h.block.h ?? (h.block.subtitle ? 66 : 56)) === (b.h ?? (b.subtitle ? 66 : 56)) &&
        !!h.block.subtitle === !!b.subtitle &&
        !!h.block.value === !!b.value &&
        h.block.icon === b.icon &&
        !!h.block.onTap === !!b.onTap &&
        !!h.block.wrapTitle === !!b.wrapTitle &&
        isRtl(h.block.title) === isRtl(b.title)
      );
    }
    case 'button': {
      const b = next as Extract<Block, { k: 'button' }>;
      return h.block.color === b.color && h.block.w === b.w && h.block.holdMs === b.holdMs;
    }
    case 'buttons': {
      const b = next as Extract<Block, { k: 'buttons' }>;
      return (
        h.block.items.length === b.items.length &&
        h.block.items.every((it, i) => {
          const nit = b.items[i];
          return !!nit && it.color === nit.color && it.w === nit.w && it.holdMs === nit.holdMs;
        })
      );
    }
    case 'chips': {
      const b = next as Extract<Block, { k: 'chips' }>;
      return (
        !!h.block.tiles === !!b.tiles &&
        !!h.block.even === !!b.even &&
        h.block.items.length === b.items.length &&
        h.block.items.every((it, i) => {
          const nit = b.items[i];
          return (
            !!nit &&
            it.label === nit.label &&
            it.icon === nit.icon &&
            it.symbol === nit.symbol &&
            (it.badge ?? 0) === (nit.badge ?? 0) &&
            !!it.disabled === !!nit.disabled &&
            !!it.onTap === !!nit.onTap
          );
        })
      );
    }
    case 'bar':
      return true;
    case 'steps': {
      const b = next as Extract<Block, { k: 'steps' }>;
      return h.block.total === b.total;
    }
    case 'stepper': {
      const b = next as Extract<Block, { k: 'stepper' }>;
      return h.block.min === b.min && h.block.max === b.max && (h.block.step ?? 1) === (b.step ?? 1);
    }
    case 'input': {
      const b = next as Extract<Block, { k: 'input' }>;
      return (
        h.block.id === b.id &&
        h.block.type === b.type &&
        h.block.maxLength === b.maxLength &&
        !!h.block.ltr === !!b.ltr &&
        h.block.action?.label === b.action?.label &&
        !!h.block.action?.disabled === !!b.action?.disabled &&
        isRtl(h.block.label) === isRtl(b.label)
      );
    }
    case 'bubble': {
      const b = next as Extract<Block, { k: 'bubble' }>;
      return h.block.text === b.text && h.block.meta === b.meta && h.block.mine === b.mine;
    }
    case 'tools': {
      const b = next as Extract<Block, { k: 'tools' }>;
      return (
        h.block.items.length === b.items.length &&
        h.block.items.every((it, i) => {
          const nit = b.items[i];
          return (
            !!nit &&
            it.label === nit.label &&
            it.icon === nit.icon &&
            it.glyph === nit.glyph &&
            (it.badge ?? 0) === (nit.badge ?? 0) &&
            !!it.off === !!nit.off
          );
        })
      );
    }
    case 'card': {
      const b = next as Extract<Block, { k: 'card' }>;
      return h.block.title === b.title && canPatchList(h.children, b.children);
    }
    case 'custom': {
      const b = next as CustomBlock;
      return h.block.h === b.h && (h.block.sig === b.sig || !!b.patch);
    }
  }
}
