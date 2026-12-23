/** The season's three eras as players see them: the card when something opens, and the plan in the season sheet. */
import {
  ERA_OPENING_AR,
  ERA_RULES,
  eraOfSeason,
  eraOpenings,
  LANDMARKS,
  type EraOpening,
  type EraPlan,
  type EraSeason,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { formatDeadline, formatDuration } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

/** The countdown sits on the map only this long before something opens: a pinned box covered too much map. */
export const ERA_SOON_MS = 12 * 3_600_000;

const LAND = ERA_RULES.landRace;
/** What each opening means for the player, one line each. */
const RULES: Readonly<Record<EraOpening, readonly string[]>> = {
  war: [
    'تقدر تهجم على أي مملكة، وأي مملكة تقدر تهجم عليك.',
    'هدّام وبلسم بقوا يتدرّبوا في الثكنة.',
    `كل يوم تحافظ فيه على تحالف دفاعي أو كامل بـ ${ERA_RULES.allianceKeepPoints} نقط بدل 5، لحد ما القلعة تفتح.`,
  ],
  secrets: ['جيشك يقدر يشيل أثر واحد، وكل أرض تقدر تحط فيها فخ واحد. بتكسبهم من الأطلال.'],
  castle: [
    `اللي ماسكها الساعة 10 بالليل ياخد ${LANDMARKS.points.castle} نقطة ويختار قوة من قواها.`,
    'صاحبها واحد بس. لو حليفك قاعد فيها، يا تسيبهاله يا تخونه.',
    'آخر ليلة في الموسم نقط القلعة والأبراج بالضعف.',
  ],
};

const seenKey = (seasonId: string) => `mamalik.era-seen.${seasonId}`;

/** Openings that happened and this device has not shown yet, newest first. */
export function unseenOpenings(
  storage: Pick<Storage, 'getItem'> | null,
  seasonId: string,
  plan: EraPlan | undefined,
  now: number,
): EraOpening[] {
  if (!storage || !plan) return [];
  try {
    const seen = Number(storage.getItem(seenKey(seasonId)) ?? 0);
    return eraOpenings(plan)
      .filter((o) => o.at <= now && o.at > seen)
      .map((o) => o.kind)
      .reverse();
  } catch {
    return [];
  }
}

export function markOpeningsSeen(storage: Pick<Storage, 'setItem'> | null, seasonId: string, now: number) {
  try {
    storage?.setItem(seenKey(seasonId), String(now));
  } catch {
    // Worst case the card shows once more on the next visit.
  }
}

/** The card for what opened since the last visit. */
export function eraSheet(
  opened: readonly EraOpening[],
  season: EraSeason,
  now: number,
  onClose: () => void,
): PanelModel {
  const { era } = eraOfSeason(season, now);
  const [first] = opened;
  return {
    title: first ? ERA_OPENING_AR[first].title : era.nameAr,
    maxHeight: 0.9,
    onClose,
    blocks: [
      { k: 'text', size: 16, tone: 'gold', text: `${era.nameAr}: ${era.subtitleAr}` },
      ...opened.flatMap((kind): Block[] => [
        ...(opened.length > 1 ? [{ k: 'heading' as const, text: ERA_OPENING_AR[kind].title }] : []),
        ...RULES[kind].map((text): Block => ({ k: 'text', size: 15, text: `• ${arDigits(text)}` })),
      ]),
      { k: 'button', label: 'يلا بينا', color: 'blue', onTap: onClose },
    ],
  };
}

/** The next thing the plan opens; null once everything is open. */
export function nextOpening(plan: EraPlan | undefined, now: number): { kind: EraOpening; at: number } | null {
  return (plan && eraOpenings(plan).find((o) => o.at > now)) ?? null;
}

const SOON: Readonly<Record<EraOpening, string>> = {
  war: 'الحرب بتفتح',
  secrets: 'الفخاخ والآثار بتفتح',
  castle: 'القلعة بتفتح',
};

/** The short note on the map in the last hours before an opening. */
export function eraSoonText(plan: EraPlan | undefined, now: number): string | null {
  const next = nextOpening(plan, now);
  return next && next.at - now <= ERA_SOON_MS
    ? arDigits(`${SOON[next.kind]} بعد ${formatDuration(next.at - now)}`)
    : null;
}

/** The season sheet: the era now, its rule in the first era, and when the rest opens. */
export function eraBlocks(season: EraSeason, now: number): Block[] {
  const plan = season.eraPlan;
  if (!plan) return [];
  const { era } = eraOfSeason(season, now);
  const next = eraOpenings(plan).filter((o) => o.at > now);
  return [
    { k: 'heading', text: era.nameAr },
    {
      k: 'text',
      size: 15,
      text:
        era.id === 1
          ? arDigits(
              `مفيش هجوم بين الممالك لحد ما الحرب تفتح. أول ${LAND.lands} أراضي تاخدهم من قطاع الطرق، كل واحدة بـ ${LAND.points} نقط.`,
            )
          : era.subtitleAr,
    },
    ...next.map((o): Block => ({
      k: 'row',
      title: SOON[o.kind],
      subtitle: arDigits(formatDeadline(o.at, now)),
      h: 64,
    })),
  ];
}
