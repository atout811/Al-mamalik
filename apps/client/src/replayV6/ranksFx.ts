/**
 * Painted battle effects of the Tactical Ranks replay: arrows, fire pots, blows, charges, traps and healing. Everything
 * is placed from the recorded log and the tick, so the same moment always looks the same and nothing here decides a battle.
 */
import Phaser from 'phaser';
import {
  BATTLE_KIT,
  BATTLE_SIM_RANKS,
  RANKS_FLAG_CHARGING,
  inWaterRanks,
  squadDepthRanks,
  squadWidthRanks,
  type CombatRanksEvent,
  type CombatRanksFrame,
  type CombatRanksLog,
  type KitTrap,
  type V6xType,
} from '@mamalik/shared';
import { hash01, nth } from './ranksLayout.ts';

const KEY = 'ranks-fx-painted';
const CELL = 256;
const PIT_H = 160;
const PIT_TURNS = 12;
/** Drawings in the sheet, eight in a row; the turning sand pit fills the two lower rows. */
const CELLS = [
  'flame',
  'flameWide',
  'flameLow',
  'boom',
  'dust',
  'puff',
  'stones',
  'hit',
  'pit',
  'stakes',
  'trench',
  'scorch',
  'gust',
  'heal',
  'shards',
  'shield',
  'arrowRed',
  'arrowGold',
  'arrowIce',
  'stuckRed',
  'arrowTeal',
  'potFly',
  'smash',
  'puddle',
  'stuckTeal',
  'smoke',
  'land',
  'spears',
  'slash',
  'splinters',
  'spark',
  'splash',
] as const;
type Cell = (typeof CELLS)[number];

/** Depths: marks on the ground lie under the men, bursts over them; the rest is sorted with them by its foot. */
const GROUND = 1.6;
const OVER = 4.6;
const ARROWS_PER_VOLLEY = 24;
/** Ticks in the air, and how long an arrow stays in the ground after it lands. */
const FLIGHT = 4.2;
const STUCK_TICKS = 26;

export interface FxSquad {
  readonly unit: V6xType;
  readonly side: 'attacker' | 'defender';
  readonly wx: Float32Array;
  readonly wy: Float32Array;
  readonly order: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly n: number;
  readonly rows: number;
  readonly angle: number;
  readonly flags: number;
  readonly moving: boolean;
}

export interface FxMoment {
  readonly squads: readonly FxSquad[];
  /** Index of the last recorded frame at or before `tick`. */
  readonly frame: number;
  readonly tick: number;
  readonly over: boolean;
  /** Reduced motion. */
  readonly still: boolean;
  /** The waiting trap is drawn only for the defender who laid it. */
  readonly showsTrap: boolean;
  readonly fightsClose: (squad: number, tick: number) => boolean;
  readonly wallTick: (squad: number, tick: number) => number | null;
}

/** One volley in flight or just landed. */
interface Volley {
  readonly a: FxSquad;
  readonly b: FxSquad;
  readonly from: number;
  readonly to: number;
  readonly frame: CombatRanksFrame;
  readonly seed: number;
  readonly age: number;
}

interface PutOptions {
  readonly h?: number;
  readonly alpha?: number;
  readonly turn?: number;
  readonly flip?: boolean;
  readonly depth?: number;
  readonly tint?: number;
  /** Stands on the ground: placed by its foot, not its middle. */
  readonly foot?: boolean;
  /** Share of the drawing that shows, from the top. */
  readonly crop?: number;
}

export function preloadRanksFx(scene: Phaser.Scene): void {
  if (!scene.textures.exists(KEY)) scene.load.image(KEY, `${location.origin}/assets/v6/battle-fx.webp`);
}

const KNOCK_TICKS = 7;

/** How far a soldier in the first two ranks is thrown when horses or a burst hit his squad. */
export function knockBack(
  events: readonly CombatRanksEvent[],
  squads: readonly { readonly x: number; readonly y: number }[],
  squad: number,
  rank: number,
  man: number,
  tick: number,
): readonly [number, number] {
  if (rank > 1) return [0, 0];
  for (const e of events) {
    if (e.tick > tick) break;
    const age = tick - e.tick;
    if (e.target !== squad || age > KNOCK_TICKS || (e.kind !== 'charge' && e.kind !== 'potburst')) continue;
    const from = squads[e.actor ?? -1];
    const to = squads[squad];
    if (!from || !to) continue;
    const len = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
    const swing = Math.sin((age / KNOCK_TICKS) * Math.PI);
    const far = (6 + hash01(e.tick, man, 31) * 8) * (rank ? 0.5 : 1) * swing;
    const hop = swing * (5 + hash01(e.tick, man, 32) * 7);
    return [((to.x - from.x) / len) * far, ((to.y - from.y) / len) * far - hop];
  }
  return [0, 0];
}

export class RanksFx {
  private readonly pool: Phaser.GameObjects.Image[] = [];
  private used = 0;
  /** Where each charge met its target, read once from the log. */
  private readonly meets = new Map<CombatRanksEvent, { x: number; y: number; flip: boolean }>();
  private readonly mirrorAt: number;
  private readonly trapAt: number;
  /** False when the picture could not be downloaded: the battle still plays, only without effects. */
  private readonly ready: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly log: CombatRanksLog,
    /** World offset of the battlefield. */
    private readonly ox: number,
    private readonly add: (img: Phaser.GameObjects.Image) => void,
  ) {
    this.ready = scene.textures.exists(KEY);
    const tex = scene.textures.get(KEY);
    if (this.ready)
      CELLS.forEach((name, i) => tex.add(name, 0, (i % 8) * CELL, Math.floor(i / 8) * CELL, CELL, CELL));
    for (let i = 0; i < PIT_TURNS && this.ready; i++)
      tex.add(`pit${i}`, 0, (i % 8) * CELL, 4 * CELL + Math.floor(i / 8) * PIT_H, CELL, PIT_H);
    this.mirrorAt = log.events.find((e) => e.buff === 'mirror_shield')?.tick ?? -999;
    this.trapAt = log.events.find((e) => e.kind === 'kittrap')?.tick ?? Infinity;
    for (const e of log.events) {
      if (e.kind !== 'charge' || e.actor === undefined || e.target === undefined) continue;
      const f = log.frames.findLast((q) => q.tick <= e.tick);
      const a = f?.squads[e.actor];
      const b = f?.squads[e.target];
      if (!a || !b) continue;
      this.meets.set(e, {
        x: a[0] * 0.45 + b[0] * 0.55,
        y: a[1] * 0.45 + b[1] * 0.55,
        flip: b[0] < a[0],
      });
    }
  }

  /** Draws one moment; returns how strongly the ground shakes (0 = not at all), in field units. */
  draw(m: FxMoment): number {
    this.used = 0;
    if (!this.ready) return 0;
    if (this.log.kit?.trap) this.trap(this.log.kit.trap, m);
    this.scorches(m);
    let kick = 0;
    if (!m.over) {
      this.hoofDust(m);
      this.volleys(m);
      this.walls(m);
      this.storm(m);
      kick = this.events(m);
    }
    for (let i = this.used; i < this.pool.length; i++) nth(this.pool, i).setVisible(false);
    return m.still ? 0 : kick;
  }

  private put(cell: Cell | `pit${number}`, x: number, y: number, w: number, o: PutOptions = {}): void {
    let img = this.pool[this.used];
    if (!img) {
      img = new Phaser.GameObjects.Image(this.scene, 0, 0, KEY, cell);
      this.pool.push(img);
      this.add(img);
    }
    this.used++;
    img
      .setFrame(cell)
      .setOrigin(0.5, o.foot ? 0.93 : 0.5)
      .setPosition(this.ox + x, y)
      .setDisplaySize(w, o.h ?? w)
      .setAlpha(Phaser.Math.Clamp(o.alpha ?? 1, 0, 1))
      .setRotation(o.turn ?? 0)
      .setFlipX(o.flip ?? false)
      .setDepth(o.depth ?? 2 + Math.round(y) / 1000 + 0.0004)
      .setVisible(true);
    if (o.crop === undefined) img.setCrop();
    else img.setCrop(0, 0, CELL, CELL * o.crop);
    if (o.tint === undefined) img.clearTint();
    else img.setTint(o.tint);
  }

  private size(s: FxSquad): { w: number; h: number } {
    const shape = { count: Math.max(1, s.n), rows: s.rows, angle: s.angle };
    return { w: squadWidthRanks(shape), h: squadDepthRanks(shape) };
  }

  private wet(x: number, y: number): boolean {
    return inWaterRanks(x, y, this.log.terrain);
  }

  /** Dust under running horses, or spray where they cross water. */
  private hoofDust({ squads, tick, still }: FxMoment) {
    if (still) return;
    squads.forEach((s, i) => {
      if (s.unit !== 'cavalry' || s.n <= 0 || !s.moving) return;
      const rad = (s.angle * Math.PI) / 180;
      const dx = Math.sin(rad);
      const dy = -Math.cos(rad);
      const hard = (s.flags & RANKS_FLAG_CHARGING) !== 0;
      const wet = this.wet(s.x, s.y);
      const n = hard ? 7 : 4;
      for (let k = 0; k < n; k++) {
        const p = (tick / 5.2 + k / n) % 1;
        const back = 12 + p * 30;
        const side = (hash01(i, k, 41) - 0.5) * 24;
        this.put(
          wet ? 'splash' : 'puff',
          s.x - dx * back - dy * side,
          s.y - dy * back + dx * side + 6 - p * 5,
          (hard ? 11 : 8) + p * 14,
          { alpha: (1 - p) * 0.75, depth: 1.9, turn: wet ? 0 : k },
        );
      }
    });
  }

  private volleys(m: FxMoment) {
    for (let f = m.frame; f >= 0; f--) {
      const frame = nth(this.log.frames, f);
      const age = m.tick - frame.tick;
      if (age > FLIGHT + 2 + STUCK_TICKS) break;
      if (age < 0 || !frame.shots) continue;
      for (const [from, to] of frame.shots) {
        const a = m.squads[from];
        const b = m.squads[to];
        if (!a || !b) continue;
        const v: Volley = { a, b, from, to, frame, seed: frame.tick * 101 + from, age };
        if (a.side === b.side) {
          if (a.unit === 'hakim' && b.n > 0) this.heal(v);
        } else if (m.fightsClose(from, frame.tick)) {
          if (a.n > 0 && b.n > 0) this.blows(v, m.still);
        } else if (a.unit === 'sapper') this.pots(v, m);
        else this.arrows(v, m);
      }
    }
  }

  private heal({ b, seed, age }: Volley) {
    const { w, h } = this.size(b);
    for (let k = 0; k < 2; k++) {
      const p = (age - k * 1.6) / 6;
      if (p < 0 || p > 1) continue;
      const x = b.x + (hash01(seed, k, 1) - 0.5) * w * 0.8;
      const y = b.y + (hash01(seed, k, 2) - 0.5) * h * 0.6 - 6 - p * 12;
      this.put('heal', x, y, 20 + p * 10, {
        alpha: Math.sin(p * Math.PI) * 0.9,
        depth: OVER,
        tint: 0x9dffc4,
      });
    }
  }

  /** Where the two front ranks meet: axes leave a wide slash, the rest a hit flash. */
  private blows({ a, b, seed, age }: Volley, still: boolean) {
    const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const axe = a.unit === 'swordsman';
    for (let k = 0; k < 3; k++) {
      const p = (age - k * 1.2) / (axe ? 2.8 : 2.2);
      if (p < 0 || p > 1) continue;
      const off = (hash01(seed, k, 3) - 0.5) * Math.min(44, this.size(b).w);
      const x = (a.x + b.x) / 2 - ((b.y - a.y) / len) * off;
      const y = (a.y + b.y) / 2 + ((b.x - a.x) / len) * off - 7;
      const turn = axe
        ? Math.atan2(b.y - a.y, b.x - a.x) + (still ? 0 : p - 0.5)
        : hash01(seed, k, 6) * Math.PI * 2;
      const grow = still ? 0.4 : p;
      this.put(axe ? 'slash' : 'hit', x, y, axe ? 17 + grow * 6 : 9 + grow * 8, {
        alpha: 1 - p * p,
        turn,
        depth: OVER,
      });
    }
  }

  /** Where a shot lands: on the target as it stood then, so arrows in the ground do not follow it. */
  private landing({ frame, to, seed }: Volley, k: number, spread: number): { x: number; y: number } {
    const [x, y, n, rows, angle] = nth(frame.squads, to);
    const shape = { count: Math.max(1, n), rows, angle };
    return {
      x: x + (hash01(seed, k, 2) - 0.5) * (squadWidthRanks(shape) + spread),
      y: y + (hash01(seed, k, 3) - 0.5) * (squadDepthRanks(shape) + spread),
    };
  }

  private shooter({ a }: Volley, k: number, shots: number): { x: number; y: number } {
    if (a.n <= 0) return a;
    const man = a.order[Math.floor((k * a.n) / shots)] ?? 0;
    return { x: a.wx[man] ?? a.x, y: (a.wy[man] ?? a.y) - 6 };
  }

  private arrows(v: Volley, m: FxMoment) {
    const { a, b, from, frame, seed, age } = v;
    const teal = a.side === 'attacker';
    const shots = Math.min(ARROWS_PER_VOLLEY, nth(frame.squads, from)[2]);
    const aimed = this.log.events.some(
      (e) => e.kind === 'aimed' && e.actor === from && Math.abs(frame.tick - e.tick) <= 4,
    );
    const mirrored =
      b.side === 'defender' &&
      frame.tick >= this.mirrorAt &&
      frame.tick < this.mirrorAt + BATTLE_KIT.buffs.mirror_shield.ticks;
    for (let k = 0; k < shots; k++) {
      const t = flight(age, seed, k, m.still);
      if (t < 0) continue;
      const s = this.shooter(v, k, shots);
      const e = this.landing(v, k, aimed ? -4 : 8);
      if (t <= 1) {
        const arc = 14 + hash01(seed, k, 4) * 26;
        this.put(
          aimed ? 'arrowGold' : teal ? 'arrowTeal' : 'arrowRed',
          s.x + (e.x - s.x) * t,
          s.y + (e.y - s.y) * t - Math.sin(t * Math.PI) * arc,
          aimed ? 30 : 22,
          // Pressed slimmer than painted, so a volley reads as arrows and not as darts.
          {
            h: aimed ? 20 : 14,
            turn: Math.atan2(e.y - s.y - Math.cos(t * Math.PI) * Math.PI * arc, e.x - s.x),
            depth: 4,
          },
        );
        continue;
      }
      if (mirrored) {
        // Sent back to the shooters.
        if (t > 2) continue;
        const back = m.still ? 0.5 : t - 1;
        this.put(
          'arrowIce',
          e.x + (s.x - e.x) * back,
          e.y + (s.y - e.y) * back - Math.sin(back * Math.PI) * 18,
          28,
          {
            h: 19,
            turn: Math.atan2(s.y - e.y - Math.cos(back * Math.PI) * Math.PI * 18, s.x - e.x),
            depth: 4,
          },
        );
        continue;
      }
      const since = (t - 1) * FLIGHT;
      const wet = this.wet(e.x, e.y);
      if (since < 2.4 && k % 2 === 0)
        this.put(wet ? 'splash' : 'land', e.x, e.y + 2, (aimed ? 13 : 9) + since * 2.5, {
          alpha: 1.1 - since / 2.4,
          depth: aimed ? OVER : 4,
        });
      if (!wet && since < STUCK_TICKS && hash01(seed, k, 5) < 0.18)
        this.put(teal ? 'stuckTeal' : 'stuckRed', e.x, e.y + 4, 12, {
          foot: true,
          flip: s.x > e.x,
          alpha: (STUCK_TICKS - since) / 8,
        });
    }
  }

  /** Shoela's burning pots: smoke along the path, a smash, then a short fire where each one landed. */
  private pots(v: Volley, { tick, still }: FxMoment) {
    const { from, frame, seed, age } = v;
    const shots = Math.min(4, Math.ceil(nth(frame.squads, from)[2] / 3));
    const arc = 44;
    for (let k = 0; k < shots; k++) {
      const t = flight(age, seed, k, still);
      if (t < 0) continue;
      const s = this.shooter(v, k, shots);
      const e = this.landing(v, k, 8);
      if (t <= 1) {
        const at = (q: number) => ({
          x: s.x + (e.x - s.x) * q,
          y: s.y + (e.y - s.y) * q - Math.sin(q * Math.PI) * arc,
        });
        const p = at(t);
        const turn = Math.atan2(e.y - s.y - Math.cos(t * Math.PI) * Math.PI * arc, e.x - s.x);
        for (let q = 1; q <= 3 && !still; q++) {
          const then = t - q * 0.13;
          if (then <= 0) break;
          const old = at(then);
          this.put('smoke', old.x, old.y - q, 6 + q * 2.5, {
            alpha: 0.6 - q * 0.13,
            turn: q + k,
            depth: 3.9,
          });
        }
        // Painted flying to the right with its flame behind; mirrored so the pot stays upright going left.
        const left = e.x < s.x;
        this.put('potFly', p.x, p.y, 25, { flip: left, turn: left ? turn - Math.PI : turn, depth: 4.1 });
        continue;
      }
      const since = (t - 1) * FLIGHT;
      if (since < 2.6)
        this.put('smash', e.x, e.y - 5, 18 + since * 8, { alpha: 1.4 - since / 2.2, depth: OVER });
      const left = 8 - since;
      if (left <= 0) continue;
      this.put('puddle', e.x, e.y + 3, 22, { h: 18, alpha: left / 3, depth: GROUND + 0.05 });
      const sway = still ? 1 : 0.88 + 0.12 * Math.sin(tick * 2.3 + k);
      this.put(k % 2 ? 'flameLow' : 'flame', e.x, e.y + 5, 13, {
        h: 17 * sway * Math.min(1, left / 3),
        foot: true,
        alpha: left / 2,
        flip: !still && (Math.floor(tick * 1.5) + k) % 2 === 1,
      });
    }
  }

  /** Shields along the front of every squad that holds a wall. */
  private walls(m: FxMoment) {
    m.squads.forEach((s, i) => {
      if (s.n <= 0 || m.wallTick(i, m.tick) === null) return;
      const rad = (s.angle * Math.PI) / 180;
      const half = (Math.ceil(s.n / s.rows) * BATTLE_SIM_RANKS.fileWidth) / 2 + 3;
      const front = -((s.rows - 1) / 2) * BATTLE_SIM_RANKS.rankDepth - 7;
      const n = Math.max(2, Math.floor((half * 2) / 10));
      for (let k = 0; k < n; k++) {
        const side = -half + ((k + 0.5) * half * 2) / n;
        this.put(
          'shield',
          s.x + side * Math.cos(rad) - front * Math.sin(rad),
          s.y + side * Math.sin(rad) + front * Math.cos(rad) + 10,
          14,
          { h: 17, foot: true, depth: 4.4, tint: s.side === 'attacker' ? 0xb4fff4 : 0xffbfb0 },
        );
      }
    });
  }

  /** Sand blowing across the attacking army while nobody can shoot it. */
  private storm({ squads, tick, still }: FxMoment) {
    const start = this.log.events.find((e) => e.buff === 'sandstorm');
    const { ticks } = BATTLE_KIT.buffs.sandstorm;
    if (!start || tick < start.tick || tick >= start.tick + ticks) return;
    const power = Math.min(1, (tick - start.tick + 2) / 5, (start.tick + ticks - tick) / 8);
    squads.forEach((s, i) => {
      if (s.side !== 'attacker' || s.n <= 0) return;
      const { w, h } = this.size(s);
      for (let k = 0; k < 5; k++) {
        const p = still ? 0.2 + k * 0.15 : (tick / (13 + hash01(i, k, 12) * 7) + hash01(i, k, 11)) % 1;
        this.put(
          'gust',
          s.x + (p - 0.5) * (w + 56),
          s.y - 6 + (hash01(i, k, 13) - 0.5) * (h + 16),
          30 + hash01(i, k, 15) * 18,
          { alpha: power * Math.sin(p * Math.PI) * 0.85, depth: k % 2 ? OVER : 1.9 },
        );
      }
    });
  }

  /** Burnt ground stays where the fire pots burst. */
  private scorches({ tick }: FxMoment) {
    for (const e of this.log.events) {
      if (e.tick > tick) break;
      if (e.kind !== 'potburst') continue;
      const alpha = Math.min(0.8, (tick - e.tick) / 3);
      this.put('scorch', e.x ?? 200, (e.y ?? 270) + 4, 96, { h: 88, alpha, depth: GROUND });
    }
  }

  private events(m: FxMoment): number {
    let kick = 0;
    for (const e of this.log.events) {
      if (e.tick > m.tick) break;
      const age = m.tick - e.tick;
      if (age > 28) continue;
      const a = m.squads[e.actor ?? -1];
      const b = m.squads[e.target ?? -1];
      if (e.kind === 'charge') {
        this.charge(e, age);
        kick = Math.max(kick, 2.4 * (1 - age / 4));
      } else if (e.kind === 'brace' && a && b) {
        this.spears(a, b, age);
        kick = Math.max(kick, 1.4 * (1 - age / 4));
      } else if (e.kind === 'breach' && b) {
        const p = Math.min(1, age / 9);
        this.put('shards', b.x, b.y - 6 - Math.sin(p * Math.PI) * 10, 32 + p * 40, {
          alpha: 1.2 * (1 - p),
          turn: p * 0.3,
          depth: OVER,
        });
        kick = Math.max(kick, 1.6 * (1 - age / 4));
      } else if (e.kind === 'potburst' || (e.kind === 'trap' && e.trap === 'oil_rune')) {
        this.burst(e, age, m);
        kick = Math.max(kick, 4 * (1 - age / 6));
      } else if (e.kind === 'trap' && e.trap === 'quicksand_sigil') {
        this.puffs(e.x ?? 200, e.y ?? 270, age);
      } else if (e.kind === 'kittrap') kick = Math.max(kick, 3.2 * (1 - age / 6));
    }
    return kick;
  }

  private charge(e: CombatRanksEvent, age: number) {
    const meet = this.meets.get(e);
    if (!meet || age >= 9) return;
    const { x, y, flip } = meet;
    const p = age / 9;
    const spread = 1 - (1 - p) ** 3;
    const wet = this.wet(x, y);
    this.put(wet ? 'splash' : 'dust', x, y + 12, 46 + spread * 52, {
      h: (46 + spread * 40) * 0.8,
      foot: !wet,
      flip,
      alpha: 1.25 * (1 - p),
      depth: OVER - 0.05,
    });
    if (age < 6 && !wet)
      this.put('stones', x, y - 4 - Math.sin((age / 6) * Math.PI) * 12, 34 + age * 7, {
        alpha: 1.3 - age / 6,
        depth: OVER,
      });
    if (age < 2.2)
      this.put('hit', x, y - 6, 40 + age * 12, { alpha: 1 - age / 2.6, turn: e.tick, depth: OVER + 0.05 });
  }

  /** The spears go down in front of the horses. */
  private spears(a: FxSquad, b: FxSquad, age: number) {
    if (a.n <= 0 || age >= 10) return;
    const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const reach = Math.min(16, len / 2);
    const w = Math.min(44, this.size(a).w + 6) * Math.min(1, 0.6 + age / 4);
    this.put('spears', a.x + ((b.x - a.x) / len) * reach, a.y + ((b.y - a.y) / len) * reach + 8, w, {
      foot: true,
      flip: b.x < a.x,
      alpha: (10 - age) / 3,
      depth: OVER - 0.1,
    });
    if (age < 5)
      this.put('splinters', (a.x + b.x) / 2, (a.y + b.y) / 2 - 6 - age * 2, 26 + age * 6, {
        alpha: 1.2 - age / 5,
        depth: OVER,
      });
  }

  private burst(e: CombatRanksEvent, age: number, { tick, still }: FxMoment) {
    const x = e.x ?? 200;
    const y = e.y ?? 270;
    for (let k = 0; k < 6; k++) {
      const t = age - k * 0.9;
      if (t < 0 || t > 5) continue;
      this.put(
        'boom',
        x + (hash01(e.tick, k, 1) - 0.5) * 70,
        y + (hash01(e.tick, k, 2) - 0.5) * 30 - 10,
        (26 + hash01(e.tick, k, 4) * 14) * (0.55 + Math.sqrt(t / 5) * 0.75),
        { alpha: 1.4 - t / 3.6, turn: hash01(e.tick, k, 5) - 0.5, depth: OVER + 0.01 * k },
      );
    }
    const left = 26 - age;
    if (left <= 0) return;
    for (let k = 0; k < 7; k++) {
      const sway = still ? 1 : 0.88 + 0.12 * Math.sin(tick * 2 + k * 2);
      this.put(
        k % 2 ? 'flame' : 'flameLow',
        x + (hash01(e.tick, k, 7) - 0.5) * 76,
        y + (hash01(e.tick, k, 8) - 0.5) * 34 + 8,
        16,
        {
          h: 22 * Math.min(1, age / 3, left / 8) * sway,
          foot: true,
          flip: !still && (Math.floor(tick * 1.5) + k) % 2 === 1,
          alpha: left / 6,
        },
      );
    }
    for (let k = 0; k < 3 && !still; k++) {
      const p = (tick / 11 + k / 3) % 1;
      this.put('smoke', x + (k - 1) * 22 + p * 6, y - 10 - p * 26, 14 + p * 14, {
        alpha: Math.sin(p * Math.PI) * 0.5 * Math.min(1, left / 6),
        turn: k,
        depth: OVER,
      });
    }
  }

  private puffs(x: number, y: number, age: number) {
    if (age >= 6) return;
    for (let k = 0; k < 6; k++) {
      const q = (k / 6) * Math.PI * 2;
      this.put('puff', x + Math.cos(q) * (30 + age * 6), y + Math.sin(q) * (14 + age * 2), 14 + age * 3, {
        alpha: 1 - age / 6,
        turn: k,
        depth: OVER,
      });
    }
  }

  /** The defender's trap: faint while it waits (only for the one who laid it), then plain to everyone. */
  private trap(trap: KitTrap, m: FxMoment) {
    const x = this.log.width - trap.x;
    const y = this.log.height - trap.y;
    const age = m.tick - this.trapAt;
    if (age < 0 && !m.showsTrap) return;
    if (trap.id === 'fire_trench') this.trench(x, y, age, m);
    else if (trap.id === 'sand_pit') this.sandPit(x, y, age, m);
    else this.stakes(x, y, age, m);
  }

  private trench(x: number, y: number, age: number, { tick, still, over }: FxMoment) {
    const { width, ticks } = BATTLE_KIT.traps.fire_trench;
    const left = over ? 0 : ticks - age;
    const burning = age >= 0 && left > 0;
    const grow = Math.min(1, age / 2.5);
    this.put(burning ? 'trench' : 'scorch', x, y, drawn(width), {
      h: 104,
      alpha: age < 0 ? 0.5 : Math.max(0.3, grow),
      depth: GROUND,
    });
    if (!burning) return;
    for (let k = 0; k < 4 && age < 4; k++)
      this.put('boom', x + ((k - 1.5) * width) / 4, y - 8, 24 + age * 9, {
        alpha: 1.2 - age / 4,
        depth: OVER,
      });
    const kinds = ['flame', 'flameWide', 'flameLow'] as const;
    for (let k = 0; k < 15; k++) {
      const row = k % 3;
      const beat = still ? 0 : Math.floor(tick / 2.2 + k * 0.37);
      const sway = still ? 1 : 0.86 + 0.14 * Math.sin(tick * 1.9 + k * 2.1);
      this.put(nth(kinds, (k + beat) % 3), x + ((k + 0.5) / 15 - 0.5) * width, y - 3 + row * 5, 22, {
        h: (row === 1 ? 36 : 28) * sway * grow * Math.min(1, left / 10),
        foot: true,
        flip: !still && (Math.floor(tick / 1.7) + k) % 2 === 1,
      });
    }
  }

  private sandPit(x: number, y: number, age: number, { tick, still, over }: FxMoment) {
    const { width, ticks } = BATTLE_KIT.traps.sand_pit;
    const pulling = age >= 0 && age < ticks && !over;
    const grow = age < 0 ? 1 : Math.min(1, 0.4 + age / 3);
    const turn = pulling && !still ? Math.floor(tick * 1.6) % PIT_TURNS : 0;
    this.put(`pit${turn}`, x, y, drawn(width) * grow, {
      h: 62 * grow,
      alpha: age < 0 ? 0.5 : pulling ? 1 : 0.85,
      depth: GROUND,
    });
    if (!pulling) return;
    this.puffs(x, y, age);
    for (let k = 0; k < 5 && !still; k++) {
      const p = (tick / 11 + k / 5) % 1;
      const q = k * 1.3 + p * 3;
      this.put('puff', x + Math.cos(q) * 50 * (1 - p), y + Math.sin(q) * 20 * (1 - p), 9 * (1 - p * 0.5), {
        alpha: Math.sin(p * Math.PI) * 0.8,
        depth: GROUND + 0.05,
      });
    }
  }

  private stakes(x: number, y: number, age: number, { still, over }: FxMoment) {
    const { width } = BATTLE_KIT.traps.wood_stakes;
    // The painted points begin 0.41 down their cell; what is still under the ground is cut off below them.
    const rise = age < 0 ? 0.4 : still ? 1 : Math.min(1, 0.4 + age / 3);
    const shown = 0.41 + rise * 0.59;
    const w = drawn(width / 3);
    for (let k = 0; k < 3; k++)
      this.put('stakes', x + ((k - 1) * width) / 3, y + 12 + (1 - rise) * 0.53 * w, w, {
        foot: true,
        crop: shown,
        alpha: age < 0 ? 0.75 : 1,
      });
    if (age < 0 || age >= 6 || over) return;
    for (let k = 0; k < 5; k++)
      this.put(
        k % 2 ? 'stones' : 'puff',
        x + ((k - 2) * width) / 5,
        y - Math.sin((age / 6) * Math.PI) * 10,
        20 + age * 3,
        { alpha: 1.2 - age / 6, depth: OVER },
      );
  }
}

/** Width to draw a cell at so its picture, 240 of 256 pixels wide, covers exactly `width` on the field. */
function drawn(width: number): number {
  return (width * CELL) / 240;
}

/** How far along its path a shot is: 0 leaves the hand, 1 lands. Reduced motion holds it near the target instead. */
function flight(age: number, seed: number, k: number, still: boolean): number {
  if (still) return age < 6 ? 0.75 : 1.01 + (age - 6) / FLIGHT;
  return (age - hash01(seed, k, 1) * 1.6) / FLIGHT;
}
