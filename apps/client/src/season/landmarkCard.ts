/**
 * The castle or tower part of a region card (landmark seasons): who holds it, tonight's points and why the leader
 * gets half, the castle's opening, and its power for the day. Public to everyone, fog or not.
 */
import {
  CASTLE_POWER_AR,
  LANDMARK_AR,
  LANDMARKS,
  landmarkForecast,
  runawayLeader,
  soleLeaderV6,
  type CastlePower,
  type LandmarkView,
  type SeasonMapView,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { durationText } from './economyView.ts';
import { landmarkTexture } from './landmarkArt.ts';

export interface LandmarkCard {
  /** Title for land nobody of yours has seen: the landmark itself is public. */
  readonly title: string;
  /** The castle cannot be attacked yet. */
  readonly sealed: boolean;
  readonly blocks: Block[];
}

export const CASTLE_POWER_TEXT: Readonly<Record<CastlePower, { name: string; effect: string }>> = {
  lighthouse: { name: CASTLE_POWER_AR.lighthouse, effect: 'تشوف مين رايح يهاجم مين' },
  market: {
    name: CASTLE_POWER_AR.market,
    effect: `${arDigits(LANDMARKS.market.share * 100)}% من مشتريات الباقي، لحد ${arDigits(LANDMARKS.market.dailyCap)} دهب`,
  },
  post: {
    name: CASTLE_POWER_AR.post,
    effect: `هجومك أسرع ${arDigits(Math.round((LANDMARKS.postSpeed - 1) * 100))}%`,
  },
};
const POWERS = Object.keys(CASTLE_POWER_TEXT) as CastlePower[];

/** "6 نقط" up to ten, "12 نقطة" after. */
const pointsText = (n: number) => `${arDigits(n)} ${n >= 3 && n <= 10 ? 'نقط' : 'نقطة'}`;

/** "2 يوم و3 س" over a day, else the usual duration. */
function waitText(ms: number): string {
  const hours = Math.ceil(ms / 3_600_000);
  if (hours < 24) return durationText(Math.max(60_000, Math.ceil(ms / 60_000) * 60_000));
  const days = Math.floor(hours / 24);
  const d = days === 1 ? 'يوم' : days === 2 ? 'يومين' : `${arDigits(days)} أيام`;
  return hours % 24 ? `${d} و${arDigits(hours % 24)} س` : d;
}

/** How long it has been held, in whole hours. */
const heldText = (ms: number) =>
  ms < 3_600_000 ? 'أقل من ساعة' : waitText(Math.floor(ms / 3_600_000) * 3_600_000);

function heroRow(place: LandmarkView, state: string, color: number | null): Block {
  const h = 104;
  const name = LANDMARK_AR[place.kind];
  return {
    k: 'custom',
    h,
    sig: `landmark:${place.regionId}:${state}:${color}`,
    draw: ({ scene, parent, w }) => {
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const key = landmarkTexture(scene, place.kind, color);
      if (key) {
        const img = scene.add.image(w - 56, h / 2, key);
        row.add(img.setScale(Math.min(88 / img.height, 84 / img.width)));
      }
      const x = w - 108;
      row.add(kitText(scene, x, 32, name, { size: 20, bold: true }).setOrigin(1, 0.5));
      row.add(
        kitText(scene, x, 68, state, { size: 14, bold: true, color: COLORS.ink, width: x - 14 }).setOrigin(
          1,
          0.5,
        ),
      );
      parent.add(row);
    },
  };
}

export function landmarkCard(o: {
  map: SeasonMapView;
  regionId: string;
  now: number;
  /** The power tapped but not announced yet. */
  picked: CastlePower | null;
  busy: boolean;
  onPick: (power: CastlePower) => void;
  onAnnounce: (power: CastlePower) => void;
}): LandmarkCard | null {
  const { map, now } = o;
  const view = map.landmarks;
  const place = view?.places.find((p) => p.regionId === o.regionId);
  if (!view || !place) return null;
  const me = map.myKingdomId;
  const nameOf = (id: string | null | undefined) => map.kingdoms.find((k) => k.id === id)?.name ?? 'مملكة';
  const mine = !!me && place.ownerId === me;
  const sealed = place.opensAt !== null && place.opensAt > now;
  const { reading } = view;

  const state =
    sealed && place.opensAt !== null
      ? `مقفولة، بتفتح بعد ${waitText(place.opensAt - now)}`
      : place.ownerId === null
        ? 'محدش ماسكها لسه'
        : `${mine ? 'معاك' : `مع ${nameOf(place.ownerId)}`}${place.heldSince !== null ? ` من ${heldText(now - place.heldSince)}` : ''}`;
  const blocks: Block[] = [
    heroRow(place, state, map.kingdoms.find((k) => k.id === place.ownerId)?.color ?? null),
  ];

  const times = reading.final ? LANDMARKS.finalNightMultiplier : 1;
  blocks.push({
    k: 'text',
    size: 14,
    text: `${pointsText(LANDMARKS.points[place.kind] * times)} ${reading.final ? 'في آخر حساب (مضاعفة)' : 'كل ليلة'} للي ماسكها من ${durationText(reading.minHeldMs)} قبل الحساب. الحساب الجاي بعد ${waitText(reading.at - now)}.`,
  });

  if (me) {
    const board = map.scoreV6?.board ?? [];
    const runaway = !!runawayLeader(board)?.mine;
    const gap = pointsText(LANDMARKS.leaderGap);
    const shieldUntil = map.kingdoms.find((k) => k.id === me)?.shieldUntil ?? null;
    if (mine) {
      const shielded = shieldUntil !== null && shieldUntil > reading.at;
      const points = landmarkForecast(view, me, { runaway, shieldUntil });
      const early = place.heldSince !== null && reading.at - place.heldSince < reading.minHeldMs;
      const several = view.places.filter((p) => p.ownerId === me).length > 1;
      blocks.push(
        shielded
          ? { k: 'text', size: 14, tone: 'bad', text: 'درع الغياب شغال: مفيش نقط ولا قوة لحد ما يخلص.' }
          : early
            ? { k: 'text', size: 14, tone: 'bad', text: 'مسكتها متأخر، فمش هتتحسب في الحساب الجاي.' }
            : {
                k: 'text',
                size: 15,
                tone: 'good',
                text: `${several ? 'من كل اللي ماسكه' : 'لو فضلت معاك'} هتاخد ${pointsText(points)} الحساب الجاي.`,
              },
      );
      if (several)
        blocks.push({
          k: 'text',
          size: 14,
          tone: 'muted',
          text: 'الأعلى نقط بيتحسب كامل، والتاني بنص نقطه، والباقي من غير نقط.',
        });
    }
    blocks.push(
      runaway
        ? {
            k: 'text',
            size: 14,
            tone: 'gold',
            text: `سابق التاني بـ ${gap} أو أكتر، فبتاخد نص نقط القلعة والأبراج بس. مواردك زي ما هي.`,
          }
        : {
            k: 'text',
            size: 14,
            tone: 'muted',
            text: soleLeaderV6(board)?.mine
              ? `إنت الأول وبتاخد النقط كاملة. لو سبقت التاني بـ ${gap} أو أكتر هتاخد نصها.`
              : `الأول بياخد نص النقط بس لو سابق التاني بـ ${gap} أو أكتر.`,
          },
    );
  }

  if (place.kind === 'castle') blocks.push(...powerBlocks(o, place, nameOf));
  return { title: place.name, sealed, blocks };
}

function powerBlocks(
  o: Parameters<typeof landmarkCard>[0],
  place: LandmarkView,
  nameOf: (id: string | null | undefined) => string,
): Block[] {
  const { map, now, picked } = o;
  const live = (place.powerUntil ?? 0) > now;
  const holder = live ? place.powerHolderId : null;
  const left = waitText((place.powerUntil ?? now) - now);
  const out: Block[] = [{ k: 'heading', text: 'قوة القلعة' }];

  if (holder && place.power) {
    const p = CASTLE_POWER_TEXT[place.power];
    out.push({
      k: 'row',
      title: p.name,
      subtitle: `${holder === map.myKingdomId ? 'قوتك' : `مع ${nameOf(holder)}`} · باقي ${left}`,
      h: 66,
    });
    if (holder === map.myKingdomId) out.push({ k: 'text', size: 14, tone: 'muted', text: p.effect });
    const seen = map.landmarks?.sightings;
    if (seen) {
      out.push({ k: 'heading', text: 'هجمات ماشية دلوقتي' });
      if (!seen.length) out.push({ k: 'text', size: 14, tone: 'muted', text: 'مفيش هجوم على الطريق.' });
      for (const s of seen) {
        const land = map.regions.find((r) => r.id === s.targetRegionId);
        const owner = land?.ownerId ? ` · أرض ${nameOf(land.ownerId)}` : '';
        out.push({
          k: 'row',
          title: `جيش ${nameOf(s.attackerKingdomId)}`,
          subtitle: `رايح على ${land?.name ?? 'أرض مجهولة'}${owner}`,
          h: 66,
        });
      }
    }
    return out;
  }

  const choosing = !!holder && holder === map.myKingdomId;
  out.push({
    k: 'text',
    size: 14,
    tone: choosing ? 'gold' : 'muted',
    text: choosing
      ? `اختار قوة واحدة. هتتعلن للكل ومش هتتغير، وباقي عليها ${left}.`
      : holder
        ? `${nameOf(holder)} لسه ما اختارش قوته.`
        : 'اللي القلعة تتحسبله بيختار واحدة منهم لحد الحساب اللي بعده:',
  });
  for (const power of POWERS) {
    const p = CASTLE_POWER_TEXT[power];
    out.push({
      k: 'row',
      title: p.name,
      subtitle: p.effect,
      h: 66,
      ...(choosing ? { value: picked === power ? '✓' : '○', onTap: () => o.onPick(power) } : {}),
    });
  }
  if (choosing)
    out.push({
      k: 'button',
      label: picked ? `أعلن ${CASTLE_POWER_TEXT[picked].name}` : 'اختار قوة الأول',
      color: picked ? 'blue' : 'grey',
      disabled: !picked || o.busy,
      onTap: () => {
        if (picked) o.onAnnounce(picked);
      },
    });
  return out;
}
