import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { BUILDINGS, createRng, type BuildingId, type FortKind } from '@mamalik/shared';
import { INK } from '../map/mapStyle.ts';
import { BUILDING_COLOURS, GRID, type Placed } from './layout.ts';

export interface FortDraw {
  kind: FortKind;
  col: number;
  row: number;
  /** built = stands now, new = in the editor draft, pending = being built. */
  state: 'built' | 'new' | 'pending';
}

/** World units per grid cell. */
export const CELL = 48;
const SIZE = GRID * CELL;
const MARGIN = 40;
const MAX_ZOOM_FACTOR = 4;
const FONT = '"Aref Ruqaa", "Amiri", serif';
const shade = (c: number, k: number) => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

/** Fortification pieces, one cell each. Draft pieces are translucent, pending ones are dashed-looking ghosts. */
export function drawFortCell(g: Phaser.GameObjects.Graphics, f: FortDraw) {
  const x = f.col * CELL;
  const y = f.row * CELL;
  const a = f.state === 'built' ? 1 : f.state === 'new' ? 0.72 : 0.45;
  const c = CELL;
  const cx = x + c / 2;
  const cy = y + c / 2;
  switch (f.kind) {
    case 'wall_wood':
      g.fillStyle(0x8a5a2b, a).fillRect(x + 2, y + 2, c - 4, c - 4);
      g.lineStyle(1.5, 0x4a2c12, a);
      for (let i = 1; i < 4; i++) g.lineBetween(x + 2, y + (c * i) / 4, x + c - 2, y + (c * i) / 4);
      break;
    case 'wall_stone':
      g.fillStyle(0x9a9488, a).fillRect(x + 1, y + 1, c - 2, c - 2);
      g.lineStyle(1.5, 0x55504a, a);
      g.lineBetween(x + 1, cy, x + c - 1, cy)
        .lineBetween(cx, y + 1, cx, cy)
        .lineBetween(x + c / 4, cy, x + c / 4, y + c - 1)
        .lineBetween(x + (c * 3) / 4, cy, x + (c * 3) / 4, y + c - 1);
      break;
    case 'gate':
      g.fillStyle(0x5a3a1c, a).fillRect(x + 1, y + 1, c - 2, c - 2);
      g.fillStyle(0xd9a93f, a).fillRect(x + 6, y + 6, c - 12, c - 12);
      g.lineStyle(2, INK, a)
        .strokeRect(x + 6, y + 6, c - 12, c - 12)
        .lineBetween(cx, y + 6, cx, y + c - 6);
      break;
    case 'tower':
      g.fillStyle(0x3b2414, 0.3 * a).fillCircle(cx + 3, cy + 4, c / 2 - 2);
      g.fillStyle(0x7d786c, a).fillCircle(cx, cy, c / 2 - 3);
      g.fillStyle(0xb5afa0, a).fillCircle(cx, cy, c / 2 - 10);
      g.lineStyle(2, INK, a).strokeCircle(cx, cy, c / 2 - 3);
      break;
    case 'moat':
      g.fillStyle(0x2a6f97, 0.85 * a).fillRect(x, y, c, c);
      g.lineStyle(1.5, 0xbfe3f2, 0.7 * a)
        .lineBetween(x + 6, cy - 5, x + c - 6, cy - 5)
        .lineBetween(x + 12, cy + 7, x + c - 12, cy + 7);
      break;
    case 'spikes':
      g.fillStyle(0x3b2414, 0.5 * a).fillRect(x + 4, y + 4, c - 8, c - 8);
      g.fillStyle(0xe8d9a8, a);
      for (const [dx, dy] of [
        [12, 14],
        [c - 12, 14],
        [12, c - 12],
        [c - 12, c - 12],
        [cx - x, cy - y],
      ] as const) {
        g.fillTriangle(x + dx - 5, y + dy + 6, x + dx + 5, y + dy + 6, x + dx, y + dy - 8);
      }
      break;
    case 'oil':
      g.fillStyle(0x3b2414, a).fillCircle(cx, cy, c / 2 - 5);
      g.fillStyle(0xe8892a, a).fillCircle(cx, cy, c / 2 - 11);
      g.lineStyle(2, INK, a).strokeCircle(cx, cy, c / 2 - 5);
      break;
  }
  if (f.state !== 'built')
    g.lineStyle(2, f.state === 'new' ? 0xf3d77e : 0xffffff, 0.9).strokeRect(x + 2, y + 2, c - 4, c - 4);
}

/** Phaser only draws; React owns everything else. Visual only in M2 step 1. */
class CapitalScene extends Phaser.Scene {
  ready = false;
  private zoom = 1;
  private minZoom = 1;
  private focus = { x: SIZE / 2, y: SIZE / 2 };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; zoom: number } | null = null;
  private objects: Phaser.GameObjects.GameObject[] = [];
  private downAt: { x: number; y: number } | null = null;
  private multi = false;
  onTap: ((col: number, row: number) => void) | null = null;

  constructor(
    private dpr: number,
    private view: { w: number; h: number },
    private placed: Placed[],
    private forts: FortDraw[],
  ) {
    super('capital');
  }

  create() {
    this.cameras.main.setBackgroundColor('#22150b');
    this.drawGround();
    this.fit();
    this.zoom = this.minZoom;
    this.setupInput();
    this.ready = true;
    this.draw();
    this.applyCamera();
    if (this.pendingFocus) this.setFocus(this.pendingFocus);
  }

  private fit() {
    this.minZoom = Math.min(this.view.w / (SIZE + MARGIN * 2), this.view.h / (SIZE + MARGIN * 2));
  }

  resize(w: number, h: number) {
    this.view = { w, h };
    this.scale.resize(Math.round(w * this.dpr), Math.round(h * this.dpr));
    this.fit();
    this.zoom = Phaser.Math.Clamp(this.zoom, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR);
    this.applyCamera();
  }

  private applyCamera() {
    const lim = SIZE / 2 + MARGIN;
    const fit = (v: number, viewSize: number) => {
      const half = viewSize / 2 / this.zoom;
      return half >= lim ? SIZE / 2 : Phaser.Math.Clamp(v, SIZE / 2 - lim + half, SIZE / 2 + lim - half);
    };
    this.focus.x = fit(this.focus.x, this.view.w);
    this.focus.y = fit(this.focus.y, this.view.h);
    this.cameras.main.setZoom(this.zoom * this.dpr).centerOn(this.focus.x, this.focus.y);
  }

  /** Buttons and wheel. 0 means "show the whole capital". */
  zoomBy(factor: number) {
    if (factor === 0) {
      this.zoom = this.minZoom;
      this.focus = { x: SIZE / 2, y: SIZE / 2 };
    } else {
      this.zoom = Phaser.Math.Clamp(this.zoom * factor, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR);
    }
    this.applyCamera();
  }

  private setupInput() {
    this.input.addPointer(2);
    const css = (p: Phaser.Input.Pointer) => ({ x: p.x / this.dpr, y: p.y / this.dpr });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.pointers.set(p.id, css(p));
      this.downAt = this.pointers.size === 1 ? css(p) : null;
      if (this.pointers.size > 1) this.multi = true;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        if (a && b) this.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: this.zoom };
      }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const prev = this.pointers.get(p.id);
      if (!prev || !p.isDown) return;
      const now = css(p);
      this.pointers.set(p.id, now);
      if (this.pointers.size >= 2 && this.pinch) {
        const [a, b] = [...this.pointers.values()];
        if (!a || !b) return;
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        this.zoom = Phaser.Math.Clamp(
          (this.pinch.zoom * dist) / this.pinch.dist,
          this.minZoom,
          this.minZoom * MAX_ZOOM_FACTOR,
        );
      } else {
        this.focus.x -= (now.x - prev.x) / this.zoom;
        this.focus.y -= (now.y - prev.y) / this.zoom;
      }
      this.applyCamera();
    });
    const up = (p: Phaser.Input.Pointer) => {
      const start = this.downAt;
      if (start && !this.multi && this.pointers.size === 1) {
        const end = css(p);
        if (Math.hypot(end.x - start.x, end.y - start.y) < 8) {
          const w = this.cameras.main.getWorldPoint(p.x, p.y);
          const col = Math.floor(w.x / CELL);
          const row = Math.floor(w.y / CELL);
          if (col >= 0 && row >= 0 && col < GRID && row < GRID) this.onTap?.(col, row);
        }
      }
      this.downAt = null;
      if (this.pointers.size <= 1) this.multi = false;
      this.pointers.delete(p.id);
      this.pinch = null;
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.zoomBy(dy > 0 ? 0.87 : 1.15);
    });
  }

  private ring: Phaser.GameObjects.Graphics | null = null;
  pendingFocus: { col: number; row: number } | null = null;

  /** "Fix it": pulse a ring on the weak spot and zoom the camera onto it. Null clears it. */
  setFocus(cell: { col: number; row: number } | null) {
    this.ring?.destroy();
    this.ring = null;
    if (!cell || !this.ready) return;
    const cx = cell.col * CELL + CELL / 2;
    const cy = cell.row * CELL + CELL / 2;
    const g = this.add.graphics().setDepth(9);
    g.lineStyle(5, 0xd81b1b, 1).strokeCircle(cx, cy, CELL * 0.95);
    g.lineStyle(2, 0xfff6dc, 1).strokeCircle(cx, cy, CELL * 1.15);
    this.tweens.add({ targets: g, alpha: 0.25, duration: 650, yoyo: true, repeat: -1 });
    this.ring = g;
    this.zoom = Math.min(this.minZoom * 2.2, this.minZoom * MAX_ZOOM_FACTOR);
    this.focus = { x: cx, y: cy };
    this.applyCamera();
  }

  refresh(placed: Placed[], forts: FortDraw[]) {
    this.placed = placed;
    this.forts = forts;
    this.draw();
  }

  /** Painted ground, drawn once: sand, stains, faint grid, a worn frame. */
  private drawGround() {
    const g = this.add.graphics().setDepth(-2);
    const rng = createRng('capital-ground');
    g.fillStyle(0xead7a8, 1).fillRect(-MARGIN, -MARGIN, SIZE + MARGIN * 2, SIZE + MARGIN * 2);
    for (let i = 0; i < 60; i++) {
      g.fillStyle(rng.chance(0.5) ? 0xfff6dc : 0xb98a4a, 0.07 + rng.next() * 0.07);
      g.fillCircle(rng.next() * SIZE, rng.next() * SIZE, 30 + rng.next() * 110);
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle(0x6e4e26, 0.1 + rng.next() * 0.15).fillRect(rng.next() * SIZE, rng.next() * SIZE, 2, 2);
    }
    g.lineStyle(1, 0x8a6a3c, 0.22);
    for (let i = 0; i <= GRID; i++) {
      g.lineBetween(i * CELL, 0, i * CELL, SIZE).lineBetween(0, i * CELL, SIZE, i * CELL);
    }
    g.lineStyle(4, INK, 0.9).strokeRect(-6, -6, SIZE + 12, SIZE + 12);
    g.lineStyle(1.5, INK, 0.7).strokeRect(-14, -14, SIZE + 28, SIZE + 28);
  }

  private draw() {
    for (const o of this.objects) o.destroy();
    this.objects = [];
    const g = this.add.graphics().setDepth(1);
    this.objects.push(g);
    for (const p of this.placed) this.drawBuilding(g, p);
    for (const f of this.forts) drawFortCell(g, f);
  }

  private drawBuilding(g: Phaser.GameObjects.Graphics, p: Placed) {
    const colour = BUILDING_COLOURS[p.type] ?? 0x8a7a62;
    const pad = 3;
    const x = p.col * CELL + pad;
    const y = p.row * CELL + pad;
    const w = p.size * CELL - pad * 2;
    const isCastle = p.type === 'castle';
    g.fillStyle(0x3b2414, 0.28).fillRoundedRect(x + 5, y + 6, w, w, 6);
    g.fillStyle(shade(colour, 0.7), 1).fillRoundedRect(x, y, w, w, 6);
    const inset = isCastle ? 10 : 7;
    const inner = w - inset * 2;
    g.fillStyle(colour, 1).fillRoundedRect(x + inset, y + inset, inner, inner, 4);
    g.fillStyle(shade(colour, 1.18), 1).fillRoundedRect(x + inset, y + inset, inner, inner / 2, 4);
    g.lineStyle(2, INK, 0.9).strokeRoundedRect(x, y, w, w, 6);
    if (isCastle) {
      const t = 14;
      for (const [cx, cy] of [
        [x, y],
        [x + w - t, y],
        [x, y + w - t],
        [x + w - t, y + w - t],
      ] as const) {
        g.fillStyle(0x8a7a62, 1).fillRect(cx, cy, t, t).lineStyle(1.5, INK, 1).strokeRect(cx, cy, t, t);
      }
    }
    // Level pips along the bottom edge (cap 10), so upgrades read at a glance.
    const pips = Math.min(p.level, 10);
    const gap = Math.min(9, (w - 12) / Math.max(pips, 1));
    const px0 = x + w / 2 - ((pips - 1) * gap) / 2;
    for (let i = 0; i < pips; i++) {
      g.fillStyle(0xf3d77e, 1).fillCircle(px0 + i * gap, y + w - 7, 3);
      g.lineStyle(1, INK, 1).strokeCircle(px0 + i * gap, y + w - 7, 3);
    }
    const name = BUILDINGS[p.type as BuildingId]?.nameAr ?? p.type;
    const label = this.add
      .text(x + w / 2, y + w / 2 - 2, `${name}\n${p.level}`, {
        fontFamily: FONT,
        fontSize: p.size >= 3 ? '17px' : '13px',
        fontStyle: 'bold',
        align: 'center',
        color: '#fff6dc',
        stroke: '#3b2414',
        strokeThickness: 3,
        resolution: Math.min(this.dpr * 2, 4),
      })
      .setOrigin(0.5)
      .setDepth(2);
    this.objects.push(label);
  }
}

export interface CapitalGridHandle {
  zoomBy: (factor: number) => void;
}

export function CapitalGrid({
  placed,
  forts,
  onTap,
  focus,
  handle,
}: {
  placed: Placed[];
  forts: FortDraw[];
  onTap?: (col: number, row: number) => void;
  focus?: { col: number; row: number } | null;
  handle?: RefObject<CapitalGridHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CapitalScene | null>(null);
  const latest = useRef(placed);
  latest.current = placed;
  const latestForts = useRef(forts);
  latestForts.current = forts;
  const latestFocus = useRef(focus);
  latestFocus.current = focus;
  const tap = useRef(onTap);
  tap.current = onTap;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let game: Phaser.Game | null = null;
    let observer: ResizeObserver | null = null;
    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const fonts = document.fonts?.load('bold 20px "Aref Ruqaa"').catch(() => undefined) ?? Promise.resolve();
    void Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      if (cancelled) return;
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      const s = new CapitalScene(dpr, { w, h }, latest.current, latestForts.current);
      s.onTap = (c, r) => tap.current?.(c, r);
      s.pendingFocus = latestFocus.current ?? null;
      scene.current = s;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        backgroundColor: '#22150b',
        scene: s,
        audio: { noAudio: true },
        banner: false,
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.round(w * dpr),
          height: Math.round(h * dpr),
          zoom: 1 / dpr,
        },
      });
      observer = new ResizeObserver(() => {
        if (s.ready && el.clientWidth > 0 && el.clientHeight > 0) s.resize(el.clientWidth, el.clientHeight);
      });
      observer.observe(el);
    });
    if (handle) handle.current = { zoomBy: (f) => scene.current?.zoomBy(f) };
    return () => {
      cancelled = true;
      observer?.disconnect();
      scene.current = null;
      game?.destroy(true);
    };
  }, [handle]);

  useEffect(() => {
    if (scene.current?.ready) scene.current.refresh(placed, forts);
  }, [placed, forts]);

  const focusKey = focus ? `${focus.col},${focus.row}` : '';
  useEffect(() => {
    scene.current?.setFocus(focus ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  return <div ref={host} className="world-map" dir="ltr" />;
}
