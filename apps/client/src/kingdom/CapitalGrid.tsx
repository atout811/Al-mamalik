import { useEffect, useRef, type RefObject } from 'react';
import type Phaser from 'phaser';
import { BUILDINGS, type BuildingId } from '@mamalik/shared';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { hex, paintTexture, pigment as p, textOnMap } from '../ui/sceneArt.ts';
import { capitalGround, CELL, drawPlot, EDGE, line, palm, scaffold, TOWN } from './capitalArt.ts';
import { drawFort, fortPositions, guard, type FortDraw } from './fortArt.ts';
import { constructionProgress, GRID, plotAt, type CapitalPlot } from './layout.ts';
export type { FortDraw } from './fortArt.ts';

export interface CapitalCell {
  col: number;
  row: number;
}

interface CapitalData {
  plots: readonly CapitalPlot[];
  forts: readonly FortDraw[];
  upgradable: ReadonlySet<string>;
  editing: boolean;
  guards: { wall: number; gate: number };
}

type Progress = { bar: Phaser.GameObjects.Rectangle; start: number; end: number };

class CapitalScene extends AtlasScene {
  private town: CapitalData;
  private surface!: Phaser.GameObjects.Image;
  private selection!: Phaser.GameObjects.Graphics;
  private labels: { label: Phaser.GameObjects.Text; caption: string; numeral: string; keyLabel: boolean }[] =
    [];
  private progress: Progress[] = [];
  private decor: Phaser.GameObjects.GameObject[] = [];
  private smoke: Phaser.GameObjects.Image[] = [];
  private ripples: Phaser.GameObjects.Image[] = [];
  private trees: Phaser.GameObjects.Image[] = [];
  private birds!: Phaser.GameObjects.Image;
  private grid!: Phaser.GameObjects.Graphics;
  private now = 0;
  private timeAt = 0;
  private selected: CapitalCell | null = null;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    data: CapitalData,
    private onTap: (col: number, row: number) => void,
  ) {
    super(host, dpr, TOWN, TOWN, 1050, 1060);
    this.town = data;
  }

  protected paint() {
    const b = 1750;
    paintTexture(this, 'capital-backdrop', 128, 128, (ctx) => {
      const wash = ctx.createRadialGradient(62, 58, 7, 64, 64, 64);
      wash.addColorStop(0, hex(p.shadow));
      wash.addColorStop(1, hex(p.night));
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, 128, 128);
    });
    this.add.image(TOWN / 2, TOWN / 2, 'capital-backdrop').setDisplaySize(b, b);
    paintTexture(this, 'capital-ground', TOWN, TOWN, capitalGround, 1.45);
    this.add.image(0, 0, 'capital-ground').setOrigin(0).setDisplaySize(TOWN, TOWN);
    this.grid = this.add.graphics().setDepth(0.5);
    for (let i = 0; i <= GRID; i++) {
      const t = EDGE + i * CELL;
      this.grid
        .lineStyle(1.6, p.cream, 0.55)
        .lineBetween(t, EDGE, t, TOWN - EDGE)
        .lineBetween(EDGE, t, TOWN - EDGE, t);
    }
    this.selection = this.add.graphics().setDepth(4);
    this.makeDetails();
    this.drawTown();
  }

  private makeDetails() {
    // Four shared frames in one procedural texture for the ambient actors.
    const atlas = paintTexture(this, 'capital-ambient', 256, 64, (ctx) => {
      const puff = ctx.createRadialGradient(32, 30, 1, 32, 30, 18);
      puff.addColorStop(0, hex(p.cream) + 'ba');
      puff.addColorStop(1, hex(p.cream) + '00');
      ctx.fillStyle = puff;
      ctx.fillRect(12, 10, 40, 40);
      for (let i = 0; i < 3; i++) {
        line(ctx, p.foam, 1.1, [
          [78 + 5 * i, 28 + i * 4],
          [88 + 5 * i, 26 + i * 4],
          [95 + 5 * i, 27 + i * 4],
        ]);
      }
      palm(ctx, 156, 54, 1.3);
      for (const [x, y] of [
        [206, 29],
        [223, 22],
        [231, 40],
      ] as const) {
        line(ctx, p.ink, 1.6, [
          [x - 5, y - 2],
          [x, y + 1],
          [x + 5, y - 3],
        ]);
      }
    });
    ['smoke', 'ripples', 'palm', 'birds'].forEach((name, i) => atlas.add(name, 0, i * 64, 0, 64, 64));
    this.birds = this.add.image(410, 285, 'capital-ambient', 'birds').setDepth(6).setAlpha(0.7);
    for (const [x, y] of [
      [245, 554],
      [339, 369],
      [761, 451],
      [944, 758],
      [369, 855],
      [829, 309],
    ] as const) {
      this.trees.push(this.add.image(x, y, 'capital-ambient', 'palm').setOrigin(0.45, 0.84).setDepth(2));
    }
  }

  private drawTown() {
    this.surface?.destroy();
    for (const o of this.decor) o.destroy();
    this.decor = [];
    this.labels = [];
    this.progress = [];
    this.smoke = [];
    this.ripples = [];
    if (this.textures.exists('capital-buildings')) this.textures.remove('capital-buildings');
    const { forts, plots, upgradable, editing, guards } = this.town;
    const positions = fortPositions(forts);
    const walls = forts.filter(
      (f) => f.state === 'built' && (f.kind === 'wall_stone' || f.kind === 'wall_wood' || f.kind === 'tower'),
    );
    const gates = forts.filter((f) => f.state === 'built' && f.kind === 'gate');
    paintTexture(
      this,
      'capital-buildings',
      TOWN,
      TOWN,
      (ctx) => {
        for (const plot of plots) {
          const x = EDGE + (plot.col + plot.size / 2) * CELL;
          const y = EDGE + (plot.row + plot.size / 2) * CELL;
          const w = plot.size * CELL;
          if (plot.level === 0) {
            ctx.save();
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = hex(p.wood);
            ctx.globalAlpha = plot.order ? 0.85 : 0.28;
            ctx.lineWidth = 1.8;
            ctx.strokeRect(x - w * 0.36, y - w * 0.28, w * 0.72, w * 0.56);
            ctx.restore();
          } else {
            drawPlot(ctx, plot);
          }
          if (plot.order?.status === 'in_progress') scaffold(ctx, x, y + 7, w * 0.78);
        }
        for (const f of forts) drawFort(ctx, f, positions);
        for (const [pieces, count] of [
          [walls, guards.wall],
          [gates, guards.gate],
        ] as const) {
          const n = Math.min(count, pieces.length, 18);
          for (let i = 0; i < n; i++) {
            const f = pieces[Math.floor((i * pieces.length) / n)];
            if (f)
              guard(
                ctx,
                EDGE + (f.col + 0.5) * CELL + 3,
                EDGE + (f.row + 0.5) * CELL - (f.kind === 'tower' ? 14 : 7),
                p.tile,
              );
          }
        }
      },
      1.65,
    );
    this.surface = this.add
      .image(0, 0, 'capital-buildings')
      .setOrigin(0)
      .setDisplaySize(TOWN, TOWN)
      .setDepth(1);
    this.grid.setVisible(editing);
    for (const plot of plots) {
      const x = EDGE + (plot.col + plot.size / 2) * CELL;
      const y = EDGE + (plot.row + plot.size / 2) * CELL;
      const w = plot.size * CELL;
      const name = BUILDINGS[plot.type as BuildingId].nameAr;
      if (plot.level || plot.order) {
        const numeral = plot.level.toLocaleString('ar-EG');
        const caption = plot.level ? `${name} · ${numeral}` : name;
        const label = textOnMap(this, x, y + Math.min(43, w * 0.28), caption, 18).setDepth(5);
        const keyLabel =
          plot.type === 'castle' ||
          plot.type === 'houses' ||
          plot.type === 'farm' ||
          plot.order?.status === 'in_progress';
        this.labels.push({ label, caption, numeral, keyLabel });
        this.decor.push(label);
      }
      if (
        plot.order?.status === 'in_progress' &&
        plot.order.startedAt !== null &&
        plot.order.completesAt !== null
      ) {
        const on = y + Math.min(62, w * 0.42);
        const back = this.add.rectangle(x, on, 62, 8, p.ink).setDepth(5);
        const bar = this.add
          .rectangle(x - 29, on, 58, 4, p.sun)
          .setOrigin(0, 0.5)
          .setDepth(6);
        this.progress.push({ bar, start: plot.order.startedAt, end: plot.order.completesAt });
        this.decor.push(back, bar);
      } else if (upgradable.has(plot.type)) {
        const indicator = this.add.graphics().setDepth(3);
        const px = x + w * 0.24;
        const py = y - w * 0.25;
        indicator.lineStyle(3.2, p.sun, 0.42).strokeEllipse(x, y + 13, w * 0.77, w * 0.48);
        indicator.fillStyle(p.sun, 0.2).fillCircle(px, py, 15);
        indicator.fillStyle(p.night, 0.9).fillCircle(px, py, 10);
        indicator.lineStyle(1.6, p.sun).strokeCircle(px, py, 10);
        indicator
          .fillStyle(p.sun)
          .fillTriangle(px, py - 5, px - 5, py + 2, px + 5, py + 2)
          .fillRect(px - 1.5, py + 1, 3, 4);
        this.decor.push(indicator);
      }
      if (plot.type === 'houses' && plot.level) {
        for (let i = 0; i < 4; i++) {
          const cloud = this.add
            .image(x + 22, y - 27, 'capital-ambient', 'smoke')
            .setDepth(3)
            .setData('y', y - 27);
          this.smoke.push(cloud);
          this.decor.push(cloud);
        }
      }
    }
    const moats = forts.filter((f) => f.kind === 'moat' && f.state === 'built');
    const ripples = Math.min(moats.length, 16);
    for (let i = 0; i < ripples; i++) {
      const f = moats[Math.floor((i * moats.length) / ripples)];
      if (!f) continue;
      const sheen = this.add
        .image(EDGE + (f.col + 0.5) * CELL, EDGE + (f.row + 0.5) * CELL, 'capital-ambient', 'ripples')
        .setDepth(2);
      this.ripples.push(sheen);
      this.decor.push(sheen);
    }
    this.drawSelection();
    this.zoomed();
  }

  refresh(data: CapitalData) {
    this.town = data;
    if (this.ready) this.drawTown();
  }

  setSelected(selected: CapitalCell | null) {
    this.selected = selected;
    if (this.ready) this.drawSelection();
  }

  setTime(now: number) {
    this.now = now;
    this.timeAt = performance.now();
  }

  focusCell(col: number, row: number) {
    if (this.ready) this.focus(EDGE + (col + 0.5) * CELL, EDGE + (row + 0.5) * CELL, this.closeZoom());
  }

  protected tap(x: number, y: number) {
    const col = Math.floor((x - EDGE) / CELL);
    const row = Math.floor((y - EDGE) / CELL);
    if (col < 0 || row < 0 || col >= GRID || row >= GRID) return;
    if (this.town.editing && this.zoom * CELL < 44) {
      this.focusCell(col, row);
      return;
    }
    if (!this.town.editing && !plotAt(this.town.plots, col, row)) {
      const tapRadius = 22 / this.zoom;
      let best = tapRadius * tapRadius;
      let nearest: CapitalPlot | undefined;
      for (const plot of this.town.plots) {
        if (!plot.level && !plot.order) continue;
        const px = EDGE + (plot.col + plot.size / 2) * CELL;
        const py = EDGE + (plot.row + plot.size / 2) * CELL;
        const ds = (x - px) ** 2 + (y - py) ** 2;
        if (ds < best) {
          best = ds;
          nearest = plot;
        }
      }
      if (nearest && !this.town.forts.some((f) => f.col === col && f.row === row)) {
        this.onTap(nearest.col, nearest.row);
        return;
      }
    }
    this.onTap(col, row);
  }

  private drawSelection() {
    this.selection.clear();
    if (!this.selected) return;
    const { col, row } = this.selected;
    const plot = this.town.editing ? undefined : plotAt(this.town.plots, col, row);
    const x = EDGE + (plot?.col ?? col) * CELL + 2;
    const y = EDGE + (plot?.row ?? row) * CELL + 2;
    const w = (plot?.size ?? 1) * CELL - 4;
    this.selection.fillStyle(p.sun, 0.14).fillRoundedRect(x, y, w, w, 7);
    this.selection.lineStyle(5, p.umber, 0.8).strokeRoundedRect(x, y, w, w, 7);
    this.selection.lineStyle(2.7, p.sun, 1).strokeRoundedRect(x, y, w, w, 7);
  }

  protected override zoomed() {
    for (const { label, caption, numeral, keyLabel } of this.labels) {
      const long = this.zoom > 0.68 || keyLabel;
      const text = long ? caption : numeral;
      if (label.text !== text) label.setText(text);
      label.setScale(Math.min(2, (long ? 13 : 11) / (18 * this.zoom)));
      label.setVisible(this.zoom > 0.28 || keyLabel);
    }
  }

  protected override animate(time: number) {
    const now = this.now + Math.max(0, performance.now() - this.timeAt);
    for (const b of this.progress) b.bar.setScale(constructionProgress(b.start, b.end, now), 1);
    this.birds.setVisible(!this.reduced);
    if (this.reduced) {
      for (const cloud of this.smoke) cloud.setVisible(false);
      for (const ripple of this.ripples) ripple.setAlpha(0.35);
      for (const tree of this.trees) tree.setRotation(0);
      return;
    }
    for (let i = 0; i < this.smoke.length; i++) {
      const cloud = this.smoke[i];
      if (!cloud) continue;
      const t = (time / 3600 + i / 4) % 1;
      cloud
        .setVisible(true)
        .setY(Number(cloud.getData('y')) - t * 52)
        .setScale(0.35 + t * 0.69)
        .setAlpha(Math.sin(t * Math.PI) * 0.57);
    }
    for (let i = 0; i < this.ripples.length; i++)
      this.ripples[i]?.setAlpha(0.33 + 0.27 * Math.sin(time / 620 + i));
    for (let i = 0; i < this.trees.length; i++) this.trees[i]?.setRotation(Math.sin(time / 850 + i) * 0.045);
    this.birds
      .setPosition(230 + (time % 20000) / 31, 345 + Math.sin(time / 2100) * 47)
      .setAlpha(Math.sin(((time % 20000) / 20000) * Math.PI) * 0.85);
  }
}

export interface CapitalGridHandle {
  zoomBy: (factor: number) => void;
  focusCell: (col: number, row: number) => void;
}

export function CapitalGrid({
  data,
  selected,
  now,
  onTap,
  handle,
}: {
  data: CapitalData;
  selected: CapitalCell | null;
  now: number;
  onTap: (col: number, row: number) => void;
  handle: RefObject<CapitalGridHandle | null>;
}) {
  const scene = useRef<CapitalScene>(null);
  const tap = useRef(onTap);
  tap.current = onTap;
  useEffect(() => {
    handle.current = {
      zoomBy: (f) => {
        if (scene.current?.ready) scene.current.zoomBy(f);
      },
      focusCell: (col, row) => scene.current?.focusCell(col, row),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.refresh(data);
  }, [data]);
  useEffect(() => {
    scene.current?.setSelected(selected);
  }, [selected]);
  useEffect(() => {
    scene.current?.setTime(now);
  }, [now]);
  return (
    <AtlasCanvas
      sceneRef={scene}
      label="لوحة العاصمة والتحصينات"
      makeScene={(host, dpr) => {
        const instance = new CapitalScene(host, dpr, data, (c, r) => tap.current(c, r));
        instance.setSelected(selected);
        instance.setTime(now);
        return instance;
      }}
    />
  );
}
