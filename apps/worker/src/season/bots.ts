/**
 * Season bots: play the real v2 loop through the HTTP routes (app.inject), so they use exactly the commands
 * a player's phone sends. Three personalities. All randomness comes from the seeded `rng`.
 */
import { visitV6 } from './botsV6.ts';
import type { buildApp } from '../../../server/src/app.ts';
import {
  FORMATION,
  SITE_MAX_LEVEL,
  SLOT_BUILDING_DEFS,
  TRAIN_UNITS,
  BARRACKS_LEVELS,
  type MapViewRegion,
  type SeasonMapView,
  type SimUnit,
} from '@mamalik/shared';

export type Personality = 'builder' | 'raider' | 'turtle';
export const PERSONALITIES: readonly Personality[] = ['builder', 'raider', 'turtle'];

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export interface Bot {
  readonly index: number;
  readonly playerId: string;
  readonly personality: Personality;
  readonly rng: Rng;
  kingdomId: string;
  /** Hours (Cairo local) when it opens the game. */
  readonly visitHours: readonly number[];
  readonly stats: {
    calls: number;
    refused: Record<string, number>;
    marches: number;
    moves: number;
    recalls: number;
  };
}

export interface Ctx {
  app: ReturnType<typeof buildApp>;
  roomId: string;
  now: () => number;
  /** Combat V5 season: formations are free-form cells, so the bots leave defence to the server's auto-deployment. */
  combatV5?: boolean;
  /** Combat V6 season: the military half of a visit is `visitV6` (7 types, 18 barracks, up to 12 fighters). */
  combatV6?: boolean;
}

const SIM_MIX: Record<Personality, readonly SimUnit[]> = {
  builder: ['spearman', 'archer', 'swordsman', 'levy'],
  raider: ['swordsman', 'swordsman', 'spearman', 'archer', 'healer'],
  turtle: ['spearman', 'spearman', 'archer', 'archer', 'swordsman'],
};

async function call(
  ctx: Ctx,
  bot: Bot,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  payload?: object,
): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  bot.stats.calls += 1;
  const res = await ctx.app.inject({
    method,
    url: `/rooms/${ctx.roomId}/${path}`,
    headers: { authorization: `Bearer user:${bot.playerId}` },
    ...(payload ? { payload } : {}),
  });
  const body = res.json() as Record<string, unknown>;
  if (res.statusCode >= 500) throw new Error(`${method} ${path} -> ${res.statusCode} ${res.body}`);
  if (res.statusCode >= 400) {
    const key = `${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')} ${String(body.error)}`;
    bot.stats.refused[key] = (bot.stats.refused[key] ?? 0) + 1;
  }
  return { ok: res.statusCode < 300, body };
}

export const getMap = async (ctx: Ctx, bot: Bot) =>
  (await call(ctx, bot, 'GET', 'map')).body.map as SeasonMapView;

function adjacency(map: SeasonMapView): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const [a, b] of map.roads) {
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  // Roads arrive in random UUID order. Index seeded choices by the stable map order instead.
  const order = new Map(map.regions.map((region, index) => [region.id, index]));
  for (const neighbors of adj.values()) neighbors.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return adj;
}

const current = (map: SeasonMapView, now: number, r: 'food' | 'wood' | 'stone' | 'iron' | 'gold') => {
  const eco = map.economy;
  const s = eco?.stock[r];
  if (!eco || !s) return 0;
  return Math.min(s.cap, Math.max(0, s.amount + (s.ratePerHour * (now - eco.updatedAt)) / 3_600_000));
};

export async function visit(ctx: Ctx, bot: Bot): Promise<void> {
  const map = await getMap(ctx, bot);
  const eco = map.economy;
  if (!eco) return;
  const now = ctx.now();
  const mine = map.regions.filter((r) => r.ownerId === bot.kingdomId);
  const capital = mine.find((r) => r.isCapital) ?? mine[0];
  if (!capital) return;
  const p = bot.personality;
  const build = async (path: string, body: object) => (await call(ctx, bot, 'POST', path, body)).ok;

  // --- building ---------------------------------------------------------------------------------
  const slotOf = (r: MapViewRegion, b: string) => r.slots?.findIndex((s) => s.building === b) ?? -1;
  const freeSlot = (r: MapViewRegion) => r.slots?.findIndex((s) => !s.building) ?? -1;
  const inQueue = (regionId: string) => eco.queue.filter((q) => q.regionId === regionId).length;
  let budget = 6;
  const barracksRegions = mine.filter((r) => slotOf(r, 'barracks') >= 0);
  if (barracksRegions.length === 0 || (p === 'raider' && barracksRegions.length < 2)) {
    for (const r of [capital, ...mine]) {
      const s = freeSlot(r);
      if (
        s >= 0 &&
        budget-- > 0 &&
        (await build('build/slot', { regionId: r.id, position: s, building: 'barracks' }))
      )
        break;
    }
  }
  const maxSite = p === 'builder' ? SITE_MAX_LEVEL : p === 'turtle' ? 3 : 2;
  const siteTodo: { r: MapViewRegion; pos: number; level: number; weight: number }[] = [];
  for (const r of mine)
    r.sites?.forEach((s, pos) => {
      const level = s.level ?? 0;
      if (level >= maxSite) return;
      // Food first when the army eats a lot, otherwise whatever is cheapest to raise.
      const foodBias = s.kind === 'farmland' || s.kind === 'pasture' ? -0.6 : 0;
      siteTodo.push({ r, pos, level, weight: level + foodBias + bot.rng() * 0.8 - s.stars * 0.2 });
    });
  siteTodo.sort((a, b) => a.weight - b.weight);
  for (const t of siteTodo.slice(0, 4)) {
    if (budget-- <= 0 || inQueue(t.r.id) >= 5) break;
    await build(t.level === 0 ? 'build/site' : 'build/upgrade', {
      regionId: t.r.id,
      ...(t.level === 0 ? {} : { target: 'site' }),
      position: t.pos,
    });
  }
  // Fort: turtle everywhere, others at the capital and at border regions with a barracks.
  const fortTargets = p === 'turtle' ? mine : p === 'builder' ? [capital] : [capital];
  for (const r of fortTargets) {
    if (budget-- <= 0) break;
    const at = slotOf(r, 'fort');
    if (at >= 0) {
      const lvl = r.slots?.[at]?.level ?? 0;
      const want = p === 'turtle' ? 3 : 2;
      if (lvl < want && lvl < SLOT_BUILDING_DEFS.fort.costs.length)
        await build('build/upgrade', { regionId: r.id, target: 'slot', position: at });
    } else {
      const s = freeSlot(r);
      if (s >= 0) await build('build/slot', { regionId: r.id, position: s, building: 'fort' });
    }
  }
  for (const r of barracksRegions.slice(0, 2)) {
    const at = slotOf(r, 'barracks');
    const lvl = r.slots?.[at]?.level ?? 0;
    if (lvl < (p === 'raider' ? 3 : 2) && budget-- > 0)
      await build('build/upgrade', { regionId: r.id, target: 'slot', position: at });
  }
  if (bot.rng() < 0.3 && budget-- > 0) {
    const r = bot.rng() < 0.5 ? capital : (mine[Math.floor(bot.rng() * mine.length)] ?? capital);
    const at = slotOf(r, 'storehouse');
    if (at >= 0 && (r.slots?.[at]?.level ?? 0) < 2)
      await build('build/upgrade', { regionId: r.id, target: 'slot', position: at });
    else if (freeSlot(r) >= 0)
      await build('build/slot', { regionId: r.id, position: freeSlot(r), building: 'storehouse' });
  }

  if (ctx.combatV6) {
    const adjV6 = adjacency(map);
    await visitV6(ctx, bot, {
      call: (method, path, payload) => call(ctx, bot, method, path, payload),
      cur: (r) => current(map, now, r),
      map,
      mine,
      barracksRegions,
      adj: adjV6,
    });
    return;
  }

  // --- training ---------------------------------------------------------------------------------
  const foodRate = eco.stock.food.ratePerHour;
  if (foodRate > -5 || current(map, now, 'food') > 300) {
    for (const r of barracksRegions) {
      const lvl = r.slots?.[slotOf(r, 'barracks')]?.level ?? 1;
      const def = BARRACKS_LEVELS[Math.min(lvl, BARRACKS_LEVELS.length) - 1];
      const mix = SIM_MIX[p].filter((u) => TRAIN_UNITS[u].unlockLevel <= lvl);
      const unit = mix[Math.floor(bot.rng() * mix.length)];
      if (!unit || !def) continue;
      const cost = TRAIN_UNITS[unit].cost;
      let n = def.maxBatch;
      for (const [res, amt] of Object.entries(cost))
        n = Math.min(n, Math.floor(current(map, now, res as 'food') / (amt as number)));
      if (n >= 3) await build('train', { regionId: r.id, unit, count: n });
    }
  }

  // --- defence formations --------------------------------------------------------------------------
  for (const r of ctx.combatV5 ? [] : mine) {
    const g = r.garrison;
    if (!g || bot.rng() > (p === 'turtle' ? 0.6 : 0.2)) continue;
    const units = (Object.keys(g) as SimUnit[]).filter((u) => (g[u] ?? 0) >= FORMATION.squadMin);
    if (units.length < 2) continue;
    const front: SimUnit[] = ['spearman', 'levy', 'swordsman', 'archer', 'healer'];
    const cells = units
      .sort((a, b) => front.indexOf(a) - front.indexOf(b))
      .slice(0, Math.min(FORMATION.maxSquads, 5))
      .map((u, i) => ({
        unit: u,
        size: Math.max(FORMATION.squadMin, Math.min(FORMATION.squadMax, g[u] ?? 0)),
        col: u === 'archer' || u === 'healer' ? 0 : 2,
        row: i % 5,
      }));
    await call(ctx, bot, 'PUT', `regions/${r.id}/formation`, { cells, fortPieces: [] });
  }

  // --- marching: recall, then attack ----------------------------------------------------------------
  const myArmies = map.armies.filter((a) => a.mine);
  for (const a of myArmies) {
    if (a.status === 'marching' && bot.rng() < 0.04) {
      bot.stats.recalls += 1;
      await call(ctx, bot, 'POST', `armies/${a.id}/recall`, {});
    }
  }
  const aggression = p === 'raider' ? 1 : p === 'builder' ? 0.45 : 0.18;
  if (bot.rng() > aggression) return;
  const adj = adjacency(map);
  const owner = new Map(map.regions.map((r) => [r.id, r] as const));
  // Region forces (no standing armies since region_forces_no_reserve): attack straight from a frontier
  // region, or walk the troops of an inland region one step toward the frontier.
  const frontier = mine.flatMap((region) => {
    const targets = (adj.get(region.id) ?? [])
      .map((id) => owner.get(id))
      .filter((t): t is MapViewRegion => !!t && t.ownerId !== bot.kingdomId && t.fog !== 'unseen');
    return targets.length ? [{ region, targets }] : [];
  });
  const frontierIds = new Set(frontier.map(({ region }) => region.id));
  const forces = (r: MapViewRegion): Partial<Record<SimUnit, number>> => {
    const g = r.garrison ?? {};
    return Object.fromEntries(Object.entries(g).filter(([, n]) => (n ?? 0) > 0)) as Partial<
      Record<SimUnit, number>
    >;
  };
  const size = (u: Partial<Record<SimUnit, number>>) =>
    Object.values(u).reduce((sum, n) => sum + (n ?? 0), 0);
  for (const region of mine) {
    const units = forces(region);
    if (size(units) < 25) continue;
    const here = frontier.find((f) => f.region.id === region.id);
    if (!here) {
      const step = (adj.get(region.id) ?? []).find((id) => frontierIds.has(id));
      if (!step) continue;
      if (
        (await call(ctx, bot, 'POST', 'troops/move', { fromRegionId: region.id, toRegionId: step, units })).ok
      )
        bot.stats.moves++;
      continue;
    }
    const { targets } = here;
    // Bandits first (no owner), then the weakest-looking neighbour (fewest sites ★ is not visible; pick by rng).
    const bandits = targets.filter((t) => !t.ownerId);
    const pool =
      bandits.length && (p !== 'raider' || bot.rng() < 0.6) ? bandits : targets.filter((t) => t.ownerId);
    const target = pool[Math.floor(bot.rng() * pool.length)];
    if (!target) continue;
    const hostile = !!target.ownerId;
    const loot = bot.rng() < 0.6;
    const body: Record<string, unknown> = {
      fromRegionId: region.id,
      targetRegionId: target.id,
      units,
      goal: !hostile ? 'occupy' : bot.rng() < 0.5 ? 'occupy' : 'raid',
    };
    if (body.goal === 'raid') {
      body.raidAction = loot || !target.sites?.length ? 'loot' : 'burn';
      if (body.raidAction === 'burn') {
        const pos = target.sites?.findIndex((s) => (s.level ?? 1) > 0) ?? 0;
        body.burnTarget = { type: 'site', position: Math.max(0, pos) };
      }
    }
    if ((await call(ctx, bot, 'POST', 'armies', body)).ok) {
      bot.stats.marches += 1;
      break;
    }
  }
}
