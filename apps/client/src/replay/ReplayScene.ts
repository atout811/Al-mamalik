import Phaser from 'phaser';
import { SIEGE, FIELD_POSITIONS, cellKey, siegeHeat, type Side, type UnitId } from '@mamalik/shared';
import type { Placed } from '../kingdom/layout.ts';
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
  spriteForUnit,
  tilesetTexture,
  TS_FPS,
  UNIT_DEFS,
  unitTexture,
  type Faction,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { battleField, battleHeading, replayTerrain, squadSlots, type ReplayLog } from './presentation.ts';
import { ReplayHud, TICKS_PER_SECOND } from './ReplayHud.ts';
import { replayAt, type ReplayState, type SquadState } from './state.ts';

type Art = ReturnType<typeof paintTownFort>;
type Sheet = { key: string; frames: number };
type Actor = {
  side: Side;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  idle: Sheet;
  run: Sheet;
  attack: Sheet;
  from: Point;
  to: Point;
  mounted: boolean;
  pose: Sheet;
  aim?: Point | undefined;
  falling: boolean;
};
type Fort = {
  standing: Art;
  open: Art;
  rubble: Art;
  hp: Phaser.GameObjects.Rectangle;
  bar: Phaser.GameObjects.Rectangle;
};
type Effect =
  | { kind: 'arrow'; art: Phaser.GameObjects.Image; from: Actor | Point; to: Actor }
  | { kind: 'dust'; art: Phaser.GameObjects.Image; frames: number }
  | { kind: 'retreat'; art: Phaser.GameObjects.Text; from: Actor };

type ReplayOptions = {
  title: string;
  publicPage: boolean;
  onClose: () => void;
  onDetails: () => void;
};

const FX_DEPTH = 5000;
const RED = 0xe35b42;
const BLUE = 0x5faafa;
const PURPLE = 0xbc7ce4;
const siegeCrew = new Set<UnitId>(['ram', 'catapult', 'ladders', 'digger']);
const unitLook = (unit: UnitId) => (siegeCrew.has(unit) ? 'pawn' : spriteForUnit(unit));
const show = (parts: Art, visible: boolean) => parts.forEach((p) => p.setVisible(visible));
const mix = Phaser.Math.Linear;

function unitSheet(faction: Faction, unit: TsUnit, anim: string): Sheet {
  const spec: Readonly<Record<string, { frames: number }>> = UNIT_DEFS[unit].anims;
  return { key: unitTexture(faction, unit, anim as never), frames: spec[anim]?.frames ?? 1 };
}

export class ReplayScene extends AtlasScene {
  private readonly actors = new Map<string, Actor>();
  private readonly forts = new Map<string, Fort>();
  private readonly fills: { art: Phaser.GameObjects.Rectangle; t: number }[] = [];
  private readonly traps: { art: Phaser.GameObjects.Image; t: number }[] = [];
  private readonly effects: Effect[] = [];
  private readonly factions: Record<Side, Faction>;
  private readonly hud: ReplayHud;
  private heatArt?: Phaser.GameObjects.Graphics;
  private state: ReplayState;
  private tick = 0;
  private playing = true;
  private fast = false;
  private heat = false;
  private detailsOpen = false;
  private drawnTick = -1;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private readonly log: ReplayLog,
    private readonly placed: readonly Placed[],
    neutralDefender: boolean,
    options: ReplayOptions,
    private readonly field = battleField(log),
  ) {
    super(host, dpr, field.size, field.size, field.width, field.height);
    this.state = replayAt(log, 0);
    this.factions = { attacker: 'red', defender: neutralDefender ? 'black' : 'blue' };
    this.hud = new ReplayHud(log, dpr, {
      ...options,
      onClose: () => {
        if (!this.detailsOpen) options.onClose();
      },
      onToggle: () => this.toggle(),
      onSpeed: () => (this.fast = !this.fast),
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
    super.create();
    this.zoomBy(0);
    this.scene.add('replay-hud', this.hud, true);
  }

  override zoomBy(factor: number) {
    if (factor) super.zoomBy(factor);
    else this.focus(...this.field.focus, this.minZoom);
  }

  protected override acceptsPointer(x: number, y: number) {
    return !this.hud.blocksPointer(x, y);
  }

  closeDetails() {
    this.detailsOpen = false;
  }

  protected tap() {}

  protected paint() {
    this.cameras.main.setBackgroundColor(TOWN_GRASS);
    const { size } = this.field;
    if (this.game.renderer.type === Phaser.WEBGL) {
      this.add
        .tileSprite(-size, -size, size * 3, size * 3, tilesetTexture(1), WALL_FRAMES.grass)
        .setOrigin(0)
        .setDepth(-1);
    }
    paintTownGround(this, this.field.margin, !this.log.field);
    this.paintLandmarks();
    this.paintForts();
    this.heatArt = this.add.graphics().setDepth(FX_DEPTH + 1);
    this.log.squads.forEach((q) => this.addActor(q));
    this.applyState();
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
      this.forts.set(cellKey(structure.col, structure.row), { standing, open, rubble, hp, bar });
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

  private addActor(q: Pick<SquadState, 'id' | 'side' | 'unit'>) {
    const faction = this.factions[q.side];
    const unit = unitLook(q.unit);
    const idle = unitSheet(faction, unit, unit === 'pawn' ? 'idleHammer' : 'idle');
    const run = unitSheet(faction, unit, unit === 'pawn' ? 'runHammer' : 'run');
    const attack = unitSheet(
      faction,
      unit,
      unit === 'pawn' ? 'hammer' : unit === 'archer' ? 'shoot' : 'attack',
    );
    const sprite = this.add
      .image(0, 0, idle.key, 0)
      .setOrigin(0.5, unit === 'lancer' ? 0.58 : unit === 'pawn' ? 0.66 : 0.7)
      .setScale(unit === 'lancer' ? 0.9 : 1.15);
    const label = kitText(this, 0, 0, '', {
      size: 22,
      bold: true,
      align: 'center',
      color: '#fff2d4',
      stroke: '#32271d',
    });
    this.actors.set(q.id, {
      side: q.side,
      sprite,
      label,
      idle,
      run,
      attack,
      from: [0, 0],
      to: [0, 0],
      mounted: false,
      pose: idle,
      falling: false,
    });
  }

  private applyState() {
    const { state } = this;
    this.drawnTick = -1;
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
      actor.mounted = mounted(q.col, q.row) !== undefined;
      actor.aim = undefined;
      actor.pose = moving ? actor.run : actor.idle;
      actor.falling = lost.has(q.id);
      const heading = q.col - q.fromCol || battleHeading(this.log.side, q.side === 'attacker')[0];
      actor.sprite.setFlipX(heading < 0).setVisible(q.visible || actor.falling);
      actor.label.setVisible(q.visible).setText(String(q.count));
    }
    this.setEffects();
    this.drawHeat();
  }

  private attack(id: string | undefined, point: Point) {
    const actor = id === undefined ? undefined : this.actors.get(id);
    if (actor && !actor.falling) {
      actor.aim = point;
      actor.pose = actor.attack;
    }
    return actor;
  }

  private setEffects() {
    for (const effect of this.effects) effect.art.destroy();
    this.effects.length = 0;
    for (const e of this.state.now) {
      if (e.type === 'shoot' || e.type === 'melee') {
        const target = this.actors.get(e.target);
        if (!target) continue;
        const actor = this.attack(e.squad, target.to);
        if (e.type === 'melee') {
          this.dust(target.to, 'dust1', 0.65);
          continue;
        }
        if (!e.tower && !actor) continue;
        let from: Actor | Point;
        if (e.tower) {
          const [x, y] = this.field.centre(e.tower.col, e.tower.row);
          from = [x, y - 48];
        } else if (actor) from = actor;
        else continue;
        const art = this.add
          .image(0, 0, arrowTexture(this.factions[actor?.side ?? 'defender']))
          .setScale(0.95)
          .setDepth(FX_DEPTH);
        this.effects.push({ kind: 'arrow', art, from, to: target });
      } else if (
        e.type === 'wall_hit' ||
        e.type === 'ladder' ||
        e.type === 'moat_filled' ||
        e.type === 'gate_open'
      ) {
        const point = this.field.centre(e.col, e.row);
        this.attack(e.squad, point);
        if (
          e.type !== 'wall_hit' ||
          !this.state.now.some((hit) => hit.type === 'breach' && hit.col === e.col && hit.row === e.row)
        )
          this.dust(point, 'dust1', 0.85);
      } else if (e.type === 'breach' || e.type === 'trap') {
        const point = this.field.centre(e.col, e.row);
        this.dust(
          point,
          e.type === 'breach' ? 'dust2' : 'dust1',
          e.type === 'breach' ? 1.9 : 1.2,
          e.type === 'trap' ? (e.kind === 'oil' ? 0xffaa68 : 0xe5bcff) : 0xffffff,
        );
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
  }

  private dust([x, y]: Point, name: 'dust1' | 'dust2', scale: number, tint = 0xffffff) {
    const art = this.add
      .image(x, y - 10, fxKey(name), 0)
      .setDepth(FX_DEPTH)
      .setScale(scale)
      .setTint(tint);
    this.effects.push({ kind: 'dust', art, frames: name === 'dust1' ? 8 : 10 });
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

  private showImpact() {
    const breach = this.state.now.find((e) => e.type === 'breach');
    const heavy = breach ?? this.state.now.find((e) => e.type === 'wall_hit' || e.type === 'trap');
    const hit = this.state.now.find((e) => (e.type === 'melee' || e.type === 'shoot') && e.damage > 0);
    if (!heavy && !hit) return;
    play(heavy ? 'hitHeavy' : 'hit');
    const point =
      heavy && 'col' in heavy
        ? this.field.centre(heavy.col, heavy.row)
        : hit && 'target' in hit
          ? this.actors.get(hit.target)?.to
          : undefined;
    if (point) this.sparks(point[0], point[1] - 14, FX_DEPTH, heavy ? 0xff9b58 : 0xf6ca73, !!breach);
  }

  private setTick(tick: number, live: boolean) {
    this.tick = tick;
    if (this.state.tick === Math.min(this.log.endTick, Math.floor(tick))) return;
    this.state = replayAt(this.log, tick);
    this.applyState();
    if (live) this.showImpact();
  }

  private seek(tick: number) {
    if (this.detailsOpen) return;
    this.playing = false;
    this.setTick(tick, false);
  }

  private toggle() {
    if (this.detailsOpen) return;
    if (!this.playing && this.tick >= this.log.endTick) this.setTick(0, false);
    this.playing = !this.playing;
  }

  override update(time: number, delta: number) {
    if (this.playing) {
      // Give the final logged tick time to finish its action before offering a restart.
      const stop = this.log.endTick + 1;
      this.setTick(
        Math.min(stop, this.tick + (Math.min(delta, 100) * TICKS_PER_SECOND * (this.fast ? 2 : 1)) / 1000),
        true,
      );
      if (this.tick >= stop) this.playing = false;
    }
    super.update(time, delta);
    this.hud.setFrame(this.state, this.tick, this.playing, this.fast, this.heat);
  }

  protected override motionChanged() {
    this.drawnTick = -1;
  }

  protected override animate() {
    if (this.tick === this.drawnTick) return;
    this.drawnTick = this.tick;
    const elapsed = Phaser.Math.Clamp(this.tick - this.state.tick, 0, 1);
    const progress = this.reduced ? 1 : elapsed;
    const animationTime = (this.tick * TS_FPS) / TICKS_PER_SECOND;
    for (const actor of this.actors.values()) {
      if (!actor.sprite.visible) continue;
      const x = mix(actor.from[0], actor.to[0], progress);
      const y = mix(actor.from[1], actor.to[1], progress);
      const depth = townDepth(actor.mounted ? actor.to[1] + 75 : y);
      const { pose, sprite, label, falling, aim } = actor;
      const stride = TS_FPS / TICKS_PER_SECOND;
      const attackFrame = Math.floor(
        Math.floor(elapsed * stride) * Math.max(1, (pose.frames - 1) / (stride - 1)),
      );
      const frame = this.reduced
        ? Math.floor(pose.frames / 2)
        : pose === actor.attack
          ? Math.min(attackFrame, pose.frames - 1)
          : Math.floor(animationTime) % pose.frames;
      if (aim && Math.abs(aim[0] - x) > 2) sprite.setFlipX(aim[0] < x);
      const fall = falling ? progress : 0;
      if (sprite.texture.key !== pose.key || Number(sprite.frame.name) !== frame) {
        sprite.setTexture(pose.key, frame);
      }
      sprite
        .setPosition(x, y + 13 * fall)
        .setDepth(depth)
        .setAngle(fall * (sprite.flipX ? -86 : 86))
        .setAlpha(this.reduced && falling ? 0.7 : 1 - fall * 0.9);
      label.setPosition(x, y + 5).setDepth(depth + 2);
    }
    for (const effect of this.effects) {
      if (effect.kind === 'arrow') {
        const { art, from, to } = effect;
        const sx = 'sprite' in from ? from.sprite.x : from[0];
        const sy = 'sprite' in from ? from.sprite.y - 21 : from[1];
        const tx = to.sprite.x;
        const ty = to.sprite.y - 22;
        const flight = this.reduced ? 0.83 : Phaser.Math.Clamp((progress - 0.4) / 0.6, 0, 1);
        art
          .setVisible(this.reduced || (progress >= 0.4 && progress < 0.99))
          .setPosition(mix(sx, tx, flight), mix(sy, ty, flight))
          .setRotation(Math.atan2(ty - sy, tx - sx));
      } else if (effect.kind === 'dust') {
        const frame = this.reduced ? 3 : Math.min(effect.frames - 1, Math.floor(progress * effect.frames));
        effect.art.setFrame(frame).setAlpha(this.reduced ? 0.65 : 1 - progress * 0.8);
      } else {
        effect.art.setPosition(effect.from.sprite.x, effect.from.sprite.y - 54);
      }
    }
  }
}
