/** Which notifications a player gets, and how calm they are (GDD §13, owner decision 2026-12-23). */
export const PUSH_LEVELS = ['important', 'all'] as const;
/** `important` is the default; `all` adds every single build, training and army return. */
export type PushLevel = (typeof PUSH_LEVELS)[number];

export type PushKind =
  | 'attack'
  | 'allyAttack'
  | 'aid'
  | 'campaign'
  | 'betrayal'
  | 'siege'
  | 'goldLow'
  | 'message'
  | 'era'
  | 'seasonEnd'
  | 'nextSeason'
  | 'battle'
  | 'hunger'
  | 'desertion'
  | 'idle'
  | 'journal'
  | 'build'
  | 'training'
  | 'army'
  | 'other';

export interface PushRule {
  /** The only level that gets it. Missing: both do. */
  readonly level?: PushLevel;
  /** Sent during the night hours too; everything else waits for the morning. */
  readonly night?: boolean;
  /** Everything waiting goes out as one notification, at most once in this many real minutes. */
  readonly everyMinutes?: number;
  /** Everything waiting goes out as one notification, at most once per real Cairo day. */
  readonly daily?: boolean;
}

/** An empty rule: sent as soon as it happens, one by one. */
export const PUSH_RULES: Record<PushKind, PushRule> = {
  attack: { night: true },
  allyAttack: {},
  aid: {},
  campaign: {},
  betrayal: {},
  siege: {},
  goldLow: {},
  message: {},
  era: {},
  seasonEnd: {},
  nextSeason: {},
  battle: { everyMinutes: 30 },
  hunger: { everyMinutes: 180 },
  desertion: { everyMinutes: 180 },
  idle: { level: 'important', everyMinutes: 180 },
  journal: { daily: true },
  build: { level: 'all' },
  training: { level: 'all' },
  army: { level: 'all' },
  other: {},
};
