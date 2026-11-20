import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { UNITS, type HeatCell, type SiegeLog } from '@mamalik/shared';
import { INK } from '../map/mapStyle.ts';
import { replayAt, type PieceState, type SquadState } from '../replay/state.ts';
import { BUILDING_COLOURS, GRID, type Placed } from './layout.ts';
import { CELL, drawFortCell } from './CapitalGrid.tsx';

const FONT = '"Aref Ruqaa", "Amiri", serif';
const ATTACK = 0xa8321f;
const DEFEND = 0x2b4c9b;
const MAX_ZOOM_FACTOR = 5;

/** Phaser only draws one frame of the battle for a given tick; React owns time. The client never decides outcomes. */
class ReplayScene extends Phaser.Scene {
  ready = false;
  private margin: number;
  private span: number;
  private zoom = 1;
  private minZoom = 1;
  private focus: { x: number; y: number };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { dist: number; zoom: number } | null = null;
  private dyn!: Phaser.GameObjects.Graphics;
  private heatG!: Phaser.GameObjects.Graphics;
  private heat: HeatCell[] = [];
  private labels = new Map<string, Phaser.GameObjects.Text>();
  private tick = 0;

  constructor(
    private dpr: number,
    private view: { w: number; h: number },
    private log: SiegeLog,
    private placed: Placed[],
  ) {
    super('replay');
    this.margin = log.margin;
    this.span = (GRID + log.margin * 2) * CELL;
    this.focus = { x: (GRID * CELL) / 2, y: (GRID * CELL) / 2 };
  }

  create() {
    this.cameras.main.setBackgroundColor('#22150b');
    this.drawGround();
    this.drawBuildings();
    this.dyn = this.add.graphics().setDepth(5);
    this.heatG = this.add.graphics().setDepth(7);
    this.fit();
    this.zoom = this.minZoom;
    this.setupInput();
    this.ready = true;
    this.render(this.tick);
    this.drawHeat();
    this.applyCamera();
  }

  private fit() {
    this.minZoom = Math.min(this.view.w / this.span, this.view.h / this.span);
  }

  resize(w: number, h: number) {
    this.view = { w, h };
    this.scale.resize(Math.round(w * this.dpr), Math.round(h * this.dpr));
    this.fit();
    this.zoom = Phaser.Math.Clamp(this.zoom, this.minZoom, this.minZoom * MAX_ZOOM_FACTOR);
    this.applyCamera();
  }

  private applyCamera() {
    const centre = (GRID * CELL) / 2;
    const lim = this.span / 2;
    const fit = (v: number, viewSize: number) => {
      const half = viewSize / 2 / this.zoom;
      return half >= lim ? centre : Phaser.Math.Clamp(v, centre - lim + half, centre + lim - half);
    };
    this.focus.x = fit(this.focus.x, this.view.w);
    this.focus.y = fit(this.focus.y, this.view.h);
    this.cameras.main.setZoom(this.zoom * this.dpr).centerOn(this.focus.x, this.focus.y);
  }

  zoomBy(factor: number) {
    if (factor === 0) {
      this.zoom = this.minZoom;
      this.focus = { x: (GRID * CELL) / 2, y: (GRID * CELL) / 2 };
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
      this.pointers.delete(p.id);
      this.pinch = null;
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.zoomBy(dy > 0 ? 0.87 : 1.15);
    });
  }

  /** Open ground around the capital, painted once. */
  private drawGround() {
    const g = this.add.graphics().setDepth(-2);
    const m = this.margin * CELL;
    const size = GRID * CELL;
    g.fillStyle(0xcfb27a, 1).fillRect(-m, -m, size + m * 2, size + m * 2);
    g.fillStyle(0xead7a8, 1).fillRect(0, 0, size, size);
    g.lineStyle(1, 0x8a6a3c, 0.22);
    for (let i = 0; i <= GRID; i++) {
      g.lineBetween(i * CELL, 0, i * CELL, size).lineBetween(0, i * CELL, size, i * CELL);
    }
    g.lineStyle(4, INK, 0.9).strokeRect(-m, -m, size + m * 2, size + m * 2);
  }

  /** Buildings as plain blocks: the replay is about the walls, not the level pips. */
  private drawBuildings() {
    const g = this.add.graphics().setDepth(1);
    for (const p of this.placed) {
      const c = BUILDING_COLOURS[p.type] ?? 0x8a7a62;
      const x = p.col * CELL + 3;
      const y = p.row * CELL + 3;
      const w = p.size * CELL - 6;
      g.fillStyle(0x3b2414, 0.25).fillRoundedRect(x + 4, y + 5, w, w, 6);
      g.fillStyle(c, 1).fillRoundedRect(x, y, w, w, 6);
      g.lineStyle(2, INK, 0.9).strokeRoundedRect(x, y, w, w, 6);
    }
  }

  setTick(tick: number) {
    this.tick = tick;
    if (this.ready) this.render(tick);
  }

  /** Heat overlay: orange = wall damage, red ring = breach, blue = tower damage (number = kills), purple = traps. */
  setHeat(heat: HeatCell[]) {
    this.heat = heat;
    if (this.ready) this.drawHeat();
  }

  private drawHeat() {
    const g = this.heatG;
    g.clear();
    const maxWall = Math.max(1, ...this.heat.map((h) => h.wallDamage));
    const maxTower = Math.max(1, ...this.heat.map((h) => h.towerDamage));
    const maxTrap = Math.max(1, ...this.heat.map((h) => h.trapDamage));
    for (const h of this.heat) {
      const x = h.col * CELL;
      const y = h.row * CELL;
      if (h.wallDamage > 0)
        g.fillStyle(0xe8651a, 0.2 + 0.35 * (h.wallDamage / maxWall)).fillRect(x, y, CELL, CELL);
      if (h.towerDamage > 0)
        g.fillStyle(0x2f7bd8, 0.2 + 0.35 * (h.towerDamage / maxTower)).fillCircle(
          x + CELL / 2,
          y + CELL / 2,
          CELL * 0.9,
        );
      if (h.trapDamage > 0)
        g.fillStyle(0x8a2fb8, 0.2 + 0.35 * (h.trapDamage / maxTrap)).fillRect(x, y, CELL, CELL);
      if (h.breached) g.lineStyle(5, 0xd81b1b, 1).strokeRect(x + 2, y + 2, CELL - 4, CELL - 4);
      if (h.towerKills > 0) {
        for (let i = 0; i < Math.min(h.towerKills, 6); i++)
          g.fillStyle(0xfff6dc, 1).fillCircle(x + 7 + i * 7, y + 7, 3);
      }
    }
  }

  setLog(log: SiegeLog, placed: Placed[]) {
    this.log = log;
    this.placed = placed;
  }

  private cellCentre(col: number, row: number) {
    return { x: col * CELL + CELL / 2, y: row * CELL + CELL / 2 };
  }

  private render(tickFloat: number) {
    const whole = Math.floor(tickFloat);
    const frac = whole >= this.log.endTick ? 1 : tickFloat - whole;
    const s = replayAt(this.log, whole);
    const g = this.dyn;
    g.clear();
    for (const p of s.pieces) this.drawPiece(g, p);
    const pos = new Map<string, { x: number; y: number }>();
    const live = new Set<string>();
    for (const q of s.squads) {
      if (!q.visible) continue;
      live.add(q.id);
      const a = this.cellCentre(q.fromCol, q.fromRow);
      const b = this.cellCentre(q.col, q.row);
      const at = { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac };
      pos.set(q.id, at);
      this.drawSquad(g, q, at);
    }
    for (const [id, t] of this.labels) t.setVisible(live.has(id));
    for (const e of s.now) this.drawFlash(g, e, pos);
  }

  private drawPiece(g: Phaser.GameObjects.Graphics, p: PieceState) {
    if (p.destroyed) {
      const x = p.col * CELL;
      const y = p.row * CELL;
      g.fillStyle(0x5a4630, 0.55).fillRect(x + 4, y + 4, CELL - 8, CELL - 8);
      g.fillStyle(0x2b1c0e, 0.7)
        .fillCircle(x + 14, y + 16, 5)
        .fillCircle(x + 32, y + 30, 6);
      return;
    }
    drawFortCell(g, { kind: p.kind, col: p.col, row: p.row, state: 'built' });
    if (p.hp < p.maxHp && p.maxHp > 0) {
      const share = Math.max(0, p.hp / p.maxHp);
      const x = p.col * CELL + 4;
      const y = p.row * CELL + CELL - 9;
      g.fillStyle(0x000000, 0.6).fillRect(x, y, CELL - 8, 6);
      g.fillStyle(share > 0.5 ? 0x6fae4a : share > 0.25 ? 0xe8b13a : 0xc0392b, 1).fillRect(
        x,
        y,
        (CELL - 8) * share,
        6,
      );
    }
  }

  private drawSquad(g: Phaser.GameObjects.Graphics, q: SquadState, at: { x: number; y: number }) {
    const colour = q.side === 'attacker' ? ATTACK : DEFEND;
    const siege = UNITS[q.unit].class === 'siege';
    const r = 13;
    g.fillStyle(0x000000, 0.3).fillCircle(at.x + 2, at.y + 3, r);
    if (siege) g.fillStyle(colour, 1).fillRect(at.x - r, at.y - r, r * 2, r * 2);
    else g.fillStyle(colour, 1).fillCircle(at.x, at.y, r);
    g.lineStyle(2, 0xfff6dc, 1);
    if (siege) g.strokeRect(at.x - r, at.y - r, r * 2, r * 2);
    else g.strokeCircle(at.x, at.y, r);
    let label = this.labels.get(q.id);
    if (!label) {
      label = this.add
        .text(0, 0, '', {
          fontFamily: FONT,
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#fff6dc',
          stroke: '#3b2414',
          strokeThickness: 3,
          resolution: Math.min(this.dpr * 2, 4),
        })
        .setOrigin(0.5)
        .setDepth(6);
      this.labels.set(q.id, label);
    }
    label.setText(String(q.count)).setPosition(at.x, at.y).setVisible(true);
  }

  private drawFlash(
    g: Phaser.GameObjects.Graphics,
    e: ReturnType<typeof replayAt>['now'][number],
    pos: Map<string, { x: number; y: number }>,
  ) {
    switch (e.type) {
      case 'shoot': {
        const from = e.tower
          ? this.cellCentre(e.tower.col, e.tower.row)
          : e.squad
            ? pos.get(e.squad)
            : undefined;
        const to = pos.get(e.target);
        if (from && to)
          g.lineStyle(2.5, e.tower ? 0xf3d77e : 0xffffff, 0.95).lineBetween(from.x, from.y, to.x, to.y);
        break;
      }
      case 'melee': {
        const to = pos.get(e.target);
        if (to) g.lineStyle(3, 0xffe27a, 1).strokeCircle(to.x, to.y, 19);
        break;
      }
      case 'wall_hit': {
        const c = this.cellCentre(e.col, e.row);
        g.fillStyle(0xe8892a, 0.55).fillCircle(c.x, c.y, CELL / 2);
        break;
      }
      case 'breach': {
        const c = this.cellCentre(e.col, e.row);
        g.lineStyle(4, 0xffffff, 0.95).strokeCircle(c.x, c.y, CELL * 0.8);
        break;
      }
      case 'trap': {
        const c = this.cellCentre(e.col, e.row);
        g.lineStyle(3, e.kind === 'oil' ? 0xe8892a : 0xc0392b, 1).strokeCircle(c.x, c.y, CELL * 0.6);
        break;
      }
      default:
        break;
    }
  }
}

export interface ReplayGridHandle {
  zoomBy: (factor: number) => void;
}

export function ReplayGrid({
  log,
  placed,
  tick,
  heat,
  handle,
}: {
  log: SiegeLog;
  placed: Placed[];
  tick: number;
  heat?: HeatCell[] | null;
  handle?: RefObject<ReplayGridHandle | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReplayScene | null>(null);
  const latest = useRef({ log, placed, tick, heat });
  latest.current = { log, placed, tick, heat };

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
      const s = new ReplayScene(dpr, { w, h }, latest.current.log, latest.current.placed);
      s.setTick(latest.current.tick);
      s.setHeat(latest.current.heat ?? []);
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
    // The scene is built once per log; the player remounts this component for a new battle (key).
  }, [handle]);

  useEffect(() => {
    scene.current?.setTick(tick);
  }, [tick]);

  useEffect(() => {
    scene.current?.setHeat(heat ?? []);
  }, [heat]);

  return <div ref={host} className="world-map" dir="ltr" />;
}
