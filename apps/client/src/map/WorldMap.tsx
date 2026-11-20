import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { createRng } from '@mamalik/shared';
import type { MapView } from '../api.ts';
import {
  buildGeometry,
  GOLD,
  INK,
  inset,
  LAND_COLOUR,
  MY_RING_COLOUR,
  NILE,
  ownerColours,
  scatter,
  TERRAIN_FILL,
  wobble,
  type MapGeometry,
  type Point,
} from './mapStyle.ts';

interface Props {
  map: MapView;
  selectedId: string | null;
  onSelect: (regionId: string | null) => void;
}

/** World units. The island sits in a WORLD × WORLD square; the page around it holds the title and compass. */
const WORLD = 1000;
const SEA_R = WORLD * 0.485;
const BOUNDS = { x0: -50, y0: -190, x1: WORLD + 50, y1: WORLD + 190 };
const MAX_ZOOM_FACTOR = 6;
/** Names of ordinary regions appear once you zoom in this far past the whole-page view. */
const NAMES_AT = 1.9;
const DISPLAY_FONT = '"Aref Ruqaa", "Amiri", serif';
const toPoints = (poly: readonly Point[]) => poly.map(([x, y]) => new Phaser.Math.Vector2(x, y));

const SPRITES: [key: string, px: number][] = [
  ['castle', 192],
  ['citadel', 320],
  ['tent', 144],
  ['palm', 144],
  ['ruins', 160],
  ['mine', 160],
  ['compass', 384],
];

/** Phaser only draws. React owns the info panel, the legend and the buttons. */
class MapScene extends Phaser.Scene {
  ready = false;
  private geo: MapGeometry;
  private viewW: number;
  private viewH: number;
  private zoom = 1;
  private minZoom = 1;
  private focus = { x: WORLD / 2, y: WORLD / 2 };
  private vel = { x: 0, y: 0 };
  private fly: { x: number; y: number; zoom: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private samples: { t: number; x: number; y: number }[] = [];
  private pinch: { dist: number; zoom: number; anchor: Point } | null = null;
  private moved = false;
  private labelZoom = 0;
  private waveClock = 0;

  private layer!: {
    base: Phaser.GameObjects.Graphics;
    water: Phaser.GameObjects.Graphics;
    flags: Phaser.GameObjects.Graphics;
    selection: Phaser.GameObjects.Graphics;
  };
  private dynamic: Phaser.GameObjects.GameObject[] = [];
  private labels: { id: string; text: Phaser.GameObjects.Text; always: boolean; base: number }[] = [];
  private banners: { x: number; y: number; colour: number; size: number; phase: number }[] = [];

  constructor(
    private dpr: number,
    size: { w: number; h: number },
    private map: MapView,
    private selectedId: string | null,
    private onSelect: (id: string | null) => void,
  ) {
    super('map');
    this.viewW = size.w;
    this.viewH = size.h;
    this.geo = buildGeometry(map.regions, WORLD);
  }

  preload() {
    for (const [key, px] of SPRITES) this.load.svg(key, `/assets/map/${key}.svg`, { width: px, height: px });
    this.load.svg('cartouche', '/assets/map/cartouche.svg', { width: 800, height: 240 });
  }

  create() {
    this.cameras.main.setBackgroundColor('#22150b');
    this.makeParchment();
    const pw = BOUNDS.x1 - BOUNDS.x0;
    const ph = BOUNDS.y1 - BOUNDS.y0;
    this.add
      .image((BOUNDS.x0 + BOUNDS.x1) / 2, (BOUNDS.y0 + BOUNDS.y1) / 2, 'parchment')
      .setDisplaySize(pw, ph)
      .setDepth(-2);
    this.drawPageEdge();

    this.layer = {
      base: this.add.graphics().setDepth(0),
      water: this.add.graphics().setDepth(1.5),
      flags: this.add.graphics().setDepth(3.5),
      selection: this.add.graphics().setDepth(4),
    };
    this.drawFrame();
    this.setupInput();
    this.fitZoom();
    this.zoom = this.minZoom;
    this.ready = true;
    this.draw();
    this.applyCamera();
  }

  // ---------- Camera ----------

  private fitZoom() {
    this.minZoom = Math.min(this.viewW / (BOUNDS.x1 - BOUNDS.x0), this.viewH / (WORLD + 40));
  }

  resize(w: number, h: number) {
    this.viewW = w;
    this.viewH = h;
    this.scale.resize(Math.round(w * this.dpr), Math.round(h * this.dpr));
    this.fitZoom();
    this.zoom = Phaser.Math.Clamp(this.zoom, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR);
    this.applyCamera();
  }

  private clampFocus() {
    const halfW = this.viewW / 2 / this.zoom;
    const halfH = this.viewH / 2 / this.zoom;
    const fit = (v: number, lo: number, hi: number, half: number) =>
      hi - lo <= half * 2 ? (lo + hi) / 2 : Phaser.Math.Clamp(v, lo + half, hi - half);
    this.focus.x = fit(this.focus.x, BOUNDS.x0, BOUNDS.x1, halfW);
    this.focus.y = fit(this.focus.y, BOUNDS.y0, BOUNDS.y1, halfH);
  }

  private applyCamera() {
    this.clampFocus();
    this.cameras.main.setZoom(this.zoom * this.dpr).centerOn(this.focus.x, this.focus.y);
    if (Math.abs(this.zoom - this.labelZoom) / this.zoom > 0.02) this.updateLabels();
  }

  private screenToWorld(sx: number, sy: number): Point {
    return [
      this.focus.x + (sx - this.viewW / 2) / this.zoom,
      this.focus.y + (sy - this.viewH / 2) / this.zoom,
    ];
  }

  /** Zoom keeping the world point under (sx, sy) where it is. */
  private zoomAt(sx: number, sy: number, z: number) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.zoom = Phaser.Math.Clamp(z, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR);
    this.focus.x = wx - (sx - this.viewW / 2) / this.zoom;
    this.focus.y = wy - (sy - this.viewH / 2) / this.zoom;
    this.applyCamera();
  }

  /** Buttons: animated zoom around the middle of the view. 0 means "show the whole map". */
  zoomBy(factor: number) {
    this.vel = { x: 0, y: 0 };
    this.fly =
      factor === 0
        ? { x: WORLD / 2, y: WORLD / 2, zoom: this.minZoom }
        : {
            x: this.focus.x,
            y: this.focus.y,
            zoom: Phaser.Math.Clamp(this.zoom * factor, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR),
          };
  }

  /** Fly to a region and select it. */
  flyTo(regionId: string) {
    const i = this.map.regions.findIndex((r) => r.id === regionId);
    const c = this.geo.centres[i];
    if (!c) return;
    this.vel = { x: 0, y: 0 };
    this.fly = { x: c[0], y: c[1] + 20, zoom: Math.max(this.zoom, this.minZoom * 3) };
  }

  private setupInput() {
    this.input.addPointer(2);
    const css = (p: Phaser.Input.Pointer) => ({ x: p.x / this.dpr, y: p.y / this.dpr });
    const startPinch = () => {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const mid: Point = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      this.pinch = {
        dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: this.zoom,
        anchor: this.screenToWorld(mid[0], mid[1]),
      };
    };

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.pointers.set(p.id, css(p));
      this.vel = { x: 0, y: 0 };
      this.fly = null;
      this.samples = [];
      if (this.pointers.size === 1) this.moved = false;
      else {
        this.moved = true;
        startPinch();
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
        const mid: Point = [(a.x + b.x) / 2, (a.y + b.y) / 2];
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        this.zoom = Phaser.Math.Clamp(
          (this.pinch.zoom * dist) / this.pinch.dist,
          this.minZoom,
          this.minZoom * MAX_ZOOM_FACTOR,
        );
        this.focus.x = this.pinch.anchor[0] - (mid[0] - this.viewW / 2) / this.zoom;
        this.focus.y = this.pinch.anchor[1] - (mid[1] - this.viewH / 2) / this.zoom;
        this.applyCamera();
        return;
      }
      const downDist = Math.hypot(p.x - p.downX, p.y - p.downY) / this.dpr;
      if (!this.moved && downDist < 8) return;
      this.moved = true;
      this.focus.x -= (now.x - prev.x) / this.zoom;
      this.focus.y -= (now.y - prev.y) / this.zoom;
      this.samples.push({ t: performance.now(), x: this.focus.x, y: this.focus.y });
      if (this.samples.length > 6) this.samples.shift();
      this.applyCamera();
    });

    const up = (p: Phaser.Input.Pointer) => {
      if (!this.pointers.has(p.id)) return;
      this.pointers.delete(p.id);
      if (this.pointers.size === 1) {
        this.pinch = null;
        this.samples = [];
        return;
      }
      if (this.pointers.size > 0) return;
      this.pinch = null;
      if (!this.moved) {
        const [wx, wy] = this.screenToWorld(p.x / this.dpr, p.y / this.dpr);
        const i = this.geo.regionAt(wx, wy);
        this.onSelect(i === null ? null : (this.map.regions[i]?.id ?? null));
        return;
      }
      // Momentum: keep gliding with the speed of the last few moves.
      const first = this.samples[0];
      const last = this.samples[this.samples.length - 1];
      if (first && last && performance.now() - last.t < 80 && last.t > first.t) {
        const dt = last.t - first.t;
        this.vel = { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
      }
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);

    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.fly = null;
      this.zoomAt(p.x / this.dpr, p.y / this.dpr, this.zoom * (dy > 0 ? 0.87 : 1.15));
    });
  }

  override update(_time: number, delta: number) {
    const dt = Math.min(delta, 50);
    if (this.fly) {
      const k = 1 - Math.pow(0.0015, dt / 1000);
      this.focus.x += (this.fly.x - this.focus.x) * k * 3;
      this.focus.y += (this.fly.y - this.focus.y) * k * 3;
      this.zoom += (this.fly.zoom - this.zoom) * k * 3;
      if (
        Math.abs(this.fly.zoom - this.zoom) < 0.001 &&
        Math.hypot(this.fly.x - this.focus.x, this.fly.y - this.focus.y) < 0.5
      )
        this.fly = null;
      this.applyCamera();
    } else if (this.pointers.size === 0 && (this.vel.x || this.vel.y)) {
      this.focus.x += this.vel.x * dt;
      this.focus.y += this.vel.y * dt;
      const decay = Math.pow(0.94, dt / 16.7);
      this.vel.x *= decay;
      this.vel.y *= decay;
      if (Math.hypot(this.vel.x, this.vel.y) < 0.004) this.vel = { x: 0, y: 0 };
      this.applyCamera();
    }

    this.waveClock += dt;
    if (this.waveClock >= 50) {
      this.waveClock = 0;
      this.drawWater(this.time.now / 1000);
    }
    this.layer.selection.setAlpha(0.7 + 0.3 * Math.sin(this.time.now / 260));
  }

  // ---------- Data ----------

  refresh(map: MapView, selectedId: string | null) {
    const regionsChanged = map !== this.map;
    this.map = map;
    this.selectedId = selectedId;
    if (regionsChanged) {
      this.geo = buildGeometry(map.regions, WORLD);
      this.draw();
    } else {
      this.drawSelection();
      this.updateLabels();
    }
  }

  // ---------- Drawing ----------

  /** Paper drawn once in code: base colour, stains, fibres and specks. */
  private makeParchment() {
    if (this.textures.exists('parchment')) return;
    const w = 1024;
    const h = 1280;
    const tex = this.textures.createCanvas('parchment', w, h);
    if (!tex) return;
    const ctx = tex.context;
    const rng = createRng('parchment');
    ctx.fillStyle = '#ead7a8';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = rng.next() * w;
      const y = rng.next() * h;
      const r = 40 + rng.next() * 220;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = rng.chance(0.45);
      g.addColorStop(0, light ? 'rgba(255,250,232,0.16)' : `rgba(150,105,45,${0.04 + rng.next() * 0.06})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 1600; i++) {
      const x = rng.next() * w;
      const y = rng.next() * h;
      const a = rng.next() * Math.PI;
      const l = 3 + rng.next() * 14;
      ctx.strokeStyle = `rgba(110,78,38,${0.05 + rng.next() * 0.08})`;
      ctx.lineWidth = 0.6 + rng.next();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = `rgba(80,50,20,${0.08 + rng.next() * 0.2})`;
      ctx.fillRect(rng.next() * w, rng.next() * h, 1 + rng.next(), 1 + rng.next());
    }
    // Darker, worn edges.
    const edge = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.42,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.62,
    );
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(110,64,20,0.45)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
    tex.refresh();
  }

  private drawPageEdge() {
    const g = this.add.graphics().setDepth(-1);
    const { x0, y0, x1, y1 } = BOUNDS;
    g.lineStyle(14, 0x5a3412, 0.35).strokeRect(x0 + 7, y0 + 7, x1 - x0 - 14, y1 - y0 - 14);
    g.lineStyle(3, INK, 0.9).strokeRect(x0 + 22, y0 + 22, x1 - x0 - 44, y1 - y0 - 44);
    g.lineStyle(1.5, INK, 0.7).strokeRect(x0 + 30, y0 + 30, x1 - x0 - 60, y1 - y0 - 60);
  }

  /** Static decoration around the island: sea frame, compass rose and title cartouche. */
  private drawFrame() {
    const g = this.add.graphics().setDepth(-0.5);
    const c = WORLD / 2;
    g.fillStyle(GOLD, 1).fillCircle(c, c, SEA_R + 14);
    g.lineStyle(2.5, INK, 1).strokeCircle(c, c, SEA_R + 14);
    g.lineStyle(1.5, INK, 1).strokeCircle(c, c, SEA_R + 1);
    g.fillStyle(0xf3d77e, 1);
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      const r = SEA_R + 7.5;
      if (k % 2) g.fillStyle(0xa8321f, 1).fillCircle(c + Math.cos(a) * r, c + Math.sin(a) * r, 2.4);
      else g.fillStyle(NILE, 1).fillCircle(c + Math.cos(a) * r, c + Math.sin(a) * r, 2.4);
    }
    this.add
      .image(120, WORLD + 85, 'compass')
      .setDisplaySize(170, 170)
      .setDepth(-0.4);
    this.add
      .image(WORLD / 2, -100, 'cartouche')
      .setDisplaySize(560, 168)
      .setDepth(-0.4);
    this.add
      .text(WORLD / 2, -102, 'خريطة الممالك', {
        fontFamily: DISPLAY_FONT,
        fontSize: '58px',
        fontStyle: 'bold',
        color: '#3b2414',
        resolution: Math.min(this.dpr * 1.5, 4),
      })
      .setOrigin(0.5)
      .setDepth(-0.3);
  }

  private clearDynamic() {
    for (const o of this.dynamic) o.destroy();
    this.dynamic = [];
    this.labels = [];
    this.banners = [];
  }

  private draw() {
    const geo = this.geo;
    const { map } = this;
    this.clearDynamic();
    const g = this.layer.base.clear();
    const c = WORLD / 2;
    const colours = ownerColours(map.regions);

    // Sea: Nile blue, lighter towards the shore.
    const shades = [0x1d5a80, 0x24668e, 0x2c729b, 0x3a80a8, 0x4d8fb4];
    shades.forEach((col, k) => {
      const r = SEA_R - k * ((SEA_R - geo.radius) / shades.length);
      g.fillStyle(col, 1).fillCircle(c, c, r);
    });
    // Shore ripples, like the ruled lines along old coastlines.
    for (const [off, alpha] of [
      [16, 0.35],
      [9, 0.55],
    ] as const) {
      g.lineStyle(1.4, 0xe9f2f5, alpha);
      g.strokePoints(
        toPoints(
          geo.coast.map(([x, y]) => {
            const a = Math.atan2(y - c, x - c);
            const r = geo.coastAt(a) + off;
            return [c + Math.cos(a) * r, c + Math.sin(a) * r] as Point;
          }),
        ),
        true,
        true,
      );
    }

    // Land and watercolour washes.
    g.fillStyle(0xd9c38e, 1).fillPoints(toPoints(geo.coast), true, true);
    g.fillStyle(LAND_COLOUR, 1).fillPoints(
      toPoints(geo.coast.map(([x, y]) => [c + (x - c) * 0.985, c + (y - c) * 0.985] as Point)),
      true,
      true,
    );
    map.regions.forEach((r, i) => {
      const cell = geo.cells[i];
      const centre = geo.centres[i];
      if (!cell || cell.length < 3 || !centre) return;
      const fill = TERRAIN_FILL[r.terrain];
      g.fillStyle(fill, 0.55).fillPoints(toPoints(inset(cell, centre, 0.985)), true, true);
      g.lineStyle(7, fill, 0.5).strokePoints(toPoints(inset(cell, centre, 0.94)), true, true);
      if (r.ownerKingdomId) {
        g.fillStyle(colours.get(r.ownerKingdomId) ?? 0xffffff, 0.24).fillPoints(toPoints(cell), true, true);
      }
    });

    // Ink borders, hand-drawn.
    g.lineStyle(1.6, INK, 0.6);
    for (const cell of geo.cells) g.strokePoints(toPoints(cell.map((p) => wobble(p, 1.6))), true, true);
    g.lineStyle(3, INK, 0.95).strokePoints(toPoints(geo.coast.map((p) => wobble(p, 1.2))), true, true);

    // Owner borders inside each territory.
    map.regions.forEach((r, i) => {
      const cell = geo.cells[i];
      const centre = geo.centres[i];
      if (!r.ownerKingdomId || !cell || !centre) return;
      const mine = r.ownerKingdomId === map.myKingdomId;
      g.lineStyle(mine ? 5 : 4, colours.get(r.ownerKingdomId) ?? 0xffffff, 0.9);
      g.strokePoints(toPoints(inset(cell, centre, 0.92)), true, true);
      if (mine) {
        g.lineStyle(2, MY_RING_COLOUR, 1);
        g.strokePoints(toPoints(inset(cell, centre, 0.86)), true, true);
      }
    });

    // Roads: dotted caravan tracks along the adjacency graph (where armies will march).
    const index = new Map(map.regions.map((r, i) => [r.id, i]));
    for (const e of map.edges) {
      const a = geo.centres[index.get(e.a) ?? -1];
      const b = geo.centres[index.get(e.b) ?? -1];
      if (!a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.floor(len / 9);
      g.fillStyle(e.crossesRiver ? NILE : 0x7a4f26, e.crossesRiver ? 0.8 : 0.55);
      for (let k = 2; k < n - 1; k++) {
        const t = k / n;
        g.fillCircle(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1.7);
      }
    }

    map.regions.forEach((r, i) => this.decorate(i, colours));
    this.drawSelection();
    this.drawWater(this.time.now / 1000);
    this.updateLabels(true);
  }

  private keep<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.dynamic.push(o);
    return o;
  }

  private sprite(key: string, x: number, y: number, size: number, depth = 2) {
    return this.keep(
      this.add
        .image(x, y, key)
        .setOrigin(0.5, 0.92)
        .setDisplaySize(size, size)
        .setDepth(depth + y / 100000),
    );
  }

  /** Terrain drawings, markers and the name of one region. */
  private decorate(i: number, colours: ReadonlyMap<string, number>) {
    const r = this.map.regions[i];
    const cell = this.geo.cells[i];
    const centre = this.geo.centres[i];
    if (!r || !cell || !centre) return;
    const [cx, cy] = centre;
    const rng = createRng(r.id);
    const g = this.keep(this.add.graphics().setDepth(2));

    switch (r.terrain) {
      case 'mountain':
        for (const [x, y] of scatter(cell, centre, 4, r.id, 26)) mountain(g, x, y, 22 + rng.next() * 14);
        break;
      case 'forest':
        for (const [x, y] of scatter(cell, centre, 5, r.id, 24))
          this.sprite('palm', x, y, 30 + rng.next() * 12).setFlipX(rng.chance(0.5));
        break;
      case 'plains':
        for (const [x, y] of scatter(cell, centre, 3, r.id, 28)) field(g, x, y, rng.next() * 0.8 - 0.4);
        break;
      case 'pasture':
        for (const [x, y] of scatter(cell, centre, 6, r.id, 20)) tuft(g, x, y);
        break;
      case 'river':
        for (const [x, y] of scatter(cell, centre, 4, r.id, 22)) reeds(g, x, y);
        break;
      case 'gold_mine':
        for (const [x, y] of scatter(cell, centre, 1, r.id, 26)) this.sprite('mine', x, y, 38);
        for (const [x, y] of scatter(cell, centre, 2, `${r.id}m`, 30)) mountain(g, x, y, 22);
        break;
      case 'ruins':
        for (const [x, y] of scatter(cell, centre, 2, r.id, 26)) this.sprite('ruins', x, y, 32);
        break;
      case 'great_citadel':
        break;
    }

    // Markers.
    const owner = r.ownerKingdomId ? (colours.get(r.ownerKingdomId) ?? 0xffffff) : null;
    if (r.terrain === 'great_citadel') {
      this.sprite('citadel', cx, cy + 14, 92, 3);
      this.banners.push({
        x: cx + 28,
        y: cy - 44,
        colour: owner ?? 0x2b2b2b,
        size: 1,
        phase: rng.next() * 6,
      });
    } else if (r.isCapital) {
      this.sprite('castle', cx, cy + 12, 56, 3);
      this.banners.push({
        x: cx + 2,
        y: cy - 38,
        colour: owner ?? 0xffffff,
        size: 1.05,
        phase: rng.next() * 6,
      });
    } else if (owner !== null) {
      this.banners.push({ x: cx, y: cy + 8, colour: owner, size: 0.95, phase: rng.next() * 6 });
    } else if (r.banditTroops > 0) {
      this.sprite('tent', cx, cy + 10, 34, 3);
    }

    // Name.
    const mine = r.ownerKingdomId === this.map.myKingdomId;
    const big = r.isCapital || r.terrain === 'great_citadel';
    const base = big ? 22 : 17;
    const text = this.keep(
      this.add
        .text(cx, cy + (big ? 26 : 20), r.name, {
          fontFamily: DISPLAY_FONT,
          fontSize: `${base}px`,
          fontStyle: 'bold',
          color: mine ? '#7a1c0e' : '#2b1a0c',
          stroke: '#f6ecd2',
          strokeThickness: 5,
          resolution: Math.min(this.dpr * 1.6, 4),
        })
        .setOrigin(0.5, 0)
        .setDepth(5),
    );
    this.labels.push({ id: r.id, text, always: big || mine, base });
  }

  /** Names keep a readable size on screen at every zoom; ordinary ones appear when you zoom in. */
  private updateLabels(force = false) {
    if (!force && !this.labels.length) return;
    this.labelZoom = this.zoom;
    const showAll = this.zoom >= this.minZoom * NAMES_AT;
    for (const l of this.labels) {
      const s = Phaser.Math.Clamp(15 / (l.base * this.zoom), 0.45, 1.7);
      l.text.setScale(s);
      l.text.setVisible(l.always || showAll || l.id === this.selectedId);
    }
  }

  private drawSelection() {
    const g = this.layer.selection.clear();
    const i = this.map.regions.findIndex((r) => r.id === this.selectedId);
    const cell = this.geo.cells[i];
    const centre = this.geo.centres[i];
    if (!cell || !centre) return;
    g.lineStyle(7, GOLD, 1).strokePoints(toPoints(inset(cell, centre, 0.95)), true, true);
    g.lineStyle(2, 0xfff6d8, 1).strokePoints(toPoints(inset(cell, centre, 0.95)), true, true);
    g.lineStyle(2, INK, 0.8).strokePoints(toPoints(inset(cell, centre, 0.9)), true, true);
  }

  /** Moving water: sea swells, river ripples and waving banners, redrawn about 20 times a second. */
  private drawWater(t: number) {
    const w = this.layer.water.clear();
    const c = WORLD / 2;
    const geo = this.geo;
    for (let k = 0; k < 3; k++) {
      w.lineStyle(1.6, 0xf1f7f8, 0.32 - k * 0.06);
      const pts: Phaser.Math.Vector2[] = [];
      for (let s = 0; s <= 240; s++) {
        const a = (s / 240) * Math.PI * 2;
        const inner = geo.coastAt(a) + 26;
        const r = inner + ((SEA_R - 10 - inner) * (k + 0.5)) / 3 + Math.sin(a * 46 + t * 1.4 + k * 2) * 2.6;
        pts.push(new Phaser.Math.Vector2(c + Math.cos(a) * r, c + Math.sin(a) * r));
      }
      w.strokePoints(pts, true, true);
    }
    this.map.regions.forEach((r, i) => {
      const centre = geo.centres[i];
      if (r.terrain !== 'river' || !centre) return;
      w.lineStyle(1.8, NILE, 0.75);
      for (const dy of [-22, 26, 40]) {
        const pts: Phaser.Math.Vector2[] = [];
        for (let s = 0; s <= 12; s++) {
          const x = centre[0] - 24 + s * 4;
          pts.push(new Phaser.Math.Vector2(x, centre[1] + dy + Math.sin(s * 0.9 + t * 2.2 + dy) * 2.2));
        }
        w.strokePoints(pts, false, true);
      }
    });

    const f = this.layer.flags.clear();
    for (const b of this.banners) banner(f, b.x, b.y, b.colour, b.size, t + b.phase);
  }
}

// ---------- Ink drawings ----------

function mountain(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number) {
  const peak: Point = [x + s * 0.05, y - s * 0.9];
  g.fillStyle(0xdcc8a0, 1).fillTriangle(x - s * 0.62, y, peak[0], peak[1], x + s * 0.62, y);
  g.fillStyle(0xa98f66, 0.85).fillTriangle(peak[0], peak[1], x + s * 0.62, y, x + s * 0.12, y);
  g.lineStyle(1.7, INK, 0.95);
  g.beginPath();
  g.moveTo(x - s * 0.62, y);
  g.lineTo(x - s * 0.25, y - s * 0.5);
  g.lineTo(peak[0], peak[1]);
  g.lineTo(x + s * 0.62, y);
  g.strokePath();
  g.lineStyle(1, INK, 0.5);
  for (let k = 1; k <= 3; k++) {
    const t = k / 4;
    const px = peak[0] + (x + s * 0.62 - peak[0]) * t;
    const py = peak[1] + (y - peak[1]) * t;
    g.lineBetween(px, py, px - s * 0.18, py + s * 0.12);
  }
}

function field(g: Phaser.GameObjects.Graphics, x: number, y: number, tilt: number) {
  const w = 30;
  const h = 16;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const at = (u: number, v: number) => new Phaser.Math.Vector2(x + u * cos - v * sin, y + u * sin + v * cos);
  const quad = [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)];
  g.fillStyle(0xd6b85a, 0.55).fillPoints(quad, true, true);
  g.lineStyle(1, INK, 0.45);
  for (let k = -2; k <= 2; k++) {
    const a = at(-w / 2 + 2, (k * h) / 5);
    const b = at(w / 2 - 2, (k * h) / 5);
    g.lineBetween(a.x, a.y, b.x, b.y);
  }
  g.lineStyle(1.2, INK, 0.7).strokePoints(quad, true, true);
}

function tuft(g: Phaser.GameObjects.Graphics, x: number, y: number) {
  g.lineStyle(1.5, 0x4f6b2f, 0.95);
  g.lineBetween(x, y, x - 4, y - 7);
  g.lineBetween(x, y, x, y - 9);
  g.lineBetween(x, y, x + 4, y - 7);
}

function reeds(g: Phaser.GameObjects.Graphics, x: number, y: number) {
  g.lineStyle(1.4, 0x4f6b2f, 1);
  for (const dx of [-3, 0, 3]) {
    g.lineBetween(x + dx * 0.4, y, x + dx, y - 12 - Math.abs(dx));
    g.fillStyle(0x6f8a3a, 1).fillCircle(x + dx, y - 13 - Math.abs(dx), 2.2);
  }
}

/** A swallow-tailed pennant on a pole, waving. The base of the pole is at (x, y). */
function banner(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  colour: number,
  size: number,
  t: number,
) {
  const h = 34 * size;
  const top = y - h;
  g.lineStyle(2.6 * size, INK, 1).lineBetween(x, y, x, top);
  const wave = (k: number) => Math.sin(t * 3 + k * 2.2) * 2.2 * size * k;
  const pts = [
    new Phaser.Math.Vector2(x, top + 1),
    new Phaser.Math.Vector2(x + 24 * size, top + 3 * size + wave(1)),
    new Phaser.Math.Vector2(x + 17 * size, top + 8 * size + wave(0.7)),
    new Phaser.Math.Vector2(x + 24 * size, top + 13 * size + wave(1)),
    new Phaser.Math.Vector2(x, top + 15 * size),
  ];
  g.fillStyle(colour, 1).fillPoints(pts, true, true);
  g.lineStyle(1.4 * size, INK, 1).strokePoints(pts, true, true);
  g.fillStyle(GOLD, 1).fillCircle(x, top - 1, 3 * size);
  g.lineStyle(1, INK, 1).strokeCircle(x, top - 1, 3 * size);
}

// ---------- React wrapper ----------

export interface WorldMapHandle {
  zoomBy: (factor: number) => void;
  flyTo: (regionId: string) => void;
}

export function WorldMap({
  map,
  selectedId,
  onSelect,
  handle,
}: Props & { handle?: RefObject<WorldMapHandle | null> }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MapScene | null>(null);
  const latest = useRef({ map, selectedId, onSelect });
  latest.current = { map, selectedId, onSelect };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let game: Phaser.Game | null = null;
    let observer: ResizeObserver | null = null;
    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    // Wait (briefly) for the display font, so map names don't render in a fallback face.
    const fonts = document.fonts?.load(`bold 20px "Aref Ruqaa"`).catch(() => undefined) ?? Promise.resolve();
    void Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      if (cancelled) return;
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      const s = new MapScene(dpr, { w, h }, latest.current.map, latest.current.selectedId, (id) =>
        latest.current.onSelect(id),
      );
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
    if (handle) {
      handle.current = {
        zoomBy: (f) => scene.current?.zoomBy(f),
        flyTo: (id) => scene.current?.flyTo(id),
      };
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
      scene.current = null;
      game?.destroy(true);
    };
  }, [handle]);

  useEffect(() => {
    // The scene may not have started yet on the first render; it draws itself in create().
    if (scene.current?.ready) scene.current.refresh(map, selectedId);
  }, [map, selectedId]);

  return <div ref={host} className="world-map" dir="ltr" />;
}
