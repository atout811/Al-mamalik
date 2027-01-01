/**
 * One-time tips (owner decision, 2026-12-24): each system is explained once, when it first matters, and at most one
 * tip a visit. They come after the guide's steps, also for players who skipped them, and can be switched off.
 */
import {
  BATTLE_KIT,
  LANDMARKS,
  SCORE_V6,
  SCOUT,
  STOCK_RESOURCE_NAMES,
  fixedHoursMs,
  paceRules,
  timedActive,
  SKILL_PICKS,
  UNIT_SKILLS,
  V6_UNITS,
  picksOf,
  type MapViewRegion,
  type SeasonClock,
  type SeasonMapView,
  type V6Unit,
} from '@mamalik/shared';
import { NAMES } from '../assault/words.ts';
import { arDigits } from '../digits.ts';
import { activeWarnings, marchTargets } from '../season/marchView.ts';
import { stockNow } from '../season/economyView.ts';
import { beforeWar } from './guideSteps.ts';
import type { GuideState } from './guideState.ts';

export type TipId = 'camps' | 'skill' | 'power' | 'pact' | 'scout' | 'trap' | 'market' | 'castle' | 'shield';

export type Tip = {
  id: TipId;
  text: string;
  /** The land the tip is about; the others open their own sheet. */
  regionId?: string;
};

/** A pact is worth proposing this long before the war opens; the other side needs time to accept. */
const PACT_BEFORE_HOURS = 24;
/** A resource under this share of its store counts as nearly gone. */
const LOW_STOCK = 0.06;

type TipCtx = {
  clock: SeasonClock;
  now: number;
  /** The visit's tip is chosen: this one or none. */
  only?: TipId | null;
  /** The characters' levels; missing: not known yet. */
  levels?: Readonly<Partial<Record<V6Unit, number>>>;
};

export function nextTip(map: SeasonMapView, g: GuideState, ctx: TipCtx): Tip | null {
  const { economy, myKingdomId: me } = map;
  const { now, clock } = ctx;
  if (!economy || !me || map.finalStandings || g.tipsOff) return null;
  if (g.intro === null || (g.intro === 'yes' && !g.done)) return null;
  if (activeWarnings(map, now).length) return null;

  const own = map.regions.filter((r) => r.ownerId === me);
  const capital = own.find((r) => r.isCapital) ?? own[0];
  if (!capital) return null;
  const war = !beforeWar(map, now);
  const gold = stockNow(economy, now).find((s) => s.id === 'gold')?.amount ?? 0;
  const far = (r: MapViewRegion) => Math.hypot(r.x - capital.x, r.y - capital.y);
  const nameOf = (id: string | null) => map.kingdoms.find((k) => k.id === id)?.name ?? 'جارك';
  const friends = new Set(
    (map.pacts ?? [])
      .filter((p) => p.kingdoms.includes(me) && timedActive(p.endsAt, now))
      .flatMap((p) => p.kingdoms),
  );

  const make: Record<TipId, () => Omit<Tip, 'id'> | null | undefined> = {
    pact: () => {
      const warAt = map.season.eraPlan?.warAt ?? 0;
      if (friends.size || warAt - now > fixedHoursMs(clock, PACT_BEFORE_HOURS)) return null;
      const peer = map.regions
        .filter((r) => r.ownerId && r.ownerId !== me && (r.fog !== 'unseen' || r.isCapital))
        .sort((a, b) => far(a) - far(b))[0];
      if (!peer) return null;
      const who = nameOf(peer.ownerId);
      return {
        regionId: peer.id,
        text: war
          ? `ابعت عهد لـ ${who}، أقرب جار ليك. مش هتهاجموا بعض، واللي ينقضه الكل بيعرف.`
          : `الحرب بتفتح قريب. ابعت عهد لـ ${who} من دلوقتي عشان تأمن ناحيته.`,
      };
    },
    scout: () => {
      if (!war || gold < SCOUT.cost || map.regions.some((r) => r.scout)) return null;
      const reach = new Set(own.flatMap((r) => marchTargets(map, r.id, now)));
      const next = new Set(map.roads.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
      const enemy = map.regions
        .filter(
          (r) =>
            reach.has(r.id) &&
            r.ownerId &&
            r.ownerId !== me &&
            !friends.has(r.ownerId) &&
            own.some((o) => next.has(`${o.id}|${r.id}`)),
        )
        .sort((a, b) => far(a) - far(b))[0];
      return (
        enemy && {
          regionId: enemy.id,
          text: `قبل ما تهجم على ${nameOf(enemy.ownerId)}، ابعت كشّاف بـ ${arDigits(SCOUT.cost)} دهب: بيقولك عنده كام جندي وأنواعهم.`,
        }
      );
    },
    trap: () => {
      const price = BATTLE_KIT.traps.fire_trench.gold;
      const guards = Object.values(capital.garrison ?? {}).reduce<number>((n, v) => n + (v ?? 0), 0);
      if (!war || !map.season.battleKit || map.season.assault || guards < 10 || gold < price) return null;
      return {
        regionId: capital.id,
        text: `حط فخ في ${capital.name ?? 'عاصمتك'} بـ ${arDigits(price)} دهب من «تجهيز». بيستنى لحد ما حد يدوسه، ومحدش يعرف بيه.`,
      };
    },
    market: () => {
      const low = stockNow(economy, now).find((s) => s.id !== 'gold' && s.amount < s.cap * LOW_STOCK);
      if (!low || gold < SCOUT.cost) return null;
      return {
        text: `ال${STOCK_RESOURCE_NAMES[low.id]} قرب يخلص. السوق بيبيعه بالدهب، وبيشتري منك الزيادة.`,
      };
    },
    castle: () => {
      const castle = map.landmarks?.places.find((p) => p.kind === 'castle');
      const opens = map.season.eraPlan?.castleAt;
      if (!castle || !opens || opens > now) return null;
      return {
        regionId: castle.regionId,
        text: `القلعة اتفتحت. اللي ماسكها من ${arDigits(SCORE_V6.holdHour - 12 - LANDMARKS.minHeldHours)} لـ ${arDigits(SCORE_V6.holdHour - 12)} بالليل ياخد ${arDigits(LANDMARKS.points.castle)} نقطة ويختار قوة.`,
      };
    },
    camps: () =>
      (map.camps?.tries.amount ?? 0) >= 3
        ? {
            text: `عندك ${arDigits(map.camps?.tries.amount ?? 0)} محاولات في المعسكرات: معارك قصيرة بتكسّبك موارد، ومحدش من جيشك بيموت فيها.`,
          }
        : null,
    skill: () => {
      const unit = V6_UNITS.find(
        (u) =>
          UNIT_SKILLS[u] &&
          picksOf(map.skills ?? [], u).picks.some(
            (p, i) => !p && (ctx.levels?.[u] ?? 1) >= (SKILL_PICKS.opensAt[i] ?? Infinity),
          ),
      );
      return map.skills && unit
        ? { text: `${NAMES[unit]} جاهز يتعلم مهارة جديدة. اختارها من «تطوير الجنود».` }
        : null;
    },
    power: () =>
      map.corridors?.every((c) => c.stage === 0) && map.corridorNow?.doors.length
        ? {
            text: `آخر ${map.corridorNow.walks.length > 1 ? 'كل دهليز' : 'دهليز العاصفة'} قدرة لمملكتك تفضل معاك لآخر الموسم. أول مرحلة بمحاولة واحدة.`,
          }
        : null,
    shield: () =>
      war && (map.shieldHoursLeft ?? 0) > 0
        ? { text: 'لو هتغيب يوم، شغّل درع الغياب من «المزيد»: محدش يهاجمك، وانت كمان مش هتهاجم حد.' }
        : null,
  };

  // Most urgent first: what is lost by not knowing it today.
  for (const id of [
    'castle',
    'skill',
    'pact',
    'camps',
    'scout',
    'market',
    'power',
    'trap',
    'shield',
  ] as const) {
    if (g.tips.includes(id) || (ctx.only && ctx.only !== id)) continue;
    const tip = make[id]();
    if (tip) return { id, ...tip };
  }
  return null;
}

/** Which of the pact lengths to light up: the first that still holds well after the war opens. */
export function pactChoice(map: SeasonMapView, clock: SeasonClock, now: number): number {
  const { pactHours } = paceRules(clock);
  const until = Math.max(now, map.season.eraPlan?.warAt ?? 0) + fixedHoursMs(clock, 12);
  const i = pactHours.findIndex((h) => now + fixedHoursMs(clock, h) >= until);
  return i < 0 ? pactHours.length - 1 : i;
}
