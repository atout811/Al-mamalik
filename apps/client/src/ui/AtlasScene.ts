import Phaser from 'phaser';
import { drawOnTimers, isGameBusy, markDirty } from './gameLife.ts';
import { hex, pigment } from './sceneArt.ts';

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

interface Pointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

export abstract class AtlasScene extends Phaser.Scene {
  ready = false;
  protected zoom = 1;
  protected minZoom = 1;
  protected reduced = false;
  /** Time (ms, scene clock) of the last finger or wheel on the view; lets a scene stop steering the camera itself. */
  protected lastTouch = -1e9;
  protected fixedViewport = false;
  /** Extra world px the camera may show past the edges (room for overlays that cover part of the screen). */
  protected overscan = 100;
  protected x: number;
  protected y: number;
  private target: { x: number; y: number; zoom: number } | null = null;
  private vx = 0;
  private vy = 0;
  private lastMove = 0;
  private dragged = false;
  private pointers = new Map<number, Pointer>();
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdId: number | null = null;
  private readonly bursts = new Set<Phaser.GameObjects.Particles.ParticleEmitter>();

  constructor(
    private host: HTMLDivElement,
    private dpr: number,
    private width: number,
    private height: number,
    private fitWidth: number,
    private fitHeight: number,
    private initialScale = 1,
    private zoomLimits?: { opening: number; max: number },
  ) {
    super({});
    this.x = width / 2;
    this.y = height / 2;
  }

  protected abstract paint(): void;
  protected abstract tap(x: number, y: number): void;
  protected zoomed(): void {}
  protected animate(_time: number): void {}
  protected motionChanged(): void {}
  protected onActivity(): void {}
  protected acceptsPointer(_x: number, _y: number): boolean {
    return true;
  }

  /** Whether the camera, pointer, or active particle bursts are currently in motion. */
  protected hasCameraMotion(): boolean {
    return (
      this.target !== null || this.vx !== 0 || this.vy !== 0 || this.pointers.size > 0 || this.bursts.size > 0
    );
  }

  /** Whether a programmatic camera flight is currently running. */
  protected isZooming(): boolean {
    return this.target !== null;
  }

  /** Destination zoom of the active camera flight, or null when idle/manual. */
  protected getTargetZoom(): number | null {
    return this.target ? this.target.zoom : null;
  }

  /** Heartbeat interval for `renderOnDemand` (scenes with settled idle can override to `Infinity`). */
  public onDemandHeartbeatMs(): number {
    return 500;
  }

  /** Whether `renderOnDemand` should continue drawing frames continuously right now. */
  public isRenderBusy(): boolean {
    if (this.hasCameraMotion()) return true;
    return this.game ? isGameBusy(this.game) : false;
  }

  protected sparks(x: number, y: number, depth: number, color: number, shake = false): void {
    if (this.reduced) return;
    const key = 'impact:spark';
    if (!this.textures.exists(key)) {
      const shape = this.add.graphics();
      shape.fillStyle(0xffffff).fillRect(0, 0, 4, 4).generateTexture(key, 4, 4);
      shape.destroy();
    }
    const emitter = this.add
      .particles(x, y, key, {
        emitting: false,
        lifespan: { min: 200, max: 420 },
        speed: { min: 28, max: 95 },
        angle: { min: 197, max: 348 },
        gravityY: 140,
        tint: [color, 0xffe4a1],
        scale: { start: 1.4, end: 0.3 },
        alpha: { start: 1, end: 0 },
      })
      .setDepth(depth);
    this.bursts.add(emitter);
    emitter.explode(9);
    this.onActivity();
    markDirty(this.game);
    this.time.delayedCall(450, () => {
      if (this.bursts.delete(emitter)) emitter.destroy();
      markDirty(this.game);
    });
    if (shake) this.cameras.main.shake(115, 0.003);
  }
  /** Long-press hooks: return true from holdBegin to take over the finger (no panning) until it lifts. */
  protected holdBegin(_x: number, _y: number): boolean {
    return false;
  }
  protected holdMove(_x: number, _y: number): void {}
  protected holdEnd(_x: number, _y: number, _cancelled: boolean): void {}
  /**
   * A scene can take a finger the moment it lands (a HUD button, a ghost being dragged, a road being drawn).
   * Return true from claimBegin to own the finger until it lifts: no panning, no tap. Coordinates are screen
   * px (CSS) and world px.
   */
  protected claimBegin(_sx: number, _sy: number, _wx: number, _wy: number): boolean {
    return false;
  }
  protected claimMove(_sx: number, _sy: number, _wx: number, _wy: number): void {}
  protected claimEnd(_sx: number, _sy: number, _wx: number, _wy: number, _cancelled: boolean): void {}
  private claimId: number | null = null;
  private clearHold() {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  create() {
    if ((this.time as Phaser.Time.Clock | undefined)?.addEvent) drawOnTimers(this);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => {
      this.reduced = motion.matches;
      if (this.reduced) {
        this.vx = this.vy = 0;
        this.finishFlight();
        this.cameras.main.shakeEffect.reset();
        for (const emitter of this.bursts) emitter.destroy();
        this.bursts.clear();
      }
      this.motionChanged();
      this.onActivity();
      markDirty(this.game);
      this.animate(performance.now());
    };
    this.reduced = motion.matches;
    this.cameras.main.setBackgroundColor(hex(pigment.night));
    this.paint();
    this.resize();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    motion.addEventListener('change', updateMotion, options);
    const host = this.host;
    const local = (e: PointerEvent | WheelEvent) => {
      const rect = host.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || this.pointers.size >= 2) return;
        const p = local(e);
        if (!this.acceptsPointer(p.x, p.y)) return;
        this.onActivity();
        markDirty(this.game);
        if (
          this.claimId === null &&
          this.pointers.size === 0 &&
          this.claimBegin(p.x, p.y, this.worldX(p.x), this.worldY(p.y))
        ) {
          this.claimId = e.pointerId;
          this.pointers.set(e.pointerId, { ...p, startX: p.x, startY: p.y });
          try {
            host.setPointerCapture(e.pointerId);
          } catch {
            // A synthetic pointer cannot be captured; the finger is still ours.
          }
          return;
        }
        this.target = null;
        this.lastTouch = performance.now();
        this.vx = this.vy = 0;
        this.lastMove = e.timeStamp;
        this.dragged = this.pointers.size > 0;
        this.pointers.set(e.pointerId, { ...p, startX: p.x, startY: p.y });
        this.clearHold();
        if (this.pointers.size === 1) {
          const id = e.pointerId;
          this.holdTimer = setTimeout(() => {
            const q = this.pointers.get(id);
            if (!q || this.dragged || this.pointers.size !== 1) return;
            if (this.holdBegin(this.worldX(q.x), this.worldY(q.y))) this.holdId = id;
          }, 420);
        }
        try {
          host.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic or already-released pointers cannot be captured; panning still works without it.
        }
      },
      options,
    );
    host.addEventListener(
      'pointermove',
      (e) => {
        const p = this.pointers.get(e.pointerId);
        if (!p) return;
        this.onActivity();
        markDirty(this.game);
        const q = local(e);
        if (this.claimId === e.pointerId) {
          p.x = q.x;
          p.y = q.y;
          this.claimMove(q.x, q.y, this.worldX(q.x), this.worldY(q.y));
          return;
        }
        if (this.holdId === e.pointerId) {
          p.x = q.x;
          p.y = q.y;
          this.holdMove(this.worldX(q.x), this.worldY(q.y));
          return;
        }
        if (this.holdTimer && Math.hypot(q.x - p.startX, q.y - p.startY) >= 7) this.clearHold();
        if (this.fixedViewport) {
          if (Math.hypot(q.x - p.startX, q.y - p.startY) >= 7) this.dragged = true;
          return;
        }
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (this.pointers.size > 1) {
          for (const other of this.pointers.values()) {
            if (other === p) continue;
            const dist = Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
            const next = Math.max(1, Math.hypot(q.x - other.x, q.y - other.y));
            this.anchorZoom(
              (this.zoom * next) / dist,
              (p.x + other.x) / 2,
              (p.y + other.y) / 2,
              dx / 2,
              dy / 2,
            );
          }
        } else if (this.dragged || Math.hypot(q.x - p.startX, q.y - p.startY) >= 7) {
          this.dragged = true;
          this.x -= dx / this.zoom;
          this.y -= dy / this.zoom;
          const dt = Math.max(8, e.timeStamp - this.lastMove);
          this.vx = this.vx * 0.35 - (dx / this.zoom / dt) * 0.65;
          this.vy = this.vy * 0.35 - (dy / this.zoom / dt) * 0.65;
          this.apply();
        }
        p.x = q.x;
        p.y = q.y;
        this.lastMove = e.timeStamp;
      },
      options,
    );
    const end = (e: PointerEvent) => {
      this.clearHold();
      this.onActivity();
      markDirty(this.game);
      if (this.claimId === e.pointerId) {
        const q = this.pointers.get(e.pointerId);
        const at = q ? local(e) : null;
        this.pointers.delete(e.pointerId);
        this.claimId = null;
        if (at) this.claimEnd(at.x, at.y, this.worldX(at.x), this.worldY(at.y), e.type !== 'pointerup');
        return;
      }
      if (this.holdId === e.pointerId) {
        const q = this.pointers.get(e.pointerId);
        const at = q ? local(e) : null;
        this.pointers.delete(e.pointerId);
        this.holdId = null;
        this.vx = this.vy = 0;
        if (at) this.holdEnd(this.worldX(at.x), this.worldY(at.y), e.type !== 'pointerup');
        return;
      }
      if (!this.pointers.delete(e.pointerId)) return;
      if (this.pointers.size || this.reduced || e.type !== 'pointerup' || e.timeStamp - this.lastMove > 85) {
        this.vx = this.vy = 0;
      }
      if (e.type !== 'pointerup' || this.dragged || this.pointers.size) return;
      const p = local(e);
      this.tap(this.worldX(p.x), this.worldY(p.y));
    };
    host.addEventListener('contextmenu', (e) => e.preventDefault(), options);
    host.addEventListener('pointerup', end, options);
    host.addEventListener('pointercancel', end, options);
    host.addEventListener('lostpointercapture', end, options);
    host.addEventListener(
      'wheel',
      (e) => {
        const p = local(e);
        if (!this.acceptsPointer(p.x, p.y)) return;
        e.preventDefault();
        if (this.fixedViewport) return;
        this.lastTouch = performance.now();
        this.target = null;
        this.vx = this.vy = 0;
        this.anchorZoom(this.zoom * (e.deltaY > 0 ? 0.87 : 1.15), p.x, p.y);
        this.onActivity();
        markDirty(this.game);
      },
      { ...options, passive: false },
    );
    const observer = new ResizeObserver(() => {
      if (this.ready) this.resize();
    });
    const stop = () => {
      this.clearHold();
      this.ready = false;
      this.sized = false;
      observer.disconnect();
      listeners.abort();
      this.events.off('shutdown', stop);
      this.events.off('destroy', stop);
    };
    this.events.once('shutdown', stop);
    this.events.once('destroy', stop);
    this.ready = true;
    markDirty(this.game);
    observer.observe(host);
  }

  protected view: Viewport = { width: 1, height: 1 };
  private sized = false;

  private resize() {
    // ScaleManager attaches its canvas at boot and clears it before destroying its Size objects.
    if (!this.scale?.canvas) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (this.sized && width === this.view.width && height === this.view.height) return;
    const relative = this.sized ? this.zoom / this.minZoom : this.initialScale;
    const opening = this.sized ? undefined : this.zoomLimits?.opening;
    this.scale.resize(Math.round(width * this.dpr), Math.round(height * this.dpr));
    this.sized = true;
    this.view = { width, height };
    this.minZoom = Math.min(width / this.fitWidth, height / this.fitHeight);
    this.target = null;
    this.zoom = this.limitZoom(opening ?? this.minZoom * relative);
    this.onActivity();
    this.apply();
  }

  private limitZoom(z: number) {
    return Phaser.Math.Clamp(
      z,
      this.minZoom,
      Math.max(this.minZoom, this.zoomLimits?.max ?? Math.max(1.5, this.minZoom * 5)),
    );
  }

  protected worldX(x: number) {
    return this.x + (x - this.view.width / 2) / this.zoom;
  }
  protected worldY(y: number) {
    return this.y + (y - this.view.height / 2) / this.zoom;
  }

  private anchorZoom(zoom: number, x: number, y: number, dx = 0, dy = 0) {
    const wx = this.worldX(x);
    const wy = this.worldY(y);
    this.zoom = this.limitZoom(zoom);
    this.x = wx - (x + dx - this.view.width / 2) / this.zoom;
    this.y = wy - (y + dy - this.view.height / 2) / this.zoom;
    this.apply();
  }

  zoomBy(factor: number) {
    if (!factor) this.focus(this.width / 2, this.height / 2, this.minZoom);
    else
      this.focus(
        this.target?.x ?? this.x,
        this.target?.y ?? this.y,
        (this.target?.zoom ?? this.zoom) * factor,
      );
  }

  protected focus(x: number, y: number, zoom: number) {
    this.vx = this.vy = 0;
    this.target = { x, y, zoom: this.limitZoom(zoom) };
    this.onActivity();
    markDirty(this.game);
    if (this.reduced) this.finishFlight();
  }

  protected closeZoom() {
    return Math.max(1, this.zoom, this.minZoom * 2.4);
  }

  protected inView(x: number, y: number, radius = 0) {
    return (
      Math.abs(x - this.x) <= this.view.width / (2 * this.zoom) + radius &&
      Math.abs(y - this.y) <= this.view.height / (2 * this.zoom) + radius
    );
  }

  private finishFlight() {
    if (!this.target) return;
    this.x = this.target.x;
    this.y = this.target.y;
    this.zoom = this.target.zoom;
    this.target = null;
    this.onActivity();
    this.apply();
  }

  private apply() {
    if (!this.cameras?.main) return;
    // Allow a little overscan for edge structures and the overlaid controls.
    const halfW = Math.max(this.width * 0.15, (this.width + this.overscan - this.view.width / this.zoom) / 2);
    const halfH = Math.max(
      this.height * 0.15,
      (this.height + this.overscan - this.view.height / this.zoom) / 2,
    );
    this.x = Phaser.Math.Clamp(this.x, this.width / 2 - halfW, this.width / 2 + halfW);
    this.y = Phaser.Math.Clamp(this.y, this.height / 2 - halfH, this.height / 2 + halfH);
    this.cameras.main.setZoom(this.zoom * this.dpr).centerOn(this.x, this.y);
    markDirty(this.game);
    this.zoomed();
  }

  override update(time: number, delta: number) {
    const dt = Math.min(40, delta);
    if (this.target) {
      const k = 1 - Math.exp(-dt / 90);
      const { x, y, zoom } = this.target;
      // Clamp the destination as well so a flight to the edge always settles.
      const halfW = Math.max(this.width * 0.15, (this.width + this.overscan - this.view.width / zoom) / 2);
      const halfH = Math.max(this.height * 0.15, (this.height + this.overscan - this.view.height / zoom) / 2);
      this.target.x = Phaser.Math.Clamp(x, this.width / 2 - halfW, this.width / 2 + halfW);
      this.target.y = Phaser.Math.Clamp(y, this.height / 2 - halfH, this.height / 2 + halfH);
      this.x += (this.target.x - this.x) * k;
      this.y += (this.target.y - this.y) * k;
      this.zoom += (zoom - this.zoom) * k;
      if (
        Math.abs(this.x - this.target.x) + Math.abs(this.y - this.target.y) < 0.6 &&
        Math.abs(this.zoom - zoom) < 0.003
      ) {
        this.finishFlight();
      } else this.apply();
    } else if (!this.pointers.size && (this.vx || this.vy)) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      const drag = Math.exp(-dt / 105);
      this.vx *= drag;
      this.vy *= drag;
      if (Math.abs(this.vx) + Math.abs(this.vy) < 0.014) this.vx = this.vy = 0;
      this.apply();
    }
    this.animate(time);
  }
}
