/**
 * A live fight with the scorpion (trial only): the same seeded, pure stepping as the ranks simulator, but squads take
 * orders while it runs. One `step` is a tenth of a second. The same seed and the same orders at the same ticks give the
 * same fight (`replayBeastFight`), which is what a server would need to check a player's result.
 *
 * The fight writes a ranks log as it goes, so the battle scene draws the soldiers from it as in any replay.
 */
import type { V6xType } from '../../config/battleSimHex.ts';
import { V6X_TYPES } from '../../config/battleSimHex.ts';
import { BATTLE_SIM_RANKS } from '../../config/battleSimRanks.ts';
import { BEAST, type BeastBlow } from '../../config/beast.ts';
import { createRng } from '../../random.ts';
import { ranksSquadDepth, ranksSquadWidth } from '../ranks/sim.ts';
import type { CombatRanksEvent, CombatRanksFrame, CombatRanksLog } from '../ranks/types.ts';

export type BeastSide = 'front' | 'left' | 'right';

export type BeastOrder =
  /** `run`: at a sprint (wings trial only: men sent to take a blow for the others). */
  | { readonly kind: 'move'; readonly x: number; readonly y: number; readonly run?: true }
  | { readonly kind: 'attack'; readonly side: BeastSide }
  /** `at`: where the fire or the arrows fall, where the horses ride, or the squad to be cured. */
  | { readonly kind: 'skill'; readonly at?: { readonly x: number; readonly y: number } };

/** Skills that are pointed at something, and how far from the squad they reach. */
export const BEAST_AIM: Readonly<Partial<Record<V6xType, number>>> = {
  sapper: BEAST.fire.reach,
  archer: BATTLE_SIM_RANKS.units.archer.reach,
  /** Anywhere on the field. */
  cavalry: Infinity,
  hakim: BEAST.cure.radius,
};

/** Her blows. Each is written when its warning starts, with the tick it will land; the outcome is filled in then. */
export type BeastAct =
  | {
      kind: 'sweep';
      from: number;
      tick: number;
      /** Men caught; -1 until it lands. */
      hit: number;
      /** Nobody was near her, so she threw stones here. */
      thrown?: { x: number; y: number };
    }
  | {
      kind: 'sting';
      from: number;
      tick: number;
      /** Her tail is in the ground until then. */
      until: number;
      at: { x: number; y: number };
      /** `stuck`: held fast and open. `tug`: held for a moment only. */
      grip: 'stuck' | 'tug' | 'free';
    }
  | { kind: 'brood'; tick: number }
  | {
      /** Under the sand from `tick`, out at (x, y) from `up` to `until`, home again at `home`. */
      kind: 'dive';
      tick: number;
      up: number;
      until: number;
      home: number;
      x: number;
      y: number;
      guarded: boolean;
    };

export interface BeastFire {
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly until: number;
  /** Thrown from here. */
  readonly by: { readonly x: number; readonly y: number };
}

/** Arrows in the air from `from`, down at (x, y) on `until`. */
export type BeastRain = BeastFire;

export interface BeastCure {
  readonly tick: number;
  /** The squad that was cured, and where the flask was thrown from. */
  readonly squad: number;
  readonly by: { readonly x: number; readonly y: number };
}

export interface BeastFrame {
  readonly tick: number;
  readonly damage: number;
  /** The groups of small scorpions: id, x, y, how many. */
  readonly brood: readonly (readonly [number, number, number, number])[];
}

export interface BeastTrack {
  readonly acts: BeastAct[];
  readonly fires: BeastFire[];
  readonly cures: BeastCure[];
  readonly rains: BeastRain[];
  readonly charges: { readonly squad: number; readonly from: number; readonly until: number }[];
  readonly frames: BeastFrame[];
  damage: number;
  readonly byUnit: Record<V6xType, number>;
  /** Men lost to each blow. */
  readonly fell: Record<BeastBlow, number>;
  /** Times her tail was held fast. */
  held: number;
  /** She lost all the health this phase had. */
  beaten: boolean;
}

export type BeastLog = Omit<CombatRanksLog, 'frames' | 'events' | 'summary'> & {
  readonly frames: CombatRanksFrame[];
  readonly events: CombatRanksEvent[];
  summary: CombatRanksLog['summary'];
  readonly beast: BeastTrack;
};

export interface BeastFightInput {
  readonly units: readonly V6xType[];
  readonly seed: string;
  readonly health: number;
  /** Sanad's lesson: no losses, no end, and only the blow asked for with `threaten`. */
  readonly lesson?: boolean;
  /** Where each squad stands at the start, when the player chose it (wings trial). */
  readonly places?: readonly { readonly x: number; readonly y: number }[];
}

/** What the screen needs to know about a squad besides its place on the field. */
export interface BeastSquadView {
  readonly unit: V6xType;
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly halfW: number;
  readonly halfD: number;
  /** Where it is going, if it is. */
  readonly goal: { readonly x: number; readonly y: number } | null;
  readonly attacking: boolean;
  /** Share of its skill still to wait for: 0 = ready. */
  readonly wait: number;
  readonly skillOn: boolean;
}

interface Squad {
  readonly i: number;
  readonly unit: V6xType;
  readonly start: number;
  readonly manHp: number;
  readonly power: number;
  x: number;
  y: number;
  angle: number;
  n: number;
  hp: number;
  order: Exclude<BeastOrder, { kind: 'skill' }> | null;
  moving: boolean;
  skillUntil: number;
  readyAt: number;
  poison: { left: number; hit: number };
}

interface Brood {
  readonly id: number;
  x: number;
  y: number;
  hp: number;
}

/** Not `Math.hypot`: its last digit differs between browsers, and the server must reach the player's own result. */
const dist = (dx: number, dy: number) => Math.sqrt(dx * dx + dy * dy);

const RANGED: ReadonlySet<V6xType> = new Set(['archer', 'sapper']);
const PLANTED: ReadonlySet<V6xType> = new Set(['shieldbearer', 'halberdier']);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Fighters in front, those who shoot or heal behind them. */
const isBack = (u: V6xType) => RANGED.has(u) || u === 'hakim';

/** Where the chosen squads stand when the fight begins. */
export function beastPlaces(units: readonly V6xType[]): { x: number; y: number }[] {
  const { width } = BATTLE_SIM_RANKS;
  const places: { x: number; y: number }[] = [];
  for (const back of [false, true]) {
    const row = units.map((u, i) => ({ u, i })).filter(({ u }) => isBack(u) === back);
    row.forEach(({ i }, k) => {
      places[i] = { x: Math.round((width * (k + 1)) / (row.length + 1)), y: back ? 420 : 325 };
    });
  }
  return places;
}

export class BeastFight {
  readonly log: BeastLog;
  /** Every order that was taken, which is all `replayBeastFight` needs besides the input. */
  readonly orders: BeastOrderRecord[] = [];
  tick = 0;
  done = false;
  private readonly rng;
  private readonly squads: Squad[];
  private broods: Brood[] = [];
  private born = 0;
  private bag: BeastBlow[] = [];
  private nextBlow: number = BEAST.mind.first;
  private readonly at: { x: number; y: number } = { ...BEAST.home };
  private openUntil = -1;
  /** Blow under way. */
  private now: BeastAct | null = null;
  private prey: Squad | null = null;
  private under = false;
  /** Whether the last blow of a lesson found somebody. */
  struck = false;

  private readonly input: BeastFightInput;

  constructor(input: BeastFightInput) {
    this.input = input;
    const cfg = BATTLE_SIM_RANKS;
    this.rng = createRng(`beast-live:${input.seed}`);
    const places = input.places ?? beastPlaces(input.units);
    this.squads = input.units.map((unit, i) => {
      const u = cfg.units[unit];
      const { x, y } = places[i] as { x: number; y: number };
      return {
        i,
        unit,
        start: BEAST.menPerSquad,
        manHp: u.hp,
        power: u.power * cfg.combat.volleyScale * (u.melee ? cfg.rules.meleeScale : 1),
        x,
        y,
        angle: 0,
        n: BEAST.menPerSquad,
        hp: BEAST.menPerSquad * u.hp,
        order: null,
        moving: false,
        skillUntil: -1,
        readyAt: 0,
        poison: { left: 0, hit: 0 },
      };
    });
    const meta = (id: number, x: number, y: number) =>
      ({
        id,
        side: 'defender',
        unit: 'shieldbearer',
        level: 1,
        startN: 0,
        startRows: 1,
        x,
        y,
        angle: 180,
      }) as const;
    const first = this.squads.length;
    this.log = {
      sim_version: 15,
      terrain: 'plain',
      width: cfg.width,
      height: cfg.height,
      defenderFortLevel: 0,
      squads: [
        ...this.squads.map((s) => ({
          id: s.i,
          side: 'attacker' as const,
          unit: s.unit,
          level: 1,
          startN: s.start,
          startRows: BEAST.rows,
          x: s.x,
          y: s.y,
          angle: 0,
        })),
        // She and her two groups of young stand in the log as squads without men, so shots have somewhere to go.
        meta(first, BEAST.home.x, BEAST.home.y),
        meta(first + 1, 14, BEAST.brood.y),
        meta(first + 2, 386, BEAST.brood.y),
      ],
      frames: [],
      events: [],
      summary: this.summary(),
      beast: {
        acts: [],
        fires: [],
        cures: [],
        rains: [],
        charges: [],
        frames: [],
        damage: 0,
        byUnit: Object.fromEntries(V6X_TYPES.map((t) => [t, 0])) as Record<V6xType, number>,
        fell: { sweep: 0, sting: 0, dive: 0, brood: 0 },
        held: 0,
        beaten: false,
      },
    };
    this.snapshot();
  }

  /** Where a throw or a volley pointed at `to` lands: there, or as far that way as it reaches. */
  spot(squad: number, to: { x: number; y: number }) {
    const s = this.squads[squad];
    if (!s) return to;
    const far = dist(to.x - s.x, to.y - s.y);
    const k = Math.min(1, (BEAST_AIM[s.unit] ?? 0) / Math.max(1, far));
    return { x: clamp(s.x + (to.x - s.x) * k, 10, 390), y: clamp(s.y + (to.y - s.y) * k, 10, 530) };
  }

  /** The ride a charge pointed at `to` takes, corner by corner. */
  chargePath(squad: number, to: { x: number; y: number }): { x: number; y: number }[] {
    const s = this.squads[squad];
    if (!s) return [];
    const order = this.chargeOrder(to);
    const path: { x: number; y: number }[] = [];
    let from = { x: s.x, y: s.y };
    for (let i = 0; i < 3; i++) {
      const next = this.goal({ ...s, ...from, order });
      if (!next || dist(next.x - from.x, next.y - from.y) < 3) break;
      path.push(next);
      from = next;
    }
    return path;
  }

  /** On her they strike the side they are pointed at; elsewhere they ride to the place. */
  private chargeOrder(to: { x: number; y: number }): Squad['order'] {
    return this.onBody(to.x, to.y)
      ? { kind: 'attack', side: this.sideOf(to.x, to.y) }
      : { kind: 'move', x: clamp(to.x, 20, 380), y: clamp(to.y, 20, 520) };
  }

  /** The front of her, for a skill that is not pointed anywhere. */
  private get belly() {
    return { x: this.at.x, y: this.at.y + 40 };
  }

  /** Whether a circle touches her where she stands. */
  private touches(c: { x: number; y: number }, radius: number) {
    if (this.under) return false;
    const dx = Math.max(0, Math.abs(c.x - this.at.x) - BEAST.body.side);
    const dy = Math.max(0, Math.abs(c.y - this.at.y) - BEAST.body.front);
    return dist(dx, dy) < radius;
  }

  private wound(by: V6xType, amount: number) {
    this.log.beast.damage += amount;
    this.log.beast.byUnit[by] += amount;
  }

  /** The squad a cure pointed at `to` goes to: the nearest to that place among those in reach. */
  cureTarget(squad: number, to: { x: number; y: number }): number | null {
    const s = this.squads[squad];
    if (!s) return null;
    const off = (o: Squad) => dist(o.x - to.x, o.y - to.y);
    const near = this.alive()
      .filter((o) => dist(o.x - s.x, o.y - s.y) <= BEAST.cure.radius && off(o) <= BEAST.cure.pick)
      .sort((a, b) => off(a) - off(b) || a.i - b.i)[0];
    return near?.i ?? null;
  }

  /** Left to himself he helps the poisoned first, then the weakest. */
  private needy(s: Squad): number {
    const need = (o: Squad) => o.hp / (o.n * o.manHp) - (o.poison.left > 0 ? 10 : 0);
    return (
      this.alive()
        .filter((o) => dist(o.x - s.x, o.y - s.y) <= BEAST.cure.radius)
        .sort((a, b) => need(a) - need(b) || a.i - b.i)[0]?.i ?? s.i
    );
  }

  /** False when the squad is gone, the skill is not ready or has nobody to go to, or the fight is over. */
  order(squad: number, order: BeastOrder): boolean {
    const taken = this.obey(squad, order);
    if (taken) this.orders.push([this.tick, squad, order]);
    return taken;
  }

  private obey(squad: number, order: BeastOrder): boolean {
    const s = this.squads[squad];
    if (!s || s.n <= 0 || this.done) return false;
    if (order.kind !== 'skill') {
      s.order =
        order.kind === 'move'
          ? {
              kind: 'move',
              x: clamp(order.x, 20, 380),
              y: clamp(order.y, 20, 520),
              ...(order.run ? { run: true as const } : {}),
            }
          : order;
      // Moving off gives up a planted stance.
      if (PLANTED.has(s.unit) && this.on(s)) s.skillUntil = this.tick;
      return true;
    }
    if (this.tick < s.readyAt) return false;
    const ward = s.unit !== 'hakim' ? null : order.at ? this.cureTarget(squad, order.at) : this.needy(s);
    if (s.unit === 'hakim' && ward === null) return false;
    const skill = BEAST.skills[s.unit];
    s.readyAt = this.tick + (this.input.lesson ? Math.max(skill.lasts, BEAST.lesson.again) : skill.again);
    s.skillUntil = this.tick + skill.lasts;
    if (PLANTED.has(s.unit)) {
      s.order = null;
      this.say(s.unit === 'shieldbearer' ? 'shieldwall' : 'brace', s, this.squads.length);
    } else if (s.unit === 'cavalry') {
      this.log.beast.charges.push({ squad: s.i, from: this.tick, until: s.skillUntil });
      s.order = order.at
        ? this.chargeOrder(order.at)
        : { kind: 'attack', side: s.order?.kind === 'attack' ? s.order.side : this.sideOf(s.x, s.y) };
    } else if (s.unit === 'archer') {
      const near = this.nearBrood(s);
      const to = order.at ?? (near && !this.open ? near : this.belly);
      const spot = this.spot(squad, to);
      this.log.beast.rains.push({
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        from: this.tick,
        until: s.skillUntil,
        by: { x: Math.round(s.x), y: Math.round(s.y) },
      });
    } else if (s.unit === 'sapper') {
      const near = this.nearBrood(s);
      const spot = order.at
        ? this.spot(squad, order.at)
        : near && this.broodGap(s, near) <= BEAST.fire.reach
          ? { x: near.x, y: near.y }
          : this.open
            ? this.spot(squad, this.belly)
            : { x: s.x, y: s.y - BEAST.fire.ahead };
      this.log.beast.fires.push({
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        from: this.tick,
        until: s.skillUntil,
        by: { x: Math.round(s.x), y: Math.round(s.y) },
      });
    } else if (s.unit === 'hakim') {
      const o = this.squads[ward ?? s.i] ?? s;
      o.poison.left = 0;
      this.mend(o, BEAST.cure.perMan * o.n);
      this.log.beast.cures.push({
        tick: this.tick,
        squad: o.i,
        by: { x: Math.round(s.x), y: Math.round(s.y) },
      });
    }
    return true;
  }

  /** Which side of her a point is on. */
  sideOf(x: number, y: number): BeastSide {
    if (y > this.at.y + BEAST.body.front * 0.7 || Math.abs(x - this.at.x) < 55) return 'front';
    return x < this.at.x ? 'left' : 'right';
  }

  /** Whether a point is on her body, as she stands now. */
  onBody(x: number, y: number): boolean {
    return (
      !this.under &&
      Math.abs(x - this.at.x) < BEAST.body.side + 14 &&
      y < this.at.y + BEAST.body.front + 6 &&
      y > this.at.y - 110
    );
  }

  /** Lesson only: her tail goes for this squad, with a long warning. */
  threaten(squad: number): void {
    const s = this.squads[squad];
    if (!this.input.lesson || this.now || !s) return;
    const at = this.tick + BEAST.lesson.windup;
    this.struck = false;
    this.now = {
      kind: 'sting',
      from: this.tick,
      tick: at,
      until: at + BEAST.sting.free,
      at: { x: Math.round(s.x), y: Math.round(s.y) },
      grip: 'free',
    };
    this.log.beast.acts.push(this.now);
  }

  view(): BeastSquadView[] {
    return this.squads.map((s) => ({
      unit: s.unit,
      n: s.n,
      x: s.x,
      y: s.y,
      halfW: this.w(s) / 2,
      halfD: this.d(s) / 2,
      goal: s.moving ? this.goal(s) : null,
      attacking: s.order?.kind === 'attack',
      wait: clamp((s.readyAt - this.tick) / BEAST.skills[s.unit].again, 0, 1),
      skillOn: this.on(s),
    }));
  }

  get open(): boolean {
    return this.tick <= this.openUntil;
  }

  step(): void {
    if (this.done) return;
    this.tick += 1;
    this.mind();
    this.walk();
    this.burn();
    this.trample();
    this.rainDown();
    const shots = this.tick % BEAST.volleyEveryTicks === 0 ? this.volley() : undefined;
    this.broods = this.broods.filter((b) => b.hp > 0);
    for (const s of this.alive())
      // The wall stays drawn for as long as it is up.
      if (s.unit === 'shieldbearer' && this.on(s) && (s.skillUntil - this.tick) % 20 === 0)
        this.say('shieldwall', s);
    const { beast } = this.log;
    beast.beaten = beast.damage >= this.input.health;
    this.done = !this.input.lesson && (beast.beaten || !this.alive().length || this.tick >= BEAST.maxTicks);
    if (this.done) {
      beast.damage = Math.round(Math.min(beast.damage, this.input.health));
      this.log.summary = this.summary();
    }
    this.snapshot(shots);
  }

  /* ---------------------------------------------------------------- squads */

  private alive() {
    return this.squads.filter((s) => s.n > 0);
  }
  private on(s: Squad) {
    return this.tick < s.skillUntil;
  }
  private w(s: Squad) {
    return ranksSquadWidth({ n: s.n, rows: BEAST.rows, angle: s.angle });
  }
  private d(s: Squad) {
    return ranksSquadDepth({ n: s.n, rows: BEAST.rows, angle: s.angle });
  }
  private vary() {
    return 1 + (this.rng.next() * 2 - 1) * BEAST.seedVariance;
  }
  private say(kind: CombatRanksEvent['kind'], s: Squad, target?: number) {
    this.log.events.push({
      tick: this.tick,
      kind,
      actor: s.i,
      ...(target === undefined ? {} : { target }),
      side: 'attacker',
      x: Math.round(s.x),
      y: Math.round(s.y),
    });
  }

  private hurt(s: Squad, amount: number, by: BeastBlow) {
    if (this.input.lesson || s.n <= 0 || amount <= 0) return;
    s.hp -= amount;
    const left = clamp(Math.ceil(s.hp / s.manHp - 1e-9), 0, s.n);
    this.log.beast.fell[by] += s.n - left;
    s.n = left;
  }

  private mend(s: Squad, amount: number) {
    s.hp = Math.max(s.hp, Math.min(s.n * s.manHp * BEAST.cure.over, s.hp + amount));
  }

  /** Distance from the edge of a squad to her body. */
  private gap(s: Squad) {
    const dx = Math.max(0, Math.abs(s.x - this.at.x) - BEAST.body.side - this.w(s) / 2);
    const dy = Math.max(0, Math.abs(s.y - this.at.y) - BEAST.body.front - this.d(s) / 2);
    return dist(dx, dy);
  }

  private broodGap(s: Squad, b: Brood) {
    return dist(
      Math.max(0, Math.abs(s.x - b.x) - this.w(s) / 2),
      Math.max(0, Math.abs(s.y - b.y) - this.d(s) / 2),
    );
  }

  private nearBrood(s: Squad): Brood | undefined {
    return this.broods
      .filter((b) => b.hp > 0)
      .sort((p, q) => this.broodGap(s, p) - this.broodGap(s, q) || p.id - q.id)[0];
  }

  private goal(s: Squad): { x: number; y: number } | null {
    if (!s.order || (PLANTED.has(s.unit) && this.on(s))) return null;
    if (s.order.kind === 'move') return s.order;
    if (this.under) return null;
    const { x, y } = this.at;
    const { front, side } = BEAST.body;
    if (isBack(s.unit)) {
      const reach = BATTLE_SIM_RANKS.units[s.unit].reach * 0.85;
      return this.gap(s) <= reach ? null : { x: s.x, y: y + front + reach + this.d(s) / 2 };
    }
    if (s.order.side === 'front') return { x: x + clamp(s.x - x, -62, 62), y: y + front + this.d(s) / 2 + 2 };
    const sign = s.order.side === 'left' ? -1 : 1;
    const lane = clamp(x + sign * (side + 22), 20, 380);
    // Round the corner of her claws first, then up her side.
    return s.y > y + front && Math.abs(s.x - lane) > 14
      ? { x: lane, y: y + front + 34 }
      : { x: lane, y: y + 14 };
  }

  private walk() {
    const cfg = BATTLE_SIM_RANKS;
    for (const s of this.alive()) {
      const to = this.goal(s);
      let speed = (cfg.units[s.unit].speed / 10) * BEAST.pace;
      if (s.unit === 'cavalry' && this.on(s)) speed *= BEAST.charge.speed;
      else if (s.order?.kind === 'move' && s.order.run) speed *= BEAST.run;
      let went = 0;
      if (to) {
        const dx = to.x - s.x;
        const dy = to.y - s.y;
        const far = dist(dx, dy);
        went = Math.min(speed, far);
        if (far > 0.5) {
          s.x += (dx / far) * went;
          s.y += (dy / far) * went;
          // Sideways they turn; forwards and back they keep facing her.
          if (went > 1) s.angle = Math.abs(dx) > Math.abs(dy) * 1.6 ? (dx < 0 ? 270 : 90) : 0;
        } else went = 0;
      }
      s.moving = went > 0.5;
      if (s.moving) continue;
      if (s.order?.kind === 'move') s.order = null;
      const side = this.sideOf(s.x, s.y);
      s.angle = !this.under && this.gap(s) < 40 && side !== 'front' ? (side === 'left' ? 90 : 270) : 0;
    }
    const list = this.alive();
    for (const a of list)
      for (const b of list) {
        if (a.i >= b.i) continue;
        const ox = (this.w(a) + this.w(b)) / 2 - 4 - Math.abs(a.x - b.x);
        const oy = (this.d(a) + this.d(b)) / 2 - 4 - Math.abs(a.y - b.y);
        // Squads pass through one another on the move; standing, they make room.
        if (ox <= 0 || oy <= 0 || a.moving || b.moving) continue;
        const dir = a.x === b.x ? (a.i % 2 ? 1 : -1) : Math.sign(a.x - b.x);
        const push = Math.min(1.6, ox / 2);
        if (!this.on(a)) a.x += dir * push;
        if (!this.on(b)) b.x -= dir * push;
      }
    for (const s of list) {
      if (!this.under) {
        const inX = BEAST.body.side - 12 + this.w(s) / 2 - Math.abs(s.x - this.at.x);
        const inY = BEAST.body.front - 8 + this.d(s) / 2 - Math.abs(s.y - this.at.y);
        // Nobody stands inside her.
        if (inX > 0 && inY > 0) {
          if (inX < inY) s.x += (s.x < this.at.x ? -1 : 1) * Math.min(6, inX);
          else s.y += Math.min(6, inY);
        }
      }
      s.x = clamp(s.x, this.w(s) / 2, cfg.width - this.w(s) / 2);
      s.y = clamp(s.y, this.d(s) / 2, cfg.height - this.d(s) / 2);
    }
    for (const b of this.broods) {
      const prey = list.sort((p, q) => this.broodGap(p, b) - this.broodGap(q, b) || p.i - q.i)[0];
      if (!prey || this.broodGap(prey, b) < 9) continue;
      const far = dist(prey.x - b.x, prey.y - b.y) || 1;
      b.x += ((prey.x - b.x) / far) * BEAST.brood.speed;
      b.y += ((prey.y - b.y) / far) * BEAST.brood.speed;
    }
  }

  private burn() {
    for (const f of this.log.beast.fires) {
      if (this.tick < f.from || this.tick >= f.until) continue;
      for (const b of this.broods)
        if (dist(b.x - f.x, b.y - f.y) < BEAST.fire.radius) b.hp -= BEAST.fire.perTick;
      if (this.touches(f, BEAST.fire.radius))
        this.wound('sapper', BEAST.fire.her * (this.open ? BEAST.shell.open : BEAST.shell.closed));
    }
  }

  /** Young in the way of a charge go under the hooves. */
  private trample() {
    for (const s of this.alive()) {
      if (s.unit !== 'cavalry' || !this.on(s) || !s.moving) continue;
      for (const b of this.broods) if (this.broodGap(s, b) < 10) b.hp -= BEAST.charge.trample;
    }
  }

  private rainDown() {
    const { mult, radius, brood } = BEAST.rain;
    const s = this.squads.find((o) => o.unit === 'archer');
    if (!s || s.n <= 0) return;
    for (const r of this.log.beast.rains) {
      if (this.tick !== r.until) continue;
      const force = s.power * s.n * mult * this.vary();
      for (const b of this.broods) if (dist(b.x - r.x, b.y - r.y) < radius) b.hp -= force * brood;
      if (this.touches(r, radius))
        this.wound(
          'archer',
          force * BEAST.versus.archer * (this.open ? BEAST.shell.open : BEAST.shell.arrow),
        );
    }
  }

  private volley(): [number, number][] {
    const shots: [number, number][] = [];
    const her = this.squads.length;
    const open = this.open;
    const room: Record<BeastSide, number> = {
      front: BEAST.room.front,
      left: BEAST.room.side,
      right: BEAST.room.side,
    };
    for (const b of this.broods) {
      const prey = this.alive().sort((p, q) => this.broodGap(p, b) - this.broodGap(q, b) || p.i - q.i)[0];
      if (!prey || this.broodGap(prey, b) > BEAST.brood.reach) continue;
      const many = Math.ceil(b.hp / BEAST.brood.hp);
      this.hurt(prey, many * BEAST.brood.power * (this.walled(prey) ? 0.4 : 1) * this.vary(), 'brood');
    }
    for (const s of this.alive()) {
      if (s.poison.left > 0) {
        s.poison.left -= 1;
        this.hurt(s, s.poison.hit, 'sting');
        if (s.n <= 0) continue;
      }
      const u = BATTLE_SIM_RANKS.units[s.unit];
      if (s.unit === 'hakim') {
        const ward = this.alive()
          .filter((o) => o !== s && o.hp < o.n * o.manHp && dist(o.x - s.x, o.y - s.y) <= u.reach)
          .sort((a, b) => a.hp / (a.n * a.manHp) - b.hp / (b.n * b.manHp) || a.i - b.i)[0];
        if (ward) {
          this.mend(ward, (u.healPerMan ?? 0) * s.n * BEAST.heal);
          shots.push([s.i, ward.i]);
        }
        continue;
      }
      const ranged = RANGED.has(s.unit);
      const files = Math.ceil(s.n / BEAST.rows);
      const rules = BATTLE_SIM_RANKS.rules;
      const rank = s.unit === 'halberdier' ? rules.spearRankFactor : rules.meleeRankFactor;
      const near = this.nearBrood(s);
      if (near && this.broodGap(s, near) <= 22) {
        near.hp -= s.power * Math.min(s.n, files * rank) * (ranged ? 0.5 : 1) * this.vary();
        shots.push([s.i, her + 1 + (near.id % 2)]);
        continue;
      }
      if (this.under || (ranged && s.moving)) continue;
      // Their arrows are on the way to the place they were pointed at.
      if (s.unit === 'archer' && this.on(s)) continue;
      const gap = this.gap(s);
      let men = s.n;
      let part: number = open ? BEAST.shell.open : BEAST.shell.closed;
      if (ranged) {
        if (gap > u.reach) continue;
        if (!open) part = BEAST.shell.arrow;
      } else {
        if (gap > u.reach + 6) continue;
        const side = this.sideOf(s.x, s.y);
        const fit = Math.min(files, room[side]);
        room[side] -= fit;
        men = Math.min(s.n, fit * rank);
        if (men <= 0) continue;
        if (s.unit === BEAST.shellBreaker) {
          if (this.on(s)) part = open ? part * BEAST.breaker.open : BEAST.breaker.closed;
          else if (!open) part = BEAST.shell.axe;
        }
        if (s.unit === 'cavalry' && this.on(s)) {
          men *= BEAST.charge.mult;
          s.skillUntil = this.tick;
          this.say('charge', s, her);
        }
      }
      const dealt = s.power * men * BEAST.versus[s.unit] * part * this.vary();
      this.wound(s.unit, dealt);
      shots.push([s.i, her]);
    }
    return shots;
  }

  private walled(s: Squad) {
    return s.unit === 'shieldbearer' && this.on(s);
  }

  /* ---------------------------------------------------------------- her mind */

  private mind() {
    const act = this.now;
    if (act) {
      this.follow(act);
      return;
    }
    if (this.input.lesson || this.tick < this.nextBlow) return;
    if (!this.bag.length) {
      this.bag = [...BEAST.bag];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const k = this.rng.int(0, i);
        [this.bag[i], this.bag[k]] = [this.bag[k] as BeastBlow, this.bag[i] as BeastBlow];
      }
    }
    this.begin(this.bag.pop() as BeastBlow);
  }

  private rest() {
    this.now = null;
    this.nextBlow = this.tick + this.rng.int(BEAST.mind.gapMin, BEAST.mind.gapMax);
  }

  private inClaws(s: Squad) {
    const { halfWidth, above, depth } = BEAST.sweep;
    return (
      Math.abs(s.x - this.at.x) - this.w(s) / 2 < halfWidth &&
      s.y + this.d(s) / 2 > this.at.y - above &&
      s.y - this.d(s) / 2 < this.at.y + BEAST.body.front + depth
    );
  }

  private begin(blow: BeastBlow) {
    const { tick } = this;
    const squads = this.alive();
    const round = (s: Squad) => ({ x: Math.round(s.x), y: Math.round(s.y) });
    const pick = (list: readonly Squad[]) => list[this.rng.int(0, list.length - 1)];
    let act: BeastAct | null = null;
    if (blow === 'sweep') {
      if (squads.some((s) => this.inClaws(s))) {
        act = { kind: 'sweep', from: tick, tick: tick + BEAST.sweep.windup, hit: -1 };
      } else {
        const near = squads.sort((a, b) => this.gap(a) - this.gap(b) || a.i - b.i)[0];
        if (near)
          act = { kind: 'sweep', from: tick, tick: tick + BEAST.stones.windup, hit: -1, thrown: round(near) };
      }
    } else if (blow === 'sting') {
      // She goes for a crowd and keeps away from shields while there is anybody else.
      const soft = squads.filter((s) => s.unit !== 'shieldbearer');
      const pool = soft.length ? soft : squads;
      const most = Math.max(...pool.map((s) => s.n));
      const prey = pick(pool.filter((s) => s.n >= most * 0.7));
      if (prey) {
        const at = tick + BEAST.sting.windup;
        act = {
          kind: 'sting',
          from: tick,
          tick: at,
          until: at + BEAST.sting.free,
          at: round(prey),
          grip: 'free',
        };
      }
    } else if (blow === 'dive') {
      const soft = squads.filter((s) => s.unit !== BEAST.dive.guard.unit);
      const prey = (soft.length ? soft : squads).sort((a, b) => b.y - a.y || a.i - b.i)[0];
      if (prey) {
        const up = tick + BEAST.dive.under;
        const until = up + BEAST.dive.out;
        act = {
          kind: 'dive',
          tick,
          up,
          until,
          home: until + BEAST.dive.back,
          x: clamp(Math.round(prey.x), 70, 330),
          y: clamp(Math.round(prey.y), 250, 440),
          guarded: false,
        };
        this.under = true;
      }
    } else {
      for (const x of [14, 386])
        this.broods.push({ id: this.born++, x, y: BEAST.brood.y, hp: BEAST.brood.men * BEAST.brood.hp });
      act = { kind: 'brood', tick };
    }
    if (!act) return;
    this.log.beast.acts.push(act);
    this.now = act;
    if (act.kind === 'brood') this.rest();
  }

  /** Share of a squad caught by a blow on a spot. */
  private caught(s: Squad, at: { x: number; y: number }, full: number, radius: number) {
    return clamp(1 - (dist(s.x - at.x, s.y - at.y) - full) / (radius - full), 0, 1);
  }

  private follow(act: BeastAct) {
    const { tick } = this;
    if (act.kind === 'sweep' && tick >= act.tick) {
      act.hit = 0;
      const { thrown } = act;
      const { sweep, stones } = BEAST;
      const caught = this.alive().filter((s) =>
        thrown ? this.caught(s, thrown, 16, stones.radius) > 0 : this.inClaws(s),
      );
      const walls = caught.filter((s) => this.walled(s));
      for (const s of caught) {
        act.hit += s.n;
        const guard = this.walled(s)
          ? thrown
            ? stones.wall
            : sweep.wall
          : walls.some((o) => dist(o.x - s.x, o.y - s.y) < sweep.cover)
            ? sweep.covered
            : 1;
        const share = thrown ? this.caught(s, thrown, 16, stones.radius) : 1;
        this.hurt(s, (thrown ? stones : sweep).perMan * s.n * share * guard * this.vary(), 'sweep');
      }
      this.rest();
    } else if (act.kind === 'sting') {
      const { sting } = BEAST;
      if (tick === act.tick) {
        for (const s of this.alive()) {
          const share = this.caught(s, act.at, sting.full, sting.radius);
          if (share <= 0) continue;
          this.struck = true;
          if (this.input.lesson) continue;
          const wall = this.walled(s);
          if (wall) act.grip = 'stuck';
          else if (s.unit === 'shieldbearer' && act.grip === 'free') act.grip = 'tug';
          this.hurt(s, sting.perMan * s.n * share * (wall ? sting.wall : 1) * this.vary(), 'sting');
          if (!wall)
            s.poison = {
              left: sting.poisonVolleys,
              hit: (sting.poison * s.n * share) / sting.poisonVolleys,
            };
        }
        act.until = tick + (act.grip === 'stuck' ? sting.stuck : act.grip === 'tug' ? sting.tug : sting.free);
        if (act.grip === 'stuck') {
          this.openUntil = act.until;
          this.log.beast.held += 1;
        }
      }
      if (tick >= act.until) this.rest();
    } else if (act.kind === 'dive') {
      const { dive } = BEAST;
      if (tick === act.up) {
        this.under = false;
        this.at.x = act.x;
        this.at.y = act.y - 50;
        const spears = this.alive().filter(
          (s) => s.unit === dive.guard.unit && this.caught(s, act, dive.full, dive.radius + 16) > 0,
        );
        const planted = spears.some((s) => this.on(s));
        for (const s of this.alive())
          this.hurt(
            s,
            dive.perMan *
              s.n *
              this.caught(s, act, dive.full, dive.radius) *
              (planted ? dive.guard.share : 1) *
              this.vary(),
            'dive',
          );
        act.guarded = planted;
        act.until += planted ? dive.guard.stun : spears.length ? dive.guard.tug : 0;
        act.home = act.until + dive.back;
        if (planted) this.openUntil = act.until;
      }
      if (tick === act.until) {
        this.under = true;
        this.at.x = BEAST.home.x;
        this.at.y = BEAST.home.y;
      }
      if (tick >= act.home) {
        this.under = false;
        this.rest();
      }
    }
  }

  /* ---------------------------------------------------------------- the log */

  private snapshot(shots?: [number, number][]) {
    const { tick } = this;
    const { beast, frames } = this.log;
    frames.push({
      tick,
      squads: [
        ...this.squads.map(
          (s) =>
            [
              Math.round(s.x * 10) / 10,
              Math.round(s.y * 10) / 10,
              s.n,
              BEAST.rows,
              s.angle,
              100,
              s.poison.left > 0 && s.n > 0 ? 8 : 0,
            ] as const,
        ),
        [Math.round(this.at.x), Math.round(this.at.y), 0, 1, 180, 100, 0] as const,
        ...[0, 1].map((k) => {
          const b = this.broods.find((o) => o.id % 2 === k);
          return [Math.round(b?.x ?? this.at.x), Math.round(b?.y ?? this.at.y), 0, 1, 180, 100, 0] as const;
        }),
      ],
      ...(shots?.length ? { shots } : {}),
    });
    beast.frames.push({
      tick,
      damage: Math.round(beast.damage),
      brood: this.broods.map(
        (b) => [b.id, Math.round(b.x), Math.round(b.y), Math.ceil(b.hp / BEAST.brood.hp)] as const,
      ),
    });
  }

  private summary(): CombatRanksLog['summary'] {
    const none = { start: 0, remaining: 0, lost: 0 };
    const count = (list: readonly Squad[]) => {
      const start = list.reduce((n, s) => n + s.start, 0);
      const remaining = list.reduce((n, s) => n + s.n, 0);
      return { start, remaining, lost: start - remaining };
    };
    const types = (of: (t: V6xType) => typeof none) =>
      Object.fromEntries(V6X_TYPES.map((t) => [t, of(t)])) as Record<V6xType, typeof none>;
    const mine = count(this.squads);
    const empty = {
      charges: 0,
      braces: 0,
      flanks: 0,
      rears: 0,
      routs: 0,
      rallies: 0,
      standing: 0,
      routedSurvivors: 0,
      killed: 0,
      trapHits: 0,
      waterTicks: 0,
      treeCoverShots: 0,
    };
    const beaten = this.log?.beast.beaten ?? false;
    return {
      winner: beaten ? 'attacker' : 'defender',
      reason: mine.remaining ? 'timeout' : 'wiped',
      durationMs: this.tick * BEAST.tickMs,
      attacker: {
        ...mine,
        byType: types((t) => count(this.squads.filter((s) => s.unit === t))),
        survivors: [],
        hpShare: mine.start ? mine.remaining / mine.start : 0,
      },
      defender: { ...none, byType: types(() => none), survivors: [], hpShare: 0 },
      totalDamage: { attacker: this.log?.beast.damage ?? 0, defender: 0 },
      healingDone: { attacker: 0, defender: 0 },
      breakdown: { attacker: empty, defender: empty },
    };
  }
}

/** One order as it was given: at the end of this tick, to this squad. */
export type BeastOrderRecord = readonly [tick: number, squad: number, order: BeastOrder];

/** Fights it again from the orders alone. */
export function replayBeastFight(input: BeastFightInput, orders: readonly BeastOrderRecord[]): BeastLog {
  const fight = new BeastFight(input);
  let next = 0;
  while (!fight.done) {
    for (let o = orders[next]; o && o[0] <= fight.tick; o = orders[++next]) fight.order(o[1], o[2]);
    fight.step();
  }
  return fight.log;
}
