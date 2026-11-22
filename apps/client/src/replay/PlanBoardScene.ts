import type Phaser from 'phaser';
import {
  buildAttackPlan,
  DEFENCE_RULES,
  FORTS,
  UNIT_IDS,
  UNITS,
  type ApproachSide,
  type DefenceZone,
  type Lane,
  type SimPiece,
  type SquadInfo,
  type TerrainId,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { CELL, type Point } from '../kingdom/townLayout.ts';
import { kitText } from '../ui/kit/index.ts';
import type { ReplayLog } from './presentation.ts';
import {
  attackDraft,
  attackStill,
  cycleWave,
  defendOrders,
  defendStill,
  dropOnLane,
  dropSquad,
  GRID_CELLS,
  laneOfCell,
  nextRetreat,
  nextRule,
  pieceNear,
  togglePost,
  toggleTarget,
  type AttackBoard,
  type DefendBoard,
} from './planBoard.ts';
import { PlanHud, PLAN_FOOTER, PLAN_GOALS, PLAN_HEADER, PLAN_SIDES, type PlanHudModel } from './PlanHud.ts';
import { GOAL_NAMES_AR, type AttackGoal } from '@mamalik/shared';
import { ReplayScene } from './ReplayScene.ts';
import { battleField } from './presentation.ts';

export type BoardModel =
  | {
      mode: 'attack';
      title: string;
      terrain: TerrainId;
      /** The walls as last seen. Empty when the target was never scouted. */
      pieces: readonly SimPiece[];
      foe: UnitCounts;
      known: boolean;
      army: UnitCounts;
      initial: AttackBoard;
      auto: () => AttackBoard;
      onSave: (b: AttackBoard) => void;
      onClose: () => void;
      /** The attack goal picker: the goals on offer, the current one and what a tap does. */
      goals?: readonly AttackGoal[];
      goal?: AttackGoal;
      onGoal?: (g: AttackGoal) => void;
    }
  | {
      mode: 'defend';
      title: string;
      terrain: TerrainId;
      pieces: readonly SimPiece[];
      stationed: UnitCounts;
      initial: DefendBoard;
      auto: () => DefendBoard;
      onSave: (b: DefendBoard) => void;
      onClose: () => void;
      busy?: boolean;
    };

const SIDE_NAMES: Record<ApproachSide, string> = { N: 'شمال', E: 'شرق', S: 'جنوب', W: 'غرب' };
const SIDE_ARROW: Record<ApproachSide, string> = { N: '▲', E: '▶', S: '▼', W: '◀' };
const LANE_NAMES: Record<Lane, string> = { left: 'جناح', centre: 'الوسط', right: 'جناح' };
const ZONE_OF_ROLE = { wall: 'wall', gate: 'gate', reserve: 'reserve' } as const;
const TOKEN_W = 62;
const TOKEN_H = 48;
const OVERLAY_DEPTH = 6000;
/** Lane strips as [from, to) cells across the chosen side. */
const LANE_SPAN: Record<Lane, [number, number]> = { left: [0, 6], centre: [6, 13], right: [13, 20] };
const dprNow = () => Math.min(window.devicePixelRatio || 1, 2);

interface Token {
  key: string;
  unit: UnitId;
  zone?: DefenceZone;
  label: string;
  badge?: number;
  at: Point;
  /** Already laid out: skip the pile-up fan-out. */
  fixed?: boolean;
}

/** The target's own battle ground with soldiers on it that you move with your fingers. Reuses the replay scene. */
export class PlanBoardScene extends ReplayScene {
  private atk: AttackBoard | undefined;
  private goal: AttackGoal = 'capture';
  private def: DefendBoard | undefined;
  private overlay: Phaser.GameObjects.Container | undefined;
  private builtZoom = 0;
  private hudScene: PlanHud | undefined;
  private lastUi = -1e9;
  private dragging = false;
  private hits: { c: Phaser.GameObjects.Container; t: Token; paint: (lifted: boolean) => void }[] = [];
  private grab:
    { hit: PlanBoardScene['hits'][number]; sx: number; sy: number; moved: boolean; id: number } | undefined;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private readonly model: BoardModel,
  ) {
    super(
      host,
      dpr,
      stillFor(model, model.mode === 'attack' ? model.initial : model.initial),
      [],
      false,
      {
        title: model.title,
        publicPage: false,
        onClose: model.onClose,
        onDetails: () => undefined,
        board: true,
      },
      boardField(stillFor(model, model.initial)),
    );
    if (model.mode === 'attack') {
      this.atk = model.initial;
      this.goal = model.goal ?? 'capture';
    } else this.def = model.initial;
    this.fixedViewport = true;
    this.overscan = 400;
  }

  protected override boardMode() {
    return true;
  }

  override create() {
    super.create();
    this.listen();
    this.hudScene = new PlanHud(this.hudScale());
    this.scene.add('plan-hud', this.hudScene, true);
    this.pushHud();
    this.rebuildOverlay();
  }

  /**
   * Squad badges are moved with plain pointer events on the host: the atlas keeps the pointer captured on the
   * host element, so Phaser's own drag never sees the move. A grab here stops the atlas from seeing the touch.
   */
  private listen() {
    const host = this.game.canvas.parentElement;
    if (!host) return;
    const stop = new AbortController();
    this.events.once('shutdown', () => stop.abort());
    this.events.once('destroy', () => stop.abort());
    const world = (e: PointerEvent): Point => {
      const r = host.getBoundingClientRect();
      const p = this.cameras.main.getWorldPoint(
        (e.clientX - r.left) * dprNow(),
        (e.clientY - r.top) * dprNow(),
      );
      return [p.x, p.y];
    };
    const opts = { capture: true, signal: stop.signal };
    host.addEventListener(
      'pointerdown',
      (e) => {
        const r = host.getBoundingClientRect();
        if (this.hudScene?.blocksPointer(e.clientX - r.left, e.clientY - r.top)) return;
        const [x, y] = world(e);
        const k = 1 / this.zoom;
        const hit = [...this.hits]
          .reverse()
          .find((h) => Math.abs(h.c.x - x) <= (TOKEN_W / 2) * k && Math.abs(h.c.y - y) <= (TOKEN_H / 2) * k);
        if (!hit) return;
        e.stopImmediatePropagation();
        try {
          host.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointers cannot be captured; the grab still works.
        }
        this.grab = { hit, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
      },
      opts,
    );
    host.addEventListener(
      'pointermove',
      (e) => {
        const g = this.grab;
        if (!g || g.id !== e.pointerId) return;
        e.stopImmediatePropagation();
        if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 8) return;
        if (!g.moved) {
          g.moved = true;
          this.dragging = true;
          g.hit.c.setDepth(OVERLAY_DEPTH + 10);
          g.hit.paint(true);
        }
        const [x, y] = world(e);
        g.hit.c.setPosition(x, y);
      },
      opts,
    );
    const end = (e: PointerEvent) => {
      const g = this.grab;
      if (!g || g.id !== e.pointerId) return;
      e.stopImmediatePropagation();
      this.grab = undefined;
      this.dragging = false;
      this.lastUi = performance.now();
      const { t, c } = g.hit;
      if (e.type === 'pointercancel') return void this.rebuildOverlay();
      if (g.moved) {
        const [col, row] = this.cellAt(c.x, c.y);
        this.dropped(t, col, row);
      } else if (this.atk && this.model.mode === 'attack') {
        this.commit({ attack: cycleWave(this.atk, t.unit, this.model.army[t.unit] ?? 0) });
      }
    };
    host.addEventListener('pointerup', end, opts);
    host.addEventListener('pointercancel', end, opts);
  }

  private hudScale() {
    return dprNow();
  }

  protected override acceptsPointer(x: number, y: number) {
    return !this.hudScene?.blocksPointer(x, y);
  }

  override zoomBy(_factor: number) {
    if (!this.ready) return;
    this.frame();
  }

  /** Put the castle and the chosen start side in the free part of the screen (between header and footer). */
  private frame() {
    const side = this.atk?.side;
    const { view } = this;
    const top =
      PLAN_HEADER +
      (this.atk ? PLAN_SIDES : 0) +
      (this.model.mode === 'attack' && this.model.goals?.length ? PLAN_GOALS : 0);
    const [cx, cy, cells] =
      side === 'N'
        ? [9.5, 4, 21]
        : side === 'S'
          ? [9.5, 15.5, 21]
          : side === 'W'
            ? [8, 9.5, 30]
            : side === 'E'
              ? [11, 9.5, 30]
              : [9.5, 9.5, 25];
    const zoom = Math.min(view.width / (cells * CELL), (view.height - top - PLAN_FOOTER) / (cells * CELL));
    const [x, y] = this.field.centre(cx, cy);
    // Shift so the picture sits between the header and the footer.
    const lift = (PLAN_FOOTER - top) / 2 / zoom;
    this.focus(x, y + lift, zoom);
  }

  /** World px → cell units (fractions allowed). */
  private cellAt(x: number, y: number): Point {
    return [x / CELL - this.field.margin, y / CELL - this.field.margin];
  }

  protected override tap(x: number, y: number) {
    if (performance.now() - this.lastUi < 450) return;
    const [col, row] = this.cellAt(x, y);
    if (this.atk && this.model.mode === 'attack') {
      if (!this.model.known) return;
      const piece = pieceNear(this.model.pieces, col, row);
      if (piece) this.commit({ attack: toggleTarget(this.atk, { col: piece.col, row: piece.row }) });
    } else if (this.def && this.model.mode === 'defend') {
      const piece = pieceNear(this.model.pieces, col, row, ['wall_wood', 'wall_stone', 'tower']);
      if (piece) this.commit({ defend: togglePost(this.def, { col: piece.col, row: piece.row }) });
    }
  }

  override update(time: number, delta: number) {
    super.update(time, delta);
    if (this.overlay && Math.abs(this.zoom - this.builtZoom) > 0.004 && !this.dragging) this.rebuildOverlay();
  }

  /** Apply a change: new plan → new still picture → redrawn tokens and chrome. */
  private commit(next: { attack?: AttackBoard; defend?: DefendBoard }) {
    const sideChanged = next.attack && this.atk && next.attack.side !== this.atk.side;
    if (next.attack) this.atk = next.attack;
    if (next.defend) this.def = next.defend;
    const board = this.atk ?? this.def;
    if (!board) return;
    this.refreshBoard(stillFor(this.model, board));
    if (sideChanged) this.frame();
    this.rebuildOverlay();
    this.pushHud();
  }

  private hint(): string {
    const m = this.model;
    if (m.mode === 'attack' && this.atk) {
      const t = this.atk.target;
      const piece = t ? m.pieces.find((p) => p.col === t.col && p.row === t.row) : undefined;
      if (piece) return `الهدف: ${FORTS[piece.kind].nameAr}. اسحب الفرقة لجناح، واضغط الرقم لترتيب الموجة.`;
      return m.known
        ? 'اسحب الفرقة لجناح · اضغط الرقم لترتيب الموجة · اضغط سور أو بوابة للهدف'
        : 'اسحب الفرقة لجناح · اضغط الرقم لترتيب الموجة · مفيش كشف للأسوار';
    }
    return 'اسحب الجنود على السور أو البوابة أو مكان الاحتياطي · اضغط سور لتعلّم موقع';
  }

  private pushHud() {
    const m = this.model;
    let model: PlanHudModel;
    if (m.mode === 'attack' && this.atk) {
      const a = this.atk;
      model = {
        title: m.title,
        hint: this.hint(),
        setting: {
          label: a.retreat > 0 ? `انسحب عند خسارة ${Math.round(a.retreat * 100)}%` : 'قاتل للنهاية',
          onTap: () => this.commit({ attack: { ...a, retreat: nextRetreat(a.retreat) } }),
        },
        sides: (['N', 'E', 'S', 'W'] as const).map((s) => ({
          label: `${SIDE_ARROW[s]} ${SIDE_NAMES[s]}`,
          on: a.side === s,
          onTap: () => this.commit({ attack: { ...a, side: s } }),
        })),
        ...(m.goals?.length
          ? {
              goals: m.goals.map((g) => ({
                label: GOAL_NAMES_AR[g],
                on: this.goal === g,
                onTap: () => {
                  this.goal = g;
                  m.onGoal?.(g);
                  this.pushHud();
                },
              })),
            }
          : {}),
        auto: { label: 'خطة تلقائية', onTap: () => this.commit({ attack: m.auto() }) },
        save: { label: 'خلّص الخطة', onTap: () => m.onSave(a) },
        back: { label: 'رجوع', onTap: m.onClose },
        onClose: m.onClose,
      };
    } else if (m.mode === 'defend' && this.def) {
      const d = this.def;
      model = {
        title: m.title,
        hint: this.hint(),
        setting: {
          label: DEFENCE_RULES[d.rule].nameAr,
          onTap: () => this.commit({ defend: { ...d, rule: nextRule(d.rule) } }),
        },
        auto: { label: 'خطة تلقائية', onTap: () => this.commit({ defend: m.auto() }) },
        save: { label: 'احفظ الخطة', onTap: () => m.onSave(d), ...(m.busy ? { disabled: true } : {}) },
        back: { label: 'رجوع', onTap: m.onClose },
        onClose: m.onClose,
      };
    } else return;
    this.hudScene?.set(model);
  }

  /* ----------------------------------------------------------------- overlay */

  private tokens(log: ReplayLog): Token[] {
    const out: Token[] = [];
    const centre = (squads: readonly SquadInfo[]): Point => {
      const col = squads.reduce((s, q) => s + q.col, 0) / squads.length;
      const row = squads.reduce((s, q) => s + q.row, 0) / squads.length;
      return this.field.centre(col, row);
    };
    if (this.model.mode === 'attack' && this.atk) {
      // Badges wait in a stack on the flank they are set to, just outside the wall on the chosen side.
      const side = this.atk.side;
      const k = 1 / this.zoom;
      const outward = side === 'S' || side === 'E' ? 1 : -1;
      const edge = outward > 0 ? GRID_CELLS + 3.2 : -4.2;
      const used: Record<Lane, number> = { left: 0, centre: 0, right: 0 };
      const flat = side === 'N' || side === 'S';
      const span = 7 * CELL * this.zoom;
      const cols = Math.max(1, Math.floor((span + 8) / ((flat ? TOKEN_W : TOKEN_H) + 3)));
      for (const unit of UNIT_IDS) {
        const n = this.model.army[unit] ?? 0;
        if (n <= 0 || !log.squads.some((q) => q.side === 'attacker' && q.unit === unit)) continue;
        const lane = this.atk.lanes[unit] ?? 'centre';
        const i = used[lane]++;
        const lateral = lane === 'left' ? 3 : lane === 'centre' ? 9.5 : 16.5;
        const [x0, y0] = flat ? this.field.centre(lateral, edge) : this.field.centre(edge, lateral);
        const along = ((i % cols) - (cols - 1) / 2) * ((flat ? TOKEN_W : TOKEN_H) + 3) * k;
        const out2 = Math.floor(i / cols) * ((flat ? TOKEN_H : TOKEN_W) + 3) * k * outward;
        const at: Point = flat ? [x0 + along, y0 + out2] : [x0 + out2, y0 + along];
        out.push({
          key: unit,
          unit,
          label: `${UNITS[unit].nameAr}
${n}`,
          badge: (this.atk.waveOf[unit] ?? 0) + 1,
          at,
          fixed: true,
        });
      }
    } else if (this.def && this.model.mode === 'defend') {
      for (const unit of UNIT_IDS) {
        for (const zone of ['wall', 'gate', 'reserve'] as const) {
          const squads = log.squads.filter(
            (q) => q.side === 'defender' && q.unit === unit && ZONE_OF_ROLE[q.role as 'wall'] === zone,
          );
          if (squads.length === 0) continue;
          const n = squads.reduce((s, q) => s + q.count, 0);
          out.push({
            key: `${unit}:${zone}`,
            unit,
            zone,
            label: `${UNITS[unit].nameAr}
${n}`,
            at: centre(squads),
          });
        }
      }
    }
    // Tokens that would sit on top of each other fan out upward.
    const seen = new Map<string, number>();
    const k = 1 / this.zoom;
    for (const t of out) {
      if (t.fixed) continue;
      const cell = `${Math.round(t.at[0] / CELL)},${Math.round(t.at[1] / CELL)}`;
      const i = seen.get(cell) ?? 0;
      seen.set(cell, i + 1);
      t.at = [t.at[0], t.at[1] - (this.model.mode === 'defend' ? 30 * k : 0) - i * (TOKEN_H + 4) * k];
    }
    return out;
  }

  private rebuildOverlay() {
    this.overlay?.destroy(true);
    this.hits = [];
    this.builtZoom = this.zoom;
    const k = 1 / this.zoom;
    const overlay = this.add.container(0, 0).setDepth(OVERLAY_DEPTH);
    this.overlay = overlay;
    const g = this.add.graphics();
    overlay.add(g);
    const text = (x: number, y: number, s: string, size: number, color = '#fff2d4') => {
      const t = kitText(this, x, y, s, { size, bold: true, align: 'center', color, stroke: '#20150f' });
      t.setScale(k).setResolution(dprNow());
      overlay.add(t);
      return t;
    };
    const o = (col: number, row: number) => this.field.origin(col, row);

    if (this.atk && this.model.mode === 'attack') this.drawAttackZones(g, text, o);
    if (this.def && this.model.mode === 'defend') this.drawDefendMarks(g, text, o);
    if (this.atk?.target) {
      const [x, y] = this.field.centre(this.atk.target.col, this.atk.target.row);
      g.lineStyle(5 * k, 0xe0422b, 1).strokeCircle(x, y, CELL * 0.85);
      g.lineStyle(3 * k, 0xffe2a0, 1).strokeCircle(x, y, CELL * 0.85 + 6 * k);
      text(x, y + CELL * 1.2, 'الهدف', 15, '#ffb199');
    }
    for (const t of this.tokens(this.log)) overlay.add(this.makeToken(t));
  }

  private drawAttackZones(
    g: Phaser.GameObjects.Graphics,
    text: (x: number, y: number, s: string, size: number, color?: string) => Phaser.GameObjects.Text,
    o: (col: number, row: number) => Point,
  ) {
    const side = this.atk?.side ?? 'S';
    const k = 1 / this.zoom;
    // Start zones outside the wall on the chosen side.
    const [far0, far1] = side === 'N' || side === 'W' ? [-11, -2.5] : [GRID_CELLS + 2.5, GRID_CELLS + 11];
    for (const lane of ['left', 'centre', 'right'] as const) {
      const [a, b] = LANE_SPAN[lane];
      const [x0, y0] = side === 'N' || side === 'S' ? o(a, far0) : o(far0, a);
      const [x1, y1] = side === 'N' || side === 'S' ? o(b, far1) : o(far1, b);
      g.fillStyle(0xe35b42, lane === 'centre' ? 0.2 : 0.14).fillRoundedRect(x0, y0, x1 - x0, y1 - y0, 14);
      g.lineStyle(2 * k, 0xffd2be, 0.7).strokeRoundedRect(x0, y0, x1 - x0, y1 - y0, 14);
      text(
        (x0 + x1) / 2,
        side === 'S' ? y1 + 12 * k : side === 'N' ? y0 - 12 * k : y0 - 12 * k,
        LANE_NAMES[lane],
        13,
        '#ffd2be',
      );
    }
  }

  private drawDefendMarks(
    g: Phaser.GameObjects.Graphics,
    text: (x: number, y: number, s: string, size: number, color?: string) => Phaser.GameObjects.Text,
    _o: (col: number, row: number) => Point,
  ) {
    const d = this.def;
    if (!d) return;
    const k = 1 / this.zoom;
    for (const p of d.posts) {
      const [x, y] = this.field.centre(p.col, p.row);
      g.lineStyle(5 * k, 0xf2c14e, 1).strokeCircle(x, y, CELL * 0.8);
      text(x, y + CELL * 1.15, 'موقع', 13, '#ffe49a');
    }
    if (d.reserveAt) {
      const [x, y] = this.field.centre(d.reserveAt.col, d.reserveAt.row);
      g.lineStyle(4 * k, 0x5faafa, 1).strokeCircle(x, y, CELL * 0.8);
      g.fillStyle(0x5faafa, 0.18).fillCircle(x, y, CELL * 0.8);
      text(x, y + CELL * 1.15, 'الاحتياطي', 13, '#c7efff');
    }
  }

  private makeToken(t: Token) {
    const k = 1 / this.zoom;
    const c = this.add.container(t.at[0], t.at[1]).setScale(k);
    const attack = this.model.mode === 'attack';
    const bg = this.add.graphics();
    const paint = (lifted: boolean) => {
      bg.clear();
      bg.fillStyle(lifted ? 0xf2c14e : attack ? 0xb8432f : 0x3d6fa5, 0.96).fillRoundedRect(
        -TOKEN_W / 2,
        -TOKEN_H / 2,
        TOKEN_W,
        TOKEN_H,
        12,
      );
      bg.lineStyle(3, attack ? 0x5a1f14 : 0x1f3d63, 1).strokeRoundedRect(
        -TOKEN_W / 2,
        -TOKEN_H / 2,
        TOKEN_W,
        TOKEN_H,
        12,
      );
    };
    paint(false);
    const label = kitText(this, 0, 1, t.label, {
      size: 13,
      bold: true,
      align: 'center',
      color: '#fff2d4',
      stroke: attack ? '#5a1f14' : '#1f3d63',
    });
    label.setResolution(dprNow());
    c.add([bg, label]);
    if (t.badge !== undefined) {
      const dot = this.add.graphics();
      dot.fillStyle(0xf2c14e, 1).fillCircle(-TOKEN_W / 2 + 4, -TOKEN_H / 2 + 4, 15);
      dot.lineStyle(3, 0x5c391c, 1).strokeCircle(-TOKEN_W / 2 + 4, -TOKEN_H / 2 + 4, 15);
      const num = kitText(this, -TOKEN_W / 2 + 4, -TOKEN_H / 2 + 4, String(t.badge), {
        size: 18,
        bold: true,
        align: 'center',
        color: '#2a1d16',
      });
      num.setResolution(dprNow());
      c.add([dot, num]);
    }
    c.setSize(TOKEN_W, TOKEN_H);
    this.hits.push({ c, t, paint });
    return c;
  }

  private dropped(t: Token, col: number, row: number) {
    if (this.atk && this.model.mode === 'attack') {
      const lane = laneOfCell(this.atk.side, col, row);
      this.commit({ attack: dropOnLane(this.atk, t.unit, lane) });
    } else if (this.def && this.model.mode === 'defend' && t.zone) {
      this.commit({
        defend: dropSquad(this.def, this.model.stationed, this.model.pieces, t.unit, t.zone, col, row),
      });
    }
  }
}

function stillFor(model: BoardModel, board: AttackBoard | DefendBoard): ReplayLog {
  if (model.mode === 'attack') {
    const a = board as AttackBoard;
    return attackStill({
      army: model.army,
      plan: buildAttackPlan(attackDraft(a, model.known, model.pieces), model.army),
      pieces: model.pieces,
      foe: model.foe,
      terrain: model.terrain,
    });
  }
  const d = board as DefendBoard;
  return defendStill({
    stationed: model.stationed,
    orders: defendOrders(d),
    pieces: model.pieces,
    terrain: model.terrain,
  });
}

/** The whole castle plus room for every start side, so changing sides never leaves the picture. */
function boardField(log: ReplayLog) {
  const base = battleField(log);
  const w = (GRID_CELLS + 18) * CELL;
  return { ...base, width: w, height: w, focus: base.centre(9.5, 9.5) as [number, number] };
}
