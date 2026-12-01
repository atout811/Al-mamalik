/**
 * The arena (step 6, GDD §8 "مشهد المعركة"): two 3×5 halves facing each other on the region's terrain, and the
 * replay of a v2 sim log. "The battle is the show" (docs/visual-language.md § Motion): run, attack, shoot and
 * heal animations, arcing arrows, dust, crits as a special moment, routs, deaths, fort pieces taking hits.
 * Header: two strength bars and the round counter. One narration line. Footer: round controls and share.
 * Everything is Phaser; the React host only mounts the game and does the clipboard / share call.
 */
import Phaser from 'phaser';
import type { SimEvent, SimLog, SimSideId, SimUnit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  COLORS,
  KitButton,
  kitBanner,
  kitPanel,
  kitRow,
  kitText,
  kitToast,
  Patch,
  playerColor,
  prepareKit,
  setKitText,
  WORLD,
  type BannerColor,
  type ToastKind,
} from '../ui/kit/index.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import { play } from '../ui/sound.ts';
import {
  arrowTexture,
  buildingTexture,
  fxKey,
  iconKey,
  ICON,
  loadTsAssets,
  registerTsAnimations,
  T_WATER,
  unitTexture,
  type Faction,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { effectLine, lossLine, narrateRound, openingLine, resultTitle, type SideNames } from './narration.ts';
import { ARENA_FOOTER, ARENA_HEADER, arenaLayout, BADGE_H, squadSlots, type ArenaLayout } from './layout.ts';
import { buildFrames, figureCount, losses, type Frame, type SquadFrame } from './timeline.ts';

export interface ArenaSide {
  readonly name: string;
  /** Player colour index; null = neutral (bandits, training dummy). */
  readonly color: number | null;
}

export interface ArenaOptions {
  readonly log: SimLog;
  readonly title: string;
  /** Where it was fought, for the opening line. */
  readonly place: string;
  readonly attacker: ArenaSide;
  readonly defender: ArenaSide;
  readonly kind: 'march' | 'training';
  readonly effect: Parameters<typeof effectLine>[0];
  /** The viewer's side (sound of the ending); null on the public page. */
  readonly viewer: SimSideId | null;
  /** Public share page: no close button; "open the game" instead. */
  readonly publicPage: boolean;
  readonly onClose: () => void;
  readonly onShare: () => void;
  readonly onOpenGame?: () => void;
  /** Training: back to the dummy picker. */
  readonly onAgain?: () => void;
}

/** Base round length at 1× (ms). */
const ROUND_MS = 1300;
const MOMENT_HOLD = 700;
const HEADER = ARENA_HEADER;
const FOOTER = ARENA_FOOTER;
const DEPTH_FX = 4000;
const DEPTH_UI = 8000;

const SPRITE: Record<SimUnit, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'lancer',
  archer: 'archer',
  healer: 'monk',
};
const STRIKE: Record<TsUnit, string> = {
  pawn: 'axe',
  warrior: 'attack',
  lancer: 'attack',
  archer: 'shoot',
  monk: 'heal',
};
/** The lancer sheet is drawn larger (320 px frames) than the others (192 px). */
const SPRITE_SCALE: Record<TsUnit, number> = { pawn: 1, warrior: 1, lancer: 0.69, archer: 1, monk: 1 };
const PLAYER_FACTION: readonly Faction[] = ['blue', 'red', 'yellow', 'purple'];
type SealGlyph = 'play' | 'pause' | 'skip' | 'replay' | '1x' | '2x';
const FIG_OFFSETS = [
  [-0.22, -0.1],
  [0.22, -0.1],
  [0, 0.14],
] as const;

type Actor = {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: TsUnit;
  readonly faction: Faction;
  readonly size: number;
  readonly figs: Phaser.GameObjects.Sprite[];
  readonly badge: Phaser.GameObjects.Container;
  readonly badgeText: Phaser.GameObjects.Text;
  x: number;
  y: number;
  men: number;
  gone: boolean;
};

type PieceArt = {
  readonly kind: 'fence' | 'wall' | 'tower';
  readonly gr: Phaser.GameObjects.Graphics;
  readonly tower?: Phaser.GameObjects.Image | undefined;
  x: number;
  y: number;
};

/** Deterministic 0–1 hash for decoration placement (no Math.random: same picture every time). */
const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function factionFor(color: number | null, avoid?: Faction): Faction {
  if (color === null) return avoid === 'black' ? 'purple' : 'black';
  const f = PLAYER_FACTION[color % PLAYER_FACTION.length] ?? 'blue';
  if (f !== avoid) return f;
  return PLAYER_FACTION[(color + 1) % PLAYER_FACTION.length] ?? 'red';
}

const BANNER: Record<Faction, BannerColor> = {
  blue: 'blue',
  red: 'red',
  yellow: 'yellow',
  purple: 'purple',
  black: 'black',
};

export class ArenaScene extends Phaser.Scene {
  private readonly frames: Frame[];
  private readonly names: SideNames;
  private readonly faction: Record<SimSideId, Faction>;
  private readonly tint: Record<SimSideId, number>;
  private reduced = false;
  private actors = new Map<number, Actor>();
  private pieces = new Map<number, PieceArt>();
  private round = 0;
  private playing = true;
  private speed = 1;
  private finished = false;
  private w = 0;
  private h = 0;
  private cellW = 40;
  private cellH = 60;
  private boardX = 0;
  private boardY = 0;
  private figScale = 0.4;
  private L!: ArenaLayout;
  private roundText?: Phaser.GameObjects.Text;
  private narration?: Phaser.GameObjects.Text;
  private bars: Partial<
    Record<SimSideId, { fill: Phaser.GameObjects.Graphics; w: number; x: number; y: number }>
  > = {};
  private playSeal?: Phaser.GameObjects.Container;
  private speedSeal?: Phaser.GameObjects.Container;
  private card: Phaser.GameObjects.GameObject[] = [];
  private next?: Phaser.Time.TimerEvent;

  constructor(
    private readonly opts: ArenaOptions,
    private readonly dpr: number,
  ) {
    super('arena');
    this.frames = buildFrames(opts.log);
    this.names = { attacker: opts.attacker.name, defender: opts.defender.name };
    const a = factionFor(opts.attacker.color);
    this.faction = { attacker: a, defender: factionFor(opts.defender.color, a) };
    this.tint = {
      attacker: opts.attacker.color === null ? WORLD.neutral : playerColor(opts.attacker.color),
      defender: opts.defender.color === null ? WORLD.neutral : playerColor(opts.defender.color),
    };
  }

  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'units', 'terrain', 'fx', 'buildings'],
      factions: [this.faction.attacker, this.faction.defender],
      tilesets: [1],
    });
  }

  create() {
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(WORLD.grass);
    prepareKit(this);
    registerTsAnimations(this);
    this.time.timeScale = this.speed;
    this.tweens.timeScale = this.speed;
    this.anims.globalTimeScale = this.speed;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.layoutBoard();
    this.paintGround();
    this.paintPieces();
    this.paintSquads();
    this.paintHeader();
    this.paintFooter();
    this.events.once('shutdown', () => {
      this.actors.clear();
      this.pieces.clear();
      this.card = [];
    });
    this.showFrame(this.frames[0]);
    this.say(openingLine(this.opts.place));
    this.next = this.time.delayedCall(900, () => this.playRound(1));
  }

  /** Called by the host on a share result or any message for the player. */
  toast(text: string, kind: ToastKind = 'info') {
    if (this.sys.isActive()) kitToast(this, text, kind, 2200, HEADER + 40);
  }

  // ------------------------------------------------------------------ layout

  private layoutBoard() {
    this.L = arenaLayout(this.w, this.h, this.opts.log.board);
    this.cellW = this.L.cellW;
    this.cellH = this.L.cellH;
    this.boardX = this.L.boardX;
    this.boardY = this.L.boardY;
    // A figure stands about 76 px tall (feet to head) inside its 192 px frame.
    this.figScale = this.L.figure / 76;
  }

  private cx(x: number) {
    return this.boardX + (x + 0.5) * this.cellW;
  }

  private cy(y: number) {
    return this.boardY + (y + 0.5) * this.cellH;
  }

  // ------------------------------------------------------------------ ground

  private paintGround() {
    const { log } = this;
    const g = this.add.graphics().setDepth(-10);
    // Soft mown lanes so the rows read without a grid.
    for (let r = 0; r < log.board.rows; r++) {
      g.fillStyle(r % 2 ? 0x86ad44 : 0x94ba50, 0.55);
      g.fillRect(0, this.boardY + r * this.cellH, this.w, this.cellH);
    }
    // Grass tufts.
    g.fillStyle(0x6f9a3a, 0.8);
    for (let i = 0; i < 90; i++) {
      const x = hash01(i, 1) * this.w;
      const y = HEADER + hash01(i, 2) * (this.h - HEADER - FOOTER);
      g.fillRect(x, y, 3, 2).fillRect(x + 2, y - 2, 2, 2);
    }
    const terrain = log.terrain;
    const features = log.features;
    const water = features.filter((f) => f.kind === 'water');
    for (const col of new Set(water.map((f) => f.x))) {
      const x = this.boardX + col * this.cellW;
      const top = HEADER;
      const height = this.h - HEADER - FOOTER;
      this.add.tileSprite(x + this.cellW / 2, top + height / 2, this.cellW, height, T_WATER).setDepth(-9);
      const foam = this.add.graphics().setDepth(-8);
      foam.fillStyle(WORLD.foam, 0.9);
      for (let yy = top; yy < top + height; yy += 9) {
        foam.fillRect(x - 1, yy + hash01(col, yy) * 4, 3, 5);
        foam.fillRect(x + this.cellW - 2, yy + hash01(yy, col) * 4, 3, 5);
      }
      // The ford: lighter stones where the lanes cross.
      foam.fillStyle(0xcfe7dc, 0.55);
      for (let r = 0; r < log.board.rows; r++)
        foam.fillEllipse(x + this.cellW / 2, this.cy(r), this.cellW * 0.7, this.cellH * 0.35);
    }
    for (const f of features) {
      if (f.kind === 'tree') this.tree(this.cx(f.x), this.cy(f.y) + this.cellH * 0.45, 0.32, f.x * 7 + f.y);
      if (f.kind === 'rock') this.rock(this.cx(f.x), this.cy(f.y), f.x + f.y);
    }
    // Scenery beyond the board, by terrain.
    const edgeTop = this.boardY - 4;
    const edgeBottom = this.boardY + log.board.rows * this.cellH + 6;
    const n = Math.ceil(this.w / 44);
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * (this.w / n);
      if (terrain === 'forest') {
        this.tree(x, edgeTop, 0.28, i);
        this.tree(x + 10, edgeBottom + 34, 0.3, i + 50);
      } else if (terrain === 'mountain') {
        if (i % 2 === 0) this.rock(x, edgeTop - 8, i);
        if (i % 2 === 1) this.rock(x, edgeBottom + 10, i + 3);
      } else if (i % 3 === 0) {
        this.add
          .image(x, edgeTop - 8, `ts:bush:${1 + (i % 4)}`, 0)
          .setScale(0.3)
          .setDepth(-5);
        this.add
          .image(x + 20, edgeBottom + 12, `ts:bush:${1 + ((i + 2) % 4)}`, 0)
          .setScale(0.3)
          .setDepth(edgeBottom);
      }
    }
  }

  private get log(): SimLog {
    return this.opts.log;
  }

  private tree(x: number, bottomY: number, scale: number, seed: number) {
    const key = `ts:tree:${1 + (seed % 2)}`;
    const t = this.add
      .sprite(x, bottomY, key, 0)
      .setOrigin(0.5, 0.92)
      .setScale(scale * (this.cellW / 44))
      .setDepth(bottomY);
    if (!this.reduced && this.anims.exists(key)) t.play({ key, startFrame: seed % 8 });
  }

  private rock(x: number, y: number, seed: number) {
    this.add
      .image(x, y, `ts:rock:${1 + (seed % 4)}`)
      .setScale(0.55 * (this.cellW / 44))
      .setDepth(y - 1);
  }

  // ------------------------------------------------------------------ fort pieces

  private paintPieces() {
    for (const p of this.log.pieces) {
      const x = this.cx(p.x);
      const y = this.cy(p.y);
      // Fence and wall stand on the cell's front edge, in front of the squad behind them.
      const gr = this.add.graphics().setDepth(y + this.cellH * 0.5);
      let tower: Phaser.GameObjects.Image | undefined;
      if (p.kind === 'tower') {
        const key = buildingTexture(this.faction.defender, 'tower');
        tower = this.add
          .image(x, y + this.cellH * 0.32, key)
          .setOrigin(0.5, 1)
          .setScale((this.cellH * 1.45) / 256)
          .setDepth(y - this.cellH * 0.6);
      }
      this.pieces.set(p.id, { kind: p.kind, gr, tower, x, y });
    }
  }

  private drawPiece(art: PieceArt, hp: number, maxHp: number, broken: boolean) {
    const { gr, x, y } = art;
    const cw = this.cellW;
    const ch = this.cellH;
    gr.clear();
    if (art.kind === 'tower') {
      // A stone footing under the tower so it reads as part of the fort.
      gr.setDepth(y - this.cellH * 0.61);
      gr.fillStyle(0x9d998b, 1).lineStyle(1.5, WORLD.ink, 1);
      gr.fillEllipse(x, y + ch * 0.3, cw * 0.95, ch * 0.22).strokeEllipse(
        x,
        y + ch * 0.3,
        cw * 0.95,
        ch * 0.22,
      );
      return;
    }
    const pw = cw * (art.kind === 'wall' ? 0.3 : 0.24);
    const left = x - cw * 0.5 - pw * 0.45;
    const top = y - ch * 0.48;
    const height = ch * 0.92;
    if (broken) {
      // Rubble stays as a visible state (motion principle 2).
      gr.fillStyle(art.kind === 'wall' ? 0x8d897c : 0x6b4528, 1).lineStyle(1, WORLD.ink, 1);
      for (let i = 0; i < 7; i++) {
        const rx = left + hash01(i, x) * pw * 0.7;
        const ry = y - ch * 0.1 + hash01(x, i) * ch * 0.45;
        gr.fillRect(rx, ry, pw * 0.35, ch * 0.07).strokeRect(rx, ry, pw * 0.35, ch * 0.07);
      }
      return;
    }
    const worn = hp / Math.max(1, maxHp);
    if (art.kind === 'fence') {
      // A palisade of pointed stakes with two cross rails.
      const stakes = 5;
      const sw = pw / 2.2;
      for (let i = 0; i < stakes; i++) {
        const sy = top + (i * height) / stakes;
        const sx = left + (i % 2) * (pw - sw);
        const sh = height / stakes + 2;
        gr.fillStyle(0x8a5a3a, 1).lineStyle(1.5, WORLD.ink, 1);
        gr.fillRect(sx, sy + 4, sw, sh - 4).strokeRect(sx, sy + 4, sw, sh - 4);
        gr.fillTriangle(sx, sy + 4, sx + sw, sy + 4, sx + sw / 2, sy - 2);
        gr.strokeTriangle(sx, sy + 4, sx + sw, sy + 4, sx + sw / 2, sy - 2);
      }
      gr.fillStyle(0xb07a4c, 1).lineStyle(1, WORLD.ink, 1);
      for (const ry of [top + height * 0.3, top + height * 0.72])
        gr.fillRect(left - 2, ry, pw + 4, 4).strokeRect(left - 2, ry, pw + 4, 4);
    } else {
      // Stone wall with crenels on the attacker's side.
      gr.fillStyle(0xb5b1a3, 1).lineStyle(2, WORLD.ink, 1);
      gr.fillRect(left, top, pw, height).strokeRect(left, top, pw, height);
      gr.fillStyle(0xb5b1a3, 1);
      for (let i = 0; i < 4; i++) {
        const cy0 = top + (i + 0.25) * (height / 4);
        gr.fillRect(left - 4, cy0, 5, height / 8).strokeRect(left - 4, cy0, 5, height / 8);
      }
      gr.lineStyle(1, 0x6e6a5e, 1);
      for (let i = 1; i < 6; i++)
        gr.lineBetween(left + 1, top + (i * height) / 6, left + pw - 1, top + (i * height) / 6);
    }
    if (worn < 0.6) {
      gr.lineStyle(2, WORLD.ink, 0.9);
      gr.lineBetween(left + pw * 0.2, top + height * 0.2, left + pw * 0.7, top + height * 0.45);
      if (worn < 0.3)
        gr.lineBetween(left + pw * 0.8, top + height * 0.55, left + pw * 0.25, top + height * 0.85);
    }
    // Health strip above the piece: the hit state at a glance.
    gr.fillStyle(0x3a2210, 1).fillRect(left - 2, top - 7, pw + 4, 5);
    gr.fillStyle(worn > 0.5 ? 0x5a9a4a : worn > 0.25 ? 0xd9a23b : 0xb8453b, 1);
    gr.fillRect(left - 1, top - 6, Math.max(1, (pw + 2) * worn), 3);
  }

  // ------------------------------------------------------------------ squads

  private paintSquads() {
    for (const s of this.log.squads) {
      const unit = SPRITE[s.unit];
      const faction = this.faction[s.side];
      const figs = FIG_OFFSETS.map(() => {
        const f = this.add.sprite(0, 0, unitTexture(faction, unit, 'idle' as never), 0);
        f.setScale(this.figScale * SPRITE_SCALE[unit]).setFlipX(s.side === 'defender');
        // Feet at the anchor: Tiny Swords figures stand at about two thirds of their frame.
        f.setOrigin(0.5, 0.66);
        f.setVisible(false);
        return f;
      });
      const bg = this.add.graphics();
      bg.fillStyle(this.tint[s.side], 1).lineStyle(1.5, WORLD.ink, 1);
      bg.fillRoundedRect(-15, -BADGE_H / 2, 30, BADGE_H, 6).strokeRoundedRect(
        -15,
        -BADGE_H / 2,
        30,
        BADGE_H,
        6,
      );
      const badgeText = kitText(this, 0, 0, arDigits(s.size), {
        size: 12,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#2b2118',
      });
      const badge = this.add.container(0, 0, [bg, badgeText]).setVisible(false);
      this.actors.set(s.id, {
        id: s.id,
        side: s.side,
        unit,
        faction,
        size: s.size,
        figs,
        badge,
        badgeText,
        x: 0,
        y: 0,
        men: s.size,
        gone: false,
      });
    }
  }

  private idle(actor: Actor, fig: Phaser.GameObjects.Sprite) {
    const key = unitTexture(actor.faction, actor.unit, 'idle' as never);
    if (this.reduced) fig.setTexture(key, 0);
    else fig.play({ key, startFrame: (actor.id * 3 + actor.figs.indexOf(fig)) % 4 }, true);
  }

  /** Put the squad at board cell (x, y) at once. */
  private placeAt(actor: Actor, x: number, y: number) {
    actor.x = this.cx(x);
    actor.y = this.cy(y);
    this.layoutFigs(actor);
  }

  private layoutFigs(actor: Actor) {
    const slots = squadSlots(this.cellW, this.cellH);
    actor.figs.forEach((f, i) => {
      const o = slots.figs[i] ?? { dx: 0, dy: 0 };
      f.setPosition(actor.x + o.dx, actor.y + o.dy);
      f.setDepth(f.y);
    });
    actor.badge
      .setPosition(actor.x + slots.badge.dx, actor.y + slots.badge.dy)
      .setDepth(actor.y + this.cellH);
  }

  private setMen(actor: Actor, men: number) {
    actor.men = men;
    const show = figureCount(men, actor.size);
    actor.figs.forEach((f, i) => {
      const was = f.visible;
      f.setVisible(i < show && !actor.gone);
      if (f.visible && !was) this.idle(actor, f);
    });
    setKitText(actor.badgeText, arDigits(men));
    actor.badge.setVisible(men > 0 && !actor.gone);
  }

  /** Draws a frame without motion (start, skip to result). */
  private showFrame(frame: Frame | undefined) {
    if (!frame) return;
    for (const s of frame.squads) {
      const actor = this.actors.get(s.id);
      if (!actor) continue;
      actor.gone = s.state !== 'field';
      if (s.x !== null && s.y !== null) this.placeAt(actor, s.x, s.y);
      for (const f of actor.figs) {
        f.setAlpha(1)
          .setAngle(0)
          .setFlipX(actor.side === 'defender');
        this.idle(actor, f);
      }
      this.setMen(actor, s.men);
    }
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.updateHeader(frame);
  }

  // ------------------------------------------------------------------ playback

  private playRound(r: number) {
    const events = this.log.rounds[r - 1];
    const frame = this.frames[r];
    if (!events || !frame) {
      this.finish();
      return;
    }
    this.round = r;
    const line = narrateRound(this.log, r, this.names);
    this.say(line.text);
    const T = ROUND_MS;
    const strikers = new Set<number>();
    let heavy = false;

    for (const e of events) {
      if (e.t === 'enter') this.enter(e.s, e.x, e.y, T * 0.35);
      else if (e.t === 'move') this.move(e.s, e.x, e.y, T * 0.4);
    }
    for (const e of events) {
      if (e.t !== 'hit' && e.t !== 'wall' && e.t !== 'heal') continue;
      if (!strikers.has(e.s)) {
        strikers.add(e.s);
        this.time.delayedCall(T * 0.08, () => this.strike(e));
      }
      if (e.t === 'hit') {
        heavy ||= !!e.crit;
        const shooter = this.actors.get(e.s);
        const flight = shooter?.unit === 'archer' || shooter?.unit === 'lancer' ? T * 0.35 : 0;
        if (shooter?.unit === 'archer') this.time.delayedCall(T * 0.2, () => this.arrow(e.s, e.to, flight));
        this.time.delayedCall(T * 0.55, () => this.land(e));
      } else if (e.t === 'wall') {
        this.time.delayedCall(T * 0.55, () => this.pieceHit(e.piece, e.crit === true));
      } else {
        this.time.delayedCall(T * 0.55, () => this.heal(e.s, e.to, e.back));
      }
    }
    // Every count is set from the frame at the end, so the picture never drifts from the log.
    this.time.delayedCall(T * 0.7, () => {
      for (const e of events) if (e.t === 'rout') this.rout(e.s);
      for (const e of events) if (e.t === 'die') this.die(e.s);
      for (const p of frame.pieces) {
        const art = this.pieces.get(p.id);
        if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
      }
      for (const s of frame.squads) {
        const actor = this.actors.get(s.id);
        if (actor && s.state === 'field') this.setMen(actor, s.men);
      }
      this.updateHeader(frame);
    });
    if (strikers.size) this.time.delayedCall(T * 0.55, () => play(heavy ? 'hitHeavy' : 'hit'));

    const hold = line.moment === 'crit' || line.moment === 'broken' ? MOMENT_HOLD : 0;
    if (hold)
      this.time.delayedCall(T * 0.58, () =>
        this.moment(line.moment === 'crit' ? 'ضربة قاضية!' : line.text.split('!')[0] + '!'),
      );
    this.next = this.time.delayedCall(T + hold, () => this.playRound(r + 1));
  }

  private enter(id: number, x: number, y: number, ms: number) {
    const a = this.actors.get(id);
    if (!a) return;
    a.gone = false;
    const fromX = a.side === 'attacker' ? -20 : this.w + 20;
    a.x = fromX;
    a.y = this.cy(y);
    this.layoutFigs(a);
    this.setMen(a, a.men);
    this.move(id, x, y, ms);
  }

  private move(id: number, x: number, y: number, ms: number) {
    const a = this.actors.get(id);
    if (!a) return;
    const tx = this.cx(x);
    const ty = this.cy(y);
    const runKey = unitTexture(a.faction, a.unit, 'run' as never);
    const into = this.log.features.some((f) => f.kind === 'water' && f.x === x && f.y === y);
    for (const f of a.figs) {
      if (!f.visible) continue;
      if (!this.reduced) f.play(runKey, true);
      f.setFlipX(tx < a.x || (tx === a.x && a.side === 'defender'));
    }
    const from = { x: a.x, y: a.y };
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: ms,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        a.x = from.x + (tx - from.x) * t;
        a.y = from.y + (ty - from.y) * t;
        this.layoutFigs(a);
      },
      onComplete: () => {
        for (const f of a.figs) {
          if (!f.visible) continue;
          f.setFlipX(a.side === 'defender');
          this.idle(a, f);
        }
        if (into && !this.reduced) this.fx('splash', tx, ty + this.cellH * 0.2, 0.35);
      },
    });
  }

  private strike(e: Extract<SimEvent, { t: 'hit' | 'wall' | 'heal' }>) {
    const a = this.actors.get(e.s);
    if (!a || a.gone) return;
    const key = unitTexture(a.faction, a.unit, STRIKE[a.unit] as never);
    let tx = a.x;
    if (e.t === 'wall') tx = this.pieces.get(e.piece)?.x ?? a.x;
    else tx = this.actors.get(e.to)?.x ?? a.x;
    for (const f of a.figs) {
      if (!f.visible) continue;
      f.setFlipX(tx < a.x || (tx === a.x && a.side === 'defender'));
      f.play(key, true);
      // Looping sheets (the levy's axe) stop after one swing.
      this.time.delayedCall(ROUND_MS * 0.42, () => {
        if (f.active && f.visible && !a.gone) {
          f.setFlipX(a.side === 'defender');
          this.idle(a, f);
        }
      });
    }
    // Melee lunges a few px towards its target.
    if ((a.unit === 'warrior' || a.unit === 'pawn') && !this.reduced) {
      const dx = Math.sign(tx - a.x) * Math.min(8, this.cellW * 0.2);
      this.tweens.add({ targets: a.figs, x: `+=${dx}`, duration: 110, yoyo: true, delay: ROUND_MS * 0.3 });
    }
  }

  private arrow(fromId: number, toId: number, ms: number) {
    const a = this.actors.get(fromId);
    const b = this.actors.get(toId);
    if (!a || !b) return;
    const sx = a.x;
    const sy = a.y - this.cellH * 0.1;
    const ex = b.x;
    const ey = b.y - this.cellH * 0.05;
    const lift = Math.max(20, Math.abs(ex - sx) * 0.35);
    const n = Math.min(3, a.figs.filter((f) => f.visible).length);
    for (let i = 0; i < n; i++) {
      const art = this.add
        .image(sx, sy, arrowTexture(a.faction))
        .setScale(0.32 * (this.cellW / 44))
        .setDepth(DEPTH_FX);
      const jitter = (i - 1) * this.cellH * 0.12;
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: ms,
        delay: i * 40,
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          const x = sx + (ex - sx) * t;
          const y = sy + (ey + jitter - sy) * t - lift * 4 * t * (1 - t);
          const dx = ex - sx;
          const dy = ey + jitter - sy - lift * 4 * (1 - 2 * t);
          art.setPosition(x, y).setRotation(Math.atan2(dy, dx));
        },
        onComplete: () => art.destroy(),
      });
    }
  }

  private land(e: Extract<SimEvent, { t: 'hit' }>) {
    const b = this.actors.get(e.to);
    if (!b) return;
    if (!this.reduced) {
      this.fx('dust1', b.x, b.y + this.cellH * 0.15, 0.5);
      this.tweens.add({ targets: b.figs, alpha: 0.35, duration: 70, yoyo: true, repeat: 1 });
    }
    if (e.piece !== undefined) this.pieceHit(e.piece, false);
    if (e.kill > 0)
      this.float(b.x, b.y - this.cellH * 0.3, `−${arDigits(e.kill)}`, e.crit ? COLORS.gold : '#ffd9cc');
    if (e.crit && !this.reduced) {
      this.fx('explosion1', b.x, b.y, 0.35);
      this.cameras.main.shake(180, 0.006);
    }
    if (e.kill <= 0) return;
    const left = Math.max(0, b.men - e.kill);
    if (left > 0) this.setMen(b, left);
    else {
      // The last figure stays up until the squad's death or rout plays at the end of the round.
      b.men = 0;
      setKitText(b.badgeText, arDigits(0));
    }
  }

  private pieceHit(id: number, heavy: boolean) {
    const art = this.pieces.get(id);
    if (!art) return;
    this.tweens.add({ targets: art.gr, alpha: 0.45, duration: 80, yoyo: true, repeat: 1 });
    if (this.reduced) return;
    this.fx('dust2', art.x - this.cellW * 0.35, art.y, heavy ? 0.7 : 0.5);
  }

  private heal(healerId: number, id: number, back: number) {
    const b = this.actors.get(id);
    if (!b) return;
    const glow = this.add
      .ellipse(b.x, b.y + this.cellH * 0.15, this.cellW * 1.1, this.cellH * 0.6, 0xbfffb0, 0.45)
      .setDepth(b.y - 1);
    this.tweens.add({ targets: glow, alpha: 0, duration: 650, onComplete: () => glow.destroy() });
    const healer = this.actors.get(healerId);
    const fxk = healer ? unitTexture(healer.faction, 'monk', 'healFx' as never) : '';
    if (!this.reduced && fxk && this.anims.exists(fxk)) {
      const s = this.add
        .sprite(b.x, b.y - this.cellH * 0.05, fxk)
        .setScale(this.figScale * 0.9)
        .setDepth(DEPTH_FX);
      s.play(fxk).once('animationcomplete', () => s.destroy());
    }
    if (back > 0) {
      this.float(b.x, b.y - this.cellH * 0.3, `+${arDigits(back)}`, '#c9f7b8');
      this.setMen(b, Math.min(b.size, b.men + back));
    }
  }

  private rout(id: number) {
    const a = this.actors.get(id);
    if (!a) return;
    a.gone = true;
    a.badge.setVisible(false);
    const edge = a.side === 'attacker' ? -40 : this.w + 40;
    this.float(a.x, a.y - this.cellH * 0.35, 'هربوا!', '#ffe7a8');
    for (const f of a.figs) {
      if (!f.visible) continue;
      f.setFlipX(edge < a.x);
      if (!this.reduced) f.play(unitTexture(a.faction, a.unit, 'run' as never), true);
      this.tweens.add({
        targets: f,
        x: edge,
        alpha: 0.2,
        duration: this.reduced ? 1 : ROUND_MS * 0.9,
        ease: 'Sine.easeIn',
        onComplete: () => f.setVisible(false).setAlpha(1).setX(a.x),
      });
    }
  }

  private die(id: number) {
    const a = this.actors.get(id);
    if (!a) return;
    a.gone = true;
    a.badge.setVisible(false);
    for (const f of a.figs) {
      if (!f.visible) continue;
      f.stop();
      this.tweens.add({
        targets: f,
        angle: f.flipX ? -80 : 80,
        alpha: 0,
        duration: this.reduced ? 1 : 380,
        onComplete: () => f.setVisible(false).setAlpha(1).setAngle(0),
      });
    }
    if (!this.reduced) this.fx('dust2', a.x, a.y + this.cellH * 0.2, 0.55);
  }

  private fx(name: 'dust1' | 'dust2' | 'explosion1' | 'splash', x: number, y: number, scale: number) {
    const key = fxKey(name);
    if (!this.anims.exists(key)) return;
    const s = this.add
      .sprite(x, y, key)
      .setScale(scale * (this.cellW / 44))
      .setDepth(DEPTH_FX);
    s.play(key).once('animationcomplete', () => s.destroy());
  }

  private float(x: number, y: number, text: string, color: string) {
    const t = kitText(this, x, y, text, { size: 14, bold: true, color, align: 'center', stroke: '#2b2118' });
    t.setDepth(DEPTH_FX + 1);
    this.tweens.add({
      targets: t,
      y: y - 18,
      alpha: 0,
      duration: 900,
      delay: 150,
      onComplete: () => t.destroy(),
    });
  }

  /** A special moment: a ribbon across the arena (crit, broken wall). */
  private moment(text: string) {
    const ribbon = kitBanner(
      this,
      this.w / 2,
      this.boardY + this.cellH * 2.5,
      Math.min(this.w - 24, 340),
      text,
      'red',
    );
    ribbon.setDepth(DEPTH_UI - 1).setScale(this.reduced ? 0.72 : 0.2);
    play('hitHeavy');
    if (!this.reduced) this.tweens.add({ targets: ribbon, scale: 0.72, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: ribbon,
      alpha: 0,
      delay: 300 + MOMENT_HOLD,
      duration: 220,
      onComplete: () => ribbon.destroy(),
    });
  }

  /** The battle is over: the result card shows at once on skip, after a short beat at the natural end. */
  private finish(now = false) {
    if (this.finished) {
      if (now && this.card.length === 0) this.showResult(true);
      return;
    }
    this.finished = true;
    this.playing = false;
    this.refreshSeals();
    const winner = this.log.summary.winner;
    if (this.opts.viewer) play(this.opts.viewer === winner ? 'win' : 'lose');
    if (now) this.showResult(true);
    else this.time.delayedCall(500, () => this.showResult(false));
  }

  // ------------------------------------------------------------------ controls

  private toggle() {
    if (this.finished) {
      this.replay();
      return;
    }
    this.playing = !this.playing;
    this.time.paused = !this.playing;
    if (this.playing) {
      this.tweens.resumeAll();
      this.anims.resumeAll();
    } else {
      this.tweens.pauseAll();
      this.anims.pauseAll();
    }
    this.refreshSeals();
  }

  private toggleSpeed() {
    this.speed = this.speed === 1 ? 2 : 1;
    this.time.timeScale = this.speed;
    this.tweens.timeScale = this.speed;
    this.anims.globalTimeScale = this.speed;
    this.refreshSeals();
  }

  private skip() {
    if (this.finished) {
      this.finish(true);
      return;
    }
    this.time.removeAllEvents();
    this.tweens.killAll();
    this.time.paused = false;
    this.anims.resumeAll();
    this.round = this.log.rounds.length;
    this.showFrame(this.frames.at(-1));
    this.say(resultTitle(this.log, this.names));
    this.finish(true);
  }

  private replay() {
    this.anims.resumeAll();
    this.time.paused = false;
    this.scene.restart();
    this.finished = false;
    this.playing = true;
    this.round = 0;
  }

  // ------------------------------------------------------------------ header, narration, footer

  private paintHeader() {
    // HUD bar (WoodTable) at half art scale; its top runs off screen so only a HEADER-tall band shows.
    this.add.existing(new Patch(this, 'table', -6, HEADER - 94, this.w + 12, 94, 0.5)).setDepth(DEPTH_UI);
    const barW = Math.min(150, (this.w - 116) / 2);
    const sides: [SimSideId, number][] = [
      ['attacker', 12],
      ['defender', this.w - 12 - barW],
    ];
    for (const [side, x] of sides) {
      const name = kitText(this, side === 'attacker' ? x : x + barW, 20, this.names[side], {
        size: 14,
        bold: true,
        color: COLORS.cream,
        align: side === 'attacker' ? 'start' : 'end',
        stroke: '#2b2118',
      });
      // Names hang from the outer edge whatever their script.
      name.setOrigin(side === 'attacker' ? 0 : 1, 0.5).setDepth(DEPTH_UI + 1);
      if (name.width > barW) name.setScale(barW / name.width);
      const base = this.add.graphics().setDepth(DEPTH_UI + 1);
      base.fillStyle(0x3a2210, 1).fillRoundedRect(x, 40, barW, 12, 6);
      base.lineStyle(1.5, 0x1b1410, 1).strokeRoundedRect(x, 40, barW, 12, 6);
      const fill = this.add.graphics().setDepth(DEPTH_UI + 2);
      this.bars[side] = { fill, w: barW, x, y: 40 };
    }
    this.roundText = kitText(this, this.w / 2, 32, '', {
      size: 20,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }).setDepth(DEPTH_UI + 1);
    // Title ribbon: drawn at 30 px and shown at 0.45 so its words stay above 13 px.
    const title = kitBanner(
      this,
      this.w / 2,
      this.L.titleY,
      (this.w - 70) / 0.45,
      this.opts.title,
      BANNER[this.faction.defender],
      30,
    );
    title.setScale(0.45).setDepth(DEPTH_UI - 2);
    // A paper chip (docs/visual-language.md § Chip) at half art scale.
    const narr = new Patch(this, 'paper', 8, this.L.narrationY, this.w - 16, this.L.narrationH, 0.5);
    this.add.existing(narr).setDepth(DEPTH_UI);
    this.narration = kitText(this, this.w / 2, this.L.narrationY + this.L.narrationH / 2, '', {
      size: 14,
      bold: true,
      align: 'center',
      width: this.w - 48,
    }).setDepth(DEPTH_UI + 1);
  }

  private updateHeader(frame: Frame) {
    for (const side of ['attacker', 'defender'] as const) {
      const bar = this.bars[side];
      if (!bar) continue;
      const fillW = Math.max(0, (bar.w - 4) * frame.strength[side]);
      bar.fill.clear();
      if (fillW > 0) {
        bar.fill.fillStyle(this.tint[side], 1);
        // Each bar drains towards the middle of the screen.
        const x = side === 'attacker' ? bar.x + 2 : bar.x + bar.w - 2 - fillW;
        bar.fill.fillRoundedRect(x, bar.y + 1, fillW, 10, Math.min(5, fillW / 2));
      }
    }
    if (this.roundText)
      setKitText(this.roundText, frame.round === 0 ? 'استعداد' : `الجولة ${arDigits(frame.round)}`);
  }

  private say(text: string) {
    if (this.narration) setKitText(this.narration, text);
  }

  private paintFooter() {
    const top = this.h - FOOTER;
    this.add
      .existing(new Patch(this, 'table', -6, top, this.w + 12, Math.max(94, FOOTER + 8), 0.5))
      .setDepth(DEPTH_UI);
    const sealY = top + 34;
    const gap = Math.min(64, (this.w - 32) / 4);
    // Reading order from the right: close, play/pause, speed, skip.
    const n = this.opts.publicPage ? 3 : 4;
    const slots = Array.from({ length: n }, (_, k) => this.w / 2 + gap * ((n - 1) / 2 - k));
    let i = 0;
    if (!this.opts.publicPage)
      toolSeal(this, slots[i++] ?? 0, sealY, undefined, iconKey(ICON.close), undefined, () =>
        this.opts.onClose(),
      ).setDepth(DEPTH_UI + 1);
    this.playSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggle(), 'pause');
    this.speedSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggleSpeed(), '1x');
    this.sealAt(slots[i++] ?? 0, sealY, () => this.skip(), 'skip');
    this.refreshSeals();

    const btnY = top + 110;
    if (this.opts.publicPage) {
      const bw = Math.min(190, (this.w - 32) / 2);
      new KitButton(this, {
        x: this.w / 2 + bw / 2 + 4,
        y: btnY,
        w: bw,
        h: 80,
        label: 'افتح اللعبة',
        color: 'blue',
        onTap: () => this.opts.onOpenGame?.(),
      }).setDepth(DEPTH_UI + 1);
      new KitButton(this, {
        x: this.w / 2 - bw / 2 - 4,
        y: btnY,
        w: bw,
        h: 80,
        label: 'ابعتها للجروب',
        onTap: () => this.opts.onShare(),
      });
    } else {
      new KitButton(this, {
        x: this.w / 2,
        y: btnY,
        w: Math.min(300, this.w - 32),
        h: 80,
        label: 'ابعتها للجروب',
        onTap: () => this.opts.onShare(),
      }).setDepth(DEPTH_UI + 1);
    }
    for (const o of this.children.list) if (o instanceof KitButton) o.setDepth(DEPTH_UI + 1);
  }

  /** A round button (docs/visual-language.md) with a drawn glyph: play, pause, skip, replay or the speed. */
  private sealAt(x: number, y: number, onTap: () => void, glyph: SealGlyph): Phaser.GameObjects.Container {
    const seal = toolSeal(this, x, y, undefined, undefined, ' ', onTap).setDepth(DEPTH_UI + 1);
    const gr = this.add.graphics();
    const text = kitText(this, 0, -1, '', { size: 18, bold: true, color: COLORS.cream, align: 'center' });
    seal.add([gr, text]);
    seal.setData('glyph', { gr, text });
    this.paintSeal(seal, glyph);
    return seal;
  }

  private paintSeal(seal: Phaser.GameObjects.Container | undefined, glyph: SealGlyph) {
    const parts = seal?.getData('glyph') as
      { gr: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text } | undefined;
    if (!parts) return;
    const { gr, text } = parts;
    const P = (px: number, py: number) => new Phaser.Math.Vector2(px, py);
    gr.clear().fillStyle(0xf4ead2, 1).lineStyle(3, 0xf4ead2, 1);
    setKitText(text, glyph === '1x' ? `${arDigits(1)}×` : glyph === '2x' ? `${arDigits(2)}×` : '');
    if (glyph === 'play') gr.fillTriangle(-6, -9, -6, 8, 9, -0.5);
    else if (glyph === 'pause') gr.fillRect(-8, -8, 5, 16).fillRect(3, -8, 5, 16);
    else if (glyph === 'skip') {
      gr.fillTriangle(-10, -8, -10, 7, 0, -0.5).fillTriangle(0, -8, 0, 7, 9, -0.5);
      gr.fillRect(9, -8, 3, 15);
    } else if (glyph === 'replay') {
      gr.beginPath().arc(0, -1, 8, Phaser.Math.DegToRad(-60), Phaser.Math.DegToRad(240), false).strokePath();
      gr.fillPoints([P(3, -11), P(9, -6), P(2, -4)], true);
    }
  }

  private refreshSeals() {
    this.paintSeal(this.playSeal, this.finished ? 'replay' : this.playing ? 'pause' : 'play');
    this.paintSeal(this.speedSeal, this.speed === 1 ? '1x' : '2x');
  }

  // ------------------------------------------------------------------ result card

  private showResult(instant: boolean) {
    if (!this.sys.isActive()) return;
    for (const o of this.card) o.destroy();
    const { log, names } = this;
    const winner = log.summary.winner;
    const pw = Math.min(this.w - 24, 360);
    const ph = 318;
    const top = Math.max(HEADER + 46, (this.h - FOOTER - ph) / 2 + 20);
    const x0 = (this.w - pw) / 2;
    const dim = this.add
      .rectangle(0, HEADER, this.w, this.h - HEADER - FOOTER, COLORS.shade, 0.5)
      .setOrigin(0, 0);
    dim.setInteractive();
    const panel = kitPanel(this, x0, top, pw, ph, 'paper');
    const ribbon = kitBanner(
      this,
      this.w / 2,
      top - 2,
      Math.min(pw + 20, this.w - 8),
      resultTitle(log, names),
      BANNER[this.faction[winner]],
      26,
    );
    ribbon.setScale(0.8);
    const effect = kitText(this, this.w / 2, top + 66, effectLine(this.opts.effect, winner, this.opts.kind), {
      size: 15,
      bold: true,
      align: 'center',
      width: pw - 48,
      color: winner === 'attacker' && this.opts.kind === 'march' ? COLORS.bad : COLORS.ink,
    });
    const rows = (['attacker', 'defender'] as const).map((side, i) => {
      const l = losses(log, side);
      return kitRow(this, {
        x: x0 + 20,
        y: top + 94 + i * 62,
        w: pw - 40,
        title: names[side],
        subtitle: lossLine(l),
        value: `فاضل ${arDigits(l.left)}`,
      });
    });
    const bw = (pw - 52) / 2;
    const again = new KitButton(this, {
      x: x0 + pw - 20 - bw / 2,
      y: top + ph - 52,
      w: bw,
      h: 80,
      label: 'اتفرج تاني',
      color: 'grey',
      onTap: () => this.replay(),
    });
    const secondLabel = this.opts.onAgain ? 'جيش تاني' : this.opts.publicPage ? 'افتح اللعبة' : 'ارجع';
    const second = new KitButton(this, {
      x: x0 + 20 + bw / 2,
      y: top + ph - 52,
      w: bw,
      h: 80,
      label: secondLabel,
      color: 'blue',
      onTap: () =>
        this.opts.onAgain
          ? this.opts.onAgain()
          : this.opts.publicPage
            ? this.opts.onOpenGame?.()
            : this.opts.onClose(),
    });
    this.card = [dim, panel, ribbon, effect, ...rows, again, second];
    this.card.forEach((o, i) => (o as Phaser.GameObjects.Image).setDepth(DEPTH_UI + 10 + i));
    if (!this.reduced && !instant) {
      for (const o of this.card) (o as Phaser.GameObjects.Image).setAlpha(0);
      this.tweens.add({ targets: this.card, alpha: 1, duration: 220 });
    }
  }
}

export type { SquadFrame };
