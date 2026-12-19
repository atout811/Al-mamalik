/**
 * Combat V6 bot play (`--combat-v6`): the military half of a visit. Kept simple on purpose: fill the barracks to 18
 * with a personality mix of the 7 types, now and then set the built-in formation or raise a unit level, attack with
 * at most 12 single fighters, prefer targets that are not a protected core, and keep or accept a treaty sometimes.
 * Every call goes through the same HTTP routes a phone uses; a refused order is normal play.
 */
import {
  FORMATION_V6,
  V6_TRAIN,
  V6_UNITS,
  autoFormationV6,
  type MapViewRegion,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import type { Bot, Ctx } from './bots.ts';

export const V6_BARRACKS_CAP = 18;

const MIX: Record<Bot['personality'], readonly V6Unit[]> = {
  builder: ['shieldbearer', 'halberdier', 'archer', 'swordsman', 'hakim', 'archer'],
  raider: ['swordsman', 'swordsman', 'cavalry', 'halberdier', 'archer', 'sapper'],
  turtle: ['shieldbearer', 'shieldbearer', 'halberdier', 'archer', 'archer', 'hakim'],
};

type Counts = Partial<Record<V6Unit, number>>;
type Res = 'food' | 'wood' | 'stone' | 'iron' | 'gold';

export interface V6Env {
  call: (
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    payload?: object,
  ) => Promise<{ ok: boolean; body: Record<string, unknown> }>;
  cur: (r: Res) => number;
  map: SeasonMapView;
  mine: MapViewRegion[];
  barracksRegions: MapViewRegion[];
  adj: Map<string, string[]>;
}

const garrisonOf = (r: MapViewRegion): Counts => {
  const g = (r.garrison ?? {}) as Record<string, number>;
  const out: Counts = {};
  for (const u of V6_UNITS) if ((g[u] ?? 0) > 0) out[u] = g[u] as number;
  return out;
};
const total = (c: Counts) => Object.values(c).reduce((s, n) => s + (n ?? 0), 0);

export async function visitV6(_ctx: Ctx, bot: Bot, env: V6Env): Promise<void> {
  const { call, cur, map, mine, adj } = env;
  const p = bot.personality;
  const eco = map.economy;
  if (!eco) return;

  // --- pacts: answer offers (60% accept), propose one to a neighbour sometimes ----------------------------
  if (bot.rng() < 0.5) {
    const inbox = await call('GET', 'inbox');
    const items = ((inbox.body.inbox as { items?: { kind: string; data: { treatyId?: string } }[] })?.items ??
      []) as { kind: string; data: { treatyId?: string } }[];
    for (const it of items)
      if (it.kind === 'pact_offer' && it.data.treatyId)
        await call('POST', `pacts/${it.data.treatyId}`, { action: bot.rng() < 0.6 ? 'accept' : 'decline' });
  }
  const pactPartners = new Set<string>();
  for (const pact of map.pacts ?? []) {
    if (!pact.kingdoms.includes(bot.kingdomId)) continue;
    for (const k of pact.kingdoms) if (k !== bot.kingdomId) pactPartners.add(k);
  }
  const byId = new Map(map.regions.map((r) => [r.id, r] as const));
  const rivals = mine
    .flatMap((r) => (adj.get(r.id) ?? []).map((id) => byId.get(id)))
    .filter((t): t is MapViewRegion => !!t && !!t.ownerId && t.ownerId !== bot.kingdomId && t.fog !== 'unseen');
  if (p !== 'raider' && pactPartners.size === 0 && rivals.length && bot.rng() < 0.15) {
    const t = rivals[Math.floor(bot.rng() * rivals.length)];
    if (t) await call('POST', 'pacts', { regionId: t.id, hours: 48 });
  }

  // --- training: fill every barracks up to 18 (garrison + queue), types by personality ------------------
  const queued = (regionId: string) =>
    eco.training.filter((q) => q.regionId === regionId).reduce((s, q) => s + q.count, 0);
  for (const r of env.barracksRegions) {
    let room = V6_BARRACKS_CAP - total(garrisonOf(r)) - queued(r.id);
    for (let tries = 0; room > 0 && tries < 2; tries++) {
      const mix = MIX[p];
      const unit = mix[Math.floor(bot.rng() * mix.length)];
      if (!unit) break;
      let n = Math.min(room, 6);
      for (const [res, amt] of Object.entries(V6_TRAIN[unit].cost))
        n = Math.min(n, Math.floor(cur(res as Res) / (amt as number)));
      if (n < 1) continue;
      if ((await call('POST', 'train', { regionId: r.id, unit, count: n })).ok) room -= n;
      else break;
    }
  }

  // --- levels: sometimes raise the type we field most -----------------------------------------------------
  if (bot.rng() < 0.3) {
    const sum: Counts = {};
    for (const r of mine)
      for (const [u, n] of Object.entries(garrisonOf(r))) sum[u as V6Unit] = (sum[u as V6Unit] ?? 0) + n;
    const top = (Object.entries(sum) as [V6Unit, number][]).sort((a, b) => b[1] - a[1])[0];
    if (top) await call('POST', 'units/upgrade', { unit: top[0] });
  }

  // --- defence: the server auto-fills; a turtle sometimes saves the built-in formation explicitly --------
  for (const r of mine) {
    const g = garrisonOf(r);
    if (total(g) < 4 || bot.rng() > (p === 'turtle' ? 0.5 : 0.15)) continue;
    await call('PUT', `regions/${r.id}/formation`, { fighters: autoFormationV6(g) });
  }

  // --- marching: at most 12 fighters; non-core targets first -------------------------------------------------
  const aggression = p === 'raider' ? 1 : p === 'builder' ? 0.5 : 0.2;
  if (bot.rng() > aggression) return;
  const frontier = mine.flatMap((region) => {
    const targets = (adj.get(region.id) ?? [])
      .map((id) => byId.get(id))
      .filter(
        (t): t is MapViewRegion =>
          !!t &&
          t.ownerId !== bot.kingdomId &&
          t.fog !== 'unseen' &&
          !(t.ownerId && pactPartners.has(t.ownerId)),
      );
    return targets.length ? [{ region, targets }] : [];
  });
  for (const { region, targets } of frontier) {
    const g = garrisonOf(region);
    if (total(g) < (p === 'raider' ? 8 : 12)) continue;
    const units: Counts = {};
    let left = FORMATION_V6.maxFighters;
    for (const u of V6_UNITS) {
      const n = Math.min(g[u] ?? 0, left);
      if (n > 0) {
        units[u] = n;
        left -= n;
      }
    }
    const bandits = targets.filter((t) => !t.ownerId);
    const pool = bandits.length && (p !== 'raider' || bot.rng() < 0.5) ? bandits : targets.filter((t) => t.ownerId);
    const ordered = [...pool].sort(() => bot.rng() - 0.5);
    // Prefer a target that is not a protected core (the preview says); with none left, take a core 40% of the time.
    const cores: MapViewRegion[] = [];
    for (const target of ordered) {
      const pre = await call('POST', 'armies/preview', {
        fromRegionId: region.id,
        targetRegionId: target.id,
        units,
      });
      if ((pre.body.preview as { targetIsCore?: boolean } | undefined)?.targetIsCore) cores.push(target);
    }
    // V6_BOT_CORES=1 (sim only): hunt cores first, to see core loots and the 4 h loot shield at work.
    const attackOrder = process.env['V6_BOT_CORES']
      ? [...cores, ...ordered.filter((t) => !cores.includes(t))]
      : [...ordered.filter((t) => !cores.includes(t)), ...(bot.rng() < 0.4 ? cores : [])];
    for (const target of attackOrder) {
      const res = await call('POST', 'armies', {
        fromRegionId: region.id,
        targetRegionId: target.id,
        units,
        goal: 'occupy',
      });
      if (res.ok) {
        bot.stats.marches += 1;
        return;
      }
    }
  }
}
