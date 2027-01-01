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
  /** Which squad of the army he is in: two may be of one kind. */
  readonly unit: number;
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
  /** Carried off: whoever holds him says where he is. */
  held: boolean;
  /** Thrown, but he comes down on his feet. */
  lands: boolean;
}

/** Not every squad has every drawing: without shields they meet a blow with their arms up. */
function pose(squad: Squad, clip: Clip, i: number): string {
  if (clip === 'kneel') return squad === 'barq' ? 'hit_0' : 'kneel_0';
  if (clip === 'block' && squad !== 'sanad') return squad === 'barq' ? 'rear_1' : 'attack_0';
  return `${clip}_${i}`;
}

/** One squad and how many men it has. */
export interface Levy {
  readonly squad: Squad;
  readonly men: number;
}
type Place = { x: number; y: number };

export class Men {
  readonly all: Man[] = [];
  now = 0;
  private units: readonly Squad[] = [];
  /** Which squad should stand in front, while any of it can. */
  first: number | null = null;
  /** The one whose turn it is, where two are of its kind. */
  acting: number | null = null;

  constructor(
    readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
    private readonly ground: Phaser.GameObjects.Container,
    private readonly fx: Effects,
    private readonly field: { readonly w: number; readonly front: number },
    /** Men in a squad, unless told otherwise. */
    private readonly count: number,
    /** Any number of squads close up in lines behind the first; without it two of them stand left and right. */
    private readonly lines = false,
  ) {}

  /** These squads come along, all of their men on their feet. */
  enlist(army: readonly (Squad | Levy)[]): void {
    const { scene, ground, box, field } = this;
    for (const m of this.all.splice(0)) {
      m.im.destroy();
      m.shade.destroy();
    }
    const levies = army.map((a) => (typeof a === 'string' ? { squad: a, men: this.count } : a));
    if (!this.lines) levies.sort((a, b) => SQUADS.indexOf(a.squad) - SQUADS.indexOf(b.squad));
    this.units = levies.map((l) => l.squad);
    this.first = this.acting = null;
    levies.forEach(({ squad, men }, unit) => {
      for (let i = 0; i < men; i++) {
        const im = new Phaser.GameObjects.Image(scene, 0, 0, `v6c:${squad}`, 'back_idle_0').setOrigin(
          0.5,
          FOOT_Y,
        );
        const shade = new Phaser.GameObjects.Image(scene, 0, 0, 'turn-shadow').setDisplaySize(40, 15);
        ground.add(shade);
        box.add(im);
        this.all.push({
          squad,
          unit,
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
          held: false,
          lands: false,
        });
      }
    });
  }

  /** All of a squad, on their feet or not. Of a kind: the acting squad, if it is of that kind. */
  private every(who: Squad | number): Man[] {
    const { acting } = this;
    const unit =
      typeof who === 'number' ? who : acting !== null && this.units[acting] === who ? acting : null;
    return this.all.filter((m) => (unit === null ? m.squad === who : m.unit === unit));
  }
  of(who: Squad | number): Man[] {
    return this.every(who).filter((m) => m.up);
  }
  standing(): Man[] {
    return this.all.filter((m) => m.up);
  }

  /** Who stands in front: the leading squad, or the first that still has men. */
  get front(): Squad {
    return this.units[this.ahead] as Squad;
  }
  set lead(squad: Squad) {
    this.first = this.units.indexOf(squad);
  }
  get ahead(): number {
    const { first, units } = this;
    if (first !== null && this.of(first).length) return first;
    const alive = units.map((_, i) => i).filter((i) => this.of(i).length);
    const by = (i: number) => SQUADS.indexOf(units[i] as Squad);
    return [...alive].sort((a, b) => by(a) - by(b))[0] ?? 0;
  }

  /** The place of man `i` of the `n` still standing in a squad. */
  private place(unit: number, i: number, n: number): Place {
    const ahead = unit === this.ahead;
    const { w, front } = this.field;
    const cols = ahead ? 10 : 7;
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    const col = i % cols;
    const shift = (row % 2) * 7 - 3;
    if (ahead) return { x: w / 2 + (col - (inRow - 1) / 2) * 35 + shift, y: front + row * 23 };
    const left = this.units.findIndex((_, u) => u !== this.ahead) === unit;
    const mid = left ? w * 0.27 : w * 0.73;
    return { x: mid + (col - (inRow - 1) / 2) * 25.5 + shift, y: front + 62 + row * 25 };
  }

  /** A hundred men in as many squads as there are: the first across the field, the others in one line or two behind. */
  private close(): Place[][] {
    const { w, front } = this.field;
    const n = this.units.map((_, i) => this.of(i).length);
    const out: Place[][] = n.map(() => []);
    const block = (unit: number, mid: number, top: number, cols: number, gap: number, deep: number) => {
      const men = n[unit] ?? 0;
      out[unit] = Array.from({ length: men }, (_, i) => {
        const row = Math.floor(i / cols);
        const inRow = Math.min(cols, men - row * cols);
        return { x: mid + ((i % cols) - (inRow - 1) / 2) * gap + (row % 2) * 7 - 3, y: top + row * deep };
      });
      return Math.ceil(men / cols) * deep;
    };
    const { ahead } = this;
    // A long line is deep only when it is all there is.
    const rows = Math.ceil((n[ahead] ?? 0) / 12);
    let y = front + block(ahead, w / 2, front, 12, 30, rows > 3 ? Math.max(13, 84 / rows) : 23) - 5;
    const rest = n.map((_, i) => i).filter((i) => i !== ahead && n[i]);
    const half = rest.length > 3 ? Math.ceil(rest.length / 2) : rest.length;
    for (const line of [rest.slice(0, half), rest.slice(half)]) {
      const all = line.reduce((m, i) => m + (n[i] ?? 0), 0);
      // As wide as it has men, with room between them; the first one on the right.
      const room = w - 24 - (line.length - 1) * 9;
      const deepest = Math.max(1, Math.ceil(all / Math.floor(room / 20.5)));
      let x = w - 12;
      let depth = 0;
      for (const i of line) {
        const wide = (room * (n[i] ?? 0)) / all;
        const cols = Math.max(1, Math.min(n[i] ?? 1, Math.ceil((n[i] ?? 0) / deepest)));
        const gap = Math.min(20.5, wide / cols);
        depth = Math.max(depth, block(i, x - wide / 2, y, cols, gap, 20));
        x -= wide + 9;
      }
      y += depth + 4;
    }
    return out;
  }

  /** Everyone still standing goes to his place; the ranks close over the gaps. */
  form(speed: number, only?: Squad): void {
    const lines = this.lines ? this.close() : null;
    this.units.forEach((squad, unit) => {
      if (only && squad !== only) return;
      const men = this.of(unit).sort((a, b) => a.y - b.y || a.x - b.x);
      // Front places first, each row filled from left to right by whoever is nearest.
      const free = [...men];
      men.forEach((_, i) => {
        const p = lines?.[unit]?.[i] ?? this.place(unit, i, men.length);
        let best = 0;
        free.forEach((m, k) => {
          const b = free[best] as Man;
          if (Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y)) best = k;
        });
        const [m] = free.splice(best, 1);
        if (m) m.goal = { ...p, speed };
      });
    });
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
  fell(who: Squad | number, n: number, at: { x: number; y: number }, force: number): void {
    const near = this.of(who)
      .sort((a, b) => Math.hypot(a.x - at.x, (a.y - at.y) * 1.5) - Math.hypot(b.x - at.x, (b.y - at.y) * 1.5))
      .slice(0, n);
    for (const m of near) {
      m.up = false;
      this.toss(m, at, force);
    }
  }

  /** So many of a squad lay there before the screen opened. */
  lay(who: number, n: number, place: (m: Man) => Place): void {
    for (const m of this.of(who).slice(0, n)) {
      m.up = false;
      m.goal = null;
      m.clip = 'death';
      m.since = -10_000;
      const at = place(m);
      [m.x, m.y] = [at.x, at.y];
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
  raise(who: Squad | number, n: number): void {
    this.lift(
      this.every(who)
        .filter((m) => !m.up && !m.held && !m.lands)
        .slice(0, n),
    );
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

  /** So many of a squad are snatched away, the ones nearest to the blow. */
  seize(who: Squad, n: number, at: Place): Man[] {
    const near = this.of(who)
      .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))
      .slice(0, n);
    for (const m of near) {
      Object.assign(m, { up: false, held: true, flying: true, goal: null, joy: 0, clip: 'hit', hold: 1 });
      m.since = this.now;
    }
    return near;
  }
  /** So many of a squad that lie there are in her talons: the screen opened with them up there. */
  hang(who: Squad, n: number): Man[] {
    const some = this.every(who)
      .filter((m) => !m.up)
      .slice(0, n);
    for (const m of some) Object.assign(m, { held: true, flying: true, clip: 'hit', hold: 1 });
    return some;
  }
  /** Let go of in the air: the first `up` of them land on their feet, the others hard. */
  drop(men: readonly Man[], up: number): void {
    men.forEach((m, i) => {
      const ground = this.field.front + 20 + m.nudge * 44;
      m.held = false;
      m.lands = i < up;
      m.im.setVisible(true);
      m.z = Math.max(10, ground - m.y);
      m.y = ground;
      m.vx = (m.nudge - 0.5) * 190;
      m.vy = 0;
      m.vz = 60 + m.nudge * 90;
    });
  }
  /** Gone for the rest of the fight. */
  lose(men: readonly Man[]): void {
    for (const m of men) {
      m.im.destroy();
      m.shade.destroy();
      this.all.splice(this.all.indexOf(m), 1);
    }
  }

  step(dt: number): void {
    const s = dt / 1000;
    this.now += dt;
    for (const m of this.all) {
      if (m.held) m.im.rotation = Math.sin(this.now / 130 + m.nudge * 6) * 0.35;
      else if (m.flying) {
        m.x += m.vx * s;
        m.y += m.vy * s;
        m.z += m.vz * s;
        m.vz -= 780 * s;
        if (m.lands) m.im.rotation *= 0.9;
        else m.im.rotation += (m.vx > 0 ? 7 : -7) * s;
        if (m.z <= 0 && m.vz < 0) {
          m.z = 0;
          m.flying = false;
          m.im.rotation = 0;
          m.x = Math.max(14, Math.min(this.field.w - 14, m.x));
          m.clip = m.lands ? 'kneel' : 'death';
          m.since = this.now;
          m.hold = m.lands ? 0 : null;
          m.up = m.lands;
          m.lands = false;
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
      const size = (this.lines ? 53 : 58) + Math.max(-14, (m.y - this.field.front) * 0.11);
      m.im
        .setDisplaySize(size, size)
        .setPosition(m.x, m.y - m.z)
        .setAlpha(m.up || m.held || m.lands ? 1 : 0.82);
      m.shade
        .setPosition(m.x, m.y + 1)
        .setAlpha(m.held ? 0 : m.up || m.flying ? Math.max(0.25, 1 - m.z / 160) : 0.35)
        .setDisplaySize(size * 0.66, size * 0.24);
    }
    (this.box.list as Phaser.GameObjects.Image[]).sort((a, b) => a.y - b.y);
  }
}
