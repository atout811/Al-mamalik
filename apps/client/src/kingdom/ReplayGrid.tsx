import { useEffect, useRef, type RefObject } from 'react';
import type Phaser from 'phaser';
import { cellKey, FIELD_POSITIONS, type HeatCell } from '@mamalik/shared';
import {
  battleHeading,
  battlePoint,
  effectForEvent,
  replayField,
  replayTerrain,
  squadDepth,
  type Marker,
  type ReplayLog,
} from '../replay/isoReplay.ts';
import type { ReplayState } from '../replay/state.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { pigment as p, textOnMap } from '../ui/sceneArt.ts';
import { play } from '../ui/sound.ts';
import { capitalDepth, KEEP_CENTER, projectIso, type IsoPoint } from './capitalIso.ts';
import { fortPositions, fortRise, fortSpec, type FortDraw, type FortSpec } from './fortArt.ts';
import { GRID, type Placed } from './layout.ts';
import {
  EFFECT_ART,
  EFFECT_FOOT,
  SQUAD_ART,
  SQUAD_FOOT,
  paintEffectAtlas,
  paintSquadAtlas,
  squadFrame,
} from './replayArt.ts';
import {
  filledMoatTexture,
  FORT_FRAME,
  fortShadowTexture,
  fortTexture,
  HEAT_DEPTH,
  paintReplayBuildings,
  paintReplayGround,
  paintReplayHeat,
} from './replayTown.ts';

type Image = Phaser.GameObjects.Image;
type Rectangle = Phaser.GameObjects.Rectangle;
type Point = { x: number; y: number };
type Actor = {
  group: Phaser.GameObjects.Container;
  image: Image;
  label: Phaser.GameObjects.Text;
  order: number;
  count: number;
  from: IsoPoint;
  to: IsoPoint;
  fromDepth: number;
  toDepth: number;
};
type Fort = {
  spec: FortSpec;
  image: Image;
  shadow: Image;
  hpBack: Rectangle;
  hpFill: Rectangle;
  depth: number;
};
type Effect = { image: Image; source: Actor | null; start: IsoPoint; target: Actor | null; arrow: boolean };

const EFFECT_DEPTH = 1100;
const NO_HEAT: readonly HeatCell[] = [];
const ZERO: IsoPoint = [0, 0];

/** The player supplies whole-tick state. Between ticks we only move pooled display objects. */
class ReplayScene extends AtlasScene {
  private readonly origin: IsoPoint;
  private readonly actors = new Map<string, Actor>();
  private readonly movingActors: Actor[] = [];
  private readonly forts = new Map<string, Fort>();
  private readonly filledMoats: { image: Image; t: number }[] = [];
  private readonly effects: Effect[] = [];
  private usedEffects = 0;
  private heatTiles!: Phaser.GameObjects.Graphics;
  private heatPips!: Phaser.GameObjects.Graphics;
  private heat: readonly HeatCell[] = NO_HEAT;
  private state: ReplayState | null = null;
  private tick = 0;
  private drawnFraction = -1;
  private drawnReduced = false;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private readonly field: ReturnType<typeof replayField>,
    private readonly log: ReplayLog,
    private readonly placed: readonly Placed[],
  ) {
    super(host, dpr, field.width, field.height, field.width, field.height, 1.4);
    this.origin = field.origin;
  }

  protected paint() {
    paintReplayGround(this, this.field, this.log.margin);
    if (this.log.field) {
      const marks = this.add.graphics().setDepth(1);
      for (const post of this.log.field.positions) {
        const [x, y] = battlePoint(post.col, post.row, this.origin);
        marks.fillStyle(p.ink, 0.68).fillEllipse(x, y, 64, 30);
        marks.lineStyle(2, p.gold, 0.85).strokeEllipse(x, y, 64, 30);
        textOnMap(this, x, y + 21, FIELD_POSITIONS[post.kind].nameAr, 18).setDepth(1.1);
      }
    } else paintReplayBuildings(this, this.placed, this.origin);
    this.paintForts();
    paintSquadAtlas(this);
    paintEffectAtlas(this);
    this.heatTiles = this.add.graphics().setDepth(HEAT_DEPTH);
    this.heatPips = this.add.graphics().setDepth(EFFECT_DEPTH + 1);
    this.log.squads.forEach((q, order) => {
      const image = this.add
        .image(0, 0, SQUAD_ART, squadFrame(q.side, q.unit, true))
        .setOrigin(0.5, SQUAD_FOOT);
      const label = this.add
        .text(0, 6, '', {
          fontFamily: 'Cairo, sans-serif',
          fontSize: 19,
          fontStyle: 'bold',
          color: '#fff6dc',
          stroke: '#35241c',
          strokeThickness: 4,
          resolution: 2,
        })
        .setOrigin(0.5, 0);
      const group = this.add.container(0, 0, [image, label]).setVisible(false);
      this.actors.set(q.id, {
        group,
        image,
        label,
        order,
        count: -1,
        from: ZERO,
        to: ZERO,
        fromDepth: 0,
        toDepth: 0,
      });
    });
    if (this.state) this.applyState(this.state);
    this.animate();
    this.drawHeat();
  }

  protected tap() {}

  private paintForts() {
    const terrain = replayTerrain(this.log);
    const layout = [...this.log.structures, ...terrain.pieces].map(({ kind, col, row }): FortDraw => ({
      kind,
      col,
      row,
      state: 'built',
    }));
    const positions = fortPositions(layout);
    const fillKey = terrain.filledAt.size ? filledMoatTexture(this) : '';
    for (const piece of layout) {
      const { col, row, kind } = piece;
      const key = cellKey(col, row);
      const spec = fortSpec(piece, positions);
      const [x, y] = battlePoint(col, row, this.origin);
      const depth = kind === 'moat' ? 1 : capitalDepth(col + 1, row + 1, 100 + col * GRID + row);
      const image = this.add
        .image(x, y, fortTexture(this, spec))
        .setOrigin(0.5, FORT_FRAME.foot)
        .setDepth(depth);
      const filledAt = terrain.filledAt.get(key);
      if (kind === 'moat' && filledAt !== undefined) {
        const fill = this.add
          .image(x, y, fillKey)
          .setDepth(depth + 0.01)
          .setVisible(false);
        this.filledMoats.push({ image: fill, t: filledAt });
      }
      if (!fortRise(spec)) continue;
      const shadow = this.add
        .image(x, y, fortShadowTexture(this, spec))
        .setOrigin(32 / 84, 24 / 64)
        .setDepth(0.8);
      const hpBack = this.add
        .rectangle(x, y + 8, 39, 6, p.ink, 0.88)
        .setDepth(depth + 0.0000002)
        .setVisible(false);
      const hpFill = this.add
        .rectangle(x - 17.5, y + 8, 35, 3, p.leaf)
        .setOrigin(0, 0.5)
        .setDepth(depth + 0.0000004)
        .setVisible(false);
      this.forts.set(key, { spec, image, shadow, hpBack, hpFill, depth });
    }
  }

  setFrame(state: ReplayState, tick: number, playing = false) {
    this.tick = tick;
    if (this.state !== state) {
      this.state = state;
      if (this.ready) {
        this.applyState(state);
        if (playing) this.showImpact(state);
      }
    }
    if (this.ready) this.animate();
  }

  private showImpact(state: ReplayState) {
    const heavy = state.now.find((e) => e.type === 'breach' || e.type === 'wall_hit' || e.type === 'trap');
    const troop = state.now.find((e) => (e.type === 'melee' || e.type === 'shoot') && e.damage > 0);
    if (!heavy && !troop) return;
    play(heavy ? 'hitHeavy' : 'hit');
    const point =
      heavy && 'col' in heavy
        ? battlePoint(heavy.col, heavy.row, this.origin)
        : troop && 'target' in troop
          ? this.actors.get(troop.target)?.to
          : null;
    if (point) this.sparks(point[0], point[1] - 14, EFFECT_DEPTH + 2, heavy ? 0xff9b58 : p.sun, true);
  }

  setHeat(heat: readonly HeatCell[]) {
    this.heat = heat;
    if (this.ready) this.drawHeat();
  }

  private drawHeat() {
    paintReplayHeat(this.heatTiles, this.heatPips, this.heat, this.origin);
  }

  private applyState(state: ReplayState) {
    this.drawnFraction = -1;
    for (const piece of state.pieces) {
      const fort = this.forts.get(cellKey(piece.col, piece.row));
      if (!fort) continue;
      const share = piece.maxHp > 0 ? Math.max(0, piece.hp / piece.maxHp) : 1;
      const damage = piece.destroyed || share === 0 ? 3 : share < 0.5 ? 2 : share < 1 ? 1 : 0;
      const open = piece.openUntil >= state.tick && damage !== 3;
      if (damage !== fort.spec.damage || open !== fort.spec.open) {
        fort.spec = { ...fort.spec, damage, open };
        fort.image.setTexture(fortTexture(this, fort.spec));
        fort.shadow.setTexture(fortShadowTexture(this, fort.spec));
      }
      const showHp = damage > 0 && damage < 3;
      fort.hpBack.setVisible(showHp);
      fort.hpFill
        .setVisible(showHp)
        .setScale(share, 1)
        .setFillStyle(share > 0.5 ? 0x88b76a : share > 0.25 ? p.sun : 0xda5e44);
    }
    for (const fill of this.filledMoats) fill.image.setVisible(state.tick >= fill.t);
    this.movingActors.length = 0;
    for (const q of state.squads) {
      const actor = this.actors.get(q.id);
      if (!actor) continue;
      const moving = q.movedAt === state.tick;
      const fromCol = moving ? q.fromCol : q.col;
      const fromRow = moving ? q.fromRow : q.row;
      const mounted = q.role === 'wall' ? this.forts.get(cellKey(q.col, q.row)) : undefined;
      const previous = q.role === 'wall' ? this.forts.get(cellKey(fromCol, fromRow)) : undefined;
      const rise = mounted && mounted.spec.damage !== 3 ? fortRise(mounted.spec) : 0;
      const fromRise = previous && previous.spec.damage !== 3 ? fortRise(previous.spec) : 0;
      actor.from = battlePoint(fromCol, fromRow, this.origin, fromRise);
      actor.to = battlePoint(q.col, q.row, this.origin, rise);
      actor.fromDepth = squadDepth(fromCol, fromRow, actor.order, fromRise ? previous?.depth : undefined);
      actor.toDepth = squadDepth(q.col, q.row, actor.order, rise ? mounted?.depth : undefined);
      let dc = q.col - q.fromCol;
      let dr = q.row - q.fromRow;
      if (!dc && !dr) [dc, dr] = battleHeading(this.log.side, q.side === 'attacker');
      const frame = squadFrame(q.side, q.unit, dc + dr >= 0);
      if (actor.image.frame.name !== frame) actor.image.setFrame(frame);
      actor.image.setFlipX(dc - dr < 0);
      actor.group.setVisible(q.visible);
      if (actor.count !== q.count) {
        actor.count = q.count;
        actor.label.setText(String(q.count));
      }
      if (fromCol !== q.col || fromRow !== q.row) this.movingActors.push(actor);
      else this.positionActor(actor, 1);
    }
    this.setEffects(state);
  }

  private setEffects(state: ReplayState) {
    for (let i = 0; i < this.usedEffects; i++) this.effects[i]?.image.setVisible(false);
    this.usedEffects = 0;
    for (const event of state.now) {
      const effect = effectForEvent(event);
      if (!effect) continue;
      if (effect.kind === 'arrow') {
        const target = this.actors.get(effect.to);
        if (!target) continue;
        if (typeof effect.from === 'string') {
          const source = this.actors.get(effect.from);
          if (source) this.useEffect('arrow', ZERO, source, target);
        } else {
          const { col, row } = effect.from;
          const tower = this.forts.get(cellKey(col, row));
          this.useEffect(
            'arrow',
            battlePoint(col, row, this.origin, (tower ? fortRise(tower.spec) : 48) + 9),
            null,
            target,
          );
        }
      } else if ('cell' in effect) {
        this.useEffect(effect.kind, battlePoint(effect.cell.col, effect.cell.row, this.origin));
      } else if ('squad' in effect) {
        const actor = this.actors.get(effect.squad);
        if (actor) this.useEffect(effect.kind, ZERO, actor);
      } else {
        const [dc, dr] = battleHeading(this.log.side, false);
        const first = this.usedEffects;
        for (const q of state.squads) {
          if (q.side !== (event.type === 'retreat' ? (event.side ?? 'attacker') : 'attacker') || !q.visible)
            continue;
          const actor = this.actors.get(q.id);
          if (actor) this.useEffect('retreat', ZERO, actor).setFlipX(dc - dr < 0);
        }
        if (this.usedEffects === first) {
          this.useEffect('retreat', projectIso(KEEP_CENTER.col, KEEP_CENTER.row, 20, this.origin)).setFlipX(
            dc - dr < 0,
          );
        }
      }
    }
  }

  private useEffect(
    kind: Marker | 'arrow',
    start: IsoPoint,
    source: Actor | null = null,
    target: Actor | null = null,
  ) {
    let effect = this.effects[this.usedEffects++];
    if (!effect) {
      effect = {
        image: this.add.image(0, 0, EFFECT_ART, kind).setDepth(EFFECT_DEPTH),
        arrow: false,
        start: ZERO,
        source: null,
        target: null,
      };
      this.effects.push(effect);
    }
    effect.start = start;
    effect.source = source;
    effect.target = target;
    effect.arrow = kind === 'arrow';
    const image = effect.image;
    return image
      .setFrame(kind)
      .setVisible(true)
      .setFlipX(false)
      .setRotation(0)
      .setScale(1)
      .setOrigin(effect.arrow ? 1 : 0.5, effect.arrow ? 0.5 : EFFECT_FOOT);
  }

  protected override animate() {
    if (!this.state) return;
    const fraction = this.reduced || this.state.tick >= this.log.endTick ? 1 : this.tick - this.state.tick;
    if (fraction === this.drawnFraction && this.reduced === this.drawnReduced) return;
    this.drawnFraction = fraction;
    this.drawnReduced = this.reduced;
    // Include the last position of a lost squad so hits and the casualty flash still have an anchor.
    for (let i = 0; i < this.movingActors.length; i++) {
      const actor = this.movingActors[i];
      if (actor) this.positionActor(actor, fraction);
    }
    for (let i = 0; i < this.usedEffects; i++) {
      const effect = this.effects[i];
      if (!effect) continue;
      const { image, source, start, target, arrow } = effect;
      const x = source?.group.x ?? start[0];
      const y = source?.group.y ?? start[1];
      if (arrow && target) {
        this.drawArrow(image, x, y - (source ? 17 : 0), target.group, fraction);
      } else {
        image.setPosition(x, y).setAlpha(this.reduced ? 1 : 1 - fraction * 0.38);
      }
    }
  }

  private positionActor({ group, from, to, fromDepth, toDepth }: Actor, fraction: number) {
    group.setPosition(from[0] + (to[0] - from[0]) * fraction, from[1] + (to[1] - from[1]) * fraction);
    const depth = fromDepth + (toDepth - fromDepth) * fraction;
    if (group.visible && group.depth !== depth) group.setDepth(depth);
  }

  private drawArrow(image: Image, x: number, y: number, target: Point, fraction: number) {
    const dx = target.x - x;
    const dy = target.y - 12 - y;
    const length = Math.hypot(dx, dy);
    const flight = 0.22 + 0.78 * fraction;
    image
      .setPosition(x + dx * flight, y + dy * flight)
      .setRotation(Math.atan2(dy, dx))
      .setDisplaySize(Math.max(8, Math.min(this.reduced ? 128 : 56, length * flight)), 10)
      .setAlpha(0.96);
  }
}

export interface ReplayGridHandle {
  zoomBy: (factor: number) => void;
  setFrame: (state: ReplayState, tick: number, playing?: boolean) => void;
}

export function ReplayGrid({
  log,
  placed,
  initialState,
  heat,
  handle,
}: {
  log: ReplayLog;
  placed: readonly Placed[];
  initialState: ReplayState;
  heat?: readonly HeatCell[] | null;
  handle: RefObject<ReplayGridHandle | null>;
}) {
  const scene = useRef<ReplayScene>(null);
  const currentState = useRef(initialState);
  const currentTick = useRef(initialState.tick);
  const currentHeat = useRef(heat);
  currentHeat.current = heat;
  useEffect(() => {
    handle.current = {
      zoomBy: (factor) => {
        if (scene.current?.ready) scene.current.zoomBy(factor);
      },
      setFrame: (state, tick, playing) => {
        currentState.current = state;
        currentTick.current = tick;
        scene.current?.setFrame(state, tick, playing);
      },
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.setHeat(heat ?? NO_HEAT);
  }, [heat]);

  return (
    <AtlasCanvas
      label="ساحة المعركة"
      sceneRef={scene}
      makeScene={(host, dpr) => {
        const replay = new ReplayScene(host, dpr, replayField(log.margin), log, placed);
        replay.setFrame(currentState.current, currentTick.current);
        replay.setHeat(currentHeat.current ?? NO_HEAT);
        return replay;
      }}
    />
  );
}
