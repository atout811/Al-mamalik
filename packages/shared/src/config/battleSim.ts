/**
 * Battle simulator v2 tuning (GDD §7–§8). Every number the auto-chess sim uses lives here, so balance
 * changes never touch logic. Tuned against the seed sweep in `battle/sweep.test.ts`.
 */

/** The five units of the default ruleset (`BATTLE_SIM`). Seasons without Combat V2 can only train and field these. */
export const SIM_UNITS = ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const;
export type SimBaseUnit = (typeof SIM_UNITS)[number];
/** Units in Combat V2 (`BATTLE_SIM_V2`, `simVersion: 5`): the five base units plus the catapult. */
export const COMBAT_V2_UNITS = [...SIM_UNITS, 'catapult'] as const;
export type SimV2Unit = (typeof COMBAT_V2_UNITS)[number];
/**
 * Every unit any ruleset knows. The `catapult` enters in Combat V2 (`BATTLE_SIM_V2`) and `cavalry` enters in
 * Combat V3 (`BATTLE_SIM_V3`, per-season flag `combatV3`); in earlier rulesets nobody can train them, so their
 * counts are always 0. Use this list wherever counts are enumerated (garrisons, armies, formations) and
 * `SIM_UNITS` / `COMBAT_V2_UNITS` where a narrower roster is meant.
 */
export const ALL_SIM_UNITS = [...SIM_UNITS, 'catapult', 'cavalry'] as const;
export type SimUnit = (typeof ALL_SIM_UNITS)[number];
/** Kept as an alias of `SimUnit`. */
export type SimAnyUnit = SimUnit;

export type SimTerrain = 'plain' | 'forest' | 'mountain' | 'river';
export type SimPieceKind = 'fence' | 'wall' | 'tower';
export type SimFeatureKind = 'tree' | 'rock' | 'water';

export interface SimUnitStats {
  /** Hit points of one soldier. A squad's pool is size × hp. */
  readonly hp: number;
  /** Damage one soldier deals per hit. 0 = never attacks. */
  readonly attack: number;
  /** Reach in cells (Chebyshev distance: diagonals count as 1). */
  readonly range: number;
  /** Share of its damage that lands on a fence or wall. */
  readonly siege: number;
  /** Hit points one soldier restores per round to one neighbour (healer only). */
  readonly heal: number;
}

/** Opt-in siege weapon (simulation-only experiment, owner decision 2026-12-05). Not a live rule. */
export interface SimSiegeConfig {
  readonly stats: SimUnitStats;
  /** Damage multiplier against an ordinary squad (its heavy blow goes to the wall or tower instead). */
  readonly squadFactor: number;
  /** It cannot strike a target closer than this (Chebyshev, from the cell the target fights from). */
  readonly minRange: number;
  /** It moves only on rounds divisible by this number. */
  readonly moveEvery: number;
}

/** Heavy Cavalry ruleset configuration (Combat V3). */
export interface SimCavalryConfig {
  readonly stats: SimUnitStats;
  /** Max cells moved per round on dry open ground. */
  readonly moveSteps: number;
  /** Damage multiplier on first strike after moving `>= chargeMinSteps` cells in one round. */
  readonly chargeMultiplier: number;
  /** Minimum steps moved in a single round to prime the passive Charge. */
  readonly chargeMinSteps: number;
}

/** Combat V3 charged active abilities configuration. */
export interface SimAbilitiesConfig {
  readonly maxCharge: number;
  readonly canonicalSquadSize: number;
  readonly chargePerAction: {
    readonly attack: number;
    readonly heal: number;
    readonly wall: number;
    readonly move: number;
    readonly adjacentAllyHit: number;
  };
  readonly damageChargeScale: number;
  readonly damageChargeCapPerRound: number;
  readonly healerFeedCapPerRound: number;
  readonly cleave: {
    readonly primaryMultiplier: number;
    readonly splashMultiplier: number;
    readonly splashRange: number;
    readonly siegeMultiplier: number;
    readonly splashCapMen: number;
  };
  readonly brace: {
    readonly durationRounds: number;
    readonly incomingMultiplier: number;
    readonly reflectShare: number;
    readonly reflectCapMen: number;
  };
  readonly volley: {
    readonly primaryMultiplier: number;
    readonly secondaryMultiplier: number;
    readonly secondaryRange: number;
    readonly suppressionMultiplier: number;
  };
  readonly massMend: {
    readonly radius: number;
    readonly healMultiplier: number;
    readonly cohesionGain: number;
    readonly maxCohesion: number;
  };
}

/** Combat V3 spatial synergies configuration. */
export interface SimSynergiesConfig {
  readonly phalanx: { readonly incomingMultiplier: number };
  readonly guardedBackline: { readonly damageMultiplier: number };
  readonly healerSanctuary: {
    readonly minAllies: number;
    readonly routMultiplier: number;
    readonly healReceivedMultiplier: number;
  };
}

export interface SimPieceStats {
  readonly hp: number;
  /** Share of a hit on the squad standing here that still reaches it while the piece stands. */
  readonly bleed: number;
  /** Arrow multiplier for a friendly squad further back in the same row while the piece stands. */
  readonly arrowCoverBehind: number;
  /** The friendly squad directly behind it (same row, one cell back) never routs while it stands (GDD §8). */
  readonly noRout: boolean;
  /** Enemies cannot step onto it while it stands. */
  readonly blocksEnemy: boolean;
  /** Its own side cannot step onto it either while it stands (GDD §8: nobody stands on a wall). */
  readonly blocksOwn: boolean;
}

export interface BattleSimConfig {
  /** Opt-in DEV diagnostics only; absent in production. */
  readonly experiment?: {
    readonly attackFloor?: number;
    readonly detour?: boolean;
    readonly reachableTarget?: boolean;
    readonly retryReserve?: boolean;
    readonly reserveDelay?: number;
    readonly reserveTargets?: boolean;
    /** Targeting: among enemies already in reach, prefer the unit this one counters (after order focus and archer priority). */
    readonly counterSeeking?: boolean;
    /** M1: damage uses effective strength (capped, square-root of the men left) and archers suppress. */
    readonly effectiveStrength?: boolean;
    /** M2: side cohesion, back-column advance, flanking; a side can break. */
    readonly cohesion?: boolean;
    /** M2 calibration only: overrides of `COHESION` values. */
    readonly cohesionParams?: { -readonly [K in keyof typeof COHESION]?: number };
    /** M2 experiment B: casualty drain divides by the mean start of both sides instead of the side's own start. */
    readonly sharedDenominator?: boolean;
    /** Experiment E: keep only the mountain rocks whose x is listed (e.g. [3]). */
    readonly mountainRocksX?: readonly number[];
    /**
     * Siege experiment: enables the `catapult` unit (stats here) and makes archers shoot it right after healers.
     * Towers keep hp 0 (they never break): the catapult instead prefers the archer standing on a tower and hits
     * that squad with its siege multiplier instead of `squadFactor`. Rocks and the high ground are untouched.
     */
    readonly siege?: SimSiegeConfig;
  };
  /** Log format tag, stored in `battles.sim_version`. Bump when the log shape or the rules change. */
  readonly simVersion: number;
  readonly board: {
    /** Columns per side (0 = front line) and rows (lanes) per side: GDD §8, 3 × 5. */
    readonly cols: number;
    readonly rows: number;
    /** Empty columns between the two halves (no-man's land, where terrain lives). */
    readonly gap: number;
  };
  readonly maxSquads: number;
  readonly maxRounds: number;
  /** Stats per unit. The catapult entry is inert unless the ruleset enables it (`experiment.siege`). */
  readonly units: Readonly<Record<SimUnit, SimUnitStats>>;
  /** attacker unit → unit it beats (×counterMultiplier). */
  readonly counters: Readonly<Partial<Record<SimUnit, SimUnit>>>;
  readonly counterMultiplier: number;
  /** Units an archer shoots first when any is in range (GDD §7: archers target healers). */
  readonly archerPriority: readonly SimUnit[];
  readonly luck: {
    readonly rollMin: number;
    readonly rollMax: number;
    readonly critChance: number;
    readonly critMultiplier: number;
    /** A squad below this share of its starting soldiers may rout… */
    readonly routBelow: number;
    /** …with this chance each round. */
    readonly routChance: number;
  };
  readonly pieces: Readonly<Record<SimPieceKind, SimPieceStats>>;
  readonly tower: { readonly rangeBonus: number; readonly damageMultiplier: number };
  /** Arrow multiplier for a squad standing on a tree cell. */
  readonly treeArrowCover: number;
  /** Rounds a squad loses after stepping into water (not the ford). */
  readonly waterDelay: number;
  /** Terrain rules (GDD §8 "الأرض"). */
  readonly terrainRules: {
    /** River: damage multiplier for a squad standing in water (the ford has none). */
    readonly waterDamage: number;
    /** Board x of the river column; one lane of it is the ford. */
    readonly riverX: number;
    /** Forest: an archer on or next to a tree cell gets this much extra range… */
    readonly treeArcherRange: number;
    /** …and takes this multiplier from arrows (units on a tree cell itself use treeArrowCover). */
    readonly treeArcherCover: number;
    /** Mountain: defender archers in cols >= highGroundFromCol deal this multiplier. */
    readonly highGroundDamage: number;
    readonly highGroundFromCol: number;
  };
  /** Terrain features by global cell (x across the whole board, y = row). */
  readonly terrain: Readonly<
    Record<SimTerrain, readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[]>
  >;
  /** GDD §10 joint attack: the attacker's damage × this. */
  readonly jointAttackMultiplier: number;
  /** Fort pieces each fort level may place (GDD §8). Level 3's trap is not built yet. */
  readonly fortPieces: Readonly<Record<number, Readonly<Partial<Record<SimPieceKind, number>>>>>;
  /** Combat V3: heavy cavalry config (undefined in v4/v5). */
  readonly cavalry?: SimCavalryConfig;
  /** Combat V3: charged active abilities (undefined in v4/v5). */
  readonly abilities?: SimAbilitiesConfig;
  /** Combat V3: spatial synergies (undefined in v4/v5). */
  readonly synergies?: SimSynergiesConfig;
  /** Combat V3: multi-target counters (undefined in v4/v5). */
  readonly multiCounters?: Readonly<Partial<Record<SimUnit, readonly SimUnit[]>>>;
}

/** Stats of the catapult, Combat V2+ (config, not logic). Range 5 out-ranges archers (4, tower 5). */
export const CATAPULT: SimSiegeConfig = {
  stats: { hp: 20, attack: 4, range: 5, siege: 1.4, heal: 0 },
  squadFactor: 0.5,
  minRange: 2,
  moveEvery: 2,
};

/** Heavy Cavalry stats & mobility, Combat V3 (config, not logic). */
export const CAVALRY_V3: SimCavalryConfig = {
  stats: { hp: 44, attack: 6.5, range: 1, siege: 0.4, heal: 0 },
  moveSteps: 2,
  chargeMultiplier: 1.5,
  chargeMinSteps: 2,
};

export const COHESION_V3 = { casualtyK: 1.6, pursuit: 0.02, wallStart: 0 } as const;

export const ABILITIES_V3: SimAbilitiesConfig = {
  maxCharge: 100,
  canonicalSquadSize: 15,
  chargePerAction: {
    attack: 35,
    heal: 35,
    wall: 35,
    move: 15,
    adjacentAllyHit: 12,
  },
  damageChargeScale: 45,
  damageChargeCapPerRound: 22,
  healerFeedCapPerRound: 24,
  cleave: {
    primaryMultiplier: 1.4,
    splashMultiplier: 0.4,
    splashRange: 1,
    siegeMultiplier: 1,
    splashCapMen: 15,
  },
  brace: {
    durationRounds: 1,
    incomingMultiplier: 0.65,
    reflectShare: 0.25,
    reflectCapMen: 15,
  },
  volley: {
    primaryMultiplier: 0.85,
    secondaryMultiplier: 0.65,
    secondaryRange: 1,
    suppressionMultiplier: 0.85,
  },
  massMend: {
    radius: 1,
    healMultiplier: 1.15,
    cohesionGain: 4,
    maxCohesion: 100,
  },
};

export const SYNERGIES_V3: SimSynergiesConfig = {
  phalanx: { incomingMultiplier: 0.88 },
  guardedBackline: { damageMultiplier: 1.15 },
  healerSanctuary: {
    minAllies: 2,
    routMultiplier: 0.5,
    healReceivedMultiplier: 1.15,
  },
};

export const COUNTERS_V3: Readonly<Partial<Record<SimUnit, readonly SimUnit[]>>> = {
  spearman: ['swordsman', 'cavalry'],
  swordsman: ['archer'],
  archer: ['spearman'],
  cavalry: ['archer', 'catapult'],
};

export const BATTLE_SIM: BattleSimConfig = {
  simVersion: 4,
  board: { cols: 3, rows: 5, gap: 2 },
  maxSquads: 8,
  maxRounds: 30,
  units: {
    levy: { hp: 15, attack: 2, range: 1, siege: 1, heal: 0 },
    swordsman: { hp: 24, attack: 4, range: 1, siege: 1, heal: 0 },
    spearman: { hp: 24, attack: 3.5, range: 2, siege: 0.35, heal: 0 },
    archer: { hp: 14, attack: 3, range: 4, siege: 0.03, heal: 0 },
    healer: { hp: 14, attack: 0, range: 1, siege: 0, heal: 3 },
    catapult: CATAPULT.stats,
    cavalry: CAVALRY_V3.stats,
  },
  counters: { spearman: 'swordsman', swordsman: 'archer', archer: 'spearman' },
  counterMultiplier: 1.5,
  archerPriority: ['healer'],
  luck: {
    rollMin: 0.9,
    rollMax: 1.1,
    critChance: 0.05,
    critMultiplier: 1.5,
    routBelow: 0.25,
    routChance: 0.15,
  },
  pieces: {
    fence: { hp: 80, bleed: 0.6, arrowCoverBehind: 1, noRout: false, blocksEnemy: true, blocksOwn: false },
    wall: { hp: 250, bleed: 0.35, arrowCoverBehind: 0.5, noRout: true, blocksEnemy: true, blocksOwn: true },
    tower: { hp: 0, bleed: 1, arrowCoverBehind: 1, noRout: false, blocksEnemy: false, blocksOwn: false },
  },
  tower: { rangeBonus: 1, damageMultiplier: 1.3 },
  treeArrowCover: 0.5,
  waterDelay: 2,
  terrainRules: {
    waterDamage: 0.75,
    riverX: 3,
    treeArcherRange: 1,
    treeArcherCover: 0.5,
    highGroundDamage: 1.2,
    highGroundFromCol: 2,
  },
  // Board x: attacker cols 2..0 at x 0..2, gap at x 3..4, defender cols 0..2 at x 5..7. The river runs down x 3,
  // the attacker's side of the gap: whoever attacks wades first.
  terrain: {
    plain: [],
    forest: [0, 4].flatMap((y) => [2, 3, 4, 5].map((x) => ({ kind: 'tree' as const, x, y }))),
    mountain: [
      { kind: 'rock', x: 3, y: 1 },
      { kind: 'rock', x: 4, y: 1 },
      { kind: 'rock', x: 3, y: 3 },
      { kind: 'rock', x: 4, y: 3 },
    ],
    river: [0, 1, 2, 3, 4].map((y) => ({ kind: 'water' as const, x: 3, y })),
  },
  jointAttackMultiplier: 1.1,
  fortPieces: {
    0: {},
    1: { fence: 3 },
    2: { wall: 3, tower: 1 },
    3: { wall: 3, tower: 2 },
  },
};

/**
 * Combat V2 cohesion (owner-approved M2 values, docs/decisions.md 2026-12-05): `COHESION` with these overrides.
 * Used only by `BATTLE_SIM_V2`.
 */
export const COHESION_V2 = { casualtyK: 1.6, pursuit: 0.05, wallStart: 0 } as const;

/**
 * The Combat V2 battle ruleset: `BATTLE_SIM` + side cohesion (M2, a side can break) + the catapult. Chosen per
 * season (`combatV2`); seasons without it keep `BATTLE_SIM` byte for byte. Its own `simVersion` marks its logs,
 * which may carry `cohesion` / `break` events and reason `broken` (see `battle/types.ts`).
 */
export const BATTLE_SIM_V2: BattleSimConfig = {
  ...BATTLE_SIM,
  simVersion: 5,
  pieces: {
    ...BATTLE_SIM.pieces,
    tower: { ...BATTLE_SIM.pieces.tower, hp: 90, bleed: 0.75 },
  },
  experiment: { cohesion: true, cohesionParams: COHESION_V2, siege: CATAPULT },
};

/**
 * The Combat V3 battle ruleset: `BATTLE_SIM_V2` + Heavy Cavalry + 4 charged abilities + 3 spatial synergies +
 * multi-target counters. Chosen per season (`combatV3`); v4 and v5 seasons stay byte-identical.
 */
export const BATTLE_SIM_V3: BattleSimConfig = {
  ...BATTLE_SIM_V2,
  simVersion: 6,
  experiment: { ...BATTLE_SIM_V2.experiment, cohesionParams: COHESION_V3 },
  cavalry: CAVALRY_V3,
  abilities: ABILITIES_V3,
  synergies: SYNERGIES_V3,
  multiCounters: COUNTERS_V3,
};

/** The ruleset a season fights with. */
export const battleSimFor = (
  combatV2: boolean | undefined,
  combatV3?: boolean | undefined,
): BattleSimConfig => (combatV3 ? BATTLE_SIM_V3 : combatV2 ? BATTLE_SIM_V2 : BATTLE_SIM);

/** Candidate Combat V2 normalization parameters; the live simulator does not use these yet. */
export const NORMALIZED_COMBAT = {
  squadSize: 15,
  maxInputSoldiers: 480,
} as const;

/** Candidate M1 parameters (only read when `experiment.effectiveStrength` is on). */
export const EFFECTIVE_STRENGTH = {
  gamma: 0.5,
  frontCap: { melee: 15, ranged: 12 },
  /** A squad hit by archers deals this multiplier next round (does not stack). */
  suppression: 0.85,
} as const;

/** Candidate M2 parameters (only read when `experiment.cohesion` is on). */
export const COHESION = {
  start: 100,
  /** Cohesion lost per 1% of starting men fallen in a round. */
  casualtyK: 1.2,
  /** Experiment C: drain x (1 + casualtyConvex x share already lost / 100). 0 = linear. */
  casualtyConvex: 0,
  routLoss: 6,
  backColumnLoss: 15,
  wallBrokenLoss: 10,
  wallStart: 12,
  /** Share of a broken side's survivors killed in pursuit. */
  pursuit: 0.15,
  flankMultiplier: 1.3,
} as const;

export type SimCohesionConfig = { readonly [K in keyof typeof COHESION]: number };
