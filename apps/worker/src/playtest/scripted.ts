import {
  nearbyEmptyLand,
  autoAttackDraft,
  buildAttackPlan,
  FORTS,
  MS_PER_HOUR,
  unitTotal,
  type PoliticsView,
  type RationLevel,
  type TaxLevel,
} from '@mamalik/shared';
import type { KingdomView } from '../../../server/src/services/kingdoms.ts';
import type { MapView } from '../../../server/src/services/map.ts';
import { client } from './http.ts';

/** What a cheap deterministic bot cares about. Everything here goes through the same HTTP API as the CLI. */
export interface Persona {
  id: 'builder' | 'raider' | 'turtle' | 'twice-a-day';
  /** Hours between visits, or fixed UTC hours of day when `visitHoursUtc` is set. */
  everyHours: number;
  visitHoursUtc?: readonly number[];
  /** Capital buildings and the level to bring them to, in priority order. */
  capital: readonly (readonly [string, number])[];
  /** Level for the terrain building in each owned outpost. */
  outpostLevel: number;
  /** Troops to keep trained, per unit. */
  army: Readonly<Record<string, number>>;
  attacks: 'none' | 'bandits' | 'bandits-then-weakest';
  sendsPacts: boolean;
  /** Raiders ignore offers of peace so there are fights between players. */
  acceptsPacts: boolean;
  fortifies: boolean;
  /** Popularity: the taxes and rations this player keeps, and whether they throw festivals when people sulk. */
  tax: TaxLevel;
  ration: RationLevel;
  festivals: boolean;
  /** World sites: how many to keep staffed (with tools when it can pay), and whether to raid rivals' sites. */
  sites: number;
  raids: boolean;
  /** Repairs what raids and sieges damaged (stone and wood, then time). */
  repairs: boolean;
}

export const PERSONAS: Readonly<Record<Persona['id'], Persona>> = {
  builder: {
    id: 'builder',
    everyHours: 4,
    capital: [
      ['farm', 1],
      ['barracks', 1],
      ['houses', 3],
      ['storehouse', 2],
      ['granary', 2],
      ['castle', 3],
      ['barracks', 2],
      ['houses', 5],
    ],
    outpostLevel: 4,
    army: { spearman: 12 },
    attacks: 'bandits',
    sendsPacts: false,
    acceptsPacts: true,
    fortifies: false,
    tax: 'low',
    ration: 'normal',
    festivals: false,
    sites: 3,
    raids: false,
    repairs: true,
  },
  raider: {
    id: 'raider',
    everyHours: 3,
    capital: [
      ['barracks', 2],
      ['houses', 2],
      ['archery_range', 1],
      ['castle', 2],
      ['barracks', 3],
      ['storehouse', 2],
    ],
    outpostLevel: 2,
    army: { spearman: 40, swordsman: 30, archer: 15 },
    attacks: 'bandits-then-weakest',
    sendsPacts: false,
    acceptsPacts: false,
    fortifies: false,
    tax: 'high',
    ration: 'normal',
    festivals: false,
    sites: 1,
    raids: true,
    repairs: true,
  },
  turtle: {
    id: 'turtle',
    everyHours: 6,
    capital: [
      ['castle', 3],
      ['houses', 3],
      ['granary', 2],
      ['barracks', 2],
      ['archery_range', 2],
      ['watchtower', 1],
    ],
    outpostLevel: 3,
    army: { spearman: 25, archer: 15 },
    attacks: 'none',
    sendsPacts: true,
    acceptsPacts: true,
    fortifies: true,
    tax: 'normal',
    ration: 'double',
    festivals: true,
    sites: 3,
    raids: false,
    repairs: true,
  },
  'twice-a-day': {
    id: 'twice-a-day',
    everyHours: 12,
    visitHoursUtc: [6, 18],
    capital: [
      ['houses', 3],
      ['storehouse', 2],
      ['barracks', 1],
      ['castle', 2],
    ],
    outpostLevel: 3,
    army: { spearman: 10 },
    attacks: 'none',
    sendsPacts: false,
    acceptsPacts: true,
    fortifies: false,
    tax: 'normal',
    ration: 'normal',
    festivals: true,
    sites: 2,
    raids: false,
    repairs: true,
  },
};

const OUTPOST_BUILDING: Record<string, string> = {
  plains: 'farm',
  river: 'farm',
  forest: 'woodcutter',
  mountain: 'quarry',
  gold_mine: 'mine',
  pasture: 'stud_farm',
};

export interface BotNote {
  at: number;
  text: string;
}

/** One scripted player. `visit` makes one pass of actions and returns the game time of the next one. */
export class ScriptedBot {
  readonly notes: BotNote[] = [];
  readonly points: { at: number; points: number }[] = [];
  nextVisit = 0;
  private readonly api;
  private kingdomId: string | undefined;
  private seasonId: string | undefined;
  private fortCursor = 0;
  private pactsSent = new Set<string>();

  constructor(
    readonly name: string,
    readonly persona: Persona,
  ) {
    this.api = client(name, true);
  }

  private note(at: number, text: string) {
    this.notes.push({ at, text });
  }

  /** A refused order is normal play (not enough stock, queue full), so failures are silent. */
  private async attempt<T>(at: number, label: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      const result = await fn();
      this.note(at, label);
      return result;
    } catch {
      return undefined;
    }
  }

  async visit(now: number): Promise<number> {
    if (!this.kingdomId) {
      const me = await this.api<{ kingdoms: { id: string; seasonId: string }[] }>('/me');
      this.kingdomId = me.kingdoms[0]?.id;
      this.seasonId = me.kingdoms[0]?.seasonId;
    }
    const kid = this.kingdomId;
    if (!kid || !this.seasonId) throw new Error(`${this.name} has no kingdom`);
    const base = `/kingdoms/${kid}`;
    const { kingdom: k } = await this.api<{ kingdom: KingdomView }>(base);
    const { map } = await this.api<{ map: MapView }>(`/seasons/${this.seasonId}/map`);
    const mine = map.scores.find((s) => s.kingdomId === kid);
    if (mine) this.points.push({ at: now, points: mine.points });

    await this.answerPacts(now, base, k);
    if ((this.persona.id === 'builder' && k.quests.capturedLand) || this.persona.id === 'turtle')
      await this.settle(now, base, k, map);
    await this.build(now, base, k);
    await this.people(now, base, k);
    await this.sites(now, base, k, map);
    await this.train(now, base, k);
    if (this.persona.fortifies) await this.fortify(now, base);
    await this.repair(now, base, k, map);
    if (this.persona.raids) await this.raid(now, base, k, map);
    if (this.persona.attacks !== 'none') await this.attack(now, base, k, map);
    return this.next(now);
  }

  private next(now: number): number {
    const p = this.persona;
    if (!p.visitHoursUtc) return now + p.everyHours * MS_PER_HOUR;
    const dayStart = Math.floor(now / (24 * MS_PER_HOUR)) * 24 * MS_PER_HOUR;
    for (const day of [0, 1])
      for (const h of p.visitHoursUtc) {
        const at = dayStart + day * 24 * MS_PER_HOUR + h * MS_PER_HOUR;
        if (at > now) return at;
      }
    return now + p.everyHours * MS_PER_HOUR;
  }

  private async settle(now: number, base: string, k: KingdomView, map: MapView) {
    const claimed = new Set(map.settlements.map((s) => s.regionId));
    const wild = nearbyEmptyLand(map).find((r) => !claimed.has(r.id));
    if (wild)
      await this.attempt(now, `settled ${wild.name}`, () =>
        this.api(`${base}/settlements`, 'POST', { kingdomId: k.id, targetRegionId: wild.id }),
      );
  }

  private async answerPacts(now: number, base: string, k: KingdomView) {
    const view = await this.api<PoliticsView>(`${base}/politics`).catch(() => undefined);
    if (!view) return;
    for (const t of view.treaties)
      if (this.persona.acceptsPacts && t.status === 'pending' && t.recipientId === k.id)
        await this.attempt(now, 'accepted a pact', () =>
          this.api(`${base}/politics/treaties/${t.id}`, 'POST', { action: 'accept' }),
        );
    if (this.persona.sendsPacts)
      for (const other of view.kingdoms) {
        if (other.id === k.id || this.pactsSent.has(other.id)) continue;
        const busy = view.treaties.some(
          (t) =>
            (t.status === 'pending' || t.status === 'active') &&
            (t.proposerId === other.id || t.recipientId === other.id),
        );
        if (busy) continue;
        this.pactsSent.add(other.id);
        await this.attempt(now, `sent a pact to ${other.name}`, () =>
          this.api(`${base}/politics/treaties`, 'POST', { recipientId: other.id, durationHours: 96 }),
        );
      }
  }

  private async build(now: number, base: string, k: KingdomView) {
    let free = Math.max(0, 2 - k.queue.length);
    const level = (type: string, regionId: string | null) =>
      k.buildings.find((b) => b.type === type && b.regionId === regionId)?.level ?? 0;
    const queued = (type: string, regionId: string | null) =>
      k.queue.some((q) => q.type === type && q.regionId === regionId);
    const wanted: { type: string; regionId: string; target: number }[] = [];
    if (k.capitalRegionId)
      for (const [type, target] of this.persona.capital)
        wanted.push({ type, regionId: k.capitalRegionId, target });
    for (const r of k.regions) {
      const type = OUTPOST_BUILDING[r.terrain];
      if (type && r.id !== k.capitalRegionId && (type !== 'mine' || r.terrain === 'gold_mine' || r.hasIron))
        wanted.push({ type, regionId: r.id, target: this.persona.outpostLevel });
    }
    for (const w of wanted) {
      if (free <= 0) break;
      if (level(w.type, w.regionId) >= w.target || queued(w.type, w.regionId)) continue;
      const verb = level(w.type, w.regionId) ? 'upgraded' : 'built';
      const ok = await this.attempt(now, `${verb} ${w.type}`, () =>
        this.api(`${base}/builds`, 'POST', { type: w.type, regionId: w.regionId }),
      );
      if (ok) free -= 1;
    }
  }

  /** Keeps taxes and rations where the persona wants them and holds a festival when people are unhappy. */
  private async people(now: number, base: string, k: KingdomView) {
    const p = this.persona;
    if (k.people.tax !== p.tax || k.people.ration !== p.ration || k.people.effectiveTax !== p.tax)
      await this.attempt(now, `set taxes ${p.tax}, rations ${p.ration}`, () =>
        this.api(`${base}/popularity`, 'PUT', { tax: p.tax, ration: p.ration }),
      );
    if (p.festivals && !k.people.festival && k.people.popularity < 45)
      await this.attempt(now, 'held a festival', () =>
        this.api(`${base}/festivals`, 'POST', { kind: 'feast' }),
      );
  }

  /** Keeps up to `persona.sites` world sites staffed in owned regions, buying tools when it can. */
  private async sites(now: number, base: string, k: KingdomView, map: MapView) {
    const owned = new Set(k.regions.map((r) => r.id));
    const mine = map.regions
      .filter((r) => owned.has(r.id) && !r.isCapital)
      .flatMap((r) => r.sites.map((site) => ({ r, site })));
    let staffed = mine.filter((m) => m.site.workers > 0).length;
    for (const { r, site } of mine) {
      if (staffed >= this.persona.sites) break;
      if (site.workers > 0 || k.people.recruitHeadroom < 4) continue;
      const crew = Math.min(8, Math.max(2, k.people.recruitHeadroom));
      const ok =
        (await this.attempt(now, `staffed ${site.kind} in ${r.name} with tools`, () =>
          this.api(`${base}/sites`, 'PUT', { regionId: r.id, siteKey: site.key, workers: crew, tools: true }),
        )) ??
        (await this.attempt(now, `staffed ${site.kind} in ${r.name}`, () =>
          this.api(`${base}/sites`, 'PUT', { regionId: r.id, siteKey: site.key, workers: crew }),
        ));
      if (ok) staffed++;
    }
  }

  /** Raids a rival's staffed site next to its land with the standing army, if the preview says the fight is fair. */
  private async raid(now: number, base: string, k: KingdomView, map: MapView) {
    const army = k.armies.find((a) => a.status === 'stationed' && a.regionId && unitTotal(a.units) >= 12);
    if (!army?.regionId) return;
    const owned = new Set(k.regions.map((r) => r.id));
    const near = new Set<string>();
    for (const e of map.edges) {
      if (owned.has(e.a)) near.add(e.b);
      if (owned.has(e.b)) near.add(e.a);
    }
    // Rotate the goal between visits: steal a site's output, burn a site, or plunder the stores.
    const turn = Math.floor(now / (3 * MS_PER_HOUR)) % 3;
    for (const r of map.regions) {
      if (!r.ownerKingdomId || owned.has(r.id) || r.isCapital || !near.has(r.id) || r.protectedUntil)
        continue;
      for (const site of turn === 2 ? [r.sites[0]].filter((x) => !!x) : r.sites) {
        if (!site) continue;
        if (turn !== 2 && (site.workers <= 0 || site.idleUntil || (turn === 1 && (site.damage ?? 0) >= 2)))
          continue;
        const goal =
          turn === 0
            ? { raidSite: site.key }
            : turn === 1
              ? { goal: 'burn', burnTarget: site.key }
              : { goal: 'plunder' };
        const order = {
          fromRegionId: army.regionId,
          targetRegionId: r.id,
          units: army.units,
          ...goal,
        };
        const preview = await this.api<{ estimate: { outlook: string }; breakPactId?: string }>(
          `${base}/marches/preview`,
          'POST',
          order,
        ).catch(() => undefined);
        if (!preview || preview.breakPactId) continue;
        if (preview.estimate.outlook !== 'favorable' && preview.estimate.outlook !== 'uncertain') continue;
        const verb = turn === 0 ? 'raided' : turn === 1 ? 'burned' : 'plundered';
        const sent = await this.attempt(now, `${verb} the ${site.kind} site in ${r.name}`, () =>
          this.api(`${base}/marches`, 'POST', order),
        );
        if (sent) return;
      }
    }
  }

  /** Pays for repairs, one per visit: burned buildings and sites first, then walls. Rule 4: cheaper if it is behind. */
  private async repair(now: number, base: string, k: KingdomView, map: MapView) {
    if (!this.persona.repairs) return;
    const building = k.buildings.find((b) => (b.damage ?? 0) > 0 && !b.repairUntil);
    if (building) {
      await this.attempt(now, `repaired the ${building.type}`, () =>
        this.api(`${base}/repairs`, 'POST', { kind: 'building', type: building.type }),
      );
      return;
    }
    for (const r of map.regions) {
      if (r.ownerKingdomId !== k.id) continue;
      const site = r.sites.find((x) => (x.damage ?? 0) > 0 && !x.repairUntil);
      if (!site) continue;
      await this.attempt(now, `repaired the ${site.kind} site in ${r.name}`, () =>
        this.api(`${base}/repairs`, 'POST', { kind: 'site', regionId: r.id, siteKey: site.key }),
      );
      return;
    }
    if (this.persona.fortifies) {
      const wall = k.fort.pieces.find((p) => p.hp < FORTS[p.kind].hp && !p.repairUntil);
      if (wall)
        await this.attempt(now, `repaired a ${wall.kind}`, () =>
          this.api(`${base}/repairs`, 'POST', { kind: 'fort', col: wall.col, row: wall.row }),
        );
    }
  }

  private async train(now: number, base: string, k: KingdomView) {
    const have: Record<string, number> = {};
    for (const a of k.armies)
      for (const [u, n] of Object.entries(a.units)) have[u] = (have[u] ?? 0) + (n ?? 0);
    for (const t of k.training) have[t.unit] = (have[t.unit] ?? 0) + t.count;
    for (const [unit, goal] of Object.entries(this.persona.army)) {
      const missing = Math.min(goal - (have[unit] ?? 0), 10);
      if (missing > 0)
        await this.attempt(now, `trained ${missing} ${unit}`, () =>
          this.api(`${base}/training`, 'POST', { unit, count: missing }),
        );
    }
  }

  private async fortify(now: number, base: string) {
    const kinds = ['wall_wood', 'tower', 'gate', 'moat'] as const;
    const kind = kinds[this.fortCursor % kinds.length] ?? 'wall_wood';
    const col = 4 + (this.fortCursor % 12);
    this.fortCursor += 1;
    await this.attempt(now, `fortified (${kind})`, () =>
      this.api(`${base}/fortifications`, 'POST', { place: [{ kind, col, row: 3 }] }),
    );
  }

  private async attack(now: number, base: string, k: KingdomView, map: MapView) {
    const army = k.armies.find((a) => a.status === 'stationed' && a.regionId && unitTotal(a.units) >= 12);
    if (!army?.regionId) return;
    const owned = new Set(k.regions.map((r) => r.id));
    const near = new Set<string>();
    for (const e of map.edges) {
      if (owned.has(e.a)) near.add(e.b);
      if (owned.has(e.b)) near.add(e.a);
    }
    const candidates = map.regions
      .filter(
        (r) =>
          !owned.has(r.id) && near.has(r.id) && !r.protectedUntil && (r.ownerKingdomId || r.banditTroops > 0),
      )
      .map((r) => ({ r, bandit: r.ownerKingdomId === null }))
      .filter((c) => (this.persona.attacks === 'bandits' ? c.bandit : !c.r.isCapital))
      .sort((a, b) => Number(b.bandit) - Number(a.bandit) || a.r.defence - b.r.defence);
    for (const { r } of candidates.slice(0, 3)) {
      const order = {
        fromRegionId: army.regionId,
        targetRegionId: r.id,
        mode: 'assault',
        units: army.units,
        // Capitals are fought on the plan board's auto plan: siege gear first, cavalry on the flank, withdraw at half.
        ...(r.isCapital ? { plan: buildAttackPlan(autoAttackDraft(null, army.units), army.units) } : {}),
      };
      const preview = await this.api<{ estimate: { outlook: string }; breakPactId?: string }>(
        `${base}/marches/preview`,
        'POST',
        order,
      ).catch(() => undefined);
      if (!preview || preview.breakPactId) continue;
      const risky = this.persona.attacks === 'bandits-then-weakest' && preview.estimate.outlook === 'unknown';
      if (!risky && preview.estimate.outlook !== 'favorable' && preview.estimate.outlook !== 'uncertain')
        continue;
      const sent = await this.attempt(
        now,
        `${r.ownerKingdomId ? 'marched on' : 'sent troops to clear'} ${r.name}`,
        () => this.api(`${base}/marches`, 'POST', order),
      );
      if (sent) return;
    }
  }
}
