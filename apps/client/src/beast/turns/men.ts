/** The soldiers seen from behind: painted men who stand in ranks, run, raise shields, are thrown and get up. */
import Phaser from 'phaser';
import { FOOT_Y } from '../../formation/characterArt.ts';
import { SQUADS, type Squad } from './duel.ts';
import type { Effects } from './fx.ts';

export type Clip = 'idle' | 'walk' | 'attack' | 'skill' | 'block' | 'hit' | 'death' | 'victory' | 'kneel';
const FRAMES: Readonly<Record<Clip, number>> = {
  idle: 4,
  walk: 6,
  attack: 4,
  skill: 5,
  block: 2,
  hit: 2,
  death: 4,
  victory: 2,
  kneel: 1,
};
/** Where a squad has more or fewer drawings than the others. */
const OWN: Partial<Record<Squad, Partial<Record<Clip, number>>>> = {
  watar: { attack: 5 },
  sakhr: { skill: 4 },
  haddam: { skill: 6 },
  barq: { skill: 6, death: 5 },
};
const FPS: Readonly<Record<Clip, number>> = {
  idle: 6,
  walk: 13,
  attack: 10,
  skill: 10,
  block: 14,
  hit: 8,
  death: 10,
  victory: 5,
  kneel: 1,
};
const LOOPS: ReadonlySet<Clip> = new Set(['idle', 'walk', 'victory']);

export interface Man {
  readonly squad: Squad;
  readonly im: Phaser.GameObjects.Image;
  readonly shade: Phaser.GameObjects.Image;
  readonly nudge: number;
  x: number;
  y: number;
  /** Height above the sand while thrown. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  flying: boolean;
  goal: { x: number; y: number; speed: number } | null;
  up: boolean;
  clip: Clip;
  since: number;
  /** Holds this drawing of the clip instead of playing it. */
  hold: number | null;
  /** Plays its clip this much faster. */
  pace: number;
  /** Time left of a cheer. */
  joy: number;
}

/** Not every squad has every drawing: without shields they meet a blow with their arms up. */
function pose(squad: Squad, clip: Clip, i: number): string {
  if (clip === 'kneel') return squad === 'barq' ? 'hit_0' : 'kneel_0';
  if (clip === 'block' && squad !== 'sanad') return squad === 'barq' ? 'rear_1' : 'attack_0';
  return `${clip}_${i}`;
}

/** How they stand: men in a row of the front squad and of the two behind it, how far apart, and how large. */
export interface Ranks {
  readonly front: readonly [cols: number, gap: number];
  readonly sides: readonly [cols: number, gap: number, row: number];
  readonly deep: number;
  readonly size: number;
}
const SIXTY: Ranks = { front: [10, 35], sides: [7, 25.5, 25], deep: 62, size: 58 };

export class Men {
  readonly all: Man[] = [];
  now = 0;
  private picked: readonly Squad[] = [];
  /** Who should stand in front, while any of them can. */
  lead: Squad | null = null;

  constructor(
    readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
    private readonly ground: Phaser.GameObjects.Container,
    private readonly fx: Effects,
    private readonly field: { readonly w: number; readonly front: number },
    private readonly count: (squad: Squad, picked: readonly Squad[]) => number,
    private readonly ranks = SIXTY,
  ) {}

  /** These squads come along, all of their men on their feet. */
  enlist(picked: readonly Squad[]): void {
    const { scene, ground, box, field } = this;
    for (const m of this.all.splice(0)) {
      m.im.destroy();
      m.shade.destroy();
    }
    this.picked = SQUADS.filter((s) => picked.includes(s));
    this.lead = null;
    for (const squad of this.picked)
      for (let i = this.count(squad, this.picked); i > 0; i--) {
        const im = new Phaser.GameObjects.Image(scene, 0, 0, `v6c:${squad}`, 'back_idle_0').setOrigin(
          0.5,
          FOOT_Y,
        );
        const shade = new Phaser.GameObjects.Image(scene, 0, 0, 'turn-shadow').setDisplaySize(40, 15);
        ground.add(shade);
        box.add(im);
        this.all.push({
          squad,
          im,
          shade,
          nudge: Math.random(),
          x: field.w / 2,
          y: field.front + 200,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          flying: false,
          goal: null,
          up: true,
          clip: 'idle',
          since: 0,
          hold: null,
          pace: 1,
          joy: 0,
        });
      }
  }

  of(squad: Squad): Man[] {
    return this.all.filter((m) => m.squad === squad && m.up);
  }
  standing(): Man[] {
    return this.all.filter((m) => m.up);
  }

  /** Who stands in front: the leading squad, or the first that still has men. */
  get front(): Squad {
    const { lead } = this;
    if (lead && this.of(lead).length) return lead;
    return this.picked.find((s) => this.all.some((m) => m.squad === s && m.up)) ?? (this.picked[0] as Squad);
  }

  /** The place of man `i` of the `n` still standing in a squad. */
  private place(squad: Squad, i: number, n: number): { x: number; y: number } {
    const ahead = squad === this.front;
    const { w, front } = this.field;
    const { front: first, sides, deep } = this.ranks;
    const [cols, gap] = ahead ? first : sides;
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    const col = i % cols;
    const shift = (row % 2) * 7 - 3;
    if (ahead) return { x: w / 2 + (col - (inRow - 1) / 2) * gap + shift, y: front + row * 23 };
    const left = this.picked.find((s) => s !== this.front) === squad;
    const mid = left ? w * 0.27 : w * 0.73;
    return { x: mid + (col - (inRow - 1) / 2) * gap + shift, y: front + deep + row * sides[2] };
  }

  /** Everyone still standing goes to his place; the ranks close over the gaps. */
  form(speed: number, only?: Squad): void {
    for (const squad of only ? [only] : this.picked) {
      const men = this.of(squad).sort((a, b) => a.y - b.y || a.x - b.x);
      // Front places first, each row filled from left to right by whoever is nearest.
      const free = [...men];
      men.forEach((_, i) => {
        const p = this.place(squad, i, men.length);
        let best = 0;
        free.forEach((m, k) => {
          const b = free[best] as Man;
          if (Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y)) best = k;
        });
        const [m] = free.splice(best, 1);
        if (m) m.goal = { ...p, speed };
      });
    }
  }

  snap(): void {
    for (const m of this.all) if (m.goal) [m.x, m.y] = [m.goal.x, m.goal.y];
  }

  play(men: readonly Man[], clip: Clip, hold: number | null = null): void {
    for (const m of men) {
      if (m.flying) continue;
      m.clip = clip;
      m.since = this.now;
      m.hold = hold;
    }
  }

  /** They throw their arms up and hop, each in his own time, then stand again. */
  cheer(men: readonly Man[], ms = 700): void {
    this.play(men, 'victory');
    for (const m of men) if (!m.flying) m.joy = ms * (0.75 + m.nudge * 0.5);
  }

  /** Knocks down `n` men of a squad, the ones nearest to the blow, and throws them away from it. */
  fell(squad: Squad, n: number, at: { x: number; y: number }, force: number): void {
    const near = this.of(squad)
      .sort((a, b) => Math.hypot(a.x - at.x, (a.y - at.y) * 1.5) - Math.hypot(b.x - at.x, (b.y - at.y) * 1.5))
      .slice(0, n);
    for (const m of near) {
      m.up = false;
      this.toss(m, at, force);
    }
  }

  /** Men around the blow who stay on their feet still feel it. */
  shove(at: { x: number; y: number }, reach: number, force: number): void {
    for (const m of this.standing()) {
      const far = Math.hypot(m.x - at.x, m.y - at.y);
      if (far > reach || m.flying) continue;
      const push = force * (1 - far / reach);
      m.goal = { x: m.x, y: m.y, speed: 60 };
      m.x += ((m.x - at.x) / Math.max(12, far)) * push;
      m.y += push * 0.6;
    }
  }

  private toss(m: Man, at: { x: number; y: number }, force: number): void {
    const side = Math.sign(m.x - at.x) || (m.nudge < 0.5 ? -1 : 1);
    m.flying = true;
    m.joy = 0;
    m.goal = null;
    m.vx = side * (40 + m.nudge * 110) * force;
    m.vy = (30 + m.nudge * 60) * force;
    m.vz = (210 + m.nudge * 170) * force;
    m.clip = 'hit';
    m.since = this.now;
    m.hold = 1;
  }

  /** The fallen of a squad get up again. */
  raise(squad: Squad, n: number): void {
    this.lift(this.all.filter((m) => m.squad === squad && !m.up).slice(0, n));
  }
  lift(down: readonly Man[]): void {
    for (const m of down) {
      m.up = true;
      m.flying = false;
      m.z = 0;
      m.clip = 'kneel';
      m.since = this.now;
      m.hold = 0;
      this.fx.put(13, m.x, m.y - 24, { size: 54, grow: 1.4, life: 700, vy: -30, add: true });
    }
  }

  step(dt: number): void {
    const s = dt / 1000;
    this.now += dt;
    for (const m of this.all) {
      if (m.flying) {
        m.x += m.vx * s;
        m.y += m.vy * s;
        m.z += m.vz * s;
        m.vz -= 780 * s;
        m.im.rotation += (m.vx > 0 ? 7 : -7) * s;
        if (m.z <= 0 && m.vz < 0) {
          m.z = 0;
          m.flying = false;
          m.im.rotation = 0;
          m.x = Math.max(14, Math.min(this.field.w - 14, m.x));
          m.clip = 'death';
          m.since = this.now;
          m.hold = null;
          this.fx.dust(m.x, m.y, 3, 20, 30);
        }
      } else if (m.goal) {
        const far = Math.hypot(m.goal.x - m.x, m.goal.y - m.y);
        const move = m.goal.speed * s;
        const moving = m.clip === 'walk';
        if (far <= move + 0.5) {
          [m.x, m.y] = [m.goal.x, m.goal.y];
          m.goal = null;
          if (moving) this.play([m], 'idle');
        } else {
          m.x += ((m.goal.x - m.x) / far) * move;
          m.y += ((m.goal.y - m.y) / far) * move;
          if (!moving && far > 6 && (m.clip === 'idle' || m.clip === 'kneel' || m.clip === 'victory'))
            this.play([m], 'walk');
        }
      }
      if (m.joy > 0 && !m.flying) {
        m.joy = Math.max(0, m.joy - dt);
        m.z = m.joy ? Math.abs(Math.sin(m.joy / 75 + m.nudge * 6)) * 8 : 0;
        if (!m.joy && m.clip === 'victory') this.play([m], 'idle');
      }
      const n = OWN[m.squad]?.[m.clip] ?? FRAMES[m.clip];
      const t = ((this.now - m.since) / 1000) * FPS[m.clip] * m.pace + (LOOPS.has(m.clip) ? m.nudge * n : 0);
      const i = m.hold ?? (LOOPS.has(m.clip) ? Math.floor(t) % n : Math.min(n - 1, Math.floor(t)));
      m.im.setFrame(`back_${pose(m.squad, m.clip, i)}`, false, false);
      // Nearer to the camera is a little larger.
      const size = this.ranks.size + Math.max(-14, (m.y - this.field.front) * 0.11);
      m.im
        .setDisplaySize(size, size)
        .setPosition(m.x, m.y - m.z)
        .setAlpha(m.up ? 1 : 0.82);
      m.shade
        .setPosition(m.x, m.y + 1)
        .setAlpha(m.up || m.flying ? Math.max(0.25, 1 - m.z / 160) : 0.35)
        .setDisplaySize(size * 0.66, size * 0.24);
    }
    (this.box.list as Phaser.GameObjects.Image[]).sort((a, b) => a.y - b.y);
  }
}
