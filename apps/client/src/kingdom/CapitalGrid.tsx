import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { BUILDINGS, isBuildingId } from '@mamalik/shared';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { hex, paintTexture, pigment as p, textOnMap } from '../ui/sceneArt.ts';
import {
  chimneyMouth,
  paintPlot,
  paintPlotBase,
  paintPlotShell,
  paintPlotYard,
  paintScaffold,
  plotOutline,
} from './capitalBuildings.ts';
import { paintCapitalGround, paintPalm } from './capitalGround.ts';
import {
  CAPITAL_HEIGHT,
  CAPITAL_ORIGIN,
  CAPITAL_WIDTH,
  capitalDepth,
  EDIT_ZOOM,
  isoQuad,
  KEEP_CENTER,
  pickCapitalArt,
  pickCapitalCell,
  projectIso,
  type IsoPoint,
} from './capitalIso.ts';
import {
  LOCAL_FRAMES,
  LOCAL_HEIGHT,
  LOCAL_WIDTH,
  localFrame,
  localPose,
  localRoute,
  paintLocal,
  type LocalRole,
} from './capitalLocals.ts';
import { buildingSpec } from './capitalSpecs.ts';
import {
  fortPositions,
  fortRise,
  fortSpec,
  guard,
  paintFort,
  paintFortShadow,
  type FortDraw,
} from './fortArt.ts';
import { castShadow, paintKeep } from './keepSliceArt.ts';
import { COURT_RISE, paintCourtyard } from './keepSliceGround.ts';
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
type Label = { text: Phaser.GameObjects.Text; plot: CapitalPlot };
type Drawable = { value: CapitalCell; depth: number; contains: (x: number, y: number) => boolean };
type Shadow = { at: IsoPoint; paint: (c: CanvasRenderingContext2D) => void };
type Local = {
  role: LocalRole;
  route: ReturnType<typeof localRoute>;
  home: IsoPoint;
  image: Phaser.GameObjects.Image;
  elapsed: number;
};
type Puff = { at: IsoPoint; image: Phaser.GameObjects.Image; offset: number };

const WORLD = 'capital-';
const ABOVE_TOWN = 750;
const FRAME_SCALE = 1.3;
const GUARD_COLOUR = p.rust;
const MAX_GUARDS = 10;
const PALMS: readonly IsoPoint[] = [
  [3.35, 7.15],
  [10.2, 6.3],
  [17.65, 12.7],
  [3.1, 11.4],
  [9.3, 18.05],
];
const centre = (plot: CapitalPlot): IsoPoint => [plot.col + plot.size / 2, plot.row + plot.size / 2];
const onGround = (col: number, row: number): IsoPoint => projectIso(col, row, 0, CAPITAL_ORIGIN);

class CapitalScene extends AtlasScene {
  private court!: Phaser.GameObjects.Image;
  private selection!: Phaser.GameObjects.Graphics;
  private grid!: Phaser.GameObjects.Graphics;
  private shadowLayer?: Phaser.GameObjects.Image;
  private shadowKey = '';
  private decor: Phaser.GameObjects.GameObject[] = [];
  private frameKeys = new Set<string>();
  private usedFrames = new Set<string>();
  private labels: Label[] = [];
  private art: Drawable[] = [];
  private progress: Progress[] = [];
  private locals: Local[] = [];
  private smoke: Puff[] = [];
  private lastFrame = 0;
  private smokeClock = 0;
  private now = 0;
  private timeAt = 0;
  private selected: CapitalCell | null = null;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private town: CapitalData,
    private onTap: (col: number, row: number) => void,
  ) {
    super(host, dpr, CAPITAL_WIDTH, CAPITAL_HEIGHT, CAPITAL_WIDTH, CAPITAL_HEIGHT, 1, {
      opening: 0.8,
      max: 1.6,
    });
  }

  protected paint() {
    const halfWidth = CAPITAL_WIDTH / 2;
    const halfHeight = CAPITAL_HEIGHT / 2;
    for (const left of [0, halfWidth]) {
      for (const top of [0, halfHeight]) {
        const key = `${WORLD}ground-${left}-${top}`;
        paintTexture(this, key, halfWidth, halfHeight, (c) => {
          c.translate(-left, -top);
          paintCapitalGround(c, left, top, halfWidth, halfHeight);
        });
        this.add.image(left, top, key).setOrigin(0);
      }
    }
    const [keepX, keepY] = onGround(KEEP_CENTER.col, KEEP_CENTER.row);
    paintTexture(this, WORLD + 'court', 268, 144, (c) => {
      c.translate(134, 72);
      paintCourtyard(c);
    });
    this.grid = this.add.graphics().setDepth(2);
    for (let i = 0; i <= GRID; i++) {
      const [x, y] = onGround(i, 0);
      const [ex, ey] = onGround(i, GRID);
      const [sx, sy] = onGround(0, i);
      const [tx, ty] = onGround(GRID, i);
      this.grid.lineStyle(1.05, p.night, 0.36).lineBetween(x, y, ex, ey).lineBetween(sx, sy, tx, ty);
    }
    this.selection = this.add.graphics().setDepth(3);
    this.paintAmbient();
    this.court = this.add.image(keepX, keepY, WORLD + 'court').setDepth(0.5);
    this.drawTown();
  }

  private paintAmbient() {
    const key = WORLD + 'locals';
    const columns = 8;
    const atlas = paintTexture(
      this,
      key,
      LOCAL_WIDTH * columns,
      LOCAL_HEIGHT * Math.ceil(LOCAL_FRAMES.length / columns),
      (c) => {
        LOCAL_FRAMES.forEach((frame, i) => {
          c.save();
          c.translate(
            (i % columns) * LOCAL_WIDTH + LOCAL_WIDTH / 2,
            Math.floor(i / columns) * LOCAL_HEIGHT + 27,
          );
          paintLocal(c, frame);
          c.restore();
        });
      },
    );
    LOCAL_FRAMES.forEach(({ role, pose, facing, frame }, i) => {
      atlas.add(
        localFrame(role, pose, facing, frame),
        0,
        (i % columns) * LOCAL_WIDTH,
        Math.floor(i / columns) * LOCAL_HEIGHT,
        LOCAL_WIDTH,
        LOCAL_HEIGHT,
      );
    });
    paintTexture(this, WORLD + 'smoke', 32, 32, (c) => {
      const plume = c.createRadialGradient(15, 16, 1, 16, 16, 15);
      plume.addColorStop(0, hex(p.cream) + 'c9');
      plume.addColorStop(0.48, hex(p.parchment) + '90');
      plume.addColorStop(1, hex(p.parchment) + '00');
      c.fillStyle = plume;
      c.fillRect(0, 0, 32, 32);
    });
    paintTexture(this, WORLD + 'palm', 48, 54, (c) => {
      c.translate(24, 46);
      paintPalm(c);
    });
    for (const [col, row] of PALMS) {
      const [x, y] = onGround(col, row);
      this.add
        .image(x, y, WORLD + 'palm')
        .setOrigin(0.5, 46 / 54)
        .setDepth(capitalDepth(col, row, 40));
    }
    paintTexture(this, WORLD + 'guard', LOCAL_WIDTH, LOCAL_HEIGHT, (c) => guard(c, 12, 25, GUARD_COLOUR));
  }

  private frame(
    name: string,
    at: IsoPoint,
    anchor: IsoPoint,
    width: number,
    top: number,
    bottom: number,
    depth: number,
    draw: (c: CanvasRenderingContext2D) => void,
    pick?: CapitalCell,
  ) {
    const key = WORLD + name;
    const [x, y] = at;
    const left = width / 2;
    const height = top + bottom;
    this.usedFrames.add(key);
    if (!this.frameKeys.has(key)) {
      paintTexture(
        this,
        key,
        width,
        height,
        (c) => {
          c.translate(left, top);
          draw(c);
        },
        FRAME_SCALE,
      );
      this.frameKeys.add(key);
    }
    const sprite = this.add
      .image(x + anchor[0], y + anchor[1], key)
      .setOrigin((left + anchor[0]) / width, (top + anchor[1]) / height)
      .setDisplaySize(width, height)
      .setDepth(depth);
    this.decor.push(sprite);
    if (pick) {
      const pixelX = sprite.frame.width / width;
      const pixelY = sprite.frame.height / height;
      this.art.push({
        value: pick,
        depth,
        contains: (px, py) => {
          const sx = px - x + left;
          const sy = py - y + top;
          return (
            sx >= 0 &&
            sy >= 0 &&
            sx < width &&
            sy < height &&
            (this.textures.getPixelAlpha(Math.floor(sx * pixelX), Math.floor(sy * pixelY), key) ?? 0) > 96
          );
        },
      });
    }
    return sprite;
  }

  private drawTown() {
    for (const item of this.decor) item.destroy();
    const elapsedByRole = new Map(this.locals.map((local) => [local.role, local.elapsed]));
    this.decor = [];
    this.usedFrames.clear();
    this.labels = [];
    this.progress = [];
    this.art = [];
    this.locals = [];
    this.smoke = [];

    const { forts, plots, editing, upgradable, guards } = this.town;
    const shadowKey = JSON.stringify([
      plots.filter((plot) => plot.level).map(({ type, level }) => [type, level]),
      forts
        .filter(({ state }) => state === 'built')
        .map(({ kind, col, row, hp }) => [kind, col, row, hp === 0]),
    ]);
    const refreshShadow = shadowKey !== this.shadowKey;
    const shadows: Shadow[] = [];
    this.grid.setVisible(editing);
    this.court.setVisible(plots.some((plot) => plot.type === 'castle' && plot.level > 0));

    plots.forEach((plot, i) => {
      if (!isBuildingId(plot.type)) return;
      const [col, row] = centre(plot);
      const at = onGround(col, row);
      const spec = buildingSpec(plot.type, plot.level, plot.size);
      const role = plot.type === 'houses' ? 'carrier' : plot.type === 'farm' ? 'yard' : null;
      const order = plot.order?.status;
      const span = spec?.span ?? (plot.size === 2 ? 0.96 : 1.52);
      const raise = spec?.kind === 'keep' ? COURT_RISE : 0;
      const [frontX, frontY] = projectIso(span / 2, span / 2);
      const anchor: IsoPoint = [frontX, frontY - raise];
      const depth = capitalDepth(col + span / 2, row + span / 2, i + 1);
      const raisedAt: IsoPoint = [at[0], at[1] - raise];
      if (spec) {
        const split = role && spec.kind === 'plot';
        const shellFront = split
          ? Math.max(
              spec.main.col +
                spec.main.row +
                spec.main.width +
                spec.main.depth +
                (role === 'carrier' ? 0.27 : 0),
              spec.annex ? spec.annex.col + spec.annex.row + spec.annex.width + spec.annex.depth : -Infinity,
            )
          : span;
        const shellDepth = capitalDepth(col + shellFront, row, i + 1);
        const width = Math.ceil(span * 64) + 24;
        const top =
          spec.kind === 'keep'
            ? Math.ceil(Math.max(...spec.blocks.map((block) => block.top)) + 24)
            : spec.main.top + 33;
        const image = this.frame(
          `building-${plot.type}-${plot.level}`,
          raisedAt,
          [frontX, frontY],
          width,
          top,
          Math.ceil(frontY) + 13,
          shellDepth,
          (c) => {
            if (spec.kind === 'keep') paintKeep(c, plot.level);
            else if (split) paintPlotShell(c, spec);
            else paintPlot(c, spec);
          },
          plot,
        );
        image.setAlpha(editing ? 0.43 : 1);
        if (split) {
          const floor = this.frame(
            `base-${span}-${spec.main.base}`,
            at,
            [frontX, frontY],
            width,
            Math.ceil(frontY) + 8,
            Math.ceil(frontY) + 8,
            1.1,
            (c) => paintPlotBase(c, spec),
          );
          const yard = this.frame(
            `yard-${spec.job}-${spec.tier}`,
            at,
            [frontX, frontY],
            width,
            Math.ceil(frontY) + 18,
            Math.ceil(frontY) + 12,
            capitalDepth(col + span * 0.25, row, i + 1),
            (c) => paintPlotYard(c, spec),
            plot,
          );
          floor.setAlpha(editing ? 0.58 : 1);
          yard.setAlpha(editing ? 0.47 : 1);
        }
        if (refreshShadow)
          shadows.push({
            at: raisedAt,
            paint: (c) =>
              castShadow(
                c,
                spec.kind === 'keep' ? spec.blocks : spec.annex ? [spec.main, spec.annex] : [spec.main],
              ),
          });
        if (!editing && spec.kind === 'plot') {
          if (role) {
            const image = this.add
              .image(...at, WORLD + 'locals', localFrame(role, 'work', 'near', 1))
              .setOrigin(0.5, 27 / LOCAL_HEIGHT);
            this.locals.push({
              role,
              image,
              home: at,
              route: localRoute(role, col, row, span),
              elapsed: elapsedByRole.get(role) ?? 0,
            });
            this.decor.push(image);
          }
          const mouth = chimneyMouth(spec);
          if (mouth) {
            for (let j = 0; j < 3; j++) {
              const pos: IsoPoint = [at[0] + mouth[0], at[1] + mouth[1]];
              const image = this.add.image(...pos, WORLD + 'smoke').setDepth(shellDepth + 0.001);
              this.smoke.push({ image, at: pos, offset: j / 3 });
              this.decor.push(image);
            }
          }
        }
      }
      if (order) {
        const paintSpan = Math.min(plot.size - 0.2, span + (order === 'queued' ? 0.36 : 0.18));
        const height =
          spec?.kind === 'keep'
            ? Math.min(51, spec.blocks[0].top + 25)
            : spec
              ? Math.min(34, spec.main.top)
              : 24;
        this.frame(
          `order-${order}-${paintSpan}-${height}-${+!spec}`,
          at,
          anchor,
          Math.ceil(paintSpan * 64) + 16,
          height + 25,
          Math.ceil(paintSpan * 16) + 13,
          depth + 0.0001,
          (c) => {
            if (order === 'queued') plotOutline(c, paintSpan, true);
            else paintScaffold(c, paintSpan, height, !spec);
          },
          plot,
        ).setAlpha(editing ? 0.45 : 1);
      }
      if (editing) return;
      if (!order && upgradable.has(plot.type)) {
        const halo = this.add.graphics().setDepth(1.5);
        const size = span + 0.21;
        const points = this.vertices(col - size / 2, row - size / 2, size);
        halo.fillStyle(p.sun, 0.14).fillPoints(points, true);
        halo.lineStyle(8, p.sun, 0.13).strokePoints(points, true);
        halo.lineStyle(4, p.sun, 0.34).strokePoints(points, true);
        halo.lineStyle(1.5, p.cream, 0.72).strokePoints(points, true);
        this.decor.push(halo);
      }
      if (!spec && !order) return;
      const title =
        BUILDINGS[plot.type].nameAr + (plot.level ? ` · ${plot.level.toLocaleString('ar-EG')}` : '');
      const label = textOnMap(this, at[0], at[1] + frontY + 12, title, 18).setDepth(ABOVE_TOWN);
      this.labels.push({ text: label, plot });
      this.decor.push(label);
      const start = plot.order?.startedAt;
      const end = plot.order?.completesAt;
      if (order === 'in_progress' && start != null && end != null) {
        const y = at[1] + frontY + 25;
        const back = this.add.rectangle(at[0], y, 59, 7, p.ink).setDepth(ABOVE_TOWN);
        const bar = this.add
          .rectangle(at[0] - 27.5, y, 55, 3, p.sun)
          .setOrigin(0, 0.5)
          .setDepth(ABOVE_TOWN + 1);
        this.progress.push({ bar, start, end });
        this.decor.push(back, bar);
      }
    });

    const positions = fortPositions(forts);
    const guardGroups: { wall: [FortDraw, number, number][]; gate: [FortDraw, number, number][] } = {
      wall: [],
      gate: [],
    };
    const outlines = this.add.graphics().setDepth(2.5);
    this.decor.push(outlines);
    for (const fort of forts) {
      const spec = fortSpec(fort, positions);
      const at = onGround(fort.col + 0.5, fort.row + 0.5);
      const ground = fort.kind === 'moat';
      const depth = ground ? 1 : capitalDepth(fort.col + 1, fort.row + 1, 100 + fort.col * GRID + fort.row);
      const key = `fort-${spec.kind}-${spec.joins}-${spec.damage}-${spec.state}`;
      this.frame(key, at, [0, 16], 84, 72, 28, depth, (c) => paintFort(c, spec), fort).setAlpha(
        fort.state === 'new' ? 0.65 : fort.state === 'pending' ? 0.8 : editing && !ground ? 0.76 : 1,
      );
      if (fort.state === 'built') {
        if (refreshShadow) shadows.push({ at, paint: (c) => paintFortShadow(c, spec) });
        if (spec.damage !== 3 && ['tower', 'wall_wood', 'wall_stone', 'gate'].includes(fort.kind)) {
          guardGroups[fort.kind === 'gate' ? 'gate' : 'wall'].push([fort, fortRise(spec), depth]);
        }
      } else {
        const vertices = this.vertices(fort.col + 0.06, fort.row + 0.06, 0.88);
        outlines.lineStyle(1.65, fort.state === 'new' ? p.sun : p.walnut, 0.93).strokePoints(vertices, true);
      }
    }

    if (!editing) {
      let remaining = MAX_GUARDS;
      for (const group of ['gate', 'wall'] as const) {
        const positions = guardGroups[group];
        const count = Math.min(guards[group], positions.length, group === 'gate' ? 4 : remaining);
        for (let i = 0; i < count; i++) {
          const mounted = positions[Math.floor((i * positions.length) / count)];
          if (!mounted) continue;
          const [fort, rise, depth] = mounted;
          const x = fort.col + 0.53;
          const y = fort.row + 0.51;
          const at = projectIso(x, y, rise + 1, CAPITAL_ORIGIN);
          const actor = this.add
            .image(...at, WORLD + 'guard')
            .setOrigin(0.5, 25 / LOCAL_HEIGHT)
            .setDepth(depth + 0.00001);
          this.decor.push(actor);
        }
        remaining -= count;
      }
    }

    if (refreshShadow) {
      this.shadowKey = shadowKey;
      this.drawShadows(shadows);
    }
    for (const key of this.frameKeys) {
      if (this.usedFrames.has(key)) continue;
      this.textures.remove(key);
      this.frameKeys.delete(key);
    }
    this.drawSelection();
    this.animate(this.time.now);
  }

  private drawShadows(shadows: readonly Shadow[]) {
    const key = WORLD + 'shadows';
    this.shadowLayer?.destroy();
    if (this.textures.exists(key)) this.textures.remove(key);
    // This low-frequency layer keeps cast shadows under the feet of every actor.
    const area = 0.75;
    paintTexture(
      this,
      key,
      CAPITAL_WIDTH,
      CAPITAL_HEIGHT,
      (c) => {
        for (const shadow of shadows) {
          c.save();
          c.translate(...shadow.at);
          shadow.paint(c);
          c.restore();
        }
      },
      area,
    );
    this.shadowLayer = this.add
      .image(0, 0, key)
      .setOrigin(0)
      .setDisplaySize(CAPITAL_WIDTH, CAPITAL_HEIGHT)
      .setDepth(0.6);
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

  focusPlot(plot: CapitalPlot) {
    if (!this.ready) return;
    const [x, y] = onGround(...centre(plot));
    this.focus(x, y - (plot.type === 'castle' ? 29 : 13), this.closeZoom());
  }

  /** "Fix it": pulse a ring on the weak spot and zoom the camera onto it. Null clears it. */
  pendingFocus: CapitalCell | null = null;
  private ring: Phaser.GameObjects.Graphics | null = null;
  setFocus(cell: CapitalCell | null) {
    this.ring?.destroy();
    this.ring = null;
    if (!cell || !this.ready) return;
    const [x, y] = onGround(cell.col + 0.5, cell.row + 0.5);
    const g = this.add.graphics().setDepth(9999);
    g.lineStyle(4, 0xd81b1b, 1).strokeEllipse(x, y, 74, 38);
    g.lineStyle(2, 0xfff6dc, 1).strokeEllipse(x, y, 92, 48);
    this.tweens.add({ targets: g, alpha: 0.25, duration: 650, yoyo: true, repeat: -1 });
    this.ring = g;
    this.focus(x, y, EDIT_ZOOM);
  }

  protected tap(x: number, y: number) {
    const cell = pickCapitalCell(x, y);
    if (this.town.editing) {
      if (!cell) return;
      if (this.zoom < EDIT_ZOOM - 0.000001) {
        this.focus(...onGround(cell.col + 0.5, cell.row + 0.5), EDIT_ZOOM);
        return;
      }
      this.onTap(cell.col, cell.row);
      return;
    }
    const hit = pickCapitalArt(x, y, this.art) ?? cell;
    if (hit) this.onTap(hit.col, hit.row);
  }

  private vertices(col: number, row: number, size: number) {
    return isoQuad(col, row, size, size, 0, CAPITAL_ORIGIN).map(([x, y]) => new Phaser.Math.Vector2(x, y));
  }

  private drawSelection() {
    this.selection.clear();
    if (this.selected) {
      const { col, row } = this.selected;
      const plot = this.town.editing ? undefined : plotAt(this.town.plots, col, row);
      const pad = 0.06;
      const vertices = this.vertices(
        (plot?.col ?? col) + pad,
        (plot?.row ?? row) + pad,
        (plot?.size ?? 1) - pad * 2,
      );
      this.selection.fillStyle(p.sun, 0.19).fillPoints(vertices, true);
      this.selection.lineStyle(4.5, p.night, 0.7).strokePoints(vertices, true);
      this.selection.lineStyle(2.2, p.sun, 1).strokePoints(vertices, true);
    }
    this.zoomed();
  }

  protected override zoomed() {
    const selected = this.selected && plotAt(this.town.plots, this.selected.col, this.selected.row);
    for (const { text, plot } of this.labels) {
      text.setScale(Math.min(2, 13 / (18 * this.zoom)));
      text.setVisible(
        plot.type === 'castle' ||
          plot === selected ||
          this.zoom >= 0.67 ||
          (this.zoom >= 0.42 && plot.order?.status === 'in_progress'),
      );
    }
  }

  protected override animate(time: number) {
    const delta = Math.min(42, Math.max(0, time - this.lastFrame));
    this.lastFrame = time;
    const now = this.now + Math.max(0, performance.now() - this.timeAt);
    for (const { bar, start, end } of this.progress) bar.setScale(constructionProgress(start, end, now), 1);
    const still = this.reduced || this.zoom < 0.47;
    for (const local of this.locals) {
      const { image, route, role, home } = local;
      const visible = this.inView(...home, 80);
      image.setVisible(visible);
      if (!visible) continue;
      if (!still) local.elapsed += delta;
      const { point, facing, flip, pose, frame } = localPose(role, route, local.elapsed, still);
      const depth = capitalDepth(point[0], point[1], role === 'carrier' ? 650 : 651);
      image.setPosition(...onGround(point[0], point[1])).setFlipX(flip);
      if (image.depth !== depth) image.setDepth(depth);
      const key = localFrame(role, pose, facing, frame);
      if (image.frame.name !== key) image.setFrame(key);
    }
    if (!still) this.smokeClock += delta;
    for (const { image, at, offset } of this.smoke) {
      const visible = this.inView(...at, 40) && (!still || offset === 0);
      image.setVisible(visible);
      if (!visible) continue;
      const t = still ? 0.26 : (this.smokeClock / 4300 + offset) % 1;
      image
        .setPosition(at[0] + t * 10, at[1] - t * 29)
        .setScale(0.26 + t * 0.67)
        .setAlpha(Math.sin(t * Math.PI) * 0.62);
    }
  }
}

export interface CapitalGridHandle {
  zoomBy: (factor: number) => void;
  focusPlot: (plot: CapitalPlot) => void;
}

export function CapitalGrid({
  data,
  selected,
  now,
  onTap,
  focus,
  handle,
}: {
  focus?: CapitalCell | null;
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
      focusPlot: (plot) => scene.current?.focusPlot(plot),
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
  const focusKey = focus ? `${focus.col},${focus.row}` : '';
  useEffect(() => {
    if (scene.current) scene.current.pendingFocus = focus ?? null;
    scene.current?.setFocus(focus ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);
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
