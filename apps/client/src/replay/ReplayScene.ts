import Phaser from 'phaser';
import {
  SIEGE,
  FIELD_POSITIONS,
  cellKey,
  liveProgress,
  siegeHeat,
  type Side,
  type UnitId,
} from '@mamalik/shared';
import type { Placed } from '../kingdom/townLayout.ts';
import { paintTownFort, paintTownGround, TOWN_GRASS, townDepth } from '../kingdom/townArt.ts';
import { CELL, lookFor, WALL_FRAMES, type Point } from '../kingdom/townLayout.ts';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { kitText } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import {
  arrowTexture,
  buildingTexture,
  fxKey,
  loadTsAssets,
  registerTsAnimations,
  spriteForUnit,
  tilesetTexture,
  TS_FPS,
  UNIT_DEFS,
  unitTexture,
  type Faction,
  type SfxName,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { battleField, battleHeading, replayTerrain, squadSlots, type ReplayLog } from './presentation.ts';
import { PHASE_AR, ReplayHud } from './ReplayHud.ts';
import { paintScenery, type Swayer } from './scenery.ts';
import { arc, arcLift, figureCount, formation, hash01, SHOW, SIEGE_CREW, ticksPerSecond } from './show.ts';
import { replayAt, type ReplayState, type SquadState } from './state.ts';

type Art = ReturnType<typeof paintTownFort>;
type Sheet = { key: string; frames: number };
/** One drawn soldier. A squad is a block of these. */
type Fig = {
  img: Phaser.GameObjects.Image;
  ox: number;
  oy: number;
  phase: number;
  state: 'alive' | 'dying' | 'dead';
  dyingAt: number;
  x: number;
  y: number;
};
type Actor = {
  side: Side;
  unit: UnitId;
  figs: Fig[];
  label: Phaser.GameObjects.Text;
  prop?: Phaser.GameObjects.Image | undefined;
  idle: Sheet;
  run: Sheet;
  attack: Sheet;
  from: Point;
  to: Point;
  mounted: boolean;
  pose: Sheet;
  aim?: Point | undefined;
  flip: boolean;
  hurt: boolean;
  count: number;
  visible: boolean;
  falling: boolean;
  moving: boolean;
};
type Fort = {
  standing: Art;
  open: Art;
  rubble: Art;
  hp: Phaser.GameObjects.Rectangle;
  bar: Phaser.GameObjects.Rectangle;
  fire: Phaser.GameObjects.Sprite;
};
type Effect =
  | {
      kind: 'arrow';
      art: Phaser.GameObjects.Image;
      from: Actor | Point;
      to: Actor;
      index: number;
      of: number;
    }
  | { kind: 'rock'; art: Phaser.GameObjects.Image; from: Actor; to: Point }
  | { kind: 'dust'; art: Phaser.GameObjects.Image; frames: number }
  | { kind: 'retreat'; art: Phaser.GameObjects.Text; from: Actor };

type ReplayOptions = {
  title: string;
  publicPage: boolean;
  onClose: () => void;
  onDetails: () => void;
  /** Plan board: the battlefield as a still picture, no playback, no controls. */
  board?: boolean;
  /** A battle still running (M5 step 7): the log holds only what has happened, and the clock sets the pace. */
  live?: LiveOptions;
};

export interface LiveOptions {
  startedAt: number;
  endsAt: number;
  /** Server clock minus this device's clock, so every viewer sees the same moment. */
  offsetMs: number;
  /** The tick the server has served (the log holds events up to it). */
  tick: number;
  totalMinutes: number;
}

const FX_DEPTH = 5000;
const RED = 0xe35b42;
const BLUE = 0x5faafa;
const PURPLE = 0xbc7ce4;
const unitLook = (unit: UnitId) => (SIEGE_CREW.has(unit) ? 'pawn' : spriteForUnit(unit));
const show = (parts: Art, visible: boolean) => parts.forEach((p) => p.setVisible(visible));
const mix = Phaser.Math.Linear;
const FIGURE_SCALE: Record<TsUnit, number> = {
  warrior: 0.72,
  archer: 0.72,
  lancer: 0.5,
  monk: 0.72,
  pawn: 0.72,
};
const PROP_KEY = (unit: UnitId) => `prop:${unit}`;

function unitSheet(faction: Faction, unit: TsUnit, anim: string): Sheet {
  const spec: Readonly<Record<string, { frames: number }>> = UNIT_DEFS[unit].anims;
  return { key: unitTexture(faction, unit, anim as never), frames: spec[anim]?.frames ?? 1 };
}

export class ReplayScene extends AtlasScene {
  protected readonly actors = new Map<string, Actor>();
  private readonly forts = new Map<string, Fort>();
  private readonly fills: { art: Phaser.GameObjects.Rectangle; t: number }[] = [];
  private readonly traps: { art: Phaser.GameObjects.Image; t: number }[] = [];
  private readonly effects: Effect[] = [];
  private readonly sway: Swayer[] = [];
  private readonly factions: Record<Side, Faction>;
  private readonly hud: ReplayHud;
  private readonly rate: number;
  private readonly startStrength: Record<Side, number>;
  private heatArt?: Phaser.GameObjects.Graphics;
  protected state: ReplayState;
  private tick = 0;
  private playing = true;
  private fast = false;
  private heat = false;
  private detailsOpen = false;
  /** Animation clock in ms: runs while playing, so a paused battle holds still. */
  private clock = 0;
  private lastSound = new Map<SfxName, number>();
  private lastFollow = -1;
  private liveOpt: LiveOptions | undefined;
  private liveKnown = 0;
  private fitted = false;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    protected log: ReplayLog,
    private readonly placed: readonly Placed[],
    neutralDefender: boolean,
    options: ReplayOptions,
    protected readonly field = battleField(log),
  ) {
    super(host, dpr, field.size, field.size, field.width, field.height);
    this.state = replayAt(log, 0);
    this.playing = !options.board;
    if (options.live) {
      this.liveOpt = options.live;
      this.liveKnown = options.live.tick;
      this.tick = this.liveTarget();
      this.state = replayAt(log, this.tick);
    }
    this.rate = ticksPerSecond(log.endTick);
    this.startStrength = { attacker: 0, defender: 0 };
    for (const q of log.squads) this.startStrength[q.side] += q.count;
    this.factions = { attacker: 'red', defender: neutralDefender ? 'black' : 'blue' };
    this.hud = new ReplayHud(log, dpr, this.rate, this.startStrength, {
      ...options,
      onClose: () => {
        if (!this.detailsOpen) options.onClose();
      },
      onToggle: () => this.toggle(),
      onSpeed: () => (this.fast = !this.fast),
      onSkip: () => this.skip(),
      onHeat: () => {
        this.heat = !this.heat;
        this.drawHeat();
      },
      onDetails: () => {
        this.playing = false;
        this.detailsOpen = true;
        options.onDetails();
      },
      onSeek: (tick) => this.seek(tick),
      live: options.live
        ? { totalMinutes: options.live.totalMinutes, onNow: () => this.jumpNow() }
        : undefined,
      onZoom: (factor) => this.zoomBy(factor),
    });
  }

  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'units', 'buildings', 'terrain', 'fx'],
      factions: Object.values(this.factions),
      units: [...new Set(this.log.squads.map((s) => unitLook(s.unit)))],
      tilesets: [1],
    });
  }

  override create() {
    registerTsAnimations(this);
    super.create();
    this.zoomBy(0);
    this.fitted = true;
    if (this.boardMode()) return;
    this.scene.add('replay-hud', this.hud, true);
  }

  override zoomBy(factor: number) {
    if (this.fitted) this.lastTouch = performance.now();
    if (factor) super.zoomBy(factor);
    else if (this.log.field) this.frameRegion();
    else this.focus(...this.field.focus, this.minZoom);
  }

  protected override acceptsPointer(x: number, y: number) {
    return !this.hud.blocksPointer(x, y);
  }

  closeDetails() {
    this.detailsOpen = false;
  }

  protected tap(_x: number, _y: number) {}

  protected paint() {
    this.cameras.main.setBackgroundColor(TOWN_GRASS);
    const { size } = this.field;
    const ground = paintScenery(
      this,
      this.log.terrain,
      {
        x: this.field.focus[0],
        y: this.field.focus[1],
        w: Math.min(1400, this.field.width * 1.7),
        h: Math.min(1800, this.field.height * 1.5),
      },
      this.field.margin,
      [...this.log.squads, ...this.log.structures, ...(this.log.field?.positions ?? [])],
      !this.log.field,
    );
    this.sway.push(...ground.sway);
    if (this.game.renderer.type === Phaser.WEBGL) {
      this.add
        .tileSprite(-size, -size, size * 3, size * 3, tilesetTexture(1), WALL_FRAMES.grass)
        .setOrigin(0)
        .setTint(ground.tint)
        .setDepth(-1);
    }
    paintTownGround(this, this.field.margin, !this.log.field);
    this.paintLandmarks();
    this.paintForts();
    this.heatArt = this.add.graphics().setDepth(FX_DEPTH + 1);
    this.makeProps();
    this.log.squads.forEach((q) => this.addActor(q));
    this.applyState(false);
    this.animate();
  }

  private paintLandmarks() {
    if (this.log.field) {
      for (const post of this.log.field.positions) {
        const [x, y] = this.field.centre(post.col, post.row);
        this.add.ellipse(x, y, 62, 46, 0x263a22, 0.55).setStrokeStyle(2, 0xe3c482).setDepth(2);
        kitText(this, x, y + 30, FIELD_POSITIONS[post.kind].nameAr, {
          size: 25,
          bold: true,
          align: 'center',
          color: '#fff0ce',
          stroke: '#263a22',
        }).setDepth(2.1);
      }
      return;
    }
    const plots = this.placed.length ? this.placed : [{ ...SIEGE.castle, type: 'castle', level: 1 }];
    for (const plot of plots) {
      for (const art of lookFor(plot.type, plot.level, plot.size)?.pieces ?? []) {
        const [x, y] = this.field.origin(plot.col + art.x, plot.row + art.y);
        const key = art.building ? buildingTexture(this.factions.defender, art.building) : art.texture;
        if (key) {
          this.add
            .image(x, y, key, art.animated || art.fire ? 0 : undefined)
            .setOrigin(0.5, 0.9)
            .setScale(art.scale)
            .setFlipX(art.flip ?? false)
            .setTint(art.tint ?? 0xffffff)
            .setDepth(townDepth(y));
        }
      }
    }
  }

  private paintForts() {
    const faction = this.factions.defender;
    for (const structure of this.log.structures) {
      const [x, y] = this.field.origin(structure.col, structure.row);
      const depth = townDepth(y + CELL);
      const look = { ...structure, faction };
      const standing = paintTownFort(this, x, y, look);
      const open = structure.kind === 'gate' ? paintTownFort(this, x, y, { ...look, open: true }) : [];
      const rubble = paintTownFort(this, x, y, { ...look, broken: true });
      const bar = this.add.rectangle(x + 32, y + 60, 50, 7, 0x37271e).setDepth(depth + 0.2);
      const hp = this.add
        .rectangle(x + 9, y + 60, 46, 3, 0x9acd72)
        .setOrigin(0, 0.5)
        .setDepth(depth + 0.3);
      const fire = this.add
        .sprite(x + 32, y + 30, fxKey('fire2'))
        .setDepth(depth + 0.4)
        .setVisible(false);
      fire.play(fxKey('fire2'));
      this.forts.set(cellKey(structure.col, structure.row), { standing, open, rubble, hp, bar, fire });
    }
    const terrain = replayTerrain(this.log);
    for (const piece of terrain.pieces) {
      const [x, y] = this.field.origin(piece.col, piece.row);
      const key = cellKey(piece.col, piece.row);
      if (piece.kind !== 'moat') {
        const art = this.add
          .image(x + CELL / 2, y + CELL / 2, piece.kind === 'oil' ? 'ts:tool:4' : 'ts:stump:3')
          .setScale(0.65)
          .setTint(piece.kind === 'oil' ? 0xcd9ade : 0x91706d)
          .setDepth(2.4);
        this.traps.push({ art, t: terrain.revealedAt.get(key) ?? 0 });
        continue;
      }
      paintTownFort(this, x, y, { ...piece, faction });
      const filled = terrain.filledAt.get(key);
      if (filled !== undefined) {
        const art = this.add.rectangle(x, y, CELL, CELL, 0xd2b27a).setOrigin(0).setDepth(2.3);
        this.fills.push({ art, t: filled });
      }
    }
  }

  /** Little drawn siege engines (no art pack has them): a ram on a cart, a catapult, a ladder. */
  private makeProps() {
    const draw = (unit: UnitId, w: number, h: number, paint: (g: Phaser.GameObjects.Graphics) => void) => {
      if (this.textures.exists(PROP_KEY(unit))) return;
      const g = this.add.graphics();
      paint(g);
      g.generateTexture(PROP_KEY(unit), w, h);
      g.destroy();
    };
    const wood = 0x7a5230;
    const dark = 0x3b2616;
    draw('ram', 64, 34, (g) => {
      g.fillStyle(dark).fillRect(6, 4, 38, 4).fillRect(6, 4, 4, 18).fillRect(40, 4, 4, 18);
      g.fillStyle(0xa8793f).fillRect(2, 11, 56, 9);
      g.fillStyle(0xaab2ba).fillRect(54, 9, 9, 13);
      g.fillStyle(dark).fillCircle(14, 27, 6).fillCircle(38, 27, 6);
      g.fillStyle(wood).fillCircle(14, 27, 3).fillCircle(38, 27, 3);
    });
    draw('catapult', 56, 48, (g) => {
      g.fillStyle(wood).fillRect(4, 30, 40, 7);
      g.fillStyle(dark).fillRect(10, 14, 5, 18).fillRect(32, 14, 5, 18);
      g.lineStyle(5, 0xa8793f).lineBetween(8, 36, 42, 8);
      g.fillStyle(0x5a4a3c).fillCircle(44, 8, 6);
      g.fillStyle(dark).fillCircle(12, 41, 6).fillCircle(36, 41, 6);
    });
    draw('ladders', 56, 22, (g) => {
      g.fillStyle(0xa8793f).fillRect(0, 3, 56, 3).fillRect(0, 16, 56, 3);
      g.fillStyle(wood);
      for (let x = 4; x < 56; x += 8) g.fillRect(x, 3, 3, 16);
    });
  }

  /** Board mode has no events and no playback; the scene still draws the ground, walls and squads. */
  protected boardMode(): boolean {
    return false;
  }

  /** Swap in a new still log (the plan changed): squads are redrawn where the plan puts them, the ground stays. */
  protected refreshBoard(log: ReplayLog) {
    for (const actor of this.actors.values()) {
      actor.figs.forEach((f) => f.img.destroy());
      actor.label.destroy();
      actor.prop?.destroy();
    }
    this.actors.clear();
    this.log = log;
    this.state = replayAt(log, 0);
    log.squads.forEach((q) => this.addActor(q));
    this.applyState(false);
    this.animate();
  }

  protected addActor(q: Pick<SquadState, 'id' | 'side' | 'unit' | 'count' | 'role'>) {
    const faction = this.factions[q.side];
    const unit = unitLook(q.unit);
    const idle = unitSheet(faction, unit, unit === 'pawn' ? 'idleHammer' : 'idle');
    const run = unitSheet(faction, unit, unit === 'pawn' ? 'runHammer' : 'run');
    const attack = unitSheet(
      faction,
      unit,
      unit === 'pawn' ? 'hammer' : unit === 'archer' ? 'shoot' : 'attack',
    );
    const n = figureCount(q.unit, q.count);
    const spacing = q.role === 'wall' || q.role === 'gate' ? SHOW.wallSpacing : SHOW.spacing;
    const slots = formation(n, SIEGE_CREW.has(q.unit) ? 28 : spacing, q.id);
    const figs: Fig[] = slots.map(([ox, oy], i) => ({
      img: this.add
        .image(0, 0, idle.key, 0)
        .setOrigin(0.5, unit === 'lancer' ? 0.58 : unit === 'pawn' ? 0.66 : 0.7)
        .setScale(FIGURE_SCALE[unit]),
      ox: SIEGE_CREW.has(q.unit) ? ox - 24 : ox,
      oy,
      phase: hash01(q.id, 500 + i),
      state: 'alive',
      dyingAt: 0,
      x: 0,
      y: 0,
    }));
    const label = kitText(this, 0, 0, '', {
      size: this.log.field ? 14 : 17,
      bold: true,
      align: 'center',
      color: '#fff2d4',
      stroke: '#32271d',
    });
    const prop = SIEGE_CREW.has(q.unit)
      ? this.add.image(0, 0, PROP_KEY(q.unit)).setOrigin(0.5, 0.8)
      : undefined;
    this.actors.set(q.id, {
      side: q.side,
      unit: q.unit,
      figs,
      label,
      prop,
      idle,
      run,
      attack,
      from: [0, 0],
      to: [0, 0],
      mounted: false,
      pose: idle,
      flip: false,
      hurt: false,
      count: q.count,
      visible: false,
      falling: false,
      moving: false,
    });
  }

  protected applyState(live: boolean) {
    const { state } = this;
    const standing = new Map(
      state.pieces.filter((p) => !p.destroyed && p.hp > 0).map((p) => [cellKey(p.col, p.row), p.kind]),
    );
    for (const piece of state.pieces) {
      const fort = this.forts.get(cellKey(piece.col, piece.row));
      if (!fort) continue;
      const broken = piece.destroyed || piece.hp <= 0;
      const open = piece.kind === 'gate' && piece.openUntil >= state.tick;
      const share = Phaser.Math.Clamp(piece.hp / Math.max(1, piece.maxHp), 0, 1);
      show(fort.standing, !broken && !open);
      show(fort.open, !broken && open);
      show(fort.rubble, broken);
      fort.bar.setVisible(!broken && share < 1);
      fort.hp
        .setVisible(fort.bar.visible)
        .setScale(share, 1)
        .setFillStyle(share > 0.5 ? 0xadcc6d : RED);
      // A cracked wall starts to smoke; a fallen one burns.
      fort.fire.setVisible(broken || share < 0.5).setScale(broken ? 0.9 : 0.5);
    }
    for (const fill of this.fills) fill.art.setVisible(state.tick >= fill.t);
    for (const trap of this.traps) trap.art.setVisible(state.tick >= trap.t);
    const lost = new Set(state.now.flatMap((e) => (e.type === 'squad_lost' ? [e.squad] : [])));
    const slots = squadSlots(state.squads, lost);
    for (const q of state.squads) {
      const actor = this.actors.get(q.id);
      if (!actor) continue;
      const moving = q.movedAt === state.tick;
      const [dx, dy] = slots.get(q.id) ?? [0, 0];
      const mounted = (c: number, r: number) => (q.role === 'wall' ? standing.get(cellKey(c, r)) : undefined);
      const position = (c: number, r: number): Point => {
        const [x, y] = this.field.centre(c, r);
        const post = mounted(c, r);
        return [x + dx, y + dy - (post === 'tower' ? 34 : post ? 12 : 0)];
      };
      actor.to = position(q.col, q.row);
      actor.from = moving ? position(q.fromCol, q.fromRow) : actor.to;
      actor.moving = moving;
      actor.mounted = mounted(q.col, q.row) !== undefined;
      actor.aim = undefined;
      actor.hurt = false;
      actor.pose = moving ? actor.run : actor.idle;
      actor.falling = lost.has(q.id);
      const heading = q.col - q.fromCol || battleHeading(this.log.side, q.side === 'attacker')[0];
      actor.flip = heading < 0;
      actor.visible = q.visible || actor.falling;
      this.settleFigures(actor, q, live);
      actor.count = q.count;
      actor.label.setVisible(q.visible).setText(String(q.count));
    }
    this.setEffects(live);
    this.drawHeat();
  }

  /** Make the number of standing soldiers match the squad's head count; soldiers that just fell drop to the ground. */
  private settleFigures(actor: Actor, q: SquadState, live: boolean) {
    const keep = q.visible ? figureCount(q.unit, q.count) : 0;
    if (live && q.count < actor.count && q.visible) this.floater(actor.to, `-${actor.count - q.count}`);
    actor.figs.forEach((fig, i) => {
      if (i < keep) fig.state = 'alive';
      else if (fig.state === 'alive' && live && actor.visible) {
        fig.state = 'dying';
        fig.dyingAt = this.clock;
      } else if (!(fig.state === 'dying' && live)) fig.state = 'dead';
    });
  }

  private floater([x, y]: Point, text: string) {
    const art = kitText(this, x, y - 30, text, {
      size: 24,
      bold: true,
      align: 'center',
      color: '#ffb199',
      stroke: '#3a1a14',
    }).setDepth(FX_DEPTH + 2);
    this.tweens.add({
      targets: art,
      y: y - 78,
      alpha: 0,
      duration: SHOW.floaterMs,
      ease: 'Cubic.easeOut',
      onComplete: () => art.destroy(),
    });
  }

  private attack(id: string | undefined, point: Point) {
    const actor = id === undefined ? undefined : this.actors.get(id);
    if (actor && !actor.falling) {
      actor.aim = point;
      actor.pose = actor.attack;
    }
    return actor;
  }

  private setEffects(live: boolean) {
    for (const effect of this.effects) effect.art.destroy();
    this.effects.length = 0;
    const volley = new Set<string>();
    for (const e of this.state.now) {
      if (e.type === 'shoot' || e.type === 'melee') {
        const target = this.actors.get(e.target);
        if (!target) continue;
        if (e.damage > 0) target.hurt = true;
        const actor = this.attack(e.squad, target.to);
        if (e.type === 'melee') {
          this.dust(target.to, 'dust1', 0.7);
          continue;
        }
        if (!e.tower && !actor) continue;
        let from: Actor | Point;
        if (e.tower) {
          const [x, y] = this.field.centre(e.tower.col, e.tower.row);
          from = [x, y - 48];
        } else if (actor) from = actor;
        else continue;
        const shooters =
          'figs' in from ? from.figs.filter((f) => f.state === 'alive').length : SHOW.arrowsPerVolley;
        const n = Math.max(2, Math.min(SHOW.arrowsPerVolley, shooters));
        const id = `${e.squad ?? 'tower'}>${e.target}`;
        if (volley.has(id)) continue;
        volley.add(id);
        for (let i = 0; i < n; i++) {
          const art = this.add
            .image(0, 0, arrowTexture(this.factions[actor?.side ?? 'defender']))
            .setScale(0.8)
            .setDepth(FX_DEPTH)
            .setVisible(false);
          this.effects.push({ kind: 'arrow', art, from, to: target, index: i, of: n });
        }
      } else if (
        e.type === 'wall_hit' ||
        e.type === 'ladder' ||
        e.type === 'moat_filled' ||
        e.type === 'gate_open'
      ) {
        const point = this.field.centre(e.col, e.row);
        const actor = this.attack(e.squad, point);
        if (e.type === 'wall_hit' && actor?.unit === 'catapult') {
          const art = this.add.image(0, 0, 'ts:rock:2').setScale(0.38).setDepth(FX_DEPTH).setVisible(false);
          this.effects.push({ kind: 'rock', art, from: actor, to: point });
        }
        if (
          e.type !== 'wall_hit' ||
          !this.state.now.some((hit) => hit.type === 'breach' && hit.col === e.col && hit.row === e.row)
        )
          this.dust(point, 'dust1', 0.85);
      } else if (e.type === 'breach' || e.type === 'trap') {
        const point = this.field.centre(e.col, e.row);
        if (e.type === 'breach') this.dust(point, 'explosion1', 1.3);
        this.dust(
          point,
          e.type === 'breach' ? 'dust2' : 'dust1',
          e.type === 'breach' ? 1.9 : 1.2,
          e.type === 'trap' ? (e.kind === 'oil' ? 0xffaa68 : 0xe5bcff) : 0xffffff,
        );
        if (e.type === 'trap') {
          const target = this.actors.get(e.squad);
          if (target) target.hurt = true;
        }
      } else if (e.type === 'retreat') {
        for (const actor of this.actors.values()) {
          if (!actor.label.visible || actor.side !== (e.side ?? 'attacker')) continue;
          const art = kitText(this, 0, 0, '↶', {
            size: 40,
            bold: true,
            align: 'center',
            color: '#ffdeb0',
            stroke: '#34241e',
          }).setDepth(FX_DEPTH);
          this.effects.push({ kind: 'retreat', art, from: actor });
        }
      }
    }
    if (live) this.dustTrails();
  }

  /** Soldiers on the move kick up a little dust. */
  private dustTrails() {
    for (const actor of this.actors.values()) {
      if (!actor.moving || !actor.visible || actor.mounted) continue;
      this.dust(actor.from, 'dust1', 0.45);
    }
  }

  private dust([x, y]: Point, name: 'dust1' | 'dust2' | 'explosion1', scale: number, tint = 0xffffff) {
    const art = this.add
      .image(x, y - 10, fxKey(name), 0)
      .setDepth(FX_DEPTH)
      .setScale(scale)
      .setTint(tint);
    this.effects.push({ kind: 'dust', art, frames: name === 'dust1' ? 8 : name === 'dust2' ? 10 : 8 });
  }

  private drawHeat() {
    const art = this.heatArt?.clear();
    if (!this.heat || !art) return;
    for (const cell of siegeHeat(this.log, this.state.tick)) {
      const [x, y] = this.field.origin(cell.col, cell.row);
      const color = cell.trapDamage ? PURPLE : cell.towerDamage ? BLUE : RED;
      art.fillStyle(color, cell.breached ? 0.45 : 0.24).fillRect(x, y, CELL, CELL);
      art.lineStyle(3, color, 0.9).strokeRect(x + 1, y + 1, CELL - 2, CELL - 2);
      for (let i = 0; i < Math.min(cell.towerKills, 7); i++) art.fillCircle(x + 8 + 8 * i, y + 8, 3);
    }
  }

  private sfx(name: SfxName, gapMs = 350) {
    const last = this.lastSound.get(name) ?? -1e9;
    if (performance.now() - last < gapMs) return;
    this.lastSound.set(name, performance.now());
    play(name);
  }

  private showImpact() {
    const { now } = this.state;
    const breach = now.find((e) => e.type === 'breach');
    const heavy = breach ?? now.find((e) => e.type === 'wall_hit' || e.type === 'trap');
    const hit = now.find((e) => (e.type === 'melee' || e.type === 'shoot') && e.damage > 0);
    if (now.some((e) => e.type === 'melee')) this.sfx('slash');
    if (now.some((e) => e.type === 'shoot')) this.sfx('draw');
    for (const e of now) {
      if (e.type === 'phase' && e.t > 0 && e.phase !== 'result') {
        this.hud.banner(PHASE_AR[e.phase], 0xf4d37a);
        this.sfx(e.phase === 'approach' ? 'march' : 'arrival', 800);
      } else if (e.type === 'retreat') this.hud.banner('انسحاب!', 0xffb199);
      else if (e.type === 'breach') this.hud.banner('انهيار السور!', 0xff9b58);
      else if (e.type === 'squad_lost')
        this.hud.banner(e.side === 'attacker' ? 'فرقة مهاجمة اتبادت' : 'فرقة مدافعة سقطت', 0xe8d6b4, 0.7);
      else if (e.type === 'end') {
        this.hud.banner(this.log.outcome === 'attacker_won' ? 'انتصر المهاجم' : 'صمد المدافع', 0xffe49a, 1.2);
        this.sfx(this.log.outcome === 'attacker_won' ? 'win' : 'lose', 1500);
      }
    }
    if (!heavy && !hit) return;
    this.sfx(heavy ? 'hitHeavy' : 'hit', 260);
    const point =
      heavy && 'col' in heavy
        ? this.field.centre(heavy.col, heavy.row)
        : hit && 'target' in hit
          ? this.actors.get(hit.target)?.to
          : undefined;
    if (point) this.sparks(point[0], point[1] - 14, FX_DEPTH, heavy ? 0xff9b58 : 0xf6ca73, !!breach);
  }

  /** Frame only occupied ground, with a cell of breathing room for sprites and labels. */
  private frameRegion() {
    const points = [...this.log.structures, ...(this.log.field?.moat ?? [])].map((p) =>
      this.field.centre(p.col, p.row),
    );
    for (const actor of this.actors.values()) if (actor.visible) points.push(actor.to);
    if (!points.length) points.push(this.field.focus);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const insets = this.hud.fieldInsets();
    const height = Math.max(1, this.view.height - insets.top - insets.bottom);
    const pad = 1.75 * CELL;
    const zoom = Math.max(
      this.minZoom,
      Math.min(this.view.width / (right - left + pad), height / (bottom - top + pad), 1.25),
    );
    this.focus((left + right) / 2, (top + bottom) / 2 + (insets.bottom - insets.top) / (2 * zoom), zoom);
  }

  /** The capital camera drifts to the action; region replays keep the fort and both armies in view. */
  private follow() {
    if (!this.fitted || performance.now() - this.lastTouch < SHOW.handsOffMs) return;
    if (this.log.field) {
      this.frameRegion();
      return;
    }
    if (this.state.ended) {
      this.focus(...this.field.focus, this.minZoom * 1.3);
      return;
    }
    const points: Point[] = [];
    for (const e of this.state.now) {
      if ('squad' in e && e.squad) {
        const a = this.actors.get(e.squad);
        if (a) points.push(a.to);
      }
      if ('target' in e) {
        const a = this.actors.get(e.target);
        if (a) points.push(a.to);
      }
      if ('col' in e && 'row' in e) points.push(this.field.centre(e.col, e.row));
    }
    if (!points.length) {
      // Quiet moment: frame the attackers and what they are walking toward.
      const attackers = [...this.actors.values()].filter((a) => a.side === 'attacker' && a.visible);
      const goals = this.log.structures.length
        ? this.log.structures.map((p) => this.field.centre(p.col, p.row))
        : [this.field.focus];
      for (const a of attackers) points.push(a.to);
      for (const g of goals) points.push(g);
      if (!attackers.length) points.length = 0;
    }
    if (!points.length) return;
    const x = points.reduce((s, p) => s + p[0], 0) / points.length;
    const y = points.reduce((s, p) => s + p[1], 0) / points.length;
    const big = this.state.now.some((e) => e.type === 'breach');
    this.focus(x, y, this.minZoom * SHOW.followZoom * (big ? 1.25 : 1));
  }

  private setTick(tick: number, live: boolean) {
    this.tick = tick;
    if (this.state.tick === Math.min(this.log.endTick, Math.floor(tick))) return;
    this.state = replayAt(this.log, tick);
    this.applyState(live);
    if (live) {
      this.showImpact();
      this.follow();
    }
  }

  /** Where the live battle is now, in log ticks (never beyond what the server has told us). */
  private liveTarget(): number {
    const o = this.liveOpt;
    if (!o) return this.log.endTick;
    const progress = liveProgress(o.startedAt, o.endsAt, Date.now() + o.offsetMs);
    return Math.min(progress * this.log.endTick, this.liveKnown + 0.99);
  }

  /** "Jump to now": the live frontier, and keep following it. */
  private jumpNow() {
    if (this.detailsOpen || !this.liveOpt) return;
    this.playing = true;
    this.setTick(this.liveTarget(), false);
  }

  /** A newer slice of the log arrived (or the whole of it, when the battle is over). */
  setLiveLog(log: ReplayLog, tick: number, done: boolean) {
    const grew = log.events.length > this.log.events.length;
    this.log = log;
    this.liveKnown = tick;
    if (done) {
      this.liveOpt = undefined;
      this.hud.endLive(log);
    }
    if (grew || done) {
      this.state = replayAt(this.log, this.tick);
      this.applyState(false);
    }
  }

  private seek(tick: number) {
    if (this.detailsOpen) return;
    this.playing = false;
    this.setTick(this.liveOpt ? Math.min(tick, this.liveTarget()) : tick, false);
  }

  private skip() {
    if (this.detailsOpen) return;
    if (this.liveOpt) return this.jumpNow();
    this.playing = false;
    this.setTick(this.log.endTick, false);
    this.hud.banner(this.log.outcome === 'attacker_won' ? 'انتصر المهاجم' : 'صمد المدافع', 0xffe49a, 1.2);
    this.lastTouch = -1e9;
    this.follow();
  }

  private toggle() {
    if (this.detailsOpen) return;
    if (!this.liveOpt && !this.playing && this.tick >= this.log.endTick) this.setTick(0, false);
    this.playing = !this.playing;
  }

  override update(time: number, delta: number) {
    if (this.playing && this.liveOpt) {
      // Catch up to the clock at replay pace, then ride it.
      const step = Math.min(delta, 100);
      this.clock += step;
      const target = this.liveTarget();
      const behind = target - this.tick;
      const speed = this.rate * (this.fast ? 2 : 1) * (behind > 30 ? 3 : 1);
      const next = behind > 1 ? Math.min(target, this.tick + (step * speed) / 1000) : target;
      this.setTick(Math.max(this.tick, next), true);
    } else if (this.playing) {
      // Give the final logged tick time to finish its action before offering a restart.
      const stop = this.log.endTick + 1;
      const step = Math.min(delta, 100);
      this.clock += step;
      this.setTick(Math.min(stop, this.tick + (step * this.rate * (this.fast ? 2 : 1)) / 1000), true);
      if (this.tick >= stop) this.playing = false;
    }
    super.update(time, delta);
    this.hud.setFrame(
      this.state,
      this.tick,
      this.playing,
      this.fast,
      this.heat,
      this.liveOpt ? this.liveTarget() : undefined,
    );
  }

  protected override animate() {
    const elapsed = Phaser.Math.Clamp(this.tick - this.state.tick, 0, 1);
    const progress = this.reduced ? 1 : elapsed;
    const clock = this.clock;
    const runFrame = Math.floor((clock * TS_FPS) / 1000);
    for (const s of this.sway) {
      if (!this.reduced) s.art.setFrame(Math.floor(clock / 120 + s.phase * s.frames) % s.frames);
    }
    for (const actor of this.actors.values()) {
      let shown = false;
      const x = mix(actor.from[0], actor.to[0], progress);
      const y = mix(actor.from[1], actor.to[1], progress);
      const { pose, label, aim } = actor;
      const attacking = pose === actor.attack;
      const dirX = aim ? aim[0] - x : 0;
      const dirY = aim ? aim[1] - y : 0;
      const dist = Math.max(1, Math.hypot(dirX, dirY));
      const flip = aim && Math.abs(dirX) > 2 ? dirX < 0 : actor.flip;
      for (const fig of actor.figs) {
        const { img } = fig;
        if (fig.state === 'dead' || !actor.visible) {
          img.setVisible(false);
          continue;
        }
        shown = true;
        const fall = fig.state === 'dying' ? Phaser.Math.Clamp((clock - fig.dyingAt) / SHOW.fallMs, 0, 1) : 0;
        if (fig.state === 'dying' && fall >= 1) fig.state = 'dead';
        // Charging soldiers lean into the clash in staggered pulses; marching ones bob together.
        const swing = attacking && !this.reduced ? Math.sin(Math.PI * ((progress + fig.phase * 0.5) % 1)) : 0;
        const lunge = swing * (7 + 6 * fig.phase);
        const bob = actor.moving && !this.reduced ? Math.abs(Math.sin((clock / 1000) * 11)) * 3 : 0;
        const fx = x + fig.ox + (dirX / dist) * lunge;
        const fy = y + fig.oy + (dirY / dist) * lunge * 0.6 - bob + 11 * fall;
        fig.x = fx;
        fig.y = fy;
        const frameCount = attacking ? actor.attack.frames : pose.frames;
        const frame = this.reduced
          ? Math.floor(frameCount / 2)
          : attacking
            ? Math.min(frameCount - 1, Math.floor(((progress + fig.phase * 0.35) % 1) * frameCount))
            : actor.moving
              ? runFrame % frameCount
              : (runFrame + Math.floor(fig.phase * frameCount)) % frameCount;
        if (img.texture.key !== pose.key || Number(img.frame.name) !== frame) img.setTexture(pose.key, frame);
        img
          .setVisible(true)
          .setFlipX(flip)
          .setPosition(fx, fy)
          .setDepth(townDepth(actor.mounted ? actor.to[1] + 75 : fy))
          .setAngle(fall * (flip ? -86 : 86))
          .setAlpha(1 - Math.max(0, fall - 0.55) * 2.2);
        if (actor.hurt && progress < 0.12 && !this.reduced)
          img.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        else img.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
      }
      if (actor.prop) {
        const lungeProp = attacking ? Math.sin(Math.PI * progress) * 12 : 0;
        actor.prop
          .setVisible(actor.visible && shown)
          .setFlipX(flip)
          .setPosition(x + (flip ? -20 : 20) + (dirX / dist) * lungeProp, y + 8)
          .setDepth(townDepth(y + 5));
      }
      label.setVisible(actor.visible && shown && label.text !== '');
      label.setPosition(x, y - 30).setDepth(townDepth(y) + 900);
      if (this.log.field) label.setScale(1 / this.zoom);
    }
    for (const effect of this.effects) {
      if (effect.kind === 'arrow') {
        const { art, from, to, index } = effect;
        const shooter = 'figs' in from ? alive(from, index) : undefined;
        const start: Point = shooter
          ? [shooter.x, shooter.y - 22]
          : 'figs' in from
            ? [from.to[0], from.to[1] - 22]
            : from;
        const victim = alive(to, index * 3 + 2);
        const end: Point = victim ? [victim.x, victim.y - 14] : [to.to[0], to.to[1] - 14];
        const t = this.reduced ? 0.8 : (progress - index * SHOW.arrowStagger) / SHOW.arrowFlight;
        const flying = t >= 0 && t < 1;
        const p = arc(start, end, t, arcLift(Math.hypot(end[0] - start[0], end[1] - start[1])));
        art.setVisible(flying).setPosition(p.x, p.y).setRotation(p.angle);
      } else if (effect.kind === 'rock') {
        const { art, from, to } = effect;
        const t = this.reduced ? 0.8 : progress / 0.75;
        const start: Point = [from.to[0], from.to[1] - 24];
        const p = arc(start, to, t, arcLift(Math.hypot(to[0] - start[0], to[1] - start[1])) + 22);
        art
          .setVisible(t >= 0 && t < 1)
          .setPosition(p.x, p.y)
          .setRotation(t * 8);
      } else if (effect.kind === 'dust') {
        const frame = this.reduced ? 3 : Math.min(effect.frames - 1, Math.floor(progress * effect.frames));
        effect.art.setFrame(frame).setAlpha(this.reduced ? 0.65 : 1 - progress * 0.8);
      } else {
        const from = effect.from.figs.find((f) => f.state === 'alive');
        effect.art.setPosition(from?.x ?? effect.from.to[0], (from?.y ?? effect.from.to[1]) - 54);
      }
    }
  }
}

/** The i-th standing soldier of a squad, wrapping around; undefined when none is left. */
function alive(actor: Actor, i: number): Fig | undefined {
  const standing = actor.figs.filter((f) => f.state !== 'dead');
  return standing.length ? standing[(i * 5 + 1) % standing.length] : undefined;
}
