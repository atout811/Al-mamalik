/** Stand-in players for the scorpion's tests and balance runs: each has a hand speed and an eye. Not used in the game. */
import type { V6xType } from '../../config/battleSimHex.ts';
import { BEAST } from '../../config/beast.ts';
import { BeastFight, type BeastOrder } from './live.ts';

export interface BeastPlayer {
  /** Ticks between seeing a warning and acting on it. */
  readonly delay: number;
  /** Ticks between two orders. */
  readonly hand: number;
  /** Steps out of marked ground. */
  readonly dodges: boolean;
  /** Uses shields and spears where the blow will land. */
  readonly answers: boolean;
  /** `asap`: every skill the moment it is ready. `open`: blows are kept for when she is held. */
  readonly skills: 'never' | 'asap' | 'open';
  /** Stays out of reach until she is held. */
  readonly waits?: boolean;
}

export const BEAST_PLAYERS = {
  careless: { delay: 0, hand: 4, dodges: false, answers: false, skills: 'never' },
  masher: { delay: 0, hand: 4, dodges: false, answers: false, skills: 'asap' },
  runner: { delay: 8, hand: 5, dodges: true, answers: false, skills: 'asap' },
  slow: { delay: 13, hand: 9, dodges: true, answers: true, skills: 'open' },
  good: { delay: 8, hand: 6, dodges: true, answers: true, skills: 'open' },
  quick: { delay: 5, hand: 4, dodges: true, answers: true, skills: 'open' },
} as const satisfies Record<string, BeastPlayer>;

const SOLID: ReadonlySet<V6xType> = new Set(['shieldbearer', 'halberdier']);
const BACK: ReadonlySet<V6xType> = new Set(['archer', 'sapper', 'hakim']);

export function playBeast(
  p: BeastPlayer,
  units: readonly V6xType[],
  seed: string,
  health: number = BEAST.health,
) {
  const fight = new BeastFight({ units, seed, health });
  let nextOrder = 5;
  const orders = { count: 0 };
  while (!fight.done) {
    if (fight.tick >= nextOrder) {
      const o = choose(fight, p);
      if (o && fight.order(...o)) {
        nextOrder = fight.tick + p.hand;
        orders.count += 1;
      }
    }
    fight.step();
  }
  return { log: fight.log, orders: orders.count };
}

function choose(f: BeastFight, p: BeastPlayer): [number, BeastOrder] | null {
  const squads = f.view().map((s, i) => ({ ...s, i }));
  const live = squads.filter((s) => s.n > 0);
  const act = f.log.beast.acts.at(-1);
  const seen =
    act && act.kind !== 'brood'
      ? f.tick - (act.kind === 'dive' ? act.tick : act.from) >= p.delay
        ? act
        : null
      : null;
  const lands = seen ? (seen.kind === 'dive' ? seen.up : seen.tick) : 0;
  const coming = seen && f.tick < lands ? seen : null;
  const { home, body, sweep } = BEAST;
  const spot =
    coming?.kind === 'sting'
      ? { ...coming.at, r: BEAST.sting.radius }
      : coming?.kind === 'dive'
        ? { x: coming.x, y: coming.y, r: BEAST.dive.radius }
        : coming?.kind === 'sweep' && coming.thrown
          ? { ...coming.thrown, r: BEAST.stones.radius }
          : null;
  if (p.answers && spot && coming && coming.kind !== 'sweep') {
    const kind = coming.kind === 'sting' ? 'shieldbearer' : 'halberdier';
    const s = live.find((o) => o.unit === kind);
    if (s && s.wait === 0) {
      const far = Math.hypot(s.x - spot.x, s.y - spot.y);
      if (far > 14 && !(s.goal && Math.hypot(s.goal.x - spot.x, s.goal.y - spot.y) < 4) && lands - f.tick > 5)
        return [s.i, { kind: 'move', x: spot.x, y: spot.y }];
      if (lands - f.tick <= 4 || far <= 14) return [s.i, { kind: 'skill' }];
    }
  }
  if (p.dodges && coming) {
    for (const s of live) {
      if (s.skillOn && SOLID.has(s.unit)) continue;
      const at = s.goal ?? s;
      if (spot) {
        if (p.answers && SOLID.has(s.unit)) continue;
        if (Math.hypot(at.x - spot.x, at.y - spot.y) >= spot.r) continue;
        if (Math.hypot(s.x - spot.x, s.y - spot.y) >= spot.r && !s.goal) continue;
        const side = s.x >= spot.x ? 1 : -1;
        const x = spot.x + side * (spot.r + 14);
        return [
          s.i,
          { kind: 'move', x: x < 25 || x > 375 ? spot.x - side * (spot.r + 14) : x, y: Math.max(s.y, 225) },
        ];
      }
      const edge = home.y + body.front + sweep.depth + s.halfD + 6;
      if (Math.abs(s.x - home.x) - s.halfW < sweep.halfWidth && at.y < edge - 4) {
        if (s.unit === 'shieldbearer' && s.wait === 0 && p.answers) return [s.i, { kind: 'skill' }];
        return [s.i, { kind: 'move', x: s.x, y: edge + 4 }];
      }
    }
    return null;
  }
  const brood = f.log.beast.frames.at(-1)?.brood ?? [];
  for (const s of live) {
    if (s.wait > 0 || p.skills === 'never') continue;
    if (p.skills === 'asap') return [s.i, { kind: 'skill' }];
    if (SOLID.has(s.unit)) continue;
    if (s.unit === 'sapper') {
      if (brood.length || f.open) return [s.i, { kind: 'skill' }];
    } else if (s.unit === 'hakim') {
      if (f.log.frames.at(-1)?.squads.some((q) => (q[6] & 8) !== 0)) return [s.i, { kind: 'skill' }];
    } else if (f.open && (s.attacking || s.unit === 'cavalry')) return [s.i, { kind: 'skill' }];
  }
  if (p.waits && !f.open) return null;
  for (const s of live) {
    if (s.attacking || s.goal || (s.skillOn && SOLID.has(s.unit))) continue;
    if (BACK.has(s.unit)) {
      if (s.y > 320) return [s.i, { kind: 'move', x: s.x, y: 305 }];
      continue;
    }
    return [s.i, { kind: 'attack', side: 'front' }];
  }
  return null;
}
