/**
 * The map part of the new-player guide: one step at a time, read from the kingdom's real state, so closing the
 * game and coming back continues from the same place. Steps teach real orders; nothing is given for free.
 */
import {
  V6_TRAIN_BATCH_PRESETS,
  V6_UNIT_NAMES,
  timedActive,
  type MapViewRegion,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { slotEntry } from '../season/economyView.ts';
import { marchTargets } from '../season/marchView.ts';
import type { GuideState } from './guideState.ts';

export type Army = Partial<Record<V6Unit, number>>;

export const GUIDE_STEPS = 5;
/** One order at barracks level 1. */
export const GUIDE_BATCH = 25;
/** Soldiers left at home before the defence step. */
export const GUIDE_GUARD: Army = { shieldbearer: GUIDE_BATCH };

/**
 * The first army that beats bandits of each land with the automatic formation (checked in `guide.test.ts` against
 * the real simulator). Only soldiers of the first era: the others cannot be trained on day one.
 */
export const FIRST_ARMY: Record<'poor' | 'normal' | 'rich', Army> = {
  poor: { shieldbearer: 25, halberdier: 25 },
  normal: { shieldbearer: 50, halberdier: 25 },
  rich: { shieldbearer: 50, halberdier: 25, cavalry: 25 },
};

export type GuideStep = {
  id:
    | 'barracks'
    | 'barracks_wait'
    | 'train'
    | 'train_wait'
    | 'attack'
    | 'guard'
    | 'guard_wait'
    | 'defence'
    | 'pact';
  /** 1..GUIDE_STEPS, for the progress dots. */
  n: number;
  text: string;
  regionId: string;
  slot?: number;
  /** Next order in a training step. */
  order?: { unit: V6Unit; count: number };
  /** How many soldiers the attack should take. */
  send?: number;
  /** A countdown is running: nothing to press for this step until then. */
  until?: number;
};

const size = (a: Partial<Record<string, number>>): number =>
  Object.values(a).reduce<number>((n, v) => n + (v ?? 0), 0);

const RICHNESS_RANK = { poor: 0, normal: 1, rich: 2 } as const;

/** The first land to take from `fromId`: never a rich one if there is another, then the shortest walk. */
export function firstTarget(map: SeasonMapView, fromId: string, now: number): MapViewRegion | null {
  const reach = new Set(marchTargets(map, fromId, now));
  const next = new Set(map.roads.flatMap(([a, b]) => (a === fromId ? [b] : b === fromId ? [a] : [])));
  const cost = (r: MapViewRegion) =>
    (r.richness === 'rich' ? 100 : 0) + (next.has(r.id) ? 0 : 10) + RICHNESS_RANK[r.richness ?? 'normal'];
  return (
    map.regions
      .filter((r) => reach.has(r.id) && r.ownerId === null && r.fog !== 'unseen')
      .sort((a, b) => cost(a) - cost(b))[0] ?? null
  );
}

/** The next batch still missing from `goal`, or null when enough of a mixed army stands or is in training. */
export function nextOrder(have: Army, goal: Army): { unit: V6Unit; count: number } | null {
  // Extra archers never replace the front line: shields and archers alone lose to the bandits.
  const front = (Object.keys(goal) as V6Unit[]).every((u) => u === 'archer' || (have[u] ?? 0) >= 10);
  if (size(have) >= size(goal) && front) return null;
  for (const [unit, want] of Object.entries(goal) as [V6Unit, number][]) {
    const missing = want - (have[unit] ?? 0);
    // Always a one-tap amount of the training card (5, 10 or 25).
    if (missing > 0)
      return {
        unit,
        count: V6_TRAIN_BATCH_PRESETS.find((n) => n >= Math.min(GUIDE_BATCH, missing)) ?? GUIDE_BATCH,
      };
  }
  return null;
}

export function computeGuideStep(map: SeasonMapView, g: GuideState, now: number): GuideStep | null {
  const { economy, myKingdomId: me } = map;
  if (!economy || !me || map.finalStandings || g.intro !== 'yes' || g.done) return null;
  const own = map.regions.filter((r) => r.ownerId === me && r.fog !== 'unseen');
  const capital = own.find((r) => r.isCapital) ?? own[0];
  if (!capital) return null;

  const base = own.find((r) => (r.slots ?? []).some((s) => s.building === 'barracks' && s.level >= 1));
  if (!base) {
    const queued = economy.queue.find((q) => q.target === 'slot' && q.building === 'barracks');
    if (queued)
      return {
        id: 'barracks_wait',
        n: 1,
        text: 'الثكنة بتتبني. أي بنا بياخد وقت وبيكمّل وانت قافل اللعبة.',
        regionId: queued.regionId,
        ...(queued.completesAt ? { until: queued.completesAt } : {}),
      };
    const free = (r: MapViewRegion) =>
      (r.slots ?? []).findIndex((s, i) => !s.building && !slotEntry(economy, r.id, i));
    const site = [capital, ...own].find((r) => free(r) >= 0);
    if (!site) return null;
    return {
      id: 'barracks',
      n: 1,
      text: `ابني ثكنة في ${site.name ?? 'عاصمتك'}. من غيرها مفيش جيش.`,
      regionId: site.id,
      slot: free(site),
    };
  }

  const standing: Army = { ...(base.garrison ?? {}) };
  const coming: Army = { ...standing };
  const queue = economy.training.filter((t) => t.regionId === base.id);
  for (const t of queue) {
    const u = t.unit as V6Unit;
    coming[u] = (coming[u] ?? 0) + t.count;
  }
  const until = queue.find((t) => t.completesAt)?.completesAt ?? undefined;

  const target = firstTarget(map, base.id, now);
  const attacked = g.attacked || attackedAlready(map, own.length);
  if (!attacked && target) {
    const goal = FIRST_ARMY[target.richness ?? 'normal'];
    const order = nextOrder(coming, goal);
    if (order)
      return {
        id: 'train',
        n: 2,
        text: `درّب ${arDigits(order.count)} ${V6_UNIT_NAMES[order.unit].nameAr}. ${
          order.unit === 'archer'
            ? 'دول الرماة، بيضربوا من ورا التروس.'
            : order.unit === 'halberdier'
              ? 'رماحهم طويلة، بيقفوا جنب التروس.'
              : 'التروس بتقف قدام وتستحمل.'
        }`,
        regionId: base.id,
        order,
      };
    if (nextOrder(standing, goal))
      return {
        id: 'train_wait',
        n: 2,
        text: `جيشك بيتدرّب. لما يكمل هنهاجم ${target.name ?? 'أرض جنبك'}.`,
        regionId: base.id,
        ...(until ? { until } : {}),
      };
    return {
      id: 'attack',
      n: 3,
      text: `جيشك جاهز. هاجم ${target.name ?? 'الأرض دي'} وخدها من قطاع الطرق.`,
      regionId: target.id,
      send: size(goal),
    };
  }

  if (!g.defended) {
    const order = size(coming) >= 10 ? null : nextOrder(coming, GUIDE_GUARD);
    if (order)
      return {
        id: 'guard',
        n: 4,
        text: `أرضك من غير حراسة. درّب ${arDigits(order.count)} ${V6_UNIT_NAMES[order.unit].nameAr} يفضلوا في البيت.`,
        regionId: base.id,
        order,
      };
    if (size(standing) < 10)
      return {
        id: 'guard_wait',
        n: 4,
        text: 'الحراس بيتدرّبوا. بعدها هنرتّبهم للدفاع.',
        regionId: base.id,
        ...(until ? { until } : {}),
      };
    return {
      id: 'defence',
      n: 4,
      text: 'رتّب تشكيلة الدفاع. بتحارب لوحدها لو حد هجم وانت مش موجود.',
      regionId: base.id,
    };
  }

  const pacted =
    g.pacted || (map.pacts ?? []).some((p) => p.kingdoms.includes(me) && timedActive(p.endsAt, now));
  if (!pacted) {
    // The nearest neighbour: a pact with someone next door matters most.
    const far = (r: MapViewRegion) => Math.hypot(r.x - capital.x, r.y - capital.y);
    const others = map.regions
      .filter((r) => r.ownerId !== null && r.ownerId !== me)
      .sort((a, b) => far(a) - far(b));
    const peer = others.find((r) => r.fog !== 'unseen') ?? others.find((r) => r.isCapital);
    if (peer) {
      const who = map.kingdoms.find((k) => k.id === peer.ownerId)?.name ?? 'جارك';
      return {
        id: 'pact',
        n: 5,
        text: `ابعت عهد لـ ${who}. العهد بيأمّنك، ونقضه الكل بيعرفه.`,
        regionId: peer.id,
      };
    }
  }
  return null;
}

/** An army of mine is out on an attack, or land was already taken (a kingdom starts with 3 regions). */
export function attackedAlready(map: SeasonMapView, ownCount: number): boolean {
  return (
    ownCount > 3 || map.armies.some((a) => a.mine && (a.status === 'marching' || a.status === 'fighting'))
  );
}
