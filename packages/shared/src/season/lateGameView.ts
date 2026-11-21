import { LEADER_BOUNTY } from '../config/lateGame.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import type { PhaseView } from './phases.ts';
import type { ScoreRow } from './score.ts';

/** What the map reply says about the season's late game (round 2 fixes B and G). */
export interface LateGameView {
  phase: PhaseView;
  citadel: {
    regionId: string;
    ownerKingdomId: string | null;
    ownerName: string | null;
    /** Neutral garrison size now, when nobody holds it. */
    troops: number;
    open: boolean;
    opensAt: number;
    /** Points per hour the holder earns right now (0 while sealed). */
    pointsPerHour: number;
  } | null;
  catchUp: { buildTimeFactor: number; trainCostFactor: number };
  leaderBountyMultiplier: number;
  blacksmith: { strengthPermillePerLevel: number };
  citadelRules: { garrisonDecayPerDay: number; garrisonFloorShare: number };
}

export interface BilingualLine {
  readonly en: string;
  readonly ar: string;
}

const pct = (factor: number) => Math.round((1 - factor) * 100);

/**
 * The late-game facts one player needs, in plain words (English for the bot CLI, Arabic for the app):
 * the phase and what opens next, the Great Citadel, and the catch-up or bounty that applies to them.
 */
export function describeLateGame(
  view: LateGameView,
  mine: Pick<ScoreRow, 'catchUp' | 'leader' | 'rank'> | undefined,
  players: number,
  myKingdomId: string,
  now: number,
): {
  phase: BilingualLine;
  citadel: BilingualLine | null;
  catchUp: BilingualLine | null;
  leader: BilingualLine | null;
} {
  const { phase, citadel } = view;
  const next = phase.nextAt
    ? {
        en: ` Next phase in ${Math.max(0, Math.round((phase.nextAt - now) / MS_PER_HOUR))}h.`,
        ar: ` المرحلة الجاية بعد ${Math.max(0, Math.round((phase.nextAt - now) / MS_PER_HOUR))} ساعة.`,
      }
    : { en: ' Last phase: the season ends soon.', ar: ' آخر مرحلة: الموسم قرب يخلص.' };
  let citadelLine: BilingualLine | null = null;
  if (citadel) {
    if (!citadel.open) {
      const hours = Math.max(0, Math.round((citadel.opensAt - now) / MS_PER_HOUR));
      citadelLine = {
        en: `Great Citadel (centre of the map): sealed, opens in ${hours}h. Then its holder earns 1 point an hour (2 in the last 3 days) and its garrison weakens every day.`,
        ar: `القلعة الكبرى (نص الخريطة): مقفولة، بتفتح بعد ${hours} ساعة. وبعدها اللي يمسكها ياخد نقطة كل ساعة (نقطتين في آخر 3 أيام) وحاميتها بتضعف كل يوم.`,
      };
    } else if (citadel.ownerKingdomId) {
      const who = citadel.ownerKingdomId === myKingdomId;
      citadelLine = {
        en: `Great Citadel: ${who ? 'YOURS' : `held by ${citadel.ownerName}`}, +${citadel.pointsPerHour} point/h for the holder. Take it by force.`,
        ar: `القلعة الكبرى: ${who ? 'معاك انت' : `ماسكها ${citadel.ownerName}`}، ${citadel.pointsPerHour} نقطة كل ساعة للي ماسكها.`,
      };
    } else {
      citadelLine = {
        en: `Great Citadel: OPEN and unowned, about ${citadel.troops} defenders (weaker every day, never below ${Math.round(view.citadelRules.garrisonFloorShare * 100)}% of the start). Holder earns ${citadel.pointsPerHour} point/h.`,
        ar: `القلعة الكبرى: مفتوحة ومن غير صاحب، حوالي ${citadel.troops} مدافع (بتضعف كل يوم). اللي ياخدها ياخد ${citadel.pointsPerHour} نقطة كل ساعة.`,
      };
    }
  }
  return {
    phase: {
      en: `Phase ${phase.index}/3 ${phase.nameEn}: ${phase.opensEn}${next.en}`,
      ar: `المرحلة ${phase.index} من 3 (${phase.nameAr}): ${phase.opensAr}${next.ar}`,
    },
    citadel: citadelLine,
    catchUp: mine?.catchUp
      ? {
          en: `CATCH-UP: you are in the bottom group, the last ${Math.min(3, players)} (rank ${mine.rank}/${players}): building ${pct(view.catchUp.buildTimeFactor)}% faster, troops ${pct(view.catchUp.trainCostFactor)}% cheaper. Applied automatically.`,
          ar: `مساعدة: انت في آخر الترتيب (${mine.rank} من ${players}): البناء أسرع ${pct(view.catchUp.buildTimeFactor)}% والتدريب أرخص ${pct(view.catchUp.trainCostFactor)}%. بتتطبق لوحدها.`,
        }
      : null,
    leader: mine?.leader
      ? {
          en: `LEADER: you are #1. Anyone who beats you in battle earns x${LEADER_BOUNTY.multiplier} battle points, so guard your regions.`,
          ar: `انت المتصدر: أي حد يكسبك في معركة ياخد نقط معارك ×${LEADER_BOUNTY.multiplier}، فخلي بالك على أقاليمك.`,
        }
      : null,
  };
}
