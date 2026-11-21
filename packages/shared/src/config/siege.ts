/**
 * Battle sim v2 tuning (GDD § المعارك والحصار, M2 step 4). First-pass values: change here, never in the logic.
 * All maths in the sim is integer; "permille" values are per 1000, "pct" per 100.
 */
import type { UnitId } from './units.ts';

export const SIEGE = {
  /** One battle = this many ticks (~one minute of replay at 2 ticks per second). */
  ticks: 120,
  /** Cells of open ground around the 20×20 grid where the attackers start. */
  margin: 8,
  /** Raw attack that lands per tick, per mille. Sets how fast fights end. */
  damagePermille: 600,
  /** Luck per side per tick: at most ±5% (GDD). */
  luckPermille: 50,
  /** Squad sizes (units per squad). */
  squadSize: 15,
  siegeSquadSize: 4,
  wallSquadSize: 5,
  gateSquadSize: 10,
  /** Wave k enters this many ticks after wave k-1. */
  waveGapTicks: 12,
  /** Movement: a squad gains speed × this per tick; entering a cell costs `cell*` points. */
  movePerSpeed: 75,
  cellOpen: 100,
  cellMoat: 250,
  /** Walking over a laddered wall costs this extra. */
  ladderClimbCost: 200,
  /** Path cost of a standing wall/gate/tower = open cost + hp × this (per mille of hp). */
  breakCostPerHpPermille: 1000,
  /** Path-cost bias per mille by target priority (lower = more attractive). */
  priorityBias: {
    gate: { gate: 300, wall: 1000, tower: 1000 },
    weakest_wall: { gate: 1500, wall: 1000, tower: 1000 },
    towers: { gate: 1000, wall: 1000, tower: 1000 },
  },
  /** Ranges in cells (Manhattan). Defenders standing on a wall or tower add `onWallRange`. */
  range: {
    spearman: 1,
    swordsman: 1,
    archer: 5,
    knight: 1,
    digger: 1,
    catapult: 6,
    ram: 1,
    ladders: 0,
  } as Readonly<Record<UnitId, number>>,
  onWallRange: 1,
  /** Siege units hit enemy squads at this share of their attack (per mille). */
  siegeVsUnitsPermille: 250,
  /** Damage to structures: per mille of attack. Infantry can chip walls, siege breaks them. */
  structInfantryPermille: 40,
  structSiegePermille: 500,
  /** Share of siege damage (percent) by structure group. Units not listed are infantry-like (walls/gates only). */
  structPct: {
    catapult: { wall: 100, gate: 60, tower: 100 },
    ram: { wall: 35, gate: 100, tower: 0 },
  } as Readonly<Partial<Record<UnitId, { wall: number; gate: number; tower: number }>>>,
  /** Infantry that can chip structures when nothing else can break them. */
  structInfantry: ['spearman', 'swordsman'] as readonly UnitId[],
  tower: { range: 5, damage: 20 },
  /** Spikes: damage per unit in the squad when it steps on the cell; cavalry takes ×2. Charges = squads it can hurt. */
  spikes: { damagePerUnit: 12, cavalryMultiplier: 2, charges: 2 },
  /** Boiling oil: hits every attacker squad within `range` of the piece, damage per unit, then cools down. */
  oil: { range: 3, damagePerUnit: 16, charges: 3, cooldownTicks: 6 },
  /** Diggers: moat fill points needed, and points per digger per tick. */
  moat: { fillPoints: 60, fillPerDiggerPerTick: 6 },
  /** Defenders' reserve chases attackers within this distance. */
  reserveEngageRange: 6,
  /** Once the enemy is in, wall and gate troops engage attackers within this distance. */
  sallyRange: 16,
  /** The castle falls when attackers stand in it and no defender is near it this many ticks in a row. */
  captureTicks: 8,
  /** Cells that count as "the castle" (square from col/row, size). */
  castle: { col: 8, row: 8, size: 4 },
  /** How far from the castle a defender still counts as defending it. */
  castleGuardRange: 8,
  /** Gate stays open this many ticks after a sortie passes through. */
  gateOpenTicks: 6,
  /** Preset garrison for regions: share (percent) of infantry on the wall / at the gate. */
  presetGarrison: { archersToWallPct: 100, infantryWallPct: 30, infantryGatePct: 20 },
} as const;

/** The battle plan drawn on the ground (M5 step 6). First-pass values. */
export const BATTLE_PLAN = {
  /** Start zones along the chosen side: lateral offset in cells from the middle of that side. */
  laneOffset: { left: -7, centre: 0, right: 7 },
  /** Path-cost bias per mille on the structure the attacker tapped as the siege target (lower = more attractive). */
  targetBiasPermille: 80,
  /** The most wall posts a defender can set. */
  maxPosts: 12,
  /** The most waves an attacker can order. */
  maxWaves: 4,
} as const;

/** Taking a capital (GDD § المعارك والحصار). ⚠ First-pass values, see docs/decisions.md. */
export const CAPITAL_SIEGE = {
  /** Fewest troops that may march on a capital (or besiege any foreign region). Decided 21 Nov. */
  minAttackers: 40,
  /** After a capital falls, nobody can attack it for this long. Decided 21 Nov. */
  protectionHours: 24,
  /** A 12-hour check-in gap plus the GDD's three hours to respond. */
  warningHours: 15,
  fortifiedDefenceMultiplier: 2.5,
  liberationProtectionHours: 12,
  defenceModeAfterHours: 48,
  /** The overlord must keep at least this many troops in the vassal's capital. */
  garrisonMin: 10,
} as const;

/** Open-field combat leaves room for a fighting withdrawal on either side. */
export const OPEN_FIELD = {
  damagePermille: 170,
  engageRange: 6,
  attackerRetreatShare: 0.52,
  defenderRetreatShare: 0.46,
  terrainBonusShare: 0.35,
} as const;

/** Siege by starvation: food runs out → famine → surrender (decided 21 Nov). Hours are awake time (truce stops the clock). */
export const STARVATION = {
  /** Food the besieged region eats per hour besides its garrison (people). */
  baseFoodPerHour: 10,
  /** The stock never lasts less / more than this many hours, so a siege is always a real decision. */
  minHoursToFamine: 6,
  maxHoursToFamine: 72,
  /** How long the famine lasts before the defender surrenders (plan default: 2 days). */
  famineHours: 48,
  /** Share of the garrison lost when the famine starts (hunger, desertion). */
  famineLossPct: 25,
} as const;

/** Vassalage (GDD § التبعية). */
export const VASSALAGE = {
  tributePct: 20,
  capitalFoodReserveTroops: 20,
  /** A declared rebellion fights the garrison after this long, so the overlord is warned. */
  rebellionDelayHours: 3,
  /** "Rebels' fury" after a liberation: production and training +30% for 48 h. */
  furyHours: 48,
  furyBonusPct: 30,
} as const;
