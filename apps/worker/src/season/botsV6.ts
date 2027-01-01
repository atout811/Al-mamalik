/**
 * Tactical Ranks bot play: fills barracks up to 150 (`FORMATION_V6.garrisonMax`) with a personality mix
 * of the 7 types, saves Tactical Ranks formations or raises unit levels, attacks with up to 100 soldiers,
 * prefers targets outside protected cores, and handles pacts.
 */
import {
  powersFor,
  ATTACK_BUFF_IDS,
  ATTACK_PREP_IDS,
  assault,
  den,
  BEAST_FOES,
  rukh,
  scorpion,
  ambushClosedOn,
  ambushFits,
  lineWithout,
  type MarchAmbush,
  BATTLE_KIT,
  CASTLE_POWERS,
  DEFENCE_BUFF_IDS,
  KIT_TRAP_IDS,
  placeKitTrap,
  FORMATION_V6,
  V6_TRAIN,
  V6_UNITS,
  planFormation,
  eraPeaceUntil,
  unitsAtSeasonTime,
  v6BattleTerrain,
  type AssaultOpening,
  type BeastOpening,
  type BattlePlanId,
  type DenOpening,
  type MapViewRegion,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import type { Bot, Ctx } from './bots.ts';

export const V6_BARRACKS_CAP = FORMATION_V6.garrisonMax;

const MIX: Record<Bot['personality'], readonly V6Unit[]> = {
  builder: ['shieldbearer', 'halberdier', 'archer', 'swordsman', 'hakim', 'archer'],
  raider: ['swordsman', 'swordsman', 'cavalry', 'halberdier', 'archer', 'sapper'],
  turtle: ['shieldbearer', 'shieldbearer', 'halberdier', 'archer', 'archer', 'hakim'],
};

/** The ready plans each bot likes, attacking and at home. */
const PLANS: Record<Bot['personality'], { attack: readonly BattlePlanId[]; home: readonly BattlePlanId[] }> =
  {
    builder: { attack: ['waves', 'anvil', 'free'], home: ['waves', 'ambush', 'free'] },
    raider: { attack: ['pincer', 'anvil'], home: ['anvil', 'pincer'] },
    turtle: { attack: ['waves', 'ambush'], home: ['ambush', 'waves'] },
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

/**
 * Regions whose nightly points this bot still wants: landmarks (two pay) or, in the old rules, any 3-star site
 * (one pays). Both rule sets get the same drive, so a comparison measures the rules and not the bots.
 */
function wantedPlaces(map: SeasonMapView, me: string, now: number): Set<string> {
  const places = map.landmarks
    ? map.landmarks.places
        .filter((l) => l.opensAt === null)
        .map((l) => ({ id: l.regionId, owner: l.ownerId }))
    : map.regions
        .filter((r) => !r.isCapital && r.sites?.some((s) => s.stars === 3))
        .map((r) => ({ id: r.id, owner: r.ownerId }));
  const enough = map.landmarks ? 2 : 1;
  if (now < map.season.startsAt || places.filter((p) => p.owner === me).length >= enough) return new Set();
  return new Set(places.filter((p) => p.owner !== me).map((p) => p.id));
}

/** Roads from every region to the nearest of `goals`. */
function roadsTo(goals: ReadonlySet<string>, adj: Map<string, string[]>): Map<string, number> {
  const dist = new Map<string, number>([...goals].map((g) => [g, 0]));
  const queue = [...goals];
  for (const at of queue)
    for (const next of adj.get(at) ?? [])
      if (!dist.has(next)) {
        dist.set(next, (dist.get(at) ?? 0) + 1);
        queue.push(next);
      }
  return dist;
}

export async function visitV6(ctx: Ctx, bot: Bot, env: V6Env): Promise<void> {
  const { call, cur, map, mine, adj } = env;
  const p = bot.personality;
  const available = unitsAtSeasonTime(map.season, ctx.now());
  const mix = MIX[p].filter((unit) => available.includes(unit));
  const eco = map.economy;
  if (!eco) return;

  const castle = map.landmarks?.places.find((l) => l.kind === 'castle');
  if (castle?.powerHolderId === bot.kingdomId && !castle.power)
    await call('POST', 'landmarks/power', {
      power: CASTLE_POWERS[Math.floor(bot.rng() * CASTLE_POWERS.length)],
    });

  const anyOf = <T>(list: readonly T[]): T => list[Math.floor(bot.rng() * list.length)] as T;
  // --- armies at a border (assault seasons): the bot leads them by a habit of its own ----------------------
  for (const a of map.assaults ?? []) {
    if (a.role !== 'attacker' || !a.armyId) continue;
    const opened = await call('POST', 'assaults/start', {
      assaultId: a.id,
      power: powersFor(map.corridors ?? [])[0]?.id ?? null,
    });
    if (!opened.ok) continue;
    const it = opened.body as unknown as AssaultOpening | DenOpening;
    if ('den' in it) {
      // Most hands are neither good nor bad; some players look where the men went, others only hit.
      const { good, average, weak } = den.HANDS;
      const hand = anyOf([good, average, average, weak]);
      const { orders } = den.lead(it.setup, it.seed, hand, anyOf([den.reads, den.reads, den.greedy]));
      await call('POST', 'assaults/finish', { assaultId: a.id, orders });
      continue;
    }
    const { setup, seed } = it;
    const habits = Object.values(assault.HABITS);
    const habit = habits[Math.floor(bot.rng() * habits.length)];
    if (!habit) continue;
    const { orders } = assault.lead(setup, seed, habit);
    await call('POST', 'assaults/finish', { assaultId: a.id, orders });
  }
  // --- a monster, while it is here: one or two of the tries that wait, with any three to five kinds -----
  const her = map.beast?.stage === 'here' ? map.beast : null;
  for (let n = Math.min(her?.tries ?? 0, bot.rng() < 0.5 ? 1 : 2); her && n > 0; n--) {
    const kinds = [...scorpion.SQUADS].sort(() => bot.rng() - 0.5).slice(0, 3 + Math.floor(bot.rng() * 3));
    const army = kinds.map((squad, i) => ({
      squad,
      men: Math.floor(100 / kinds.length) + (i < 100 % kinds.length ? 1 : 0),
    }));
    const begun = await call('POST', 'beast/start', { army });
    if (!begun.ok) break;
    const { fightId, seed, health } = begun.body as unknown as BeastOpening;
    const { good, average, weak } = scorpion.HANDS;
    const setup = scorpion.setupOf(army, her.coats, health, BEAST_FOES[her.kind]);
    const hand = anyOf([good, average, average, weak]);
    const { orders } =
      her.kind === 'rukh'
        ? rukh.lead(setup, seed, hand, anyOf([rukh.reader(), rukh.reader(), rukh.greedy]), bot.rng)
        : scorpion.lead(setup, seed, hand, anyOf([scorpion.reads, scorpion.reads, scorpion.greedy]), bot.rng);
    await call('POST', 'beast/finish', { fightId, orders });
  }
  if (map.season.assault && bot.rng() < 0.1) {
    const camps = Object.values(assault.CAMPS);
    await call('PUT', 'defence', { regionId: null, plan: camps[Math.floor(bot.rng() * camps.length)] });
  }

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
    .filter(
      (t): t is MapViewRegion => !!t && !!t.ownerId && t.ownerId !== bot.kingdomId && t.fog !== 'unseen',
    );
  if (p !== 'raider' && pactPartners.size === 0 && rivals.length && bot.rng() < 0.15) {
    const t = rivals[Math.floor(bot.rng() * rivals.length)];
    if (t) await call('POST', 'pacts', { regionId: t.id, hours: 48 });
  }

  // --- training: fill every barracks up to 150 (garrison + queue), types by personality ------------------
  const queued = (regionId: string) =>
    eco.training.filter((q) => q.regionId === regionId).reduce((s, q) => s + q.count, 0);
  for (const r of env.barracksRegions) {
    let room = V6_BARRACKS_CAP - total(garrisonOf(r)) - queued(r.id);
    for (let tries = 0; room > 0 && tries < 2; tries++) {
      const unit = mix[Math.floor(bot.rng() * mix.length)];
      if (!unit) break;
      let n = Math.min(room, 25);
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
    if (top && available.includes(top[0])) await call('POST', 'units/upgrade', { unit: top[0] });
  }

  const pickPlan = (when: 'attack' | 'home'): BattlePlanId => {
    const liked = PLANS[p][when];
    return liked[Math.floor(bot.rng() * liked.length)] ?? 'free';
  };

  // --- defence: server auto-fills; bots sometimes save a ready plan of their own ---------------------
  for (const r of map.season.assault ? [] : mine) {
    const g = garrisonOf(r);
    if (total(g) < 20 || bot.rng() > (p === 'turtle' ? 0.5 : 0.15)) continue;
    await call('PUT', `regions/${r.id}/formation`, {
      squads: planFormation(g, v6BattleTerrain(r.terrain), pickPlan('home')),
    });
  }

  // --- battle kit: a paid trap on the border land with most soldiers, when gold is not tight -----------
  const kit = map.season.battleKit === true && !map.season.assault;
  const spare = p === 'turtle' ? 1.5 : 2.5;
  if (kit && cur('gold') > BATTLE_KIT.traps.fire_trench.gold * spare) {
    const border = mine
      .filter((r) =>
        (adj.get(r.id) ?? []).some((n) => (byId.get(n)?.ownerId ?? bot.kingdomId) !== bot.kingdomId),
      )
      .sort((a, b) => total(garrisonOf(b)) - total(garrisonOf(a)));
    for (const r of border.slice(0, 3)) {
      const read = await call('GET', `regions/${r.id}/formation`);
      const has = (read.body.formation as { kit?: { trap: unknown } } | undefined)?.kit?.trap;
      if (has) continue;
      const trap = placeKitTrap(anyOf(KIT_TRAP_IDS), 120 + bot.rng() * 160, 250, v6BattleTerrain(r.terrain));
      await call('POST', 'region-kit', { regionId: r.id, kit: { buff: anyOf(DEFENCE_BUFF_IDS), trap } });
      break;
    }
  }

  // --- marching: at most 100 soldiers; non-core targets first ---------------------------------------------
  const aggression = p === 'raider' ? 1 : p === 'builder' ? 0.5 : 0.2;
  if (bot.rng() > aggression) return;
  // An army walks through its own land first (GDD §7), so every border of the connected land is in reach.
  const owned = new Set(mine.map((r) => r.id));
  const reach = (from: string): string[] => {
    const land = new Set([from]);
    for (const at of land) for (const next of adj.get(at) ?? []) if (owned.has(next)) land.add(next);
    return [...new Set([...land].flatMap((at) => adj.get(at) ?? []))].filter((t) => !owned.has(t));
  };
  const peace = eraPeaceUntil(map.season.eraPlan, ctx.now()) !== null;
  const frontier = mine.flatMap((region) => {
    const targets = reach(region.id)
      .map((id) => byId.get(id))
      .filter(
        (t): t is MapViewRegion =>
          !!t &&
          t.ownerId !== bot.kingdomId &&
          t.fog !== 'unseen' &&
          !(t.ownerId && peace) &&
          !(t.ownerId && pactPartners.has(t.ownerId)),
      );
    return targets.length ? [{ region, targets }] : [];
  });
  const goalRoads = roadsTo(wantedPlaces(map, bot.kingdomId, ctx.now()), adj);
  const chasing = goalRoads.size > 0 && bot.rng() < 0.7;
  const far = (id: string) => goalRoads.get(id) ?? 99;
  if (chasing)
    frontier.sort(
      (a, b) => Math.min(...a.targets.map((t) => far(t.id))) - Math.min(...b.targets.map((t) => far(t.id))),
    );
  for (const { region, targets } of frontier) {
    const g = garrisonOf(region);
    if (total(g) < (p === 'raider' ? 50 : 75)) continue;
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
    const pool = chasing
      ? targets
      : bandits.length && (p !== 'raider' || bot.rng() < 0.5)
        ? bandits
        : targets.filter((t) => t.ownerId);
    const ordered = [...pool].sort(() => bot.rng() - 0.5);
    if (chasing) ordered.sort((a, b) => far(a.id) - far(b.id));
    const cores: MapViewRegion[] = [];
    for (const target of ordered) {
      const pre = await call('POST', 'armies/preview', {
        fromRegionId: region.id,
        targetRegionId: target.id,
        units,
      });
      if ((pre.body.preview as { targetIsCore?: boolean } | undefined)?.targetIsCore) cores.push(target);
    }
    const attackOrder = process.env['V6_BOT_CORES']
      ? [...cores, ...ordered.filter((t) => !cores.includes(t))]
      : [...ordered.filter((t) => !cores.includes(t)), ...(bot.rng() < 0.4 ? cores : [])];
    for (const target of attackOrder) {
      const ground = v6BattleTerrain(target.terrain);
      // Paid only against a player: the bandits bring nothing to answer.
      const pays = kit && !!target.ownerId && cur('gold') > BATTLE_KIT.preps.war_drums.gold * 1.5;
      const spareUnits = V6_UNITS.filter((u) =>
        ambushFits(units, { unit: u, count: BATTLE_KIT.ambush.maxMen }),
      );
      let ambush: MarchAmbush | undefined =
        pays && map.season.battlePlan && spareUnits.length && !ambushClosedOn(ground) && bot.rng() < 0.4
          ? {
              unit: anyOf(spareUnits),
              count: BATTLE_KIT.ambush.maxMen,
              rows: 3,
              side: anyOf(['left', 'right']),
            }
          : undefined;
      let planned = planFormation(lineWithout(units, ambush), ground, pickPlan('attack'));
      if (ambush && planned.length >= FORMATION_V6.maxSquads) {
        ambush = undefined;
        planned = planFormation(units, ground, 'free');
      }
      const squads = map.season.battlePlan
        ? planned.map((s) =>
            bot.rng() < 0.3 ? { ...s, target: anyOf(['back', 'horse', 'front'] as const) } : s,
          )
        : planned;
      const res = await call('POST', 'armies', {
        fromRegionId: region.id,
        targetRegionId: target.id,
        units,
        goal: 'occupy',
        formation: { squads },
        ...(kit
          ? {
              kit: {
                buff: anyOf(ATTACK_BUFF_IDS),
                prep: pays && !ambush ? anyOf(ATTACK_PREP_IDS) : null,
                ...(ambush ? { ambush } : {}),
              },
            }
          : {}),
      });
      if (res.ok) {
        bot.stats.marches += 1;
        return;
      }
    }
  }
}
