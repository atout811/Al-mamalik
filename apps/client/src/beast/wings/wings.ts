/**
 * Trial (`?wings=1`): the scorpion fight commanded like an army: a wing on each side, a centre, and a reserve. The
 * player gives a wing one of five orders; its captain turns that into the squad orders the fight already knows, and
 * steps out of marked ground by himself. The claws are the player's own worry. No rule of the fight is changed.
 */
import { BATTLE_SIM_RANKS, BEAST, type BeastAct, type BeastFight, type V6xType } from '@mamalik/shared';

/** From the left of the screen: 0 left wing, 1 centre, 2 right wing; 3 waits behind them. */
export type Post = 0 | 1 | 2 | 3;
export type Lane = 0 | 1 | 2;
export type Sign = 'up' | 'down' | 'left' | 'right' | 'tap';
export type Doing = 'wait' | 'attack' | 'hold' | 'back' | 'cover';

export const LANES: readonly number[] = [85, 200, 315];
const LINE = 325;
const REAR = 405;
const RESERVE = { x: 200, y: 462 };
/** Ticks before a captain sees marked ground, and how far outside it he stands. */
const EYE = 5;
const CLEAR = 12;
/** An attack ordered this long ago no longer starts a skill by itself. */
const FRESH = 45;

const PLANTS: Partial<Record<V6xType, readonly Danger['kind'][]>> = {
  shieldbearer: ['sting'],
  halberdier: ['dive'],
};
const BACK: ReadonlySet<V6xType> = new Set(['archer', 'sapper', 'hakim']);
const SIDES = ['left', 'front', 'right'] as const;

export interface Danger {
  readonly kind: 'sting' | 'stones' | 'dive';
  readonly act: BeastAct;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly from: number;
  readonly lands: number;
}

interface Captain {
  readonly i: number;
  readonly unit: V6xType;
  post: Post;
  doing: Doing;
  /** Where he attacks from. */
  side: Lane;
  /** Where he stands when he does not attack. */
  at: { x: number; y: number };
  /** Tick of the last attack order whose skill has not been used. */
  want: number | null;
  cover: Danger | null;
  planted: boolean;
  dodging: Danger | null;
}

export const laneOf = (x: number): Lane => (x < 400 / 3 ? 0 : x < 800 / 3 ? 1 : 2);
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where the four squads stand at the start: `units` in the order left, centre, right, reserve. */
export const wingPlaces = (): { x: number; y: number }[] => [
  ...LANES.map((x) => ({ x, y: LINE })),
  { ...RESERVE },
];

export class Wings {
  readonly captains: Captain[];

  constructor(private readonly fight: BeastFight) {
    this.captains = fight.view().map((s, i) => ({
      i,
      unit: s.unit,
      post: i as Post,
      doing: 'wait',
      side: Math.min(i, 2) as Lane,
      at: { x: s.x, y: s.y },
      want: null,
      cover: null,
      planted: false,
      dodging: null,
    }));
  }

  /** Marked ground whose blow has not landed. */
  get danger(): Danger | null {
    const act = this.fight.log.beast.acts.at(-1);
    const { tick } = this.fight;
    if (!act || act.kind === 'brood') return null;
    if (act.kind === 'sting' && tick < act.tick)
      return { kind: 'sting', act, ...act.at, r: BEAST.sting.radius, from: act.from, lands: act.tick };
    if (act.kind === 'dive' && tick < act.up)
      return { kind: 'dive', act, x: act.x, y: act.y, r: BEAST.dive.radius, from: act.tick, lands: act.up };
    if (act.kind === 'sweep' && act.thrown && tick < act.tick)
      return { kind: 'stones', act, ...act.thrown, r: BEAST.stones.radius, from: act.from, lands: act.tick };
    return null;
  }

  /** The claws are open over everybody close to her. */
  get claws(): boolean {
    const act = this.fight.log.beast.acts.at(-1);
    return act?.kind === 'sweep' && !act.thrown && this.fight.tick < act.tick;
  }

  alive(c: Captain) {
    return (this.fight.view()[c.i]?.n ?? 0) > 0;
  }
  at(post: Post) {
    return this.captains.filter((c) => c.post === post && this.alive(c));
  }

  /** The reserve goes into a wing and stays part of it. */
  commit(lane: Lane): boolean {
    const [c] = this.at(3);
    if (!c) return false;
    c.post = lane;
    c.side = lane;
    if (!this.tryCover(c, (d) => laneOf(d.x) === lane)) this.attack(c, lane);
    return true;
  }

  /** Everybody out from under her. */
  horn(): boolean {
    const front = this.captains.filter((c) => c.post !== 3 && this.alive(c));
    front.forEach((c) => this.stand(c, 'back'));
    return front.length > 0;
  }

  /** False when there is nobody in the wing or nothing on that side. */
  command(post: Lane, sign: Sign): boolean {
    const men = this.at(post);
    if (!men.length) return false;
    const to = sign === 'left' ? post - 1 : sign === 'right' ? post + 1 : post;
    if (to < 0 || to > 2) return false;
    for (const c of men) {
      if (sign === 'left' || sign === 'right') {
        const way = sign === 'left' ? -1 : 1;
        if (!this.tryCover(c, (d) => (laneOf(d.x) - post) * way > 0)) this.attack(c, to as Lane);
      } else if (sign === 'up') this.attack(c, post);
      else if (sign === 'down') {
        if (!this.tryCover(c, (d) => d.y > LINE + 20)) this.stand(c, 'back');
      } else if (!this.tryCover(c, (d) => laneOf(d.x) === post)) this.firm(c);
    }
    return true;
  }

  /** Those who can take the blow go and stand on it. */
  private tryCover(c: Captain, there: (d: Danger) => boolean): boolean {
    const d = this.danger;
    if (!d || !PLANTS[c.unit]?.includes(d.kind) || !there(d)) return false;
    Object.assign(c, { doing: 'cover', cover: d, planted: false, dodging: null, want: null });
    this.fight.order(c.i, { kind: 'move', x: d.x, y: d.y, run: true });
    return true;
  }

  private attack(c: Captain, side: Lane) {
    Object.assign(c, { doing: 'attack', side, cover: null, dodging: null, want: this.fight.tick });
    if (c.unit === 'hakim') {
      c.at = { x: LANES[side] ?? 200, y: LINE - 25 };
      this.fight.order(c.i, { kind: 'move', ...c.at });
    } else this.fight.order(c.i, { kind: 'attack', side: SIDES[side] });
  }

  private stand(c: Captain, doing: 'back' | 'wait') {
    const s = this.fight.view()[c.i];
    if (!s) return;
    // Out of her reach first; told again, further back.
    const far = c.doing === 'back' && Math.abs(s.y - c.at.y) < 30;
    const x = c.post === 3 ? RESERVE.x : (LANES[c.post] ?? 200);
    const y = c.post === 3 ? RESERVE.y : far || BACK.has(c.unit) ? REAR : LINE;
    Object.assign(c, { doing, cover: null, dodging: null, want: null, at: { x, y } });
    this.fight.order(c.i, { kind: 'move', x, y });
  }

  /** Where they are. Shields go up, spears go down, the others use what they have from there. */
  private firm(c: Captain) {
    const s = this.fight.view()[c.i];
    if (!s) return;
    Object.assign(c, { doing: 'hold', cover: null, dodging: null, want: null, at: { x: s.x, y: s.y } });
    this.fight.order(c.i, { kind: 'move', x: s.x, y: s.y });
    if (c.unit !== 'cavalry' && c.unit !== 'swordsman') this.fight.order(c.i, { kind: 'skill' });
  }

  /** Before every step of the fight. */
  think() {
    const { tick } = this.fight;
    const d = this.danger;
    const squads = this.fight.view();
    for (const c of this.captains) {
      const s = squads[c.i];
      if (!s || s.n <= 0) continue;
      if (c.doing === 'cover' && c.cover) {
        const { cover } = c;
        const over = tick >= cover.lands;
        if (!over && !c.planted && (near(s, cover) < 10 || cover.lands - tick <= 2))
          c.planted = this.fight.order(c.i, { kind: 'skill' });
        // The blow has come down: they stay on it while she is held, then go back to their place.
        if (over && !this.fight.open) this.stand(c, 'wait');
        continue;
      }
      if (c.dodging) {
        if (tick <= c.dodging.lands) continue;
        c.dodging = null;
        this.resume(c);
      }
      const firm = c.doing === 'hold' && s.skillOn;
      if (d && !firm && tick >= d.from + EYE && near(s, d) < d.r + CLEAR - 2) {
        const to = this.clearOf(d, c, s);
        c.dodging = d;
        this.fight.order(c.i, { kind: 'move', ...to });
        continue;
      }
      if (c.want === null) continue;
      if (tick - c.want > FRESH) c.want = null;
      else if (s.wait === 0 && this.ready(c, s)) {
        const { x, y } = BEAST.home;
        // Riders strike the side they were sent to; the rest is thrown where it matters.
        const at =
          c.unit === 'cavalry' ? { x: x + (c.side - 1) * 80, y: c.side === 1 ? y + 70 : y } : undefined;
        this.fight.order(c.i, at ? { kind: 'skill', at } : { kind: 'skill' });
        c.want = null;
      }
    }
  }

  /** Whether a strike started now would reach her. */
  private ready(c: Captain, s: { y: number; goal: unknown; attacking: boolean }) {
    if (c.unit === 'cavalry') return !this.under;
    if (c.unit === 'shieldbearer' || c.unit === 'halberdier') return false;
    return !s.goal && !this.under;
  }

  private get under() {
    const act = this.fight.log.beast.acts.at(-1);
    return (
      act?.kind === 'dive' &&
      this.fight.tick < act.home &&
      !(this.fight.tick >= act.up && this.fight.tick < act.until)
    );
  }

  private resume(c: Captain) {
    if (c.doing === 'attack' && c.unit !== 'hakim')
      this.fight.order(c.i, { kind: 'attack', side: SIDES[c.side] });
    else this.fight.order(c.i, { kind: 'move', ...c.at });
  }

  /** The nearest free ground outside the mark, away from the claws. */
  private clearOf(d: Danger, c: Captain, s: { x: number; y: number }) {
    const goal = c.doing === 'attack' ? s : c.at;
    let best = { x: s.x, y: s.y };
    let cost = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      const p = { x: d.x + Math.cos(a) * (d.r + CLEAR), y: d.y + Math.sin(a) * (d.r + CLEAR) };
      if (p.x < 34 || p.x > BATTLE_SIM_RANKS.width - 34 || p.y > 510 || p.y < 215) continue;
      const w = near(p, s) + near(p, goal) * 0.3;
      if (w < cost) [best, cost] = [p, w];
    }
    return best;
  }
}

/** Runs the fight on with the captains thinking before every step. */
export function stepWings(fight: BeastFight, wings: Wings) {
  wings.think();
  fight.step();
}
