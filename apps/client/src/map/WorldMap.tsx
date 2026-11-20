import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { formatDuration } from '../format.ts';
import { guard } from '../kingdom/fortArt.ts';
import { line, polygon } from '../kingdom/capitalArt.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { clamp01, ellipse, fill, hex, paintTexture, pigment as p, textOnMap } from '../ui/sceneArt.ts';
import {
  buildGeometry,
  inset,
  marchFraction,
  type AtlasMap,
  type MapGeometry,
  type March,
  type Point,
} from './mapStyle.ts';
import { atlasBackdrop, herald, paintWorld, WORLD } from './worldArt.ts';

interface Label {
  id: string;
  text: Phaser.GameObjects.Text;
  x: number;
  y: number;
  priority: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Column {
  march: March;
  segments: { from: Point; to: Point; end: number; length: number }[];
  total: number;
  icon: Phaser.GameObjects.Image;
  eta: Phaser.GameObjects.Text;
  path: Phaser.GameObjects.Graphics;
  nextLabel: number;
}

class MapScene extends AtlasScene {
  private atlas: AtlasMap;
  private geo: MapGeometry;
  private select!: Phaser.GameObjects.Graphics;
  private labels: Label[] = [];
  private columns: Column[] = [];
  private objects: Phaser.GameObjects.GameObject[] = [];
  private smallMarkers: Phaser.GameObjects.Image[] = [];
  private landmarkMarkers: { marker: Phaser.GameObjects.Image; scale: number }[] = [];
  private painting: Phaser.GameObjects.Image | undefined;
  private selected: string | null = null;
  private lastZoom = 0;
  private tides!: Phaser.GameObjects.Image;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    atlas: AtlasMap,
    private clockOffset: number,
    private onSelect: (id: string | null) => void,
  ) {
    super(host, dpr, WORLD, WORLD, 1015, 1040);
    this.atlas = atlas;
    this.geo = buildGeometry(atlas.regions, WORLD);
  }

  preload() {
    for (const id of ['castle', 'citadel', 'tent'] as const) {
      this.load.svg(id, `/assets/map/${id}.svg`, { width: 160, height: 160 });
    }
  }

  protected paint() {
    const width = 1790;
    paintTexture(this, 'atlas-paper', width, width, (ctx) => atlasBackdrop(ctx, width));
    this.add.image(WORLD / 2, WORLD / 2, 'atlas-paper').setDisplaySize(width, width);
    paintTexture(this, 'atlas-tides', WORLD, WORLD, (ctx) => {
      const c = WORLD / 2;
      ctx.translate(c, c);
      for (let i = 0; i < 21; i++) {
        const a = (i * Math.PI * 2) / 21;
        ctx.save();
        ctx.rotate(a);
        const r = 462 + (i % 3) * 4;
        line(ctx, p.foam, 1.6, [
          [-12, r],
          [-5, r - 2],
          [7, r - 2],
          [16, r],
        ]);
        ctx.restore();
      }
    });
    this.tides = this.add.image(WORLD / 2, WORLD / 2, 'atlas-tides').setDepth(1.1);
    this.select = this.add.graphics().setDepth(2);
    const markers = paintTexture(
      this,
      'atlas-markers',
      320,
      64,
      (ctx) => {
        ellipse(ctx, p.ink, 32, 31, 18, 18);
        ellipse(ctx, p.parchment, 32, 31, 16, 16);
        ellipse(ctx, p.gold, 32, 31, 12, 12);
        ellipse(ctx, p.ink, 32, 31, 10, 10);
        line(ctx, p.parchment, 2, [
          [32, 24],
          [32, 31],
          [37, 34],
        ]);
        for (let i = 1; i < 3; i++) {
          const x = i * 64 + 32;
          polygon(
            ctx,
            p.cream,
            [
              [x, 9],
              [x + 18, 30],
              [x, 51],
              [x - 18, 30],
            ],
            2.2,
          );
          polygon(ctx, p.rust, [
            [x, 14],
            [x + 13, 30],
            [x, 46],
            [x - 13, 30],
          ]);
          if (i === 1) {
            for (const k of [-1, 1])
              line(ctx, p.cream, 2.4, [
                [x - k * 6, 38],
                [x + k * 8, 22],
              ]);
          } else {
            for (const k of [-1, 1]) fill(ctx, p.cream, x + k * 5 - 2, 23, 4, 3);
            fill(ctx, p.cream, x - 8, 27, 16, 10);
            fill(ctx, p.umber, x - 3, 31, 6, 6);
          }
        }
        const x = 224;
        ellipse(ctx, p.umber, x, 38, 25, 14);
        ellipse(ctx, p.parchment, x, 36, 23, 12);
        guard(ctx, x - 10, 34, p.tile);
        guard(ctx, x + 6, 41, p.clay, true);
        line(ctx, p.umber, 2, [
          [x + 7, 38],
          [x + 7, 10],
        ]);
        polygon(
          ctx,
          p.rust,
          [
            [x + 7, 11],
            [x + 23, 13],
            [x + 17, 18],
            [x + 22, 23],
            [x + 7, 21],
          ],
          1,
        );
        ellipse(ctx, p.cream, x + 12, 16, 2.3, 2.3);
        ellipse(ctx, p.ash, 288, 36, 18, 10);
        ellipse(ctx, p.cream, 282, 29, 13, 10);
        ellipse(ctx, p.cream, 295, 31, 11, 8);
        ellipse(ctx, p.cream, 290, 38, 16, 7);
      },
      2,
    );
    ['memory', 'contested', 'siege', 'march', 'fog'].forEach((name, i) =>
      markers.add(name, 0, i * 128, 0, 128, 128),
    );
    this.draw();
  }

  refresh(atlas: AtlasMap, offset: number) {
    this.clockOffset = offset;
    if (atlas === this.atlas) return;
    this.atlas = atlas;
    this.geo = buildGeometry(atlas.regions, WORLD);
    if (this.ready) this.draw();
  }

  setSelected(id: string | null) {
    this.selected = id;
    if (!this.ready) return;
    this.drawSelection();
    this.updateLabels();
  }

  flyTo(id: string) {
    const centre = this.geo.centres[this.atlas.regions.findIndex((region) => region.id === id)];
    if (this.ready && centre) this.focus(centre[0], centre[1] + 18, this.closeZoom());
  }

  protected tap(x: number, y: number) {
    const index = this.geo.regionAt(x, y);
    this.onSelect(index === null ? null : (this.atlas.regions[index]?.id ?? null));
  }

  private draw() {
    this.painting?.destroy();
    for (const o of this.objects) o.destroy();
    this.objects = [];
    this.labels = [];
    this.columns = [];
    this.smallMarkers = [];
    this.landmarkMarkers = [];
    if (this.textures.exists('atlas-world')) this.textures.remove('atlas-world');
    if (this.textures.exists('atlas-heraldry')) this.textures.remove('atlas-heraldry');
    paintTexture(this, 'atlas-world', WORLD, WORLD, (ctx) => paintWorld(ctx, this.atlas, this.geo), 1.65);
    this.painting = this.add.image(0, 0, 'atlas-world').setOrigin(0).setDisplaySize(WORLD, WORLD).setDepth(1);
    const owners = [...this.atlas.colours];
    const crest = paintTexture(
      this,
      'atlas-heraldry',
      48 * Math.max(1, owners.length),
      48,
      (ctx) => {
        owners.forEach(([, colour], i) => herald(ctx, colour, 24 + i * 48, 27));
      },
      2,
    );
    owners.forEach(([id], i) => crest.add(id, 0, i * 96, 0, 96, 96));

    const icon = (key: string, x: number, y: number, size: number, scale: number, frame?: string) => {
      const marker = this.add.image(x, y, key, frame).setDisplaySize(size, size).setDepth(4);
      this.landmarkMarkers.push({ marker, scale: (size / marker.width) * scale });
      this.objects.push(marker);
      return marker;
    };
    const index = new Map<string, number>();
    for (let i = 0; i < this.atlas.regions.length; i++) {
      const r = this.atlas.regions[i];
      const centre = this.geo.centres[i];
      if (!r || !centre) continue;
      index.set(r.id, i);
      const [x, y] = centre;
      const d = r.detail;
      if (!d) {
        icon('atlas-markers', x, y, 36, 1, 'fog').setAlpha(0.74);
        continue;
      }
      const isCitadel = d.terrain === 'great_citadel';
      const important = d.isCapital || isCitadel;
      if (important) {
        icon(isCitadel ? 'citadel' : 'castle', x, y - 11, isCitadel ? 73 : 56, 1).setOrigin(0.5, 0.65);
        if (d.ownerKingdomId) icon('atlas-heraldry', x + 23, y - 14, 50, 1, d.ownerKingdomId);
      } else if (!d.ownerKingdomId && d.banditTroops > 0 && r.fog.kind === 'visible') {
        this.smallMarkers.push(icon('tent', x, y - 1, 31, 1).setOrigin(0.5, 0.72));
      }
      if (r.fog.kind === 'last-seen') {
        icon('atlas-markers', x - 14, y - 6, 36, 1, 'memory').setAlpha(0.74);
      }
      if (r.conflict) icon('atlas-markers', x - 24, y - 22, 43, 1, r.conflict).setDepth(6);
      const labelY = y + (important ? 17 : 13);
      const label = textOnMap(this, x, labelY, d.name, 18)
        .setDepth(5)
        .setAlpha(r.fog.kind === 'last-seen' ? 0.79 : 1);
      this.labels.push({
        id: r.id,
        text: label,
        x,
        y: labelY,
        priority: isCitadel ? 4 : d.isCapital ? 3 : d.ownerKingdomId ? 2 : 1,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      });
      this.objects.push(label);
    }
    this.labels.sort((a, b) => b.priority - a.priority);
    for (const march of this.atlas.marches.slice(0, 12)) {
      const segments: Column['segments'] = [];
      const path = this.add.graphics().setDepth(3);
      this.objects.push(path);
      let total = 0;
      for (let i = 1; i < march.path.length; i++) {
        const from = this.geo.centres[index.get(march.path[i - 1] ?? '') ?? -1];
        const to = this.geo.centres[index.get(march.path[i] ?? '') ?? -1];
        if (!from || !to) continue;
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        if (length <= 0) continue;
        total += length;
        segments.push({ from, to, length, end: total });
        path.lineStyle(5, p.umber, 0.82).lineBetween(from[0], from[1], to[0], to[1]);
        path
          .lineStyle(2.6, this.atlas.colours.get(march.ownerKingdomId) ?? p.sun, 1)
          .lineBetween(from[0], from[1], to[0], to[1]);
      }
      if (!segments.length) continue;
      const marchIcon = this.add.image(0, 0, 'atlas-markers', 'march').setDepth(7);
      const eta = textOnMap(this, 0, 0, '', 16).setDepth(7).setBackgroundColor(hex(p.ink)).setPadding(6, 1);
      this.columns.push({ march, segments, total, icon: marchIcon, eta, path, nextLabel: 0 });
      this.objects.push(marchIcon, eta);
    }
    this.drawSelection();
    this.updateLabels();
    this.animate(0);
  }

  protected override zoomed() {
    if (Math.abs(this.lastZoom - this.zoom) > 0.012) this.updateLabels();
  }

  private updateLabels() {
    this.lastZoom = this.zoom;
    const showOrdinary = this.zoom > 0.67 && this.zoom > this.minZoom * 1.23;
    for (const { marker, scale } of this.landmarkMarkers) {
      marker.setScale(scale * Math.max(0.55, Math.min(1.15, 0.55 / this.zoom)));
    }
    for (const marker of this.smallMarkers) marker.setVisible(this.zoom >= 0.34);
    for (const label of this.labels) {
      const selected = label.id === this.selected;
      const size = label.priority >= 3 || selected ? 13.5 : 12.5;
      label.text.setScale(size / (18 * this.zoom));
      const w = label.text.displayWidth / 2 + 7 / this.zoom;
      const h = label.text.displayHeight / 2;
      label.left = label.x - w;
      label.right = label.x + w;
      label.top = label.y - h;
      label.bottom = label.y + h;
      label.text.setVisible(selected);
    }
    for (let i = 0; i < this.labels.length; i++) {
      const a = this.labels[i];
      if (!a || a.id === this.selected || (a.priority < 3 && !showOrdinary)) continue;
      let overlaps = false;
      for (let j = 0; j < this.labels.length; j++) {
        const b = this.labels[j];
        if (!b || !b.text.visible || a === b) continue;
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
          overlaps = true;
          break;
        }
      }
      a.text.setVisible(!overlaps);
    }
  }

  private drawSelection() {
    this.select.clear();
    const i = this.atlas.regions.findIndex((region) => region.id === this.selected);
    const poly = this.geo.cells[i];
    const centre = this.geo.centres[i];
    if (!poly || !centre) return;
    const rim = inset(poly, centre, 0.96).map(([x, y]) => new Phaser.Math.Vector2(x, y));
    this.select.fillStyle(p.sun, 0.12).fillPoints(rim, true, true);
    this.select.lineStyle(7, p.umber, 0.8).strokePoints(rim, true, true);
    this.select.lineStyle(3.5, p.sun, 1).strokePoints(rim, true, true);
  }

  protected override animate(time: number) {
    this.tides
      .setAlpha(this.reduced ? 0.18 : 0.18 + (0.5 + 0.5 * Math.sin(time / 1400)) * 0.35)
      .setRotation(this.reduced ? 0 : Math.sin(time / 3800) * 0.024);
    if (!this.columns.length) return;
    const now = Date.now() + this.clockOffset;
    for (const col of this.columns) {
      const { march } = col;
      const on = now >= march.departsAt && now < march.arrivesAt;
      col.icon.setVisible(on);
      col.eta.setVisible(on);
      col.path.setVisible(on);
      if (!on) continue;
      const instant = this.reduced ? Math.floor(now / 3000) * 3000 : now;
      const distance = marchFraction(march, instant) * col.total;
      let segment = col.segments[0];
      for (const s of col.segments) {
        segment = s;
        if (distance <= s.end) break;
      }
      if (!segment) continue;
      const t = clamp01(1 - (segment.end - distance) / segment.length);
      const x = segment.from[0] + (segment.to[0] - segment.from[0]) * t;
      const y = segment.from[1] + (segment.to[1] - segment.from[1]) * t;
      const lift = this.reduced ? 0 : Math.sin(now / 138) * 1.6;
      col.icon.setPosition(x, y + lift / this.zoom).setScale(35 / (128 * this.zoom));
      col.eta.setPosition(x, y + 16 / this.zoom).setScale(11 / (16 * this.zoom));
      if (now >= col.nextLabel) {
        col.eta.setText(formatDuration(march.arrivesAt - now));
        col.nextLabel = now + 1000;
      }
    }
  }
}

export interface WorldMapHandle {
  zoomBy: (factor: number) => void;
  flyTo: (regionId: string) => void;
}

export function WorldMap({
  atlas,
  selectedId,
  onSelect,
  clockOffset,
  handle,
}: {
  atlas: AtlasMap;
  selectedId: string | null;
  clockOffset: number;
  onSelect: (id: string | null) => void;
  handle: RefObject<WorldMapHandle | null>;
}) {
  const scene = useRef<MapScene>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  useEffect(() => {
    handle.current = {
      zoomBy: (f) => {
        if (scene.current?.ready) scene.current.zoomBy(f);
      },
      flyTo: (id) => scene.current?.flyTo(id),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.refresh(atlas, clockOffset);
  }, [atlas, clockOffset]);
  useEffect(() => {
    scene.current?.setSelected(selectedId);
  }, [selectedId]);
  return (
    <AtlasCanvas
      sceneRef={scene}
      label="أطلس الأقاليم والممالك"
      makeScene={(host, dpr) => {
        const instance = new MapScene(host, dpr, atlas, clockOffset, (id) => select.current(id));
        instance.setSelected(selectedId);
        return instance;
      }}
    />
  );
}
