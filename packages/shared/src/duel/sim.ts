import { BATTLE_SIM_V4 } from '../config/battleSimV4.ts';
import { createRng, type Rng } from '../random.ts';
import {
  crossings,
  mountainCrossings,
  mountainHalfWidths,
  highGroundY,
  forest,
  dt,
  halfWidths,
  radius,
  type Duel,
  type Pose,
  type Squad,
  type Terrain,
} from './model.ts';

// Disposable duel tuning, isolated from all season rules.
const { base, timing } = BATTLE_SIM_V4;
const tuning = { cell: 56, attackScale: 1.8, healing: 0.32, supportRange: 135, limit: 90000 };
const north = 355 - radius;
const south = 445 + radius;
type Point = Pick<Squad, 'x' | 'y'>;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const inChannel = (p: Point) => p.y > north && p.y < south;
const channels = (terrain: Terrain) => (terrain === 'mountain' ? mountainCrossings : crossings);
const fits = (x: number, i: number, terrain: Terrain) =>
  Math.abs(x - (channels(terrain)[i] ?? Infinity)) <=
  ((terrain === 'mountain' ? mountainHalfWidths : halfWidths)[i] ?? 0) - radius;

// Clip the travel segment to the water band. Both ends must fit the SAME bridge.
function dry(a: Point, b: Point, terrain: Terrain): boolean {
  if (terrain === 'plain' || terrain === 'forest') return true;
  if (Math.max(a.y, b.y) <= north || Math.min(a.y, b.y) >= south) return true;
  const at = (y: number) => a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y));
  const x1 = inChannel(a) ? a.x : at(a.y <= north ? north : south);
  const x2 = inChannel(b) ? b.x : at(b.y <= north ? north : south);
  return channels(terrain).some((_, i) => fits(x1, i, terrain) && fits(x2, i, terrain));
}

function waypoint(a: Point, b: Point, terrain: Terrain): Point {
  if (dry(a, b, terrain)) return b;
  if (inChannel(a)) {
    // When pursuing someone on a different bridge, use the closer bank.
    const y = inChannel(b) ? (a.y + b.y <= 800 ? north : south) : b.y <= north ? north : south;
    return { x: a.x, y };
  }
  const y = a.y <= north ? north : south;
  let best = Infinity;
  let next: Point = b;
  for (const [i, x] of channels(terrain).entries()) {
    if (inChannel(b) && !fits(b.x, i, terrain)) continue;
    const gate = { x, y };
    const exit = { x, y: 800 - y };
    const score = distance(a, gate) + (inChannel(b) ? distance(gate, b) : south - north + distance(exit, b));
    if (score < best) {
      best = score;
      next = fits(a.x, i, terrain) && a.y === y ? exit : gate;
    }
  }
  return next;
}

type Actor = {
  s: Squad;
  hp: number;
  max: number;
  ready: number;
  action: Pose['action'];
  target?: number;
  high: boolean;
  route: Point[];
  sample?: Point;
  steps: number;
  hits: Rng;
  priority: Rng;
};
function inTrees(p: Point, extra = 0) {
  return forest.some((tree) => distance(p, tree) <= tree.r + extra);
}
export function forestCover(s: Pick<Squad, 'x' | 'y' | 'unit'>) {
  return inTrees(s, s.unit === 'archer' ? tuning.cell : 0);
}
function reach(a: Squad, terrain: Terrain) {
  if (a.unit === 'healer') return tuning.supportRange;
  const bonus =
    a.unit === 'archer' && terrain === 'forest' && forestCover(a) ? base.terrainRules.treeArcherRange : 0;
  return (base.units[a.unit].range + bonus) * tuning.cell;
}
function arrowFactor(a: Actor, b: Squad, terrain: Terrain) {
  if (a.s.unit !== 'archer') return 1;
  if (a.high) return base.terrainRules.highGroundDamage;
  if (terrain !== 'forest') return 1;
  if (inTrees(b)) return base.treeArrowCover;
  return b.unit === 'archer' && forestCover(b) ? base.terrainRules.treeArcherCover : 1;
}
function clear(actor: Actor, p: Point, live: Actor[]) {
  return !live.some((other) => other !== actor && distance(p, other.s) < 2 * radius);
}

// A company behind a friendly front line may have to retreat before it can advance.
// Search only on stalls. This lattice chooses waypoints, never snaps deployments.
function detour(actor: Actor, live: Actor[], terrain: Terrain, target: Point) {
  const a = actor.s;
  const candidates = a.unit === 'healer' ? [target] : live.filter((q) => q.s.side !== a.side).map((q) => q.s);
  type Node = Point & { prev?: Node };
  const queue: Node[] = [a];
  const seen = new Set<number>();
  const range = reach(a, terrain);
  for (const node of queue) {
    if (candidates.some((q) => distance(node, q) <= range && (range > 112 || dry(node, q, terrain)))) {
      const route: Point[] = [];
      for (let cur = node; cur.prev; cur = cur.prev) route.push({ x: cur.x, y: cur.y });
      return route.reverse();
    }
    for (const dy of [-1, 0, 1])
      for (const dx of [0, -1, 1]) {
        const x = (Math.round(node.x / radius) + dx) * radius;
        const y = (Math.round(node.y / radius) + (a.side === 0 ? dy : -dy)) * radius;
        const key = y * 600 + x;
        if (x < radius || x > 600 - radius || y < radius || y > 800 - radius || seen.has(key)) continue;
        const p = { x, y, prev: node };
        if (!dry(node, p, terrain) || !clear(actor, p, live)) continue;
        seen.add(key);
        queue.push(p);
      }
  }
  return [];
}
// Try one passing side consistently before the other, mirrored between armies.
// Alternating signs at each angle made tiny offsets flip the route past a blocker.
const turns = [0, 25, 50, 75, 90, -25, -50, -75, -90].map((deg) => (deg * Math.PI) / 180);

function advance(actor: Actor, target: Point, live: Actor[], terrain: Terrain) {
  const a = actor.s;
  const step = (tuning.cell * dt) / timing[a.unit].moveMs;
  if (!actor.sample) {
    actor.sample = { x: a.x, y: a.y };
    actor.steps = 0;
  }
  if (++actor.steps >= 8) {
    if (distance(actor.sample, a) < step * 2) actor.route = detour(actor, live, terrain, target);
    delete actor.sample;
  }
  while (actor.route[0] && distance(a, actor.route[0]) < 0.001) actor.route.shift();
  const goal = actor.route[0] ?? waypoint(a, target, terrain);
  const angle = Math.atan2(goal.y - a.y, goal.x - a.x);
  const length = Math.min(distance(a, goal), (tuning.cell * dt) / timing[a.unit].moveMs);
  for (const delta of turns) {
    const turn = a.side === 0 ? delta : -delta;
    const p =
      turn === 0 && length === distance(a, goal)
        ? { x: goal.x, y: goal.y }
        : { x: a.x + Math.cos(angle + turn) * length, y: a.y + Math.sin(angle + turn) * length };
    p.x = Math.round(p.x * 1e6) / 1e6;
    p.y = Math.round(p.y * 1e6) / 1e6;
    if (p.x < radius || p.x > 600 - radius || p.y < radius || p.y > 800 - radius) continue;
    if (!dry(a, p, terrain) || !clear(actor, p, live)) continue;
    a.x = p.x;
    a.y = p.y;
    actor.action = 'run';
    return;
  }
}

function choose(actor: Actor, live: Actor[], terrain: Terrain) {
  const a = actor.s;
  const healing = a.unit === 'healer';
  const range = reach(a, terrain);
  let best = Infinity;
  let choice: { other: Actor; canAct: boolean; move: boolean } | undefined;
  for (const other of live) {
    const b = other.s;
    if (healing ? a.side !== b.side || b.unit === 'healer' : a.side === b.side) continue;
    const d = distance(a, b);
    const close = d <= range && (range > 112 || dry(a, b, terrain));
    const needs = healing && other.hp < other.max;
    const canAct = close && (!healing || needs);
    const score = d - (canAct ? 2000 : 0) - (needs ? 1000 : 0);
    if (score < best) {
      best = score;
      choice = { other, canAct, move: !close };
    }
  }
  return choice;
}

export function simulate(squads: Squad[], terrain: Terrain, seed: number): Duel {
  // All four prototype maps are horizontally symmetric. Resolve left/right ties
  // relative to the fixed opponent formation, never to the player's drag.
  // Use stable ids so array order cannot change the reference wing. Revisit
  // this convention before introducing asymmetric maps or editable defenders.
  const reference = squads.filter((s) => s.side === 1 && s.x !== 300).sort((a, b) => a.id - b.id)[0];
  if (!reference || reference.x < 300) return resolveDuel(squads, terrain, seed);
  const result = resolveDuel(
    squads.map((s) => ({ ...s, x: 600 - s.x })),
    terrain,
    seed,
  );
  for (const frame of result.frames) for (const unit of frame.units) unit.x = 600 - unit.x;
  return result;
}

function resolveDuel(squads: Squad[], terrain: Terrain, seed: number): Duel {
  const actors: Actor[] = squads.map((s) => {
    const hp = s.size * base.units[s.unit].hp;
    const high = terrain === 'mountain' && s.side === 1 && s.unit === 'archer' && s.y <= highGroundY;
    // Keep one squad's detour from rerolling the rest of the army's combat.
    const hits = createRng(`${seed}:attack:${s.id}`);
    const priority = createRng(`${seed}:move:${s.id}`);
    return { s: { ...s }, hp, max: hp, ready: 0, action: 'idle', high, route: [], steps: 0, hits, priority };
  });
  const frames: Duel['frames'] = [];
  for (let ms = 0; ; ms += dt) {
    const live = actors.filter((a) => a.hp > 0);
    frames.push({
      ms,
      units: actors.map(({ s, action, target }) => ({
        ...s,
        action,
        ...(target === undefined ? {} : { target }),
      })),
    });
    const blue = live.some((a) => a.s.side === 0 && a.s.unit !== 'healer');
    const red = live.some((a) => a.s.side === 1 && a.s.unit !== 'healer');
    if (!blue || !red || ms >= tuning.limit) return { frames, winner: blue === red ? null : blue ? 0 : 1 };
    // Decide simultaneously. Only resolving conflicting movement uses seeded priority.
    const deltas = new Map<Actor, number>();
    const moves: { actor: Actor; point: Point; rank: number }[] = [];
    for (const actor of live) {
      // One priority per tick, even if the squad is standing still.
      const rank = actor.priority.next();
      actor.action = 'idle';
      delete actor.target;
      const choice = choose(actor, live, terrain);
      if (!choice) continue;
      const { other, canAct, move } = choice;
      const { unit, size } = actor.s;
      const b = other.s;
      if (move) {
        moves.push({ actor, point: { x: b.x, y: b.y }, rank });
        continue;
      }
      actor.route.length = 0;
      delete actor.sample;
      if (!canAct || actor.ready > ms) continue;
      const stats = base.units[unit];
      const counter = base.multiCounters?.[unit]?.includes(b.unit) ? base.counterMultiplier : 1;
      const roll = base.luck.rollMin + (base.luck.rollMax - base.luck.rollMin) * actor.hits.next();
      const change =
        unit === 'healer'
          ? stats.heal * tuning.healing
          : -stats.attack * counter * roll * arrowFactor(actor, b, terrain);
      deltas.set(other, (deltas.get(other) ?? 0) + change * size);
      actor.ready = ms + timing[unit].attackMs * tuning.attackScale;
      actor.action = 'strike';
      actor.target = b.id;
    }
    moves.sort((a, b) => a.rank - b.rank || a.actor.s.id - b.actor.s.id);
    for (const { actor, point } of moves) advance(actor, point, live, terrain);
    for (const [actor, delta] of deltas) {
      actor.hp = Math.max(0, Math.min(actor.max, actor.hp + delta));
      actor.s.size = Math.ceil(actor.hp / base.units[actor.s.unit].hp);
      if (!actor.hp) {
        actor.action = 'fall';
        delete actor.target;
      }
    }
  }
}
