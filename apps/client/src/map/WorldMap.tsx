import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { MapView } from '../api.ts';
import {
  BEACH_COLOUR,
  buildGeometry,
  inset,
  MY_RING_COLOUR,
  ownerColours,
  SEA_COLOUR,
  TERRAIN_FILL,
  TERRAIN_ICON,
  type MapGeometry,
  type Point,
} from './mapStyle.ts';

interface Props {
  map: MapView;
  selectedId: string | null;
  onSelect: (regionId: string | null) => void;
}

const MAX_SIZE = 640;
/** Below this zoom only your own land, the citadel and the selection show names, so the centre stays readable. */
const LABELS_ZOOM = 1.8;
const FONT = 'Tahoma, "Segoe UI", system-ui, sans-serif';
const toPoints = (poly: readonly Point[]) => poly.map(([x, y]) => new Phaser.Math.Vector2(x, y));

/** Phaser draws the map; React owns everything around it. The scene is redrawn when the data changes. */
class MapScene extends Phaser.Scene {
  ready = false;
  private geo: MapGeometry | null = null;

  constructor(
    private size: number,
    private dpr: number,
    private map: MapView,
    private selectedId: string | null,
    private onSelect: (id: string | null) => void,
  ) {
    super('map');
  }

  private zoom = 1;
  private focus = { x: 0, y: 0 };

  create() {
    this.geo = buildGeometry(this.map.regions, this.size);
    this.focus = { x: this.size / 2, y: this.size / 2 };
    this.input.addPointer(1);
    let dragged = false;
    let pinchStart = 0;
    let zoomStart = 1;
    this.input.on('pointerdown', () => {
      dragged = false;
      pinchStart = 0;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const [p1, p2] = [this.input.pointer1, this.input.pointer2];
      if (p1.isDown && p2.isDown) {
        const d = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (!pinchStart) {
          pinchStart = d;
          zoomStart = this.zoom;
        }
        dragged = true;
        this.setZoom(zoomStart * (d / pinchStart));
      } else if (p.isDown && !pinchStart) {
        const dx = p.x - p.prevPosition.x;
        const dy = p.y - p.prevPosition.y;
        if (dragged || Math.hypot(p.x - p.downX, p.y - p.downY) > 8 * this.dpr) {
          dragged = true;
          this.focus.x -= dx / (this.dpr * this.zoom);
          this.focus.y -= dy / (this.dpr * this.zoom);
          this.applyCamera();
        }
      }
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (dragged || pinchStart) return;
      const i = this.geo?.regionAt(p.worldX, p.worldY) ?? null;
      this.onSelect(i === null ? null : (this.map.regions[i]?.id ?? null));
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.setZoom(this.zoom * (dy > 0 ? 0.85 : 1.18));
    });
    this.ready = true;
    this.applyCamera();
    this.draw();
  }

  /** Called from the +/- buttons. */
  zoomBy(factor: number) {
    this.setZoom(factor === 0 ? 1 : this.zoom * factor);
  }

  private setZoom(z: number) {
    const before = this.zoom >= LABELS_ZOOM;
    this.zoom = Phaser.Math.Clamp(z, 1, 3.5);
    this.applyCamera();
    if (before !== this.zoom >= LABELS_ZOOM) this.draw();
  }

  private applyCamera() {
    const half = this.size / 2 / this.zoom;
    this.focus.x = Phaser.Math.Clamp(this.focus.x, half, this.size - half);
    this.focus.y = Phaser.Math.Clamp(this.focus.y, half, this.size - half);
    this.cameras.main.setZoom(this.dpr * this.zoom).centerOn(this.focus.x, this.focus.y);
  }

  refresh(map: MapView, selectedId: string | null) {
    this.map = map;
    this.selectedId = selectedId;
    this.geo = buildGeometry(map.regions, this.size);
    this.draw();
  }

  private label(x: number, y: number, text: string, px: number, colour = '#ffffff', stroke = '#1b2a1f') {
    return this.add
      .text(x, y, text, {
        fontFamily: FONT,
        fontSize: `${px}px`,
        color: colour,
        stroke,
        strokeThickness: Math.max(2, px / 4),
        resolution: this.dpr,
      })
      .setOrigin(0.5);
  }

  private draw() {
    const geo = this.geo;
    if (!geo) return;
    this.children.removeAll(true);
    const { size, map } = this;
    const mid = size / 2;
    const colours = ownerColours(map.regions);

    // Sea, then a sandy coast, so the land reads as an island.
    const g = this.add.graphics();
    g.fillStyle(SEA_COLOUR, 1).fillRect(0, 0, size, size);
    for (const [k, alpha] of [
      [16, 0.1],
      [10, 0.12],
      [5, 0.16],
    ] as const) {
      g.fillStyle(0x5aa6c8, alpha).fillCircle(mid, mid, geo.radius + k);
    }
    g.fillStyle(BEACH_COLOUR, 1).fillCircle(mid, mid, geo.radius + 3);

    const selected = map.regions.findIndex((r) => r.id === this.selectedId);

    // Territory fills: terrain colour, tinted by owner.
    map.regions.forEach((r, i) => {
      const cell = geo.cells[i];
      if (!cell || cell.length < 3) return;
      g.fillStyle(TERRAIN_FILL[r.terrain], 1).fillPoints(toPoints(cell), true, true);
      if (r.ownerKingdomId) {
        g.fillStyle(colours.get(r.ownerKingdomId) ?? 0xffffff, 0.42).fillPoints(toPoints(cell), true, true);
      }
    });
    // Thin land borders.
    g.lineStyle(1.5, 0x2a3b2c, 0.55);
    for (const cell of geo.cells) g.strokePoints(toPoints(cell), true, true);

    // Roads: the adjacency graph, which is what armies will march along.
    const index = new Map(map.regions.map((r, i) => [r.id, i]));
    for (const e of map.edges) {
      const a = geo.centres[index.get(e.a) ?? -1];
      const b = geo.centres[index.get(e.b) ?? -1];
      if (!a || !b) continue;
      g.lineStyle(
        e.crossesRiver ? 2.5 : 1.5,
        e.crossesRiver ? 0x2f86b3 : 0xfff3cf,
        e.crossesRiver ? 0.9 : 0.45,
      );
      g.lineBetween(a[0], a[1], b[0], b[1]);
    }

    // Owner borders drawn inside each owned territory, so each kingdom's land has a clear outline.
    map.regions.forEach((r, i) => {
      const cell = geo.cells[i];
      const c = geo.centres[i];
      if (!r.ownerKingdomId || !cell || !c) return;
      const mine = r.ownerKingdomId === map.myKingdomId;
      g.lineStyle(mine ? 4 : 3, colours.get(r.ownerKingdomId) ?? 0xffffff, 1);
      g.strokePoints(toPoints(inset(cell, c, 0.93)), true, true);
      if (mine) {
        g.lineStyle(1.5, MY_RING_COLOUR, 1);
        g.strokePoints(toPoints(inset(cell, c, 0.86)), true, true);
      }
    });

    // Selection highlight.
    const sel = geo.cells[selected];
    const selCentre = geo.centres[selected];
    if (sel && selCentre) {
      g.lineStyle(5, 0xffffff, 1).strokePoints(toPoints(inset(sel, selCentre, 0.95)), true, true);
    }

    // Icons, names, bandit badges.
    const iconPx = Math.round(size / 20);
    const namePx = Math.max(8, Math.round(size / 62));
    map.regions.forEach((r, i) => {
      const c = geo.centres[i];
      if (!c) return;
      const big = r.terrain === 'great_citadel';
      this.add
        .text(c[0], c[1] - 4, TERRAIN_ICON[r.terrain], {
          fontFamily: FONT,
          fontSize: `${big ? iconPx * 1.5 : iconPx}px`,
          resolution: this.dpr,
        })
        .setOrigin(0.5);
      const showName =
        this.zoom >= LABELS_ZOOM || big || r.id === this.selectedId || r.ownerKingdomId === map.myKingdomId;
      if (showName) this.label(c[0], c[1] + iconPx * 0.75, r.name, namePx);
      if (r.banditTroops > 0) {
        const bx = c[0] + iconPx * 0.8;
        const by = c[1] - iconPx * 0.8;
        g.fillStyle(0xb91c1c, 1).fillCircle(bx, by, namePx * 0.95);
        g.lineStyle(1.5, 0xffffff, 1).strokeCircle(bx, by, namePx * 0.95);
        this.label(bx, by, '⚔', Math.round(namePx * 1.1), '#ffffff', '#b91c1c');
      }
    });
  }
}

export function WorldMap({ map, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MapScene | null>(null);
  const latest = useRef({ map, selectedId, onSelect });
  latest.current = { map, selectedId, onSelect };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const size = Math.min(el.clientWidth || MAX_SIZE, MAX_SIZE);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const s = new MapScene(size, dpr, latest.current.map, latest.current.selectedId, (id) =>
      latest.current.onSelect(id),
    );
    scene.current = s;
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: el,
      width: Math.round(size * dpr),
      height: Math.round(size * dpr),
      backgroundColor: '#16425b',
      scene: s,
      audio: { noAudio: true },
      callbacks: {
        postBoot: (game) => {
          game.canvas.style.width = `${size}px`;
          game.canvas.style.height = `${size}px`;
        },
      },
    });
    return () => {
      scene.current = null;
      game.destroy(true);
    };
  }, []);

  useEffect(() => {
    // The scene may not have started yet on the first render; it draws itself in create().
    if (scene.current?.ready) scene.current.refresh(map, selectedId);
  }, [map, selectedId]);

  return (
    <div className="world-map-wrap">
      <div ref={host} className="world-map" dir="ltr" />
      <div className="map-zoom">
        <button aria-label="تكبير" onClick={() => scene.current?.zoomBy(1.5)}>
          +
        </button>
        <button aria-label="تصغير" onClick={() => scene.current?.zoomBy(1 / 1.5)}>
          −
        </button>
      </div>
    </div>
  );
}
