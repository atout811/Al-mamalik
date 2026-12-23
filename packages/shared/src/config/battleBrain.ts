/**
 * How squads think in battle (`sim_version: 15`). Behaviour hangs on a ROLE, not on a soldier type, so a new
 * type only needs a role here.
 */
import type { V6xType } from './battleSimHex.ts';
import type { RanksTarget } from '../battle/ranks/types.ts';

/** anchor: holds the line · breaker: opens it · guard: covers · raider: rides round · shooter · healer. */
export type BattleRole = 'anchor' | 'breaker' | 'guard' | 'raider' | 'shooter' | 'healer';

export interface RanksBrain {
  readonly role: Readonly<Record<V6xType, BattleRole>>;
  /** How far (field units) a squad stuck behind its own line walks round to reach an enemy; 0 = it waits. */
  readonly detour: Readonly<Record<BattleRole, number>>;
  /** A stuck squad of these roles with this many men divides and goes round both sides. */
  readonly split: { readonly roles: readonly BattleRole[]; readonly minMen: number };
  /** How strongly a squad that took a way round sticks to the enemy it took it for (in distance). */
  readonly commit: number;
  /** Raiders pull back after a charge and ride in again. Off (0 times): simulated, it costs battles. */
  readonly recharge: { readonly times: number; readonly ticks: number; readonly minTargetMorale: number };
  /** Shooters and healers step back behind a fighting friend when enemy foot is this close (0 = off). */
  readonly fallBack: number;
  /** Shooters prefer a target that is not in a melee with friends or behind a raised shield wall. */
  readonly clearShot: number;
  /** Extra distance a melee squad counts for a target that already has two friends on it. */
  readonly crowded: number;
  /** Healers walk behind the friend under most pressure. */
  readonly healerFollows: boolean;
}

export const BATTLE_BRAIN: RanksBrain = {
  role: {
    shieldbearer: 'anchor',
    halberdier: 'guard',
    swordsman: 'breaker',
    cavalry: 'raider',
    archer: 'shooter',
    sapper: 'shooter',
    hakim: 'healer',
  },
  detour: { anchor: 130, guard: 220, breaker: 420, raider: 420, shooter: 200, healer: 0 },
  split: { roles: ['breaker'], minMen: 16 },
  commit: 200,
  recharge: { times: 0, ticks: 20, minTargetMorale: 55 },
  fallBack: 60,
  clearShot: 60,
  crowded: 45,
  healerFollows: true,
};

/** The groups a squad can be told to go for. */
export const RANKS_TARGETS: Readonly<Record<RanksTarget, readonly V6xType[]>> = {
  back: ['archer', 'sapper', 'hakim'],
  horse: ['cavalry'],
  front: ['shieldbearer', 'halberdier', 'swordsman'],
};
/** How strongly a squad prefers its target group (in distance), before and once an enemy is in reach. */
export const TARGET_PULL = { far: 320, inReach: 200 } as const;

/** A scout's words for the share of each kind of soldier, and the step their total is rounded to. */
export const SCOUT_MIX = {
  many: 0.3,
  some: 0.15,
  round: 10,
  /** The share a rehearsal takes the two smaller words for; "many" gets the rest. */
  guess: { some: 0.22, few: 0.08 },
} as const;

/** Player timing: a waiting squad moves off on its cue, or at the latest at `latest`. */
export const BATTLE_CUES = {
  /** Ticks after the lines meet for the late cue. */
  lateTicks: 40,
  /** Enemy distance that springs an ambush. */
  nearRadius: 95,
  /** A friend of the line this shaken, or with this share of its men left, calls the reserve. */
  shakenMorale: 55,
  shakenShare: 0.6,
  /** Enemy horse counts as charging from this momentum on, once it is this close to one of ours. */
  horseCharge: 0.3,
  horseRadius: 35,
  /** Any waiting squad defends itself against an enemy this close. */
  selfDefence: 40,
  latest: 200,
} as const;
