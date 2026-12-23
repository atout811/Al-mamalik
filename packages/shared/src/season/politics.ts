import { z } from 'zod';
import { SEASON_PACES } from '../config/season.ts';
import { ABSENCE_SHIELD, NON_AGGRESSION, SCOUT } from '../config/politicsV2.ts';
import { fixedHoursMs, NORMAL_CLOCK, paceRules, realHoursMs, type SeasonClock } from '../time/clock.ts';
import { ALL_SIM_UNITS, type SimUnit } from '../config/battleSim.ts';
import type { SimCounts } from '../training/training.ts';
import { isV6Unit, type V6Unit } from '../config/v6Units.ts';
import { scoutMix, type ScoutMix } from '../formation/scoutMix.ts';
import { BANDIT_V6_ID } from '../map/bandits.ts';

export const ShieldCommand = z.object({ action: z.enum(['activate', 'end']) });
export const ShareScoutCommand = z.strictObject({
  regionId: z.string().uuid(),
  recipientId: z.string().uuid(),
});
export const ScoutCommand = z.object({ regionId: z.string().uuid() });
/** Every length any season offers; the server also checks the season's own list (`paceRules`). */
const PACT_HOURS = [...new Set(SEASON_PACES.flatMap((p) => [...p.pactHours]))];
export const PactKind = z.enum(['nonAggression', 'defensive', 'full']);
export type PactKind = z.infer<typeof PactKind>;

export const ProposePactCommand = z.object({
  regionId: z.string().uuid(),
  hours: z.number().refine((h) => (PACT_HOURS as number[]).includes(h)),
  kind: PactKind.default('nonAggression'),
});
export type ProposePactCommand = z.infer<typeof ProposePactCommand>;
export const PactActionCommand = z.object({ action: z.enum(['accept', 'decline', 'cancel']) });
export type PactAction = z.infer<typeof PactActionCommand>['action'];

export const timedActive = (until: number | null, now: number): boolean => until !== null && until > now;

/** Hours of absence shield left: one day in a 7-day season, two in longer ones. */
export const shieldRemaining = (used: number, clock: SeasonClock = NORMAL_CLOCK): number =>
  Math.max(0, paceRules(clock).shieldBlocks - used) * ABSENCE_SHIELD.blockHours;

export function shieldActivationError(used: number, active: boolean, marching: boolean, clock?: SeasonClock) {
  if (active) return 'shield_already_active';
  if (shieldRemaining(used, clock) < ABSENCE_SHIELD.blockHours) return 'shield_spent';
  return marching ? 'shield_armies_marching' : null;
}

export function shieldMarchError(ownUntil: number | null, targetUntil: number | null, now: number) {
  if (timedActive(ownUntil, now)) return 'own_shield_active';
  return timedActive(targetUntil, now) ? 'target_shield_active' : null;
}

export interface ScoutReport {
  readonly approxTotal: number;
  /** Null in seasons whose report has `mix`. */
  readonly majority: SimUnit | null;
  /** Every kind in the region by its share, reserve included (seasons with `config.battlePlan`). */
  readonly mix?: Pick<ScoutMix, 'many' | 'some' | 'few'>;
  readonly fortLevel: number;
  readonly scoutedAt: number;
  readonly nextScoutAt: number;
}

export function scoutError(
  owned: boolean,
  adjacent: boolean,
  last: number | null,
  clock: SeasonClock,
  now: number,
) {
  if (owned || !adjacent) return 'scout_border_only';
  return last !== null && last + realHoursMs(clock, SCOUT.cooldownHours) > now ? 'scout_cooldown' : null;
}

export function scoutReport(
  counts: SimCounts,
  fortLevel: number,
  clock: SeasonClock,
  now: number,
  words = false,
): ScoutReport {
  const total = ALL_SIM_UNITS.reduce((sum, unit) => sum + (counts[unit] ?? 0), 0);
  const after = { fortLevel, scoutedAt: now, nextScoutAt: now + realHoursMs(clock, SCOUT.cooldownHours) };
  if (words) {
    const units: Partial<Record<V6Unit, number>> = {};
    for (const [id, n] of Object.entries(counts)) {
      const unit = isV6Unit(id) ? id : BANDIT_V6_ID[id];
      if (unit && isV6Unit(unit) && n) units[unit] = (units[unit] ?? 0) + n;
    }
    const { total: approxTotal, ...mix } = scoutMix(units);
    return { approxTotal, majority: null, mix, ...after };
  }
  const majority = ALL_SIM_UNITS.reduce<SimUnit | null>(
    (best, unit) => ((counts[unit] ?? 0) > (best ? (counts[best] ?? 0) : 0) ? unit : best),
    null,
  );
  return {
    approxTotal: Math.round(total / SCOUT.rounding) * SCOUT.rounding,
    majority,
    ...after,
  };
}

export interface PublicPact {
  readonly id: string;
  readonly kingdoms: readonly [string, string];
  readonly endsAt: number;
  readonly cancelling: boolean;
  readonly kind?: PactKind;
}

export interface PactState {
  readonly proposer: string;
  readonly recipient: string;
  readonly status: 'proposed' | 'active' | 'declined' | 'expired' | 'ended' | 'betrayed';
  readonly proposalEndsAt: number;
  readonly endsAt: number | null;
  readonly cancelling: boolean;
}

export const activePact = (pact: PactState, now: number): boolean =>
  pact.status === 'active' && timedActive(pact.endsAt, now);

export function pactActionError(
  pact: PactState,
  kingdom: string,
  action: PactAction,
  now: number,
  pairActive: boolean,
) {
  if (action === 'cancel')
    return activePact(pact, now) && !pact.cancelling && [pact.proposer, pact.recipient].includes(kingdom)
      ? null
      : 'pact_unavailable';
  if (pact.recipient !== kingdom || pact.status !== 'proposed' || pact.proposalEndsAt <= now)
    return 'pact_unavailable';
  return action === 'accept' && pairActive ? 'pact_exists' : null;
}

export const pactNoticeEnd = (end: number, now: number, clock: SeasonClock): number =>
  Math.min(end, now + fixedHoursMs(clock, NON_AGGRESSION.noticeHours));

export const betrayalMarkEnd = (now: number, clock: SeasonClock): number =>
  now + realHoursMs(clock, NON_AGGRESSION.markHours);
