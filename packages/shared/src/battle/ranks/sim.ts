/**
 * Tactical Ranks battle simulator (`sim_version: 14`, owner decision 2026-12-23).
 * Pure, deterministic, seeded via `createRng(input.seed)` — zero `Math.random()`, zero I/O.
 *
 * World frame: 400×540 vertical arena.
 * - Attacker deploys in bottom half (y = 282..520, own frame directly, facing 0° = north).
 * - Defender deploys in top half (180° rotational mirror about (200, 270): x' = 400 - x, y' = 540 - y,
 *   angle' = (angle + 180) % 360, 'left' <-> 'right'), preserving exact symmetry across all 4 terrains.
 */
import { V6X_TYPES, type V6xTerrain, type V6xType } from '../../config/battleSimHex.ts';
import {
  BATTLE_SIM_RANKS,
  fortMoraleMultiplier,
  inTreesRanks,
  inWaterRanks,
  ranksLevelMultiplier,
  terrainBoundsRanks,
  type BattleSimRanksConfig,
} from '../../config/battleSimRanks.ts';
import { BATTLE_CUES, RANKS_TARGETS, TARGET_PULL, type RanksBrain } from '../../config/battleBrain.ts';
import { BATTLE_KIT, type BattleKit, type KitTrapId, type SideAmbush } from '../../config/battleKit.ts';
import { LOADOUT_V12, type RelicId, type TrapId } from '../../config/loadoutV12.ts';
import { V6_UNIT_NAMES } from '../../config/v6Units.ts';
import { createRng } from '../../random.ts';
import type { CombatV6SideResult, CombatV6Survivor, CombatV6TypeCount, V6xSideId } from '../hex/types.ts';
import { boxGap, findRoute } from './route.ts';
import {
  RANKS_FLAG_BURNING,
  RANKS_FLAG_CHARGING,
  RANKS_FLAG_ROOTED,
  RANKS_FLAG_ROUTING,
  RANKS_FLAG_WAITING,
  type CombatRanksEvent,
  type CombatRanksFrame,
  type CombatRanksFrameSquad,
  type CombatRanksInput,
  type CombatRanksLoadout,
  type CombatRanksLog,
  type CombatRanksLogSquad,
  type CombatRanksOutput,
  type CombatRanksResult,
  type CombatRanksSideBreakdown,
  type CombatRanksSquadInput,
  type RanksCue,
  type RanksOrder,
  type RanksTarget,
} from './types.ts';

interface LiveSquad {
  id: number;
  readonly side: V6xSideId;
  readonly inputIndex: number;
  readonly unit: V6xType;
  readonly level: number;
  startN: number;
  readonly unitHp: number;
  powerBase: number;
  readonly healPerMan: number;
  speedBase: number;
  reachBase: number;
  /** Mutable: a ranged squad with an empty quiver fights with knives. */
  melee: boolean;
  /** Volleys left (Infinity = unlimited). */
  ammo: number;
  /** Consecutive ticks standing still. */
  still: number;
  wall: boolean;
  wallDownUntil: number;
  breachedUntil: number;
  aimedReadyAt: number;
  readonly relic: RelicId | null;
  x: number;
  y: number;
  n: number;
  rows: number;
  angle: number;
  order?: RanksOrder;
  morale: number;
  charge: number;
  routing: boolean;
  rallied: boolean;
  escaped: number;
  hp: number;
  maxHpTotal: number;
  emberCharges: number;
  rootedUntil: number;
  burnUntil: number;
  burnPerVolley: number;
  /** Still waiting for this cue. */
  waiting?: RanksCue;
  /** Divides as soon as it moves off. */
  pincer?: true;
  target?: RanksTarget;
}

const BACKLINE_UNITS: ReadonlySet<V6xType> = new Set(['archer', 'sapper', 'hakim']);
const INFANTRY_UNITS: ReadonlySet<V6xType> = new Set(['shieldbearer', 'halberdier', 'swordsman']);
const RANGED_ATTACK_UNITS: ReadonlySet<V6xType> = new Set(['archer', 'sapper']);

const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const normAngle = (deg: number) => ((deg % 360) + 360) % 360;
/**
 * Drops the rounding noise of decimals. Both sides see the field turned by 180 degrees, so without this an exact tie
 * ("in reach or not") falls differently for the attacker and the defender, and always the same way for one army.
 */
const exact = (v: number): number => Math.round(v * 1e6) / 1e6;
const radiansOf = (angle: number) => (angle * Math.PI) / 180;

function turnToward(current: number, target: number, maxStep: number): number {
  const diff = (exact((((target - current) % 360) + 540) % 360) % 360) - 180;
  if (Math.abs(diff) <= maxStep) return normAngle(target);
  return normAngle(current + Math.sign(diff) * maxStep);
}

export function ranksSquadSpan(
  n: number,
  rows: number,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): number {
  return Math.ceil(Math.max(1, n) / Math.max(1, rows)) * cfg.fileWidth;
}

export function ranksSquadDepthLocal(
  n: number,
  rows: number,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): number {
  return Math.min(Math.max(1, n), Math.max(1, rows)) * cfg.rankDepth;
}

export function ranksSquadWidth(
  s: { readonly n: number; readonly rows: number; readonly angle?: number },
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): number {
  const r = radiansOf(s.angle ?? 0);
  return (
    Math.abs(Math.cos(r)) * ranksSquadSpan(s.n, s.rows, cfg) +
    Math.abs(Math.sin(r)) * ranksSquadDepthLocal(s.n, s.rows, cfg)
  );
}

export function ranksSquadDepth(
  s: { readonly n: number; readonly rows: number; readonly angle?: number },
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
): number {
  const r = radiansOf(s.angle ?? 0);
  return (
    Math.abs(Math.sin(r)) * ranksSquadSpan(s.n, s.rows, cfg) +
    Math.abs(Math.cos(r)) * ranksSquadDepthLocal(s.n, s.rows, cfg)
  );
}

function bearing(
  a: { x: number; y: number; angle: number },
  b: { x: number; y: number },
): { front: number; side: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const r = radiansOf(a.angle);
  return {
    front: exact(dx * Math.sin(r) - dy * Math.cos(r)),
    side: exact(dx * Math.cos(r) + dy * Math.sin(r)),
  };
}

function arcOf(
  b: { x: number; y: number; angle: number },
  a: { x: number; y: number },
): 'front' | 'flank' | 'rear' {
  const d = bearing(b, a);
  if (d.front <= -Math.abs(d.side)) return 'rear';
  if (Math.abs(d.side) > Math.abs(d.front)) return 'flank';
  return 'front';
}

function gap(
  a: { x: number; y: number; n: number; rows: number; angle: number },
  b: { x: number; y: number; n: number; rows: number; angle: number },
  cfg: BattleSimRanksConfig,
): number {
  return exact(
    Math.hypot(
      Math.max(0, Math.abs(a.x - b.x) - (ranksSquadWidth(a, cfg) + ranksSquadWidth(b, cfg)) / 2),
      Math.max(0, Math.abs(a.y - b.y) - (ranksSquadDepth(a, cfg) + ranksSquadDepth(b, cfg)) / 2),
    ),
  );
}

/** How deep two squads stand in one another (0 or less = apart). */
function overlap(
  a: { x: number; y: number; n: number; rows: number; angle: number },
  b: { x: number; y: number; n: number; rows: number; angle: number },
  cfg: BattleSimRanksConfig,
): number {
  return exact(
    Math.min(
      (ranksSquadWidth(a, cfg) + ranksSquadWidth(b, cfg)) / 2 - Math.abs(a.x - b.x),
      (ranksSquadDepth(a, cfg) + ranksSquadDepth(b, cfg)) / 2 - Math.abs(a.y - b.y),
    ),
  );
}

function openLane(
  a: LiveSquad,
  b: LiveSquad,
  units: readonly LiveSquad[],
  cfg: BattleSimRanksConfig,
): boolean {
  return !units.some((o) => {
    if (!o.n || o === a || o === b) return false;
    let enter = 0;
    let exit = 1;
    for (const axis of ['x', 'y'] as const) {
      const radius =
        (axis === 'x'
          ? ranksSquadWidth(o, cfg) + ranksSquadWidth(a, cfg)
          : ranksSquadDepth(o, cfg) + ranksSquadDepth(a, cfg)) /
          2 +
        2;
      const offset = o[axis] - a[axis];
      const travel = b[axis] - a[axis];
      if (!travel) {
        if (Math.abs(offset) >= radius) return false;
        continue;
      }
      const near = (offset - radius) / travel;
      const far = (offset + radius) / travel;
      enter = Math.max(enter, Math.min(near, far));
      exit = Math.min(exit, Math.max(near, far));
    }
    return enter < exit;
  });
}

function mirrorOrder(order: RanksOrder | undefined): RanksOrder | undefined {
  if (order === 'left') return 'right';
  if (order === 'right') return 'left';
  return order;
}

/** Fit world-frame squads of one side into terrain bounds without overlaps. */
function fitWorldSide(
  squads: LiveSquad[],
  terrain: V6xTerrain,
  side: V6xSideId,
  cfg: BattleSimRanksConfig,
): void {
  const { xMin, xMax } = terrainBoundsRanks(terrain, cfg);
  const pad = cfg.deploy.pad;
  const minX = xMin + pad;
  const maxX = xMax - pad;
  const minY = side === 'attacker' ? cfg.deploy.yMin : cfg.height - cfg.deploy.yMax;
  const maxY = side === 'attacker' ? cfg.deploy.yMax : cfg.height - cfg.deploy.yMin;
  const maxCols = Math.max(1, Math.min(cfg.maxCols, Math.floor((maxX - minX - 12) / cfg.fileWidth)));
  const scale = xMin === 0 && xMax === cfg.width ? 1 : (maxX - minX - 24) / 364;

  // The defender's own right is the world's left: ties and roundings fall in the side's own frame.
  const own = side === 'attacker' ? 1 : -1;

  for (const s of squads) {
    s.rows = clamp(s.rows, Math.ceil(s.n / maxCols), Math.min(cfg.maxRows, s.n));
    while (
      (ranksSquadDepth(s, cfg) > 238 || ranksSquadWidth(s, cfg) > maxX - minX) &&
      s.rows < Math.min(cfg.maxRows, s.n)
    ) {
      s.rows += 1;
    }
    const hw = ranksSquadWidth(s, cfg) / 2;
    const hd = ranksSquadDepth(s, cfg) / 2;
    if (scale !== 1) s.x = 200 + own * Math.round(own * (s.x - 200) * scale);
    s.x = clamp(s.x, minX + hw, maxX - hw);
    s.y = clamp(s.y, minY + hd, maxY - hd);
  }

  for (let pass = 0; pass < 28; pass++) {
    let moved = false;
    for (let i = 0; i < squads.length; i++) {
      for (let j = i + 1; j < squads.length; j++) {
        const a = squads[i] as LiveSquad;
        const b = squads[j] as LiveSquad;
        const needX = exact((ranksSquadWidth(a, cfg) + ranksSquadWidth(b, cfg)) / 2 + 4);
        const needY = exact((ranksSquadDepth(a, cfg) + ranksSquadDepth(b, cfg)) / 2 + 11);
        const dx = exact(b.x - a.x);
        const dy = exact(b.y - a.y);
        if (Math.abs(dx) < needX && Math.abs(dy) < needY) {
          moved = true;
          const pushX = (needX - Math.abs(dx)) / 2 + 1;
          const pushY = (needY - Math.abs(dy)) / 2 + 1;
          if (Math.abs(dx) / needX >= Math.abs(dy) / needY) {
            const dir = dx * own >= 0 ? own : -own;
            a.x -= dir * pushX;
            b.x += dir * pushX;
          } else {
            const dir = dy * own >= 0 ? own : -own;
            a.y -= dir * pushY;
            b.y += dir * pushY;
          }
          for (const s of [a, b]) {
            const hw = ranksSquadWidth(s, cfg) / 2;
            const hd = ranksSquadDepth(s, cfg) / 2;
            s.x = clamp(s.x, minX + hw, maxX - hw);
            s.y = clamp(s.y, minY + hd, maxY - hd);
          }
        }
      }
    }
    if (!moved) break;
  }
}

export function hitTacticalRanks(
  a: LiveSquad,
  b: LiveSquad,
  options: {
    pinned?: boolean;
    charge?: number;
    braced?: boolean;
    terrain: V6xTerrain;
    cfg: BattleSimRanksConfig;
    emberBoost?: boolean;
    /** The target's brace was broken by an axe. */
    breached?: boolean;
    /** The attacker met the target head on, whatever its bearing from the centre. */
    faced?: boolean;
  },
): { damage: number; treeCovered: boolean } {
  const { terrain, cfg } = options;
  const c = cfg.combat;
  const tm = cfg.terrainMods;
  if (a.routing || a.n <= 0) return { damage: 0, treeCovered: false };

  const attack = bearing(a, b);
  const arc = options.faced ? 'front' : arcOf(b, a);
  const aFiles = Math.ceil(a.n / a.rows);
  const aDepth = Math.min(a.n, a.rows);
  const bFiles = Math.ceil(b.n / b.rows);
  const bDepth = Math.min(b.n, b.rows);
  const myFiles = Math.abs(attack.side) > Math.abs(attack.front) ? aDepth : aFiles;
  const foeEdge = arc === 'flank' ? Math.max(bDepth, 4) : bFiles;
  const chargeVal = options.charge ?? a.charge;

  let engaged: number;
  if (a.melee) {
    const wrap = arc !== 'front' ? myFiles : myFiles >= foeEdge * 1.4 ? foeEdge + 2 : foeEdge + 1;
    const contact = Math.min(myFiles, wrap);
    const rankFactor =
      a.unit === 'halberdier' && Math.abs(attack.front) >= Math.abs(attack.side) && attack.front >= 0
        ? cfg.rules.spearRankFactor
        : cfg.rules.meleeRankFactor;
    engaged = Math.min(a.n, contact * rankFactor);
  } else {
    engaged = a.n * Math.min(1, cfg.rules.shootRanks / Math.max(1, a.rows));
  }

  let damage = a.powerBase * engaged;
  if (a.side === 'defender') damage *= cfg.defenderEdge;
  if (arc === 'flank' || arc === 'rear') {
    let bonus = (arc === 'rear' ? c.rearMult : c.flankMult) - 1;
    if (b.relic === 'iron_tether' && INFANTRY_UNITS.has(b.unit)) {
      bonus *= 1 - LOADOUT_V12.relics.iron_tether.flankDamageTakenReduction;
    }
    if (a.relic === 'iron_tether') {
      bonus *= 1 - LOADOUT_V12.relics.iron_tether.ownFlankBonusReduction;
    }
    damage *= 1 + bonus;
  }
  if (b.routing) damage *= c.pursuitMult;
  if (!a.melee && options.pinned) damage *= c.rangedPinnedMult;
  if (a.morale < c.shakenThreshold) damage *= c.shakenMult;

  // Frontal rank brace for heavy/line infantry (shieldbearer / halberdier).
  const braceUp = !b.routing && !options.breached;
  if (arc === 'front' && (b.unit === 'shieldbearer' || b.unit === 'halberdier') && braceUp) {
    damage /= 1 + c.frontBracePerRank * Math.min(c.frontBraceMaxExtraRanks, b.rows - 1);
  }

  // Single-source rock-paper-scissors counters.
  if (a.unit === 'halberdier' && b.unit === 'cavalry') damage *= c.spearVsCav;
  else if (a.unit === 'swordsman' && b.unit === 'shieldbearer') damage *= c.axeVsShield;
  else if (a.unit === 'cavalry') {
    damage *=
      b.unit === 'halberdier'
        ? c.cavVsSpear
        : b.unit === 'shieldbearer'
          ? c.cavVsShield
          : b.unit === 'swordsman'
            ? c.cavVsAxe
            : c.cavVsBack;
  } else if (a.unit === 'archer' && !a.melee) {
    if (b.unit === 'shieldbearer' && arc === 'front' && !b.routing) damage *= c.bowVsShieldFront;
    else if (b.unit === 'swordsman') damage *= c.bowVsAxe;
    else if (b.unit !== 'shieldbearer' && b.unit !== 'cavalry') damage *= c.bowVsSoft;
  } else if (a.unit === 'sapper' && !a.melee) {
    damage *= Math.min(c.oilMaxMult, c.oilBase + b.n / c.oilPerEnemyDiv);
  }

  // Symmetric terrain modifiers (global + spatial zones).
  let treeCovered = false;
  if (terrain === 'forest') {
    if (a.unit === 'swordsman') damage *= tm.forestAxeDmg;
    if (a.unit === 'archer' && !a.melee) {
      damage *= b.unit === 'archer' ? tm.forestBowVsBowDmg : tm.forestBowDmg;
      if (inTreesRanks(b.x, terrain, cfg)) {
        damage *= tm.forestTreeArrowCover;
        treeCovered = true;
      }
    }
  } else if (terrain === 'river') {
    if (a.unit === 'halberdier') damage *= tm.riverSpearDmg;
    if (inWaterRanks(a.x, a.y, terrain, cfg)) damage *= tm.riverWaterDmg;
  }

  const rules = cfg.rules;
  // A ranged unit that drew knives loses the matchup edge (or handicap) of its missiles.
  if (!(a.melee && RANGED_ATTACK_UNITS.has(a.unit))) damage *= rules.matchup[a.unit]?.[b.unit] ?? 1;
  damage *= rules.terrainDamage[terrain]?.[a.unit] ?? 1;
  if (a.melee) damage *= rules.meleeScale;

  // Charge momentum vs spear brace.
  if (chargeVal >= c.chargeMin && !options.braced) {
    const plainBoost = terrain === 'plain' ? tm.plainCavChargeBoost : 1;
    if (a.unit === 'cavalry') damage *= 1 + c.cavChargeMult * plainBoost * chargeVal;
    else if (a.unit === 'swordsman') damage *= 1 + c.axeChargeMult * chargeVal;
  } else if (options.braced && a.unit === 'cavalry') {
    damage *= c.bracedCavMult;
  }

  if (options.emberBoost) {
    damage *= LOADOUT_V12.relics.ember_banner.firstStrikeMult;
  }

  return { damage, treeCovered };
}

function makeLiveSquad(
  input: CombatRanksSquadInput,
  id: number,
  side: V6xSideId,
  inputIndex: number,
  relic: RelicId | null,
  cfg: BattleSimRanksConfig,
): LiveSquad {
  const base = cfg.units[input.unit];
  const lvlMult = ranksLevelMultiplier(input.level, cfg);
  let hpMult = lvlMult;
  if (relic === 'mirage_veil' && BACKLINE_UNITS.has(input.unit)) {
    hpMult *= LOADOUT_V12.relics.mirage_veil.ranksBacklineHpMult;
  }
  if (relic === 'ember_banner') {
    hpMult *= LOADOUT_V12.relics.ember_banner.ranksArmyHpMult;
  }
  const unitHp = base.hp * hpMult;
  const n = Math.max(1, Math.round(input.count));
  const rows = clamp(Math.round(input.rows), 1, Math.min(cfg.maxRows, n));
  const x = side === 'attacker' ? input.x : cfg.width - input.x;
  const y = side === 'attacker' ? input.y : cfg.height - input.y;
  const angle = normAngle((input.angle ?? 0) + (side === 'defender' ? 180 : 0));
  const order = side === 'defender' ? mirrorOrder(input.order) : input.order;
  const maxHpTotal = n * unitHp;

  return {
    id,
    side,
    inputIndex,
    unit: input.unit,
    level: clamp(Math.round(input.level), cfg.levels.min, cfg.levels.max),
    startN: n,
    unitHp,
    powerBase: base.power * lvlMult,
    healPerMan: (base.healPerMan ?? 0) * lvlMult,
    speedBase: base.speed,
    reachBase: base.reach,
    melee: base.melee,
    relic,
    x,
    y,
    n,
    rows,
    angle,
    ...(order !== undefined ? { order } : {}),
    morale: 100,
    charge: 0,
    routing: false,
    rallied: false,
    escaped: 0,
    hp: maxHpTotal,
    maxHpTotal,
    emberCharges: relic === 'ember_banner' ? LOADOUT_V12.relics.ember_banner.firstStrikeCount : 0,
    rootedUntil: 0,
    burnUntil: 0,
    burnPerVolley: 0,
    ammo: cfg.rules.quiver[input.unit] ?? Infinity,
    still: 0,
    wall: false,
    wallDownUntil: 0,
    breachedUntil: 0,
    aimedReadyAt: cfg.rules.aimed.firstTick,
    ...(cfg.rules.brain && input.cue ? { waiting: input.cue } : {}),
    ...(cfg.rules.brain && input.pincer ? { pincer: input.pincer } : {}),
    ...(cfg.rules.brain && input.target ? { target: input.target } : {}),
  };
}

function quantizeSquad(u: LiveSquad, tick: number, cfg: BattleSimRanksConfig): CombatRanksFrameSquad {
  const flags =
    (u.routing ? RANKS_FLAG_ROUTING : 0) |
    (u.charge >= cfg.combat.chargeMin ? RANKS_FLAG_CHARGING : 0) |
    (u.rootedUntil > tick ? RANKS_FLAG_ROOTED : 0) |
    (u.burnUntil > tick ? RANKS_FLAG_BURNING : 0) |
    (u.waiting && !u.routing ? RANKS_FLAG_WAITING : 0);
  return [Math.round(u.x), Math.round(u.y), u.n, u.rows, Math.round(u.angle), Math.round(u.morale), flags];
}

function emptyBreakdown(): {
  charges: number;
  braces: number;
  flanks: number;
  rears: number;
  routs: number;
  rallies: number;
  trapHits: number;
  waterTicks: number;
  treeCoverShots: number;
} {
  return {
    charges: 0,
    braces: 0,
    flanks: 0,
    rears: 0,
    routs: 0,
    rallies: 0,
    trapHits: 0,
    waterTicks: 0,
    treeCoverShots: 0,
  };
}

function buildSideResult(squads: readonly LiveSquad[]): {
  result: CombatV6SideResult;
  standing: number;
  routedSurvivors: number;
  killed: number;
  standingHpShare: number;
} {
  const byTypeMap = {} as Record<V6xType, { start: number; remaining: number; lost: number }>;
  for (const u of V6X_TYPES) byTypeMap[u] = { start: 0, remaining: 0, lost: 0 };

  let start = 0;
  let standing = 0;
  let routedSurvivors = 0;
  let remaining = 0;
  let lost = 0;
  let totalMaxHp = 0;
  let totalHp = 0;
  let standingHp = 0;
  // A squad that divided in battle comes home as one.
  const home = new Map<number, { type: V6xType; level: number; hp: number; max: number }>();

  for (const s of squads) {
    const alive = s.n + s.escaped;
    const dead = Math.max(0, s.startN - alive);
    const stand = s.routing ? 0 : s.n;
    const fled = (s.routing ? s.n : 0) + s.escaped;

    start += s.startN;
    standing += stand;
    routedSurvivors += fled;
    remaining += alive;
    lost += dead;
    totalMaxHp += s.maxHpTotal;
    // Escaped routed soldiers carry their surviving man-HP share
    const aliveHp = s.hp + s.escaped * s.unitHp;
    totalHp += aliveHp;
    if (!s.routing) standingHp += s.hp;

    const bt = byTypeMap[s.unit];
    bt.start += s.startN;
    bt.remaining += alive;
    bt.lost += dead;

    if (alive > 0) {
      const h = home.get(s.inputIndex) ?? { type: s.unit, level: s.level, hp: 0, max: 0 };
      h.hp += aliveHp;
      home.set(s.inputIndex, h);
    }
  }
  for (const s of squads) {
    const h = home.get(s.inputIndex);
    if (h) h.max += s.maxHpTotal;
  }
  const survivors: CombatV6Survivor[] = [...home].map(([index, h]) => ({
    index,
    type: h.type,
    level: h.level,
    hpShare: Math.round((h.hp / Math.max(1, h.max)) * 1000) / 1000,
  }));

  const byType: Record<V6xType, CombatV6TypeCount> = byTypeMap;
  const hpShare = totalMaxHp > 0 ? Math.round((totalHp / totalMaxHp) * 1000) / 1000 : 0;
  const standingHpShare = totalMaxHp > 0 ? standingHp / totalMaxHp : 0;

  return {
    result: { start, remaining, lost, byType, survivors, hpShare },
    standing,
    routedSurvivors,
    killed: lost,
    standingHpShare,
  };
}

export function simulateCombatRanks(
  input: CombatRanksInput,
  cfg: BattleSimRanksConfig = BATTLE_SIM_RANKS,
  loadout?: CombatRanksLoadout,
  kit?: BattleKit,
): CombatRanksOutput {
  const terrain = input.terrain;
  const rules = cfg.rules;
  const wallRule = rules.shieldWall;
  const { xMin, xMax } = terrainBoundsRanks(terrain, cfg);
  const waterSpec = cfg.terrains[terrain].water;
  const fortLevel = clamp(Math.round(input.defenderFortLevel ?? 0), 0, 3);
  const defenderFortMult = fortMoraleMultiplier(fortLevel, cfg);
  const rng = createRng(input.seed);

  const attackerRelic = loadout?.attackerRelic ?? null;
  const defenderRelic = loadout?.defenderRelic ?? null;
  const defenderTrapSpec = loadout?.defenderTrap ?? null;
  // Defender trap mirrored 180° from defender own frame into world frame.
  let activeTrap: { id: TrapId; x: number; y: number } | null = defenderTrapSpec
    ? {
        id: defenderTrapSpec.id,
        x: clamp(cfg.width - defenderTrapSpec.x, xMin + 10, xMax - 10),
        y: clamp(cfg.height - defenderTrapSpec.y, 60, cfg.height - 60),
      }
    : null;
  let trapTriggered: TrapId | undefined;

  // Battle kit (battleKit.ts). Without a kit nothing below changes a battle.
  const call = kit?.attackerBuff === 'victory_call' ? BATTLE_KIT.buffs.victory_call : null;
  const mirror = kit?.defenderBuff === 'mirror_shield' ? BATTLE_KIT.buffs.mirror_shield : null;
  const storm = kit?.attackerBuff === 'sandstorm' ? BATTLE_KIT.buffs.sandstorm : null;
  let steadfast = kit?.defenderBuff === 'steadfast' ? BATTLE_KIT.buffs.steadfast : null;
  const trap = kit?.trap ? BATTLE_KIT.traps[kit.trap.id] : null;
  const trapId = kit?.trap?.id;
  const { fire_trench: trench, sand_pit: pit, wood_stakes: stakes } = BATTLE_KIT.traps;
  const trapAt = kit?.trap ? { x: cfg.width - kit.trap.x, y: cfg.height - kit.trap.y } : { x: 0, y: 0 };
  const prep = kit?.attackerPrep;
  const drums = prep === 'war_drums' ? BATTLE_KIT.preps.war_drums : null;
  const trapShare = prep === 'trap_guard' ? BATTLE_KIT.preps.trap_guard.trapShare : 1;
  let banner = prep === 'rally_banner' ? BATTLE_KIT.preps.rally_banner : null;
  /** Squad id -> until when it cannot run (rally banner, steadfast). */
  const heldUntil = new Map<number, number>();
  /** Squad id -> until when it cannot leave its place (steadfast, sand pit). It still turns and strikes. */
  const rootedUntil = new Map<number, number>();
  const isHeld = (i: number, tick: number) => tick < (heldUntil.get(i) ?? -1);
  const isRooted = (i: number, tick: number) =>
    tick < (rootedUntil.get(i) ?? -1) && !(units[i] as LiveSquad).routing;
  let drumsHeard = false;
  let callWeak = false;
  let victoryCalls = 0;
  /** Squad id -> tick its victory call ends and how fast it makes the squad. */
  const called = new Map<number, { readonly until: number; readonly speed: number }>();
  let mirrorUntil = -1;
  let reflectedDamage = 0;
  /** When the trap was set off (-1: still hidden), and the riders the stakes have already hurt. */
  let trapAtTick = -1;
  const staked = new Set<number>();
  let stormBlocked = 0;
  const burned: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const inTrap = (u: LiveSquad) =>
    !!trap &&
    Math.abs(u.x - trapAt.x) <= (trap.width + ranksSquadWidth(u, cfg)) / 2 &&
    Math.abs(u.y - trapAt.y) <= (trap.depth + ranksSquadDepth(u, cfg)) / 2;

  const inBattle = (side: readonly CombatRanksSquadInput[]) => {
    const present = side.filter((s) => s.count > 0);
    return [
      ...present.filter((s) => !s.allied).slice(0, cfg.maxSquads),
      ...present.filter((s) => s.allied).slice(0, 1),
    ];
  };
  const attackerIn = inBattle(input.attacker);
  const defenderIn = inBattle(input.defender);
  const atkSquads = attackerIn.map((s, idx) => makeLiveSquad(s, idx, 'attacker', idx, attackerRelic, cfg));
  const defSquads = defenderIn.map((s, idx) =>
    makeLiveSquad(s, atkSquads.length + idx, 'defender', idx, defenderRelic, cfg),
  );

  fitWorldSide(atkSquads, terrain, 'attacker', cfg);
  fitWorldSide(defSquads, terrain, 'defender', cfg);

  const units: LiveSquad[] = [...atkSquads, ...defSquads];
  /** The attacker's squad out of sight, until it comes in. */
  let hidden: SideAmbush | null =
    kit?.ambush && rules.brain && !(BATTLE_KIT.ambush.closedOn as readonly string[]).includes(terrain)
      ? kit.ambush
      : null;
  /** The squad that came in and has not struck yet. */
  let surprise = -1;
  const hiddenSquad = (plan: SideAmbush): LiveSquad =>
    makeLiveSquad(
      { ...plan, x: 200, y: BATTLE_KIT.ambush.y, angle: plan.side === 'left' ? 90 : 270 },
      units.length,
      'attacker',
      // Past the eight squads and an ally's, so neither is counted as the other.
      cfg.maxSquads + 1,
      attackerRelic,
      cfg,
    );
  const atkCount = atkSquads.length;

  const logSquads: CombatRanksLogSquad[] = units.map((u) => ({
    id: u.id,
    side: u.side,
    unit: u.unit,
    level: u.level,
    startN: u.startN,
    startRows: u.rows,
    x: Math.round(u.x),
    y: Math.round(u.y),
    angle: Math.round(u.angle),
    ...(u.order !== undefined ? { order: u.order } : {}),
    ...(u.waiting ? { cue: u.waiting } : {}),
    ...(u.pincer ? { pincer: u.pincer } : {}),
    ...(u.target ? { target: u.target } : {}),
    ...((u.side === 'attacker' ? attackerIn : defenderIn)[u.inputIndex]?.allied
      ? { allied: true as const }
      : {}),
  }));

  const allEvents: CombatRanksEvent[] = [];
  const initEvents: CombatRanksEvent[] = [];
  if (attackerRelic) {
    const ev: CombatRanksEvent = { tick: 0, kind: 'relic', side: 'attacker', relic: attackerRelic };
    allEvents.push(ev);
    initEvents.push(ev);
  }
  if (defenderRelic) {
    const ev: CombatRanksEvent = { tick: 0, kind: 'relic', side: 'defender', relic: defenderRelic };
    allEvents.push(ev);
    initEvents.push(ev);
  }

  const frames: CombatRanksFrame[] = [
    {
      tick: 0,
      squads: units.map((u) => quantizeSquad(u, 0, cfg)),
      ...(initEvents.length ? { events: initEvents } : {}),
    },
  ];

  const reachOf = (u: LiveSquad) =>
    u.reachBase *
    (terrain === 'mountain' && u.unit === 'archer' && !u.melee ? cfg.terrainMods.mountainBowRange : 1);
  /** A squad still shooting (not one that drew knives). */
  const isShooter = (u: LiveSquad) => RANGED_ATTACK_UNITS.has(u.unit) && !u.melee;
  const lockedWith = (b: LiveSquad, side: V6xSideId, all: readonly LiveSquad[]) =>
    all.some((e) => e.n > 0 && !e.routing && e.side === side && e.melee && gap(e, b, cfg) <= 14);
  /** True when wall squad `w` stands between shooter `a` and its friend `b`. */
  const covers = (w: LiveSquad, a: LiveSquad, b: LiveSquad) => {
    if (w.id === b.id || w.side !== b.side || arcOf(w, a) !== 'front') return false;
    const d = bearing(w, b);
    return (
      d.front < 0 &&
      d.front >= -wallRule.coverDepth &&
      Math.abs(d.side) <= ranksSquadSpan(w.n, w.rows, cfg) / 2 + wallRule.coverSlack
    );
  };

  const speedOf = (u: LiveSquad, tick: number) => {
    let s = u.speedBase;
    if (terrain === 'mountain' && u.unit === 'swordsman') s *= cfg.terrainMods.mountainAxeSpeed;
    if (terrain === 'river' && u.unit === 'cavalry') s *= cfg.terrainMods.riverCavSpeed;
    if (inWaterRanks(u.x, u.y, terrain, cfg)) s *= cfg.terrainMods.riverWaterSpeed;
    if (u.unit === 'cavalry' && inTreesRanks(u.x, terrain, cfg)) s *= cfg.terrainMods.forestTreeCavSpeed;
    if (u.rootedUntil > tick) s *= LOADOUT_V12.traps.quicksand_sigil.slowSpeedMult;
    const heard = called.get(u.id);
    if (heard && heard.until > tick) s *= heard.speed;
    if (u.id === surprise && !u.routing) s *= BATTLE_KIT.ambush.runMult;
    if (drums && u.side === 'attacker' && !u.routing && tick < drums.ticks) s *= drums.speedMult;
    return s;
  };

  // Precompute guard wards (explicit protect order or rear infantry near archers).
  const guards = units.map((a, i) => {
    if (typeof a.order === 'object') {
      const base = a.side === 'attacker' ? 0 : atkCount;
      const j = base + a.order.protect;
      return j >= base && j !== i && units[j]?.side === a.side ? j : -1;
    }
    if (a.order) return -1;
    if (a.unit !== 'halberdier' && a.unit !== 'shieldbearer') return -1;
    let nearest = -1;
    let best = a.unit === 'halberdier' ? 94 : 52;
    units.forEach((u, j) => {
      if (u.unit !== 'archer' || a.side !== u.side) return;
      const d = gap(a, u, cfg);
      if (d < best) {
        best = d;
        nearest = j;
      }
    });
    return nearest;
  });

  /** Which way a side's own frame points in the world: the defender's is rotated 180 degrees. */
  const facingSign = (a: LiveSquad) => (rules.mirroredDetours && a.side === 'defender' ? -1 : 1);
  const wings = units.map((a) =>
    a.order === 'left'
      ? -1
      : a.order === 'right'
        ? 1
        : facingSign(a) * (facingSign(a) * (a.x - 200) < 0 ? -1 : 1),
  );
  const rounded = units.map(() => false);
  const movedDist = units.map(() => 0);
  const detours = [35, -35, 70, -70, 105, -105].map((deg) => (deg * Math.PI) / 180);

  const totalDamage: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const healingDone: Record<V6xSideId, number> = { attacker: 0, defender: 0 };
  const stats = { attacker: emptyBreakdown(), defender: emptyBreakdown() };

  /** The side with more health left; an exact tie is a seeded coin toss, so neither side is favoured. */
  const healthier = (attacker: number, defender: number): V6xSideId =>
    attacker > defender || (attacker === defender && rng.next() < 0.5) ? 'attacker' : 'defender';

  const holdTheField = (tick: number, tickEvents: CombatRanksEvent[]) => {
    const share = (side: V6xSideId) => {
      const own = units.filter((u) => u.side === side);
      return own.reduce((sum, u) => sum + u.hp, 0) / own.reduce((sum, u) => sum + u.maxHpTotal, 0);
    };
    const holder = healthier(share('attacker'), share('defender'));
    for (let k = tickEvents.length - 1; k >= 0; k--) {
      const ev = tickEvents[k] as CombatRanksEvent;
      if (ev.kind !== 'rout' || ev.side !== holder || ev.tick !== tick) continue;
      const u = units[ev.actor as number] as LiveSquad;
      u.routing = false;
      u.morale = 1;
      stats[holder].routs -= 1;
      tickEvents.splice(k, 1);
      allEvents.splice(allEvents.indexOf(ev), 1);
    }
  };

  /** A ranged squad puts its missiles away: it becomes weak melee and closes in. */
  const drawKnives = (k: number, tick: number, tickEvents: CombatRanksEvent[]) => {
    const u = units[k] as LiveSquad;
    if (u.melee) return;
    u.melee = true;
    u.ammo = 0;
    u.powerBase *= rules.knife.powerMult;
    u.speedBase *= rules.knife.speedMult;
    u.reachBase = rules.knife.reach;
    delete u.order;
    const ev: CombatRanksEvent = {
      tick,
      kind: 'noammo',
      side: u.side,
      actor: k,
      x: Math.round(u.x),
      y: Math.round(u.y),
    };
    tickEvents.push(ev);
    allEvents.push(ev);
  };

  /* ------------------------------------------------------------------ squads that think */
  type Spot = { x: number; y: number };
  const brain = rules.brain;
  /** The group this squad goes for, while any of it still stands; without one it fights by its role. */
  const wantedBy = (u: LiveSquad, all: readonly LiveSquad[]): readonly V6xType[] | null => {
    const group = brain && u.target ? RANKS_TARGETS[u.target] : null;
    return group && all.some((e) => foeOf(u, e) && group.includes(e.unit)) ? group : null;
  };
  const foeOf = (u: LiveSquad, e: LiveSquad) => e.n > 0 && !e.routing && e.side !== u.side;
  /** Is rider `e` heading for squad `a`, not just passing near it? */
  const ridesAt = (e: LiveSquad, a: LiveSquad) => {
    const d = bearing(e, a);
    return (
      d.front > 0 &&
      Math.abs(d.side) <= (ranksSquadSpan(a.n, a.rows, cfg) + ranksSquadSpan(e.n, e.rows, cfg)) / 2
    );
  };
  /** Fighting hand to hand right now. */
  const engaged = (u: LiveSquad, all: readonly LiveSquad[]) =>
    all.some(
      (e) => foeOf(u, e) && (u.melee || e.melee) && gap(u, e, cfg) <= Math.max(14, u.melee ? u.reachBase : 0),
    );
  const routes: (Spot[] | null)[] = units.map(() => null);
  const stuck = units.map(() => false);
  /** The enemy each squad last went for, and the one its way round leads to: it sticks to that one. */
  const aims = units.map(() => -1);
  const quarry = units.map(() => ({ foe: -1, tick: -99 }));
  const anchors = units.map((u) => ({ x: u.x, y: u.y, tick: 0 }));
  /** Which wing a half of a divided squad took (0 = whole squad). */
  const wingOf = units.map(() => 0);
  /** Last step each squad took, so that a blocked one does not shuffle left and right on the spot. */
  const lastStep = units.map(() => ({ x: 0, y: 0, tick: -9 }));
  /** When a shooter or healer last stepped back from enemy foot. */
  const gaveGround = units.map(() => -99);
  const charges = units.map(() => 0);
  const pullBack = units.map(() => ({ until: 0, x: 0, y: 0 }));
  let contactAt = -1;
  /** Has any squad of this side fled or fallen yet? */
  const broken: Record<V6xSideId, boolean> = { attacker: false, defender: false };

  const planRoute = (i: number, maxLength: number, tick: number): Spot[] | null => {
    const u = units[i] as LiveSquad;
    const hw = ranksSquadWidth(u, cfg) / 2;
    const hd = ranksSquadDepth(u, cfg) / 2;
    const others = units
      .filter((o) => o !== u && o.n > 0)
      .map((o) => ({
        o,
        x: o.x,
        y: o.y,
        w: hw + ranksSquadWidth(o, cfg) / 2,
        d: hd + ranksSquadDepth(o, cfg) / 2,
      }));
    const foes = others.filter((b) => foeOf(u, b.o));
    const reach = u.melee ? u.reachBase + 6 : u.reachBase - 6;
    const wanted = wantedBy(u, units);
    const old = quarry[i] as { foe: number; tick: number };
    // Having chosen an enemy, it does not swap for another that is only slightly handier.
    const chosen = units[old.foe] && foeOf(u, units[old.foe] as LiveSquad) ? old.foe : (aims[i] as number);
    // Each side looks for its way in its own frame, so ties fall the same for both.
    const flip = facingSign(u) < 0;
    const own = <P extends Spot>(p: P): P => (flip ? { ...p, x: cfg.width - p.x, y: cfg.height - p.y } : p);
    const way = findRoute({
      from: own({ x: u.x, y: u.y }),
      bounds: flip
        ? { x0: cfg.width - xMax + hw, x1: cfg.width - xMin - hw, y0: hd, y1: cfg.height - hd }
        : { x0: xMin + hw, x1: xMax - hw, y0: hd, y1: cfg.height - hd },
      width: cfg.width,
      height: cfg.height,
      boxes: others.map(own),
      maxLength,
      ...(wingOf[i] ? { side: (wingOf[i] as number) * (flip ? -1 : 1) } : {}),
      goal: (gx, gy) => {
        const { x, y } = own({ x: gx, y: gy });
        let best = Infinity;
        for (const f of foes) {
          if (boxGap(x, y, f) > reach) continue;
          const arc = arcOf(f.o, { x, y });
          const price =
            (arc === 'rear' ? 60 : arc === 'flank' ? 80 : 150) -
            ((wanted ? wanted.includes(f.o.unit) : BACKLINE_UNITS.has(f.o.unit)) ? 60 : 0) +
            (f.o.id === chosen ? 0 : 90);
          if (price < best) best = price;
        }
        return best;
      },
    })?.map(own);
    const end = way?.at(-1);
    if (!way || !end) return null;
    const near = foes.reduce((a, b) => (boxGap(end.x, end.y, b) < boxGap(end.x, end.y, a) ? b : a));
    const foe = foes.find((f) => f.o.id === chosen && boxGap(end.x, end.y, f) <= reach) ?? near;
    quarry[i] = { foe: foe.o.id, tick };
    return way;
  };
  /** Still on a way that leads to its enemy? Then no new one is looked for. */
  const onItsWay = (i: number, tick: number): boolean => {
    const u = units[i] as LiveSquad;
    const end = routes[i]?.at(-1);
    const { foe, tick: since } = quarry[i] as { foe: number; tick: number };
    const f = units[foe];
    if (!end || !f || !foeOf(u, f) || (movedDist[i] as number) <= 0 || tick - since >= 48) return false;
    return gap({ ...u, x: end.x, y: end.y }, f, cfg) <= (u.melee ? u.reachBase + 30 : u.reachBase);
  };

  /** A squad that joins during the battle, with the memory every squad has. */
  const enrol = (u: LiveSquad, tick: number, wing: 1 | -1, record: CombatRanksLogSquad) => {
    units.push(u);
    (u.side === 'attacker' ? atkSquads : defSquads).push(u);
    logSquads.push(record);
    guards.push(-1);
    wings.push(wing);
    wingOf.push(0);
    rounded.push(false);
    movedDist.push(0);
    indices.push(u.id);
    routes.push(null);
    stuck.push(false);
    aims.push(-1);
    quarry.push({ foe: -1, tick: -99 });
    anchors.push({ x: u.x, y: u.y, tick });
    lastStep.push({ x: 0, y: 0, tick: -9 });
    gaveGround.push(-99);
    charges.push(0);
    pullBack.push({ until: 0, x: 0, y: 0 });
  };

  /** The hidden squad steps in from its side, at the free spot nearest to mid-field. False = no room yet. */
  const enterAmbush = (plan: SideAmbush, tick: number, tickEvents: CombatRanksEvent[]): boolean => {
    const rule = BATTLE_KIT.ambush;
    const u = hiddenSquad(plan);
    const hw = ranksSquadWidth(u, cfg) / 2;
    u.x = plan.side === 'left' ? xMin + hw : xMax - hw;
    let found = false;
    for (let off = 0; off <= rule.search && !found; off += 5)
      for (const y of off ? [rule.y + off, rule.y - off] : [rule.y]) {
        const at = { ...u, y };
        if (units.some((o) => o.n > 0 && gap(at, o, cfg) < (foeOf(u, o) ? rule.clearance : 1))) continue;
        u.y = y;
        found = true;
        break;
      }
    if (!found) return false;
    enrol(u, tick, plan.side === 'left' ? -1 : 1, {
      id: u.id,
      side: u.side,
      unit: u.unit,
      level: u.level,
      startN: u.startN,
      startRows: u.rows,
      x: Math.round(u.x),
      y: Math.round(u.y),
      angle: Math.round(u.angle),
      ...(u.target ? { target: u.target } : {}),
      ambush: true,
      born: { tick, from: u.id },
    });
    surprise = u.id;
    const ev: CombatRanksEvent = {
      tick,
      kind: 'ambush',
      side: 'attacker',
      actor: u.id,
      x: Math.round(u.x),
      y: Math.round(u.y),
    };
    tickEvents.push(ev);
    allEvents.push(ev);
    return true;
  };

  /**
   * The squad opens in the middle; the new half is another squad from here on. Needs room for both halves: without it
   * nothing happens and it returns false.
   */
  const divide = (i: number, tick: number, tickEvents: CombatRanksEvent[]): boolean => {
    const u = units[i] as LiveSquad;
    const r = radiansOf(u.angle);
    const step = ranksSquadSpan(u.n, u.rows, cfg) / 4 + 2;
    const away = Math.floor(u.n / 2);
    const share = away / u.n;
    const j = units.length;
    const half: LiveSquad = {
      ...u,
      id: j,
      n: away,
      startN: Math.round(u.startN * share),
      hp: u.hp * share,
      maxHpTotal: u.maxHpTotal * share,
    };
    const room = (n: number, wing: 1 | -1, taken?: LiveSquad): LiveSquad | undefined => {
      const spots: { cost: number; x: number; y: number }[] = [];
      for (let out = 0; out <= 24; out += 4)
        for (let back = -18; back <= 18; back += 6)
          spots.push({
            cost: out + Math.abs(back) * 1.5 + (back < 0 ? 1 : 0),
            x: u.x + Math.cos(r) * wing * (step + out) - Math.sin(r) * back,
            y: u.y + Math.sin(r) * wing * (step + out) + Math.cos(r) * back,
          });
      spots.sort((a, b) => a.cost - b.cost);
      for (const { x, y } of spots) {
        const at = { ...u, n, x, y };
        const hw = ranksSquadWidth(at, cfg) / 2;
        const hd = ranksSquadDepth(at, cfg) / 2;
        if (x < xMin + hw || x > xMax - hw || y < hd || y > cfg.height - hd) continue;
        if (taken && overlap(at, taken, cfg) > 0) continue;
        if (!units.some((o) => o !== u && o.n > 0 && overlap(at, o, cfg) > 0)) return at;
      }
      return undefined;
    };
    const stay = room(u.n - away, -1);
    const leave = stay && room(away, 1, stay);
    if (!stay || !leave) return false;
    half.x = leave.x;
    half.y = leave.y;
    u.startN -= half.startN;
    u.n -= away;
    u.hp -= half.hp;
    u.maxHpTotal -= half.maxHpTotal;
    u.x = stay.x;
    u.y = stay.y;
    const right = half.x >= u.x ? 1 : -1;
    if (u.pincer) {
      delete u.pincer;
      delete half.pincer;
      u.order = right > 0 ? 'left' : 'right';
      half.order = right > 0 ? 'right' : 'left';
    }
    enrol(half, tick, right, {
      ...(logSquads[i] as CombatRanksLogSquad),
      id: j,
      startN: away,
      startRows: half.rows,
      x: Math.round(half.x),
      y: Math.round(half.y),
      angle: Math.round(half.angle),
      born: { tick, from: i },
    });
    wings[i] = -right;
    wingOf[i] = -right;
    wingOf[j] = right;
    stuck[j] = stuck[i] as boolean;
    aims[j] = aims[i] as number;
    gaveGround[j] = gaveGround[i] as number;
    charges[j] = charges[i] as number;
    const ev: CombatRanksEvent = {
      tick,
      kind: 'split',
      side: u.side,
      actor: i,
      target: j,
      x: Math.round((u.x + half.x) / 2),
      y: Math.round((u.y + half.y) / 2),
    };
    tickEvents.push(ev);
    allEvents.push(ev);
    return true;
  };

  /** Before anyone moves: cues, squads told to divide, and squads stuck behind their own line. */
  const think = (tick: number, tickEvents: CombatRanksEvent[]) => {
    if (!brain) return;
    for (const u of units) if (u.routing || u.n <= 0) broken[u.side] = true;
    const line = (u: LiveSquad) => u.n > 0 && u.melee;
    if (
      contactAt < 0 &&
      units.some(
        (u) => line(u) && !u.routing && units.some((e) => e.melee && foeOf(u, e) && gap(u, e, cfg) <= 14),
      )
    )
      contactAt = tick;
    if (
      hidden &&
      (tick >= BATTLE_KIT.ambush.latest ||
        (contactAt >= 0 && tick >= contactAt + BATTLE_KIT.ambush.afterContact)) &&
      enterAmbush(hidden, tick, tickEvents)
    )
      hidden = null;
    for (let i = 0, count = units.length; i < count; i++) {
      const u = units[i] as LiveSquad;
      if (!u.n || u.routing) {
        routes[i] = null;
        continue;
      }
      if (u.waiting) {
        const nearest = Math.min(...units.filter((e) => foeOf(u, e)).map((e) => gap(u, e, cfg)));
        const called =
          u.waiting === 'contact'
            ? contactAt >= 0
            : u.waiting === 'broken'
              ? broken[u.side === 'attacker' ? 'defender' : 'attacker']
              : u.waiting === 'horse'
                ? units.some((e) => foeOf(u, e) && e.unit === 'cavalry')
                  ? units.some(
                      (e) =>
                        foeOf(u, e) &&
                        e.unit === 'cavalry' &&
                        e.charge >= BATTLE_CUES.horseCharge &&
                        units.some(
                          (f) =>
                            f.side === u.side &&
                            f.n > 0 &&
                            !f.routing &&
                            gap(e, f, cfg) <= BATTLE_CUES.horseRadius,
                        ),
                    )
                  : contactAt >= 0
                : u.waiting === 'late'
                  ? contactAt >= 0 && tick >= contactAt + BATTLE_CUES.lateTicks
                  : u.waiting === 'near'
                    ? nearest <= BATTLE_CUES.nearRadius
                    : units.some(
                        (f) =>
                          f !== u &&
                          f.side === u.side &&
                          cfg.units[f.unit].melee &&
                          (f.routing ||
                            f.morale <= BATTLE_CUES.shakenMorale ||
                            f.n <= f.startN * BATTLE_CUES.shakenShare),
                      );
        if (!called && nearest > BATTLE_CUES.selfDefence && tick < BATTLE_CUES.latest) {
          anchors[i] = { x: u.x, y: u.y, tick };
          continue;
        }
        delete u.waiting;
        const ev: CombatRanksEvent = {
          tick,
          kind: 'go',
          side: u.side,
          actor: i,
          x: Math.round(u.x),
          y: Math.round(u.y),
        };
        tickEvents.push(ev);
        allEvents.push(ev);
      }
      if (u.pincer) {
        // Without room it tries again on the next tick.
        if (u.n >= 2 * cfg.minSquadSize) divide(i, tick, tickEvents);
        else delete u.pincer;
        continue;
      }
      if (tick % cfg.volleyEveryTicks !== 1) continue;
      const seen = anchors[i] as { x: number; y: number; tick: number };
      const inReach = !u.melee && units.some((e) => foeOf(u, e) && gap(u, e, cfg) <= reachOf(u));
      if (
        brain.role[u.unit] === 'healer' ||
        inReach ||
        u.order === 'hold' ||
        typeof u.order === 'object' ||
        engaged(u, units)
      ) {
        stuck[i] = false;
        routes[i] = null;
        anchors[i] = { x: u.x, y: u.y, tick };
        continue;
      }
      const role = brain.role[u.unit];
      if (tick - seen.tick >= 2 * cfg.volleyEveryTicks) {
        const could = (u.speedBase * (tick - seen.tick)) / 10;
        if (tick > 24 && exact(Math.hypot(u.x - seen.x, u.y - seen.y) - could * 0.5) < 0) stuck[i] = true;
        anchors[i] = { x: u.x, y: u.y, tick };
      }
      // A friend is already fighting right in front: no way through there.
      if (
        role !== 'raider' &&
        u.melee &&
        units.some((f) => {
          if (f === u || !f.n || f.routing || f.side !== u.side || !f.melee) return false;
          const d = bearing(u, f);
          return (
            d.front > 0 &&
            gap(u, f, cfg) < 34 &&
            Math.abs(d.side) < (ranksSquadSpan(f.n, f.rows, cfg) + ranksSquadSpan(u.n, u.rows, cfg)) / 2 &&
            engaged(f, units)
          );
        })
      )
        stuck[i] = true;
      if (!stuck[i]) continue;
      // Riders whose way has opened again go straight for their enemy: a detour then only costs time under fire.
      const prey = units[aims[i] as number];
      if (role === 'raider' && prey && foeOf(u, prey) && openLane(u, prey, units, cfg)) {
        stuck[i] = false;
        routes[i] = null;
        continue;
      }
      if (!wingOf[i] && u.n >= brain.split.minMen && brain.split.roles.includes(role)) {
        if (divide(i, tick, tickEvents))
          routes[units.length - 1] = planRoute(units.length - 1, brain.detour[role], tick);
      }
      if (!onItsWay(i, tick)) routes[i] = planRoute(i, brain.detour[role], tick);
    }
  };

  /** What a squad likes or dislikes in an enemy, on top of the distance. */
  const taste = (i: number, a: LiveSquad, j: number, b: LiveSquad, all: readonly LiveSquad[]): number => {
    if (!brain) return 0;
    const own = stuck[i] && (quarry[i] as { foe: number }).foe === j ? -brain.commit : 0;
    return own + likes(i, a, j, b, all, brain);
  };
  const likes = (
    i: number,
    a: LiveSquad,
    j: number,
    b: LiveSquad,
    all: readonly LiveSquad[],
    brain: RanksBrain,
  ): number => {
    if (isShooter(a)) {
      const walled = b.wall && rules.shieldWall.blocks.includes(a.unit) && arcOf(b, a) === 'front';
      return (walled ? brain.clearShot : 0) + (lockedWith(b, a.side, all) ? brain.clearShot : 0);
    }
    if (!a.melee || brain.role[a.unit] === 'raider') return 0;
    const onIt = all.filter(
      (f, k) =>
        k !== i && k !== j && f.n > 0 && !f.routing && f.side === a.side && f.melee && gap(f, b, cfg) <= 14,
    ).length;
    return onIt >= 2 ? brain.crowded : 0;
  };

  /** Moves that come before the fight itself. Returns true when the squad has used its turn. */
  const instinct = (
    i: number,
    a: LiveSquad,
    tick: number,
    all: readonly LiveSquad[],
    steer: (i: number, dx: number, dy: number, step: number, turnRate: number) => number,
    pinned: boolean,
  ): boolean => {
    if (!brain) return false;
    const role = brain.role[a.unit];
    const pull = pullBack[i] as { until: number; x: number; y: number };
    const step = speedOf(a, tick) / 10;
    if (role === 'raider') {
      if (tick >= pull.until) return false;
      (units[i] as LiveSquad).charge = 0;
      movedDist[i] = steer(i, a.x - pull.x || 1, a.y - pull.y || 1, step, 60);
      return true;
    }
    if ((role !== 'shooter' && role !== 'healer') || a.melee || a.waiting || pinned || a.order === 'hold')
      return false;
    if (tick % cfg.volleyEveryTicks === 0) return false;
    const line = all.filter(
      (f) => f.n > 0 && !f.routing && f.side === a.side && f.melee && brain.role[f.unit] !== 'raider',
    );
    const nearest = (p: Spot, list: readonly LiveSquad[]) =>
      list.reduce<LiveSquad | undefined>(
        (best, f) =>
          !best || Math.hypot(f.x - p.x, f.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? f : best,
        undefined,
      );
    const back = a.side === 'attacker' ? 1 : -1;
    // With no line of its own left to get behind, running only wastes shots and draws the battle out.
    const foe = line.length > 0 && all.find((e) => foeOf(a, e) && e.melee && gap(a, e, cfg) < brain.fallBack);
    if (foe) {
      const away = Math.max(1, Math.hypot(a.x - foe.x, a.y - foe.y));
      let gx = (a.x - foe.x) / away;
      let gy = (a.y - foe.y) / away;
      const friend = nearest(a, line);
      if (friend) {
        const reach = Math.max(1, Math.hypot(friend.x - foe.x, friend.y - foe.y));
        const tx = friend.x + ((friend.x - foe.x) / reach) * 62 - a.x;
        const ty = friend.y + ((friend.y - foe.y) / reach) * 62 - a.y;
        const len = Math.max(1, Math.hypot(tx, ty));
        gx += tx / len;
        gy += ty / len;
      }
      movedDist[i] = steer(i, gx, gy, step, 0);
      gaveGround[i] = tick;
      return true;
    }
    // Having given ground it stays there for a while, instead of walking back into the same enemy.
    if (
      tick - (gaveGround[i] as number) < 3 * cfg.volleyEveryTicks &&
      all.some((e) => foeOf(a, e) && e.melee && gap(a, e, cfg) < brain.fallBack * 1.5)
    ) {
      movedDist[i] = 0;
      return true;
    }
    if (role === 'healer' && brain.healerFollows) {
      const hurt = line
        .filter((f) => engaged(f, all))
        .sort((p, q) => p.hp / p.maxHpTotal - q.hp / q.maxHpTotal)[0];
      if (hurt && gap(a, hurt, cfg) > reachOf(a) * 0.6) {
        movedDist[i] = steer(i, hurt.x - a.x, hurt.y + back * 60 - a.y, step, 20);
        return true;
      }
    }
    return false;
  };

  const indices = units.map((_, i) => i);
  let lastTick = 0;

  if (atkSquads.length > 0 && defSquads.length > 0) {
    for (let tick = 1; tick <= cfg.maxTicks; tick++) {
      lastTick = tick;
      const tickEvents: CombatRanksEvent[] = [];
      if (brain) think(tick, tickEvents);
      const tactics: (string | null)[] = units.map(() => null);
      const delta = units.map(() => 0);
      const moraleDelta = units.map(() => 0);
      const shots: [number, number][] = [];

      // Snapshot previous-tick poses for simultaneous targeting/volleys, while next poses update sequentially.
      const prev = units.map((u) => ({ ...u }));

      let defMeleeMaxY = 180;
      let atkMeleeMinY = 360;
      let hasDefMelee = false;
      let hasAtkMelee = false;
      for (const u of prev) {
        if (!u.n || u.routing || !u.melee) continue;
        if (u.side === 'attacker') {
          atkMeleeMinY = hasAtkMelee ? Math.min(atkMeleeMinY, u.y) : u.y;
          hasAtkMelee = true;
        } else {
          defMeleeMaxY = hasDefMelee ? Math.max(defMeleeMaxY, u.y) : u.y;
          hasDefMelee = true;
        }
      }

      const tryPose = (i: number, x: number, y: number, ang: number): boolean => {
        const moving = units[i] as LiveSquad;
        const candidate = { ...moving, x: exact(x), y: exact(y), angle: exact(normAngle(ang)) };
        const hw = ranksSquadWidth(candidate, cfg) / 2;
        const hd = ranksSquadDepth(candidate, cfg) / 2;
        if (
          exact(candidate.x - xMin - hw) < 0 ||
          exact(xMax - hw - candidate.x) < 0 ||
          exact(candidate.y - hd) < 0 ||
          exact(cfg.height - hd - candidate.y) < 0
        ) {
          return false;
        }
        const touches = (other: LiveSquad) => {
          if (other === moving || other.n <= 0 || gap(candidate, other, cfg) >= 1) return false;
          // Two halves of one squad start shoulder to shoulder: they may step apart.
          return !(
            brain &&
            gap(moving, other, cfg) < 1 &&
            Math.hypot(candidate.x - other.x, candidate.y - other.y) >
              Math.hypot(moving.x - other.x, moving.y - other.y) &&
            overlap(candidate, other, cfg) <= Math.max(0, overlap(moving, other, cfg))
          );
        };
        if (units.some(touches)) return false;
        moving.x = candidate.x;
        moving.y = candidate.y;
        moving.angle = candidate.angle;
        return true;
      };

      const safeTurn = (i: number, desired: number, maxStep: number) => {
        const moving = units[i] as LiveSquad;
        const nextAngle = turnToward(moving.angle, desired, maxStep);
        if (nextAngle === moving.angle) return;
        const candidate = { ...moving, angle: nextAngle };
        const x = clamp(
          moving.x,
          xMin + ranksSquadWidth(candidate, cfg) / 2,
          xMax - ranksSquadWidth(candidate, cfg) / 2,
        );
        const y = clamp(
          moving.y,
          ranksSquadDepth(candidate, cfg) / 2,
          cfg.height - ranksSquadDepth(candidate, cfg) / 2,
        );
        tryPose(i, x, y, nextAngle);
      };

      const steer = (i: number, dx: number, dy: number, step: number, turnRate: number): number => {
        const moving = units[i] as LiveSquad;
        const len = Math.hypot(dx, dy);
        if (len < 0.001) return 0;
        if (isRooted(i, tick)) {
          safeTurn(i, normAngle((Math.atan2(dx, -dy) * 180) / Math.PI), turnRate);
          return 0;
        }
        const ux = (dx / len) * step;
        const uy = (dy / len) * step;
        const desired = normAngle((Math.atan2(ux, -uy) * 180) / Math.PI);
        const turned = turnToward(moving.angle, desired, turnRate);
        if (
          tryPose(i, moving.x + ux, moving.y + uy, turned) ||
          tryPose(i, moving.x + ux, moving.y + uy, moving.angle)
        ) {
          lastStep[i] = { x: ux, y: uy, tick };
          return step;
        }
        const bias = facingSign(moving) * (wings[i] as 1 | -1);
        for (const rad of detours) {
          const a = rad * bias;
          const rx = ux * Math.cos(a) - uy * Math.sin(a);
          const ry = ux * Math.sin(a) + uy * Math.cos(a);
          const was = lastStep[i] as { x: number; y: number; tick: number };
          if (
            brain &&
            !moving.routing &&
            tick - was.tick <= 2 * cfg.volleyEveryTicks &&
            rx * was.x + ry * was.y < 0
          ) {
            // Going back on its last step: the way is shut, so it looks for another one instead.
            stuck[i] = true;
            continue;
          }
          const dAng = normAngle((Math.atan2(rx, -ry) * 180) / Math.PI);
          const tAng = turnToward(moving.angle, dAng, turnRate);
          if (
            tryPose(i, moving.x + rx, moving.y + ry, tAng) ||
            tryPose(i, moving.x + rx, moving.y + ry, moving.angle)
          ) {
            lastStep[i] = { x: rx, y: ry, tick };
            return step;
          }
        }
        return 0;
      };

      // Seeded processing order per tick eliminates index-0 movement bias.
      const orderIndices = rng.shuffle(indices);

      for (const i of orderIndices) {
        const a = prev[i] as (typeof prev)[number];
        const moving = units[i] as LiveSquad;
        if (!a.n) continue;

        if (inWaterRanks(a.x, a.y, terrain, cfg)) {
          stats[a.side].waterTicks += 1;
        }

        // Snared by quicksand_sigil: slowed heavily & cannot build charge.
        const snared = a.rootedUntil > tick;

        if (a.routing) {
          tactics[i] = 'rout';
          moving.charge = 0;
          const fleeDir = a.side === 'attacker' ? 1 : -1;
          const step = (speedOf(a, tick) * 1.15) / 10;
          movedDist[i] = steer(i, 0, fleeDir, step, 35);
          const hd = ranksSquadDepth(moving, cfg) / 2;
          if (a.side === 'attacker' ? moving.y >= cfg.height - 8 - hd : moving.y <= 8 + hd) {
            // Routed soldiers that exit the field survive and return home!
            moving.escaped += moving.n;
            moving.n = 0;
            moving.hp = 0;
          }
          continue;
        }

        const pinnedFront = prev.some(
          (e) =>
            e.n > 0 &&
            !e.routing &&
            e.side !== a.side &&
            e.melee &&
            gap(a, e, cfg) <= 14 &&
            arcOf(a, e) === 'front',
        );
        const pinnedAny =
          pinnedFront ||
          prev.some((e) => e.n > 0 && !e.routing && e.side !== a.side && e.melee && gap(a, e, cfg) <= 14);

        const pinnedBySpears =
          pinnedFront &&
          prev.some(
            (e) =>
              e.n > 0 &&
              !e.routing &&
              e.side !== a.side &&
              e.unit === 'halberdier' &&
              gap(a, e, cfg) <= 14 &&
              arcOf(a, e) === 'front',
          );

        if (a.waiting) {
          movedDist[i] = 0;
          moving.charge = 0;
          // Shooters keep shooting from where they stand; everyone else waits.
          if (a.melee) continue;
        }

        let target = -1;
        let best = Infinity;
        const wardIdx = guards[i] ?? -1;
        const ward = wardIdx >= 0 ? prev[wardIdx] : undefined;
        // A guard fights like anyone else until enemy horse threatens its ward.
        const explicitGuard =
          typeof a.order === 'object' &&
          !!ward?.n &&
          !ward.routing &&
          (!rules.guardAlert ||
            prev.some(
              (u) =>
                u.n > 0 &&
                !u.routing &&
                u.side !== a.side &&
                u.unit === 'cavalry' &&
                gap(u, ward, cfg) <= rules.guardAlert,
            ));
        const wanted = wantedBy(a, prev);
        // Raiders: cavalry rides for the enemy backline and does not stop for the line.
        const raid =
          a.unit === 'cavalry' &&
          (!a.order || a.order === 'left' || a.order === 'right') &&
          rules.cavalryRaid !== 'off' &&
          (!wanted || a.target === 'back') &&
          !(rules.cavalryRaid === 'unpinned' ? pinnedAny : pinnedBySpears) &&
          prev.some((u) => u.n > 0 && !u.routing && u.side !== a.side && BACKLINE_UNITS.has(u.unit));
        const flank = a.order === 'left' || a.order === 'right' || raid;
        const auto = !a.order || (typeof a.order === 'object' && !explicitGuard);
        const screening =
          explicitGuard ||
          (!!ward?.n &&
            !ward.routing &&
            !rules.guardAlert &&
            prev.some(
              (u) =>
                u.n > 0 &&
                !u.routing &&
                u.side !== a.side &&
                (u.unit === 'cavalry' || u.unit === 'swordsman'),
            ));
        const lanes = new Set<number>();

        const mirageActiveFor = (u: LiveSquad) =>
          u.relic === 'mirage_veil' &&
          BACKLINE_UNITS.has(u.unit) &&
          tick <= LOADOUT_V12.relics.mirage_veil.untargetableTicks;

        for (let j = 0; j < prev.length; j++) {
          const b = prev[j] as (typeof prev)[number];
          if (!b.n || i === j) continue;
          const distance = gap(a, b, cfg);
          let score = distance;
          if (a.side === b.side) {
            if (a.unit !== 'hakim' || b.routing || distance > reachOf(a)) continue;
            const wound = b.n * b.unitHp - b.hp;
            const moraleGap = 100 - b.morale;
            const burning = b.burnUntil > tick;
            if (wound < 1 && moraleGap < 12 && !burning) continue;
            score = -1000 - wound - moraleGap * 4 - (burning ? 120 : 0);
          } else {
            // Mirage Veil hides enemy backline squads from ranged attacks for the first 4 seconds.
            if (isShooter(a) && mirageActiveFor(b)) continue;
            if (b.routing) score += 420;
            // A raider passes the line by: only backline squads are worth stopping for.
            const passBy = raid && !BACKLINE_UNITS.has(b.unit);
            if (passBy) score += 400;
            if (distance <= reachOf(a) && !b.routing && !passBy)
              score -= 600 + (wanted?.includes(b.unit) ? TARGET_PULL.inReach : 0);
            else if (screening && ward) {
              score =
                gap(ward, b, cfg) +
                distance * (explicitGuard ? 0.1 : 0.3) -
                (b.unit === 'cavalry' || b.unit === 'swordsman' ? 75 : 0);
            } else if (wanted) {
              if (wanted.includes(b.unit)) score -= TARGET_PULL.far;
              if (flank) score -= (wings[i] as 1 | -1) * (b.x - 200) * 0.4;
            } else if (flank) {
              score -= (BACKLINE_UNITS.has(b.unit) ? 320 : 0) + (wings[i] as 1 | -1) * (b.x - 200) * 0.4;
            } else if (auto && a.unit === 'cavalry') {
              if (BACKLINE_UNITS.has(b.unit)) {
                score -= b.unit === 'archer' ? 260 : 220;
                if ((b.x - 200) * (wings[i] as 1 | -1) > 0) score -= 55;
                if (
                  prev.some(
                    (s) =>
                      s.n > 0 &&
                      !s.routing &&
                      s.unit === 'halberdier' &&
                      s.side === b.side &&
                      gap(s, b, cfg) < 65,
                  )
                ) {
                  score += 55;
                }
              }
              if (b.unit === 'halberdier' && distance < 18) score -= 320;
            } else if (auto && a.unit === 'swordsman') {
              if (BACKLINE_UNITS.has(b.unit) && openLane(a, b, prev, cfg)) {
                lanes.add(j);
                score -= 290;
              } else if (b.unit === 'shieldbearer') {
                score -= 45 + 45 * (1 - b.n / b.startN);
              }
            }
            if (brain) score += taste(i, a, j, b, prev);
            const facing = bearing(a, b);
            score -= (28 * facing.front) / Math.max(1, Math.hypot(facing.front, facing.side));
          }
          if (score < best) {
            best = score;
            target = j;
          }
        }

        if (target < 0) {
          movedDist[i] = 0;
          moving.charge = Math.max(0, a.charge - 0.12);
          continue;
        }

        const b = prev[target] as (typeof prev)[number];
        const distance = gap(a, b, cfg);
        if (b.side !== a.side) aims[i] = target;
        if (screening) tactics[i] = 'guard';
        else if (flank || (auto && a.unit === 'cavalry' && BACKLINE_UNITS.has(b.unit))) tactics[i] = 'flank';
        else if (lanes.has(target)) tactics[i] = 'break';
        else if (a.unit === 'swordsman' && b.unit === 'shieldbearer') tactics[i] = 'press';

        const edge = ranksSquadWidth(a, cfg) / 2 + 10;
        const lane = (wings[i] as 1 | -1) < 0 ? xMin + edge : xMax - edge;
        const enemyFrontY = a.side === 'attacker' ? defMeleeMaxY : atkMeleeMinY;
        const pastFront = a.side === 'attacker' ? a.y <= enemyFrontY + 34 : a.y >= enemyFrontY - 34;
        if (
          (flank || tactics[i] === 'flank') &&
          ((Math.abs(a.x - lane) < 34 && pastFront) || distance <= 52)
        ) {
          rounded[i] = true;
        }
        const riding = flank && !rounded[i] && distance > 22 && !pinnedAny;

        if (brain && !snared && instinct(i, a, tick, prev, steer, pinnedAny)) continue;

        // Set spears: stand and face cavalry that is charging in, instead of chasing other targets.
        if (rules.spearSet.radius > 0 && a.unit === 'halberdier' && !pinnedFront) {
          const riderIdx = prev.findIndex(
            (e) =>
              e.n > 0 &&
              !e.routing &&
              e.side !== a.side &&
              e.unit === 'cavalry' &&
              e.charge >= rules.spearSet.minCharge &&
              gap(a, e, cfg) <= rules.spearSet.radius &&
              arcOf(a, e) !== 'rear' &&
              (!brain || ridesAt(e, a)),
          );
          const rider = prev[riderIdx];
          if (rider) {
            movedDist[i] = 0;
            moving.charge = 0;
            safeTurn(
              i,
              normAngle((Math.atan2(rider.x - a.x, -(rider.y - a.y)) * 180) / Math.PI),
              rules.spearSet.turnRate,
            );
            if (tick % cfg.volleyEveryTicks === 0) {
              if (gap(a, rider, cfg) <= reachOf(a)) shots.push([i, riderIdx]);
              else if (distance <= reachOf(a)) shots.push([i, target]);
            }
            continue;
          }
        }

        if (distance <= reachOf(a) && !riding) {
          movedDist[i] = 0;
          const desired = normAngle((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI);
          if (brain && b.side === a.side) {
            // A healer tends whoever needs it without turning to each of them.
          } else if (pinnedFront) safeTurn(i, desired, 4);
          else if (a.order !== 'hold' || arcOf(a, b) !== 'front') safeTurn(i, desired, a.melee ? 14 : 20);
          if (tick % cfg.volleyEveryTicks === 0) {
            shots.push([i, target]);
          }
          continue;
        }

        // A holding squad still steps out to meet an enemy that has come this close.
        if (a.order === 'hold' && !(distance <= rules.holdSally && b.side !== a.side)) {
          movedDist[i] = 0;
          moving.charge = 0;
          if (pinnedAny && !pinnedFront) {
            const desired = normAngle((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI);
            safeTurn(i, desired, 10);
          }
          continue;
        }

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (riding) {
          const targetY =
            a.side === 'attacker' ? Math.min(b.y, enemyFrontY - 8) : Math.max(b.y, enemyFrontY + 8);
          dx = (lane - a.x) * 1.6;
          dy = targetY - a.y;
        } else if (screening && ward && gap(ward, b, cfg) > 55) {
          const range = Math.max(1, Math.hypot(b.x - ward.x, b.y - ward.y));
          const lead = Math.min(76, range * 0.55);
          dx = ward.x + ((b.x - ward.x) * lead) / range - a.x;
          dy = ward.y + ((b.y - ward.y) * lead) / range - a.y;
          if (Math.hypot(dx, dy) < 4) {
            movedDist[i] = 0;
            const desired = normAngle((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI);
            safeTurn(i, desired, 18);
            continue;
          }
        } else if (tactics[i] === 'flank' && !rounded[i] && Math.abs(dy) > 65 && !openLane(a, b, prev, cfg)) {
          dx = (lane - a.x) * 3;
          dy = Math.sign(dy) * Math.min(Math.abs(dy), 95);
        } else if (
          waterSpec &&
          !flank &&
          !inWaterRanks(a.x, a.y, terrain, cfg) &&
          ((a.y < waterSpec.yMin && b.y > waterSpec.yMax) ||
            (a.y > waterSpec.yMax && b.y < waterSpec.yMin)) &&
          (a.x < waterSpec.fordMin + 12 || a.x > waterSpec.fordMax - 12)
        ) {
          const fordX = clamp(a.x, waterSpec.fordMin + 20, waterSpec.fordMax - 20);
          const fordY = a.y < waterSpec.yMin ? waterSpec.yMin + 12 : waterSpec.yMax - 12;
          dx = fordX - a.x;
          dy = fordY - a.y;
        }

        if (a.waiting) continue;
        const way = routes[i];
        if (way?.length) {
          while (way.length > 1 && Math.hypot((way[0] as Spot).x - a.x, (way[0] as Spot).y - a.y) < 9)
            way.shift();
          // There: from here on it goes for the enemy itself.
          if (
            way.length === 1 &&
            Math.hypot((way[0] as Spot).x - a.x, (way[0] as Spot).y - a.y) <= speedOf(a, tick) / 10
          )
            way.pop();
        }
        if (way?.length) {
          dx = (way[0] as Spot).x - a.x;
          dy = (way[0] as Spot).y - a.y;
        }

        const step = speedOf(a, tick) / 10;
        const turnRate = a.unit === 'cavalry' ? 28 : 20;
        const distMoved = steer(i, dx, dy, step, turnRate);
        movedDist[i] = distMoved;

        if (inWaterRanks(moving.x, moving.y, terrain, cfg) || snared) {
          moving.charge = 0;
        } else if (a.unit === 'cavalry' && distMoved >= 2.0 && !pinnedAny) {
          const cap = inTreesRanks(moving.x, terrain, cfg) ? cfg.terrainMods.forestTreeCavChargeCap : 1;
          const rate = terrain === 'plain' ? 0.085 : 0.075;
          moving.charge = Math.min(cap, a.charge + rate);
        } else if (a.unit === 'swordsman' && distMoved >= 1.5 && !pinnedAny) {
          moving.charge = Math.min(0.45, a.charge + 0.04);
        } else if (distMoved < 1) {
          moving.charge = Math.max(0, a.charge - 0.12);
        }

        // Spatial defender traps (quicksand_sigil & oil_rune) trigger on first non-routing attacker entering radius.
        if (
          activeTrap &&
          activeTrap.id !== 'mirror_ward' &&
          a.side === 'attacker' &&
          moving.n > 0 &&
          !moving.routing
        ) {
          const trapRadius =
            activeTrap.id === 'quicksand_sigil'
              ? LOADOUT_V12.traps.quicksand_sigil.triggerRadiusPx
              : LOADOUT_V12.traps.oil_rune.triggerRadiusPx;
          if (Math.hypot(moving.x - activeTrap.x, moving.y - activeTrap.y) <= trapRadius) {
            trapTriggered = activeTrap.id;
            stats.defender.trapHits += 1;
            if (activeTrap.id === 'quicksand_sigil') {
              moving.rootedUntil = tick + LOADOUT_V12.traps.quicksand_sigil.rootTicks;
              moving.charge = 0;
              moraleDelta[i] = (moraleDelta[i] as number) - LOADOUT_V12.traps.quicksand_sigil.moraleDrop;
            } else {
              moving.burnUntil = tick + LOADOUT_V12.traps.oil_rune.burnTicks;
              moving.burnPerVolley = moving.maxHpTotal * LOADOUT_V12.traps.oil_rune.burnHpSharePerVolley;
              moraleDelta[i] = (moraleDelta[i] as number) - LOADOUT_V12.traps.oil_rune.burnMoraleDrop;
            }
            const ev: CombatRanksEvent = {
              tick,
              kind: 'trap',
              trap: activeTrap.id,
              side: 'defender',
              target: i,
              x: Math.round(activeTrap.x),
              y: Math.round(activeTrap.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
            activeTrap = null;
          }
        }
      }

      // Shield walls: standing still while a shooter is in front of the squad.
      if (wallRule.standTicks > 0) {
        for (let i = 0; i < units.length; i++) {
          const u = units[i] as LiveSquad;
          if (u.unit !== 'shieldbearer') continue;
          u.still = !u.routing && (movedDist[i] as number) < wallRule.stillMove ? u.still + 1 : 0;
          const up =
            u.n > 0 &&
            u.still >= wallRule.standTicks &&
            tick >= u.wallDownUntil &&
            tick >= u.breachedUntil &&
            units.some(
              (e) =>
                e.n > 0 &&
                !e.routing &&
                e.side !== u.side &&
                isShooter(e) &&
                wallRule.blocks.includes(e.unit) &&
                gap(u, e, cfg) <= reachOf(e) + wallRule.threatSlack &&
                arcOf(u, e) === 'front',
            );
          if (up && !u.wall) {
            const ev: CombatRanksEvent = {
              tick,
              kind: 'shieldwall',
              side: u.side,
              actor: i,
              x: Math.round(u.x),
              y: Math.round(u.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }
          u.wall = up;
        }
      }
      // Snapshot so that every volley of this tick sees the same walls.
      const walls = units.filter((u) => u.wall && u.n > 0).map((u) => ({ ...u }));

      // Apply ongoing oil_rune burn ticks on volley cadence.
      if (tick % cfg.volleyEveryTicks === 0) {
        for (let i = 0; i < units.length; i++) {
          const u = units[i] as LiveSquad;
          if (u.n > 0 && u.burnUntil > tick && u.burnPerVolley > 0) {
            delta[i] = (delta[i] as number) + u.burnPerVolley;
            totalDamage.defender += u.burnPerVolley;
          }
        }
      }

      if (drums && !drumsHeard) {
        drumsHeard = true;
        const ev: CombatRanksEvent = { tick, kind: 'prep', prep: 'war_drums', side: 'attacker' };
        tickEvents.push(ev);
        allEvents.push(ev);
      }
      if (storm && tick === 1) {
        const ev: CombatRanksEvent = { tick, kind: 'buff', buff: 'sandstorm', side: 'attacker' };
        tickEvents.push(ev);
        allEvents.push(ev);
      }
      // The defender's paid trap: the first attacker in it sets it off (for the stakes, the first rider).
      if (trap && trapId) {
        const steps = (u: LiveSquad) =>
          u.side === 'attacker' &&
          u.n > 0 &&
          !u.routing &&
          (trapId !== 'wood_stakes' || u.unit === 'cavalry') &&
          inTrap(u);
        const first = trapAtTick < 0 ? units.findIndex(steps) : -1;
        if (first >= 0) {
          trapAtTick = tick;
          stats.defender.trapHits += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'kittrap',
            kitTrap: trapId,
            side: 'defender',
            target: first,
            x: Math.round(trapAt.x),
            y: Math.round(trapAt.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
          if (prep === 'trap_guard') {
            const guard: CombatRanksEvent = { ...ev, kind: 'prep', prep, side: 'attacker' };
            tickEvents.push(guard);
            allEvents.push(guard);
          }
          if (trapId === 'sand_pit') {
            const caught = units[first] as LiveSquad;
            caught.charge = 0;
            rootedUntil.set(first, tick + Math.round(pit.ticks * trapShare));
            moraleDelta[first] = (moraleDelta[first] as number) - pit.morale * trapShare;
          }
        }
        if (trapId === 'wood_stakes' && trapAtTick >= 0) {
          units.forEach((u, i) => {
            if (!steps(u)) return;
            u.charge *= 1 - trapShare;
            if (staked.has(i)) return;
            staked.add(i);
            const hurt = Math.min(u.hp, u.maxHpTotal * stakes.hpShare * trapShare);
            delta[i] = (delta[i] as number) + hurt;
            moraleDelta[i] = (moraleDelta[i] as number) - stakes.morale * trapShare;
            burned.attacker += hurt / u.unitHp;
            totalDamage.defender += hurt;
          });
        }
        if (
          trapId === 'fire_trench' &&
          trapAtTick >= 0 &&
          tick < trapAtTick + trench.ticks &&
          tick % cfg.volleyEveryTicks === 0
        ) {
          units.forEach((u, i) => {
            if (u.n <= 0 || !inTrap(u)) return;
            const share = u.side === 'attacker' ? trapShare : 1;
            const burn = Math.min(u.hp, u.maxHpTotal * trench.hpSharePerVolley * share);
            delta[i] = (delta[i] as number) + burn;
            moraleDelta[i] = (moraleDelta[i] as number) - trench.moralePerVolley * share;
            u.burnUntil = Math.max(u.burnUntil, tick + cfg.volleyEveryTicks);
            burned[u.side] += burn / u.unitHp;
            if (u.side === 'attacker') totalDamage.defender += burn;
          });
        }
      }

      // Resolve volleys & heals simultaneously with ±4% seeded variance.
      const threats = units.map(() => new Set<string>());
      for (const [i, j] of shots) {
        const a = prev[i] as (typeof prev)[number];
        const b = prev[j] as (typeof prev)[number];
        const nextA = units[i] as LiveSquad;
        const nextB = units[j] as LiveSquad;
        if (!a.n || !b.n || a.routing) continue;

        if (a.side === b.side) {
          const healBoost = terrain === 'plain' ? cfg.terrainMods.plainHealBoost : 1;
          const healAmt = cfg.combat.volleyScale * a.n * a.healPerMan * healBoost;
          delta[j] = (delta[j] as number) - healAmt;
          moraleDelta[j] = (moraleDelta[j] as number) + (cfg.units.hakim.moraleHeal ?? 14) * healBoost;
          healingDone[a.side] += healAmt;
          // Hakim cleanses oil_rune burn on heal!
          if (nextB.burnUntil > tick) {
            nextB.burnUntil = 0;
            nextB.burnPerVolley = 0;
          }
          continue;
        }

        const shooting = isShooter(a);
        // Sandstorm: no missile finds the attacker's army, and its own archers cannot see either.
        if (storm && shooting && tick <= storm.ticks && (a.side === 'defender' || a.unit === 'archer')) {
          if (a.side === 'defender') stormBlocked += 1;
          continue;
        }
        let dry = false;
        if (shooting && nextA.ammo !== Infinity) {
          nextA.ammo -= 1;
          dry = nextA.ammo <= 0;
        }
        const variance = 1 + (rng.next() * 2 - 1) * cfg.seedVariance;
        const arc = arcOf(b, a);
        const d = bearing(b, a);
        (threats[j] as Set<string>).add(
          arc === 'rear' ? 'rear' : arc === 'flank' ? (d.side > 0 ? 'right' : 'left') : 'front',
        );

        const pinned =
          !a.melee &&
          prev.some((e) => e.n > 0 && !e.routing && e.side !== a.side && e.melee && gap(a, e, cfg) <= 14);
        const chargeVal = a.charge;
        const facing = bearing(b, a);
        const faced =
          arc === 'front' ||
          (rules.braceArc === 'notRear' && arc !== 'rear') ||
          (rules.braceArc === 'frontage' &&
            facing.front > 0 &&
            Math.abs(facing.side) <= ranksSquadSpan(b.n, b.rows, cfg) / 2 + b.reachBase);
        const braced =
          a.unit === 'cavalry' &&
          chargeVal >= cfg.combat.chargeMin &&
          b.unit === 'halberdier' &&
          !b.routing &&
          tick >= b.breachedUntil &&
          faced &&
          (movedDist[j] as number) < rules.braceMaxMove;

        // Mirror Ward trap: reflects first attacker ranged/oil volley hitting any defender squad.
        if (activeTrap?.id === 'mirror_ward' && a.side === 'attacker' && b.side === 'defender' && shooting) {
          const emberBoost = nextA.emberCharges > 0;
          if (emberBoost) nextA.emberCharges -= 1;
          const { damage: rawDmg } = hitTacticalRanks(a, b, { pinned, charge: 0, terrain, cfg, emberBoost });
          const reflected =
            cfg.combat.volleyScale * rawDmg * variance * LOADOUT_V12.traps.mirror_ward.reflectShare;
          delta[i] = (delta[i] as number) + reflected;
          totalDamage.defender += reflected;
          trapTriggered = 'mirror_ward';
          stats.defender.trapHits += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'trap',
            trap: 'mirror_ward',
            side: 'defender',
            actor: j,
            target: i,
            x: Math.round(b.x),
            y: Math.round(b.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
          activeTrap = null;
          if (dry) drawKnives(i, tick, tickEvents);
          continue;
        }

        // Mirror shield: from the first missile, the whole defending army sends missiles back.
        if (mirror && shooting && b.side === 'defender') {
          if (mirrorUntil < 0) {
            mirrorUntil = tick + mirror.ticks;
            const ev: CombatRanksEvent = {
              tick,
              kind: 'buff',
              buff: 'mirror_shield',
              side: 'defender',
              x: Math.round(b.x),
              y: Math.round(b.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }
          if (tick < mirrorUntil) {
            const { damage } = hitTacticalRanks(a, b, { pinned, charge: 0, terrain, cfg });
            const back = cfg.combat.volleyScale * damage * variance * mirror.reflectShare;
            delta[i] = (delta[i] as number) + back;
            totalDamage.defender += back;
            reflectedDamage += back / nextA.unitHp;
            if (dry) drawKnives(i, tick, tickEvents);
            continue;
          }
        }

        const emberBoost = nextA.emberCharges > 0;
        if (emberBoost) nextA.emberCharges -= 1;

        if (braced) {
          const { damage: cavDmg } = hitTacticalRanks(a, b, {
            charge: 0,
            braced: true,
            faced,
            terrain,
            cfg,
            emberBoost,
          });
          const { damage: spearDmg } = hitTacticalRanks(b, a, { charge: 0, terrain, cfg });
          const dToSpear = cfg.combat.volleyScale * cavDmg * variance;
          const dToCav = cfg.combat.volleyScale * spearDmg * cfg.combat.bracedSpearCounterMult * variance;
          delta[j] = (delta[j] as number) + dToSpear;
          delta[i] = (delta[i] as number) + dToCav;
          totalDamage[a.side] += dToSpear;
          totalDamage[b.side] += dToCav;
          moraleDelta[i] = (moraleDelta[i] as number) - cfg.combat.bracedCavMoraleLoss;
          nextA.charge = 0;
          stats[b.side].braces += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'brace',
            side: b.side,
            actor: j,
            target: i,
            x: Math.round((a.x + b.x) / 2),
            y: Math.round((a.y + b.y) / 2),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        } else {
          let breached = tick < b.breachedUntil;
          if (
            rules.breachTicks > 0 &&
            !breached &&
            a.unit === 'swordsman' &&
            chargeVal >= cfg.combat.chargeMin &&
            (b.unit === 'shieldbearer' || b.unit === 'halberdier') &&
            !b.routing
          ) {
            breached = true;
            if (tick >= nextB.breachedUntil) {
              nextB.breachedUntil = tick + rules.breachTicks;
              nextB.wall = false;
              const ev: CombatRanksEvent = {
                tick,
                kind: 'breach',
                side: a.side,
                actor: i,
                target: j,
                x: Math.round(b.x),
                y: Math.round(b.y),
              };
              tickEvents.push(ev);
              allEvents.push(ev);
            }
          }
          // A flank or rear strike breaks the wall.
          if (a.melee && arc !== 'front' && b.unit === 'shieldbearer') {
            nextB.wallDownUntil = tick + wallRule.breakTicks;
            nextB.wall = false;
          }
          const { damage: rawDmg, treeCovered } = hitTacticalRanks(a, b, {
            pinned,
            charge: chargeVal,
            terrain,
            cfg,
            emberBoost,
            breached,
          });
          if (treeCovered) stats[b.side].treeCoverShots += 1;
          let ranged = 1;
          if (drums && !shooting && a.side === 'attacker' && tick < drums.strikeTicks)
            ranged = drums.strikeMult;
          if (shooting && j === surprise) ranged *= BATTLE_KIT.ambush.arrowMult;
          if (shooting) {
            const falloff = rules.rangeFalloff;
            if (falloff.minMult < 1) {
              const far = clamp(
                (gap(a, b, cfg) / reachOf(a) - falloff.startShare) / (1 - falloff.startShare),
                0,
                1,
              );
              ranged *= 1 - (1 - falloff.minMult) * far;
            }
            const locked = lockedWith(b, a.side, prev);
            if (locked) ranged *= rules.meleeLockMult;
            let shielded = false;
            if (wallRule.blocks.includes(a.unit)) {
              if (arc === 'front' && walls.some((w) => w.id === b.id)) {
                ranged *= wallRule.selfMult;
                shielded = true;
              } else if (walls.some((w) => covers(w, a, b))) {
                ranged *= wallRule.coverMult;
                shielded = true;
              }
            }
            if (
              rules.aimed.cooldownTicks > 0 &&
              a.unit === 'archer' &&
              tick >= a.aimedReadyAt &&
              !pinned &&
              !locked &&
              !shielded &&
              !treeCovered &&
              !b.routing
            ) {
              ranged *= rules.aimed.mult;
              nextA.aimedReadyAt = tick + rules.aimed.cooldownTicks;
              const ev: CombatRanksEvent = {
                tick,
                kind: 'aimed',
                side: a.side,
                actor: i,
                target: j,
                x: Math.round(b.x),
                y: Math.round(b.y),
              };
              tickEvents.push(ev);
              allEvents.push(ev);
            }
          }
          const dealt = cfg.combat.volleyScale * rawDmg * variance * ranged;
          delta[j] = (delta[j] as number) + dealt;
          totalDamage[a.side] += dealt;

          // The hidden squad's first strike: nobody saw it coming.
          if (i === surprise && !b.routing) {
            surprise = -1;
            const { shock, maxMen } = BATTLE_KIT.ambush;
            moraleDelta[j] = (moraleDelta[j] as number) - shock * Math.min(1, a.n / maxMen);
            const ev: CombatRanksEvent = {
              tick,
              kind: 'surprise',
              side: a.side,
              actor: i,
              target: j,
              x: Math.round(b.x),
              y: Math.round(b.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }

          if (chargeVal >= cfg.combat.chargeMin && (a.unit === 'cavalry' || a.unit === 'swordsman')) {
            nextA.charge = 0;
            if (
              brain?.role[a.unit] === 'raider' &&
              (charges[i] as number) < brain.recharge.times &&
              b.morale >= brain.recharge.minTargetMorale
            ) {
              charges[i] = (charges[i] as number) + 1;
              pullBack[i] = { until: tick + brain.recharge.ticks, x: b.x, y: b.y };
            }
            const baseShock =
              a.unit === 'cavalry'
                ? arc !== 'front' || !cfg.units[b.unit].melee
                  ? cfg.combat.cavShockFlankOrSoft
                  : cfg.combat.cavShockFront
                : cfg.combat.axeShock;
            let shock = baseShock * (emberBoost ? LOADOUT_V12.relics.ember_banner.firstStrikeMult : 1);
            // Ground that blunts a type blunts its impact too.
            shock *= rules.terrainDamage[terrain]?.[a.unit] ?? 1;
            if (b.relic === 'iron_tether' && INFANTRY_UNITS.has(b.unit)) {
              shock *= LOADOUT_V12.relics.iron_tether.chargeMoraleShockMult;
            }
            moraleDelta[j] = (moraleDelta[j] as number) - shock;
            if (a.unit === 'cavalry') {
              stats[a.side].charges += 1;
              const ev: CombatRanksEvent = {
                tick,
                kind: 'charge',
                side: a.side,
                actor: i,
                target: j,
                x: Math.round((a.x + b.x) / 2),
                y: Math.round((a.y + b.y) / 2),
              };
              tickEvents.push(ev);
              allEvents.push(ev);
            }
          } else if (a.melee && (arc === 'rear' || arc === 'flank')) {
            if (arc === 'rear') stats[a.side].rears += 1;
            else stats[a.side].flanks += 1;
            const ev: CombatRanksEvent = {
              tick,
              kind: arc,
              side: a.side,
              actor: i,
              target: j,
              x: Math.round((a.x + b.x) / 2),
              y: Math.round((a.y + b.y) / 2),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }
          if (a.unit === 'sapper' && shooting && b.n >= cfg.combat.oilMoraleMinEnemies) {
            moraleDelta[j] = (moraleDelta[j] as number) - cfg.combat.oilMoraleDrop;
          }
        }
        if (dry) drawKnives(i, tick, tickEvents);
        // Horsemen among the shooters: they drop their missiles.
        if (rules.cavalryOverrun && a.unit === 'cavalry' && !braced && isShooter(b)) {
          const burst = rules.potBurst;
          if (
            burst.share > 0 &&
            b.unit === 'sapper' &&
            chargeVal >= cfg.combat.chargeMin &&
            isShooter(units[j] as LiveSquad)
          ) {
            const burnt = burst.share * b.startN * b.unitHp;
            delta[j] = (delta[j] as number) + burnt;
            totalDamage[a.side] += burnt;
            moraleDelta[j] = (moraleDelta[j] as number) - burst.morale;
            const ev: CombatRanksEvent = {
              tick,
              kind: 'potburst',
              side: a.side,
              actor: i,
              target: j,
              x: Math.round(b.x),
              y: Math.round(b.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }
          drawKnives(j, tick, tickEvents);
        }
      }

      // Zone of control: a charge riding past a standing wall of points is caught.
      if (tick % cfg.volleyEveryTicks === 0) {
        for (let k = 0; k < units.length; k++) {
          const zone = rules.zone[(units[k] as LiveSquad).unit];
          const guard = prev[k] as (typeof prev)[number];
          if (!zone || !guard.n || guard.routing || tick < guard.breachedUntil) continue;
          if ((movedDist[k] as number) >= rules.braceMaxMove) continue;
          const i = prev.findIndex(
            (e, idx) =>
              e.n > 0 &&
              !e.routing &&
              e.side !== guard.side &&
              e.unit === 'cavalry' &&
              e.charge >= cfg.combat.chargeMin &&
              (units[idx] as LiveSquad).charge > 0 &&
              gap(guard, e, cfg) <= zone.radius &&
              arcOf(guard, e) !== 'rear' &&
              // A rider already charging this squad is settled by the volley below.
              !shots.some(([from, to]) => from === idx && to === k),
          );
          if (i < 0) continue;
          const rider = prev[i] as (typeof prev)[number];
          const { damage } = hitTacticalRanks(guard, rider, { charge: 0, terrain, cfg });
          const dealt = cfg.combat.volleyScale * damage * zone.mult;
          delta[i] = (delta[i] as number) + dealt;
          totalDamage[guard.side] += dealt;
          moraleDelta[i] = (moraleDelta[i] as number) - cfg.combat.bracedCavMoraleLoss * zone.mult;
          (units[i] as LiveSquad).charge = 0;
          stats[guard.side].braces += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'brace',
            side: guard.side,
            actor: k,
            target: i,
            x: Math.round((guard.x + rider.x) / 2),
            y: Math.round((guard.y + rider.y) / 2),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        }
      }

      // Apply casualties & morale checks simultaneously.
      const newlyRouted: number[] = [];
      for (let i = 0; i < units.length; i++) {
        const a = units[i] as LiveSquad;
        if (!a.n) continue;
        const priorN = (prev[i] as (typeof prev)[number]).n;
        const priorMorale = (prev[i] as (typeof prev)[number]).morale;
        a.hp = clamp(a.hp - (delta[i] as number), 0, a.n * a.unitHp);
        a.n = Math.ceil(a.hp / a.unitHp);
        if (a.n <= 0) {
          a.n = 0;
          a.hp = 0;
          a.routing = false;
          continue;
        }
        if (tick % cfg.volleyEveryTicks === 0) {
          const tSet = threats[i] as Set<string>;
          const flanked = tSet.has('rear') || tSet.has('left') || tSet.has('right') || tSet.size > 1;
          const lossShock = ((flanked ? 95 : 58) * (priorN - a.n)) / a.startN;
          let dirPressure =
            (tSet.size > 1 ? 22 : 0) +
            (tSet.has('rear') ? 32 : tSet.has('left') || tSet.has('right') ? 18 : 0);
          // Iron Tether relic reduces flank/rear directional morale shock on infantry by 50%.
          if (a.relic === 'iron_tether' && INFANTRY_UNITS.has(a.unit)) {
            dirPressure *= LOADOUT_V12.relics.iron_tether.flankMoraleShockMult;
          }
          const fortMult = a.side === 'defender' ? defenderFortMult : 1;
          const resilience =
            (1 -
              cfg.combat.depthMoraleResiliencePerRank *
                Math.min(cfg.combat.depthMoraleMaxExtraRanks, a.rows - 1)) *
            (a.unit === 'shieldbearer' ? cfg.combat.shieldMoraleResilience : 1) *
            fortMult;
          const extraLoss = Math.max(0, -(moraleDelta[i] as number));
          const { startTick, moraleStep, lossWeight } = rules.fatigue;
          const tired = startTick > 0 && tick >= startTick;
          // Fatigue follows one rule for both sides: no fort, depth or relic reduces it.
          const fatigue = tired
            ? (Math.floor((tick - startTick) / cfg.volleyEveryTicks) + 1) *
              moraleStep *
              (1 + lossWeight * (1 - a.n / a.startN))
            : 0;
          const moraleLoss =
            ((lossShock + dirPressure + extraLoss) * resilience + fatigue) *
            (rules.moraleLossMult[a.unit] ?? 1) *
            (rules.terrainMorale[terrain]?.[a.unit] ?? 1);
          // Once exhausted, neither rest nor healing lifts morale.
          const moraleGain = tired
            ? 0
            : Math.max(0, moraleDelta[i] as number) + (tSet.size === 0 ? (a.routing ? 10 : 14) : 0);
          a.morale = clamp(priorMorale - moraleLoss + moraleGain, isHeld(i, tick) ? 1 : 0, 100);

          if (!a.routing && a.morale <= 0) {
            a.routing = true;
            a.charge = 0;
            newlyRouted.push(i);
            stats[a.side].routs += 1;
            const ev: CombatRanksEvent = {
              tick,
              kind: 'rout',
              side: a.side,
              actor: i,
              x: Math.round(a.x),
              y: Math.round(a.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          } else if (
            a.routing &&
            !a.rallied &&
            tSet.size === 0 &&
            a.morale >= cfg.combat.rallyMoraleThreshold &&
            a.n >= Math.ceil(a.startN * cfg.combat.rallyMinSizeShare)
          ) {
            a.routing = false;
            a.rallied = true;
            stats[a.side].rallies += 1;
            const ev: CombatRanksEvent = {
              tick,
              kind: 'rally',
              side: a.side,
              actor: i,
              x: Math.round(a.x),
              y: Math.round(a.y),
            };
            tickEvents.push(ev);
            allEvents.push(ev);
          }
        }
        a.rows = Math.min(a.rows, Math.max(1, a.n));
        a.x = clamp(a.x, xMin + ranksSquadWidth(a, cfg) / 2, xMax - ranksSquadWidth(a, cfg) / 2);
        a.y = clamp(a.y, ranksSquadDepth(a, cfg) / 2, cfg.height - ranksSquadDepth(a, cfg) / 2);
      }

      // Chain rout: nearby allies take morale shock when a comrade breaks.
      for (const r of newlyRouted) {
        const broken = units[r] as LiveSquad;
        for (let k = 0; k < units.length; k++) {
          const other = units[k] as LiveSquad;
          if (k === r || !other.n || other.routing || other.side !== broken.side) continue;
          if (Math.hypot(other.x - broken.x, other.y - broken.y) <= cfg.combat.chainRoutRadius) {
            const fortMult = other.side === 'defender' ? defenderFortMult : 1;
            other.morale = Math.max(0, other.morale - cfg.combat.chainRoutMoraleLoss * fortMult);
            if (isHeld(k, tick)) other.morale = Math.max(1, other.morale);
            if (other.morale <= 0) {
              other.routing = true;
              other.charge = 0;
              stats[other.side].routs += 1;
              const ev: CombatRanksEvent = {
                tick,
                kind: 'rout',
                side: other.side,
                actor: k,
                x: Math.round(other.x),
                y: Math.round(other.y),
              };
              tickEvents.push(ev);
              allEvents.push(ev);
            }
          }
        }
      }

      // Rally banner: the first of the attacker's squads to run turns back, once.
      if (banner) {
        const fled = units.find((u, i) => u.side === 'attacker' && u.n > 0 && u.routing && !prev[i]?.routing);
        if (fled) {
          fled.routing = false;
          fled.morale = banner.morale;
          const held = units.indexOf(fled);
          heldUntil.set(held, tick + banner.holdTicks);
          banner = null;
          stats.attacker.rallies += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'rally',
            prep: 'rally_banner',
            side: 'attacker',
            actor: held,
            x: Math.round(fled.x),
            y: Math.round(fled.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        }
      }

      // Steadfast: the first of the defender's squads to break stands and fights on, without leaving its place.
      if (steadfast) {
        const broke = units.findIndex(
          (u, i) => u.side === 'defender' && u.n > 0 && u.routing && !prev[i]?.routing,
        );
        if (broke >= 0) {
          const u = units[broke] as LiveSquad;
          u.routing = false;
          u.morale = steadfast.morale;
          heldUntil.set(broke, tick + steadfast.ticks);
          rootedUntil.set(broke, tick + steadfast.ticks);
          steadfast = null;
          stats.defender.rallies += 1;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'buff',
            buff: 'steadfast',
            side: 'defender',
            target: broke,
            x: Math.round(u.x),
            y: Math.round(u.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        }
      }

      // Both armies breaking at once: the side with more health left holds the field.
      if (rules.tieByHpShare && !units.some((u) => u.n > 0 && !u.routing)) holdTheField(tick, tickEvents);

      // Victory call: an enemy squad broke, so the nearest friend is called on.
      if (call) {
        const broke = units.flatMap((u, i) => {
          const before = prev[i];
          return before && before.n > 0 && !before.routing && (u.n <= 0 || u.routing) ? [u] : [];
        });
        const won = broke.filter((u) => u.side === 'defender');
        for (const fallen of won) {
          const near = units
            .filter((u) => u.side === 'attacker' && u.n > 0 && !u.routing)
            .sort(
              (a, b) =>
                Math.hypot(a.x - fallen.x, a.y - fallen.y) - Math.hypot(b.x - fallen.x, b.y - fallen.y) ||
                a.id - b.id,
            )[0];
          if (!near) break;
          victoryCalls += 1;
          const strength = callWeak ? call.weakShare : 1;
          called.set(near.id, { until: tick + call.ticks, speed: 1 + (call.speedMult - 1) * strength });
          near.morale = Math.min(100, near.morale + call.morale * strength);
          const ev: CombatRanksEvent = {
            tick,
            kind: 'buff',
            buff: 'victory_call',
            side: 'attacker',
            target: near.id,
            x: Math.round(near.x),
            y: Math.round(near.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        }
        const lost = broke.find((u) => u.side === 'attacker');
        if (lost && !victoryCalls && !callWeak) {
          callWeak = true;
          const ev: CombatRanksEvent = {
            tick,
            kind: 'buffoff',
            buff: 'victory_call',
            side: 'attacker',
            x: Math.round(lost.x),
            y: Math.round(lost.y),
          };
          tickEvents.push(ev);
          allEvents.push(ev);
        }
      }

      const atkUp = units.some((u) => u.side === 'attacker' && u.n > 0 && !u.routing);
      const defUp = units.some((u) => u.side === 'defender' && u.n > 0 && !u.routing);
      const ending = !atkUp || !defUp || tick === cfg.maxTicks;

      if (ending || tick % cfg.frameSampleTicks === 0 || shots.length > 0 || tickEvents.length > 0) {
        frames.push({
          tick,
          squads: units.map((u) => quantizeSquad(u, tick, cfg)),
          ...(shots.length ? { shots } : {}),
          ...(tickEvents.length ? { events: tickEvents } : {}),
        });
      }

      if (!atkUp || !defUp) break;
    }
  }

  // Squads born in the battle stand empty in the frames before their birth.
  const padded = frames.map((f) =>
    f.squads.length === units.length
      ? f
      : {
          ...f,
          squads: units.map((_, i): CombatRanksFrameSquad => {
            const own = f.squads[i];
            if (own) return own;
            const s = logSquads[i] as CombatRanksLogSquad;
            return [s.x, s.y, 0, s.startRows, s.angle, 100, 0];
          }),
        },
  );

  // Never came in: those soldiers go home unharmed, and cannot hold a field their army has lost.
  if (hidden) {
    const home = hiddenSquad(hidden);
    home.routing = !atkSquads.some((u) => u.n > 0 && !u.routing);
    atkSquads.push(home);
  }
  const atkBuilt = buildSideResult(atkSquads);
  const defBuilt = buildSideResult(defSquads);

  let winner: V6xSideId;
  let reason: 'wiped' | 'timeout';
  if (atkBuilt.standing > 0 && defBuilt.standing === 0) {
    winner = 'attacker';
    reason = 'wiped';
  } else if (defBuilt.standing > 0 && atkBuilt.standing === 0) {
    winner = 'defender';
    reason = 'wiped';
  } else if (atkBuilt.standing === 0 && defBuilt.standing === 0) {
    winner = rules.tieByHpShare ? healthier(atkBuilt.result.hpShare, defBuilt.result.hpShare) : 'defender';
    reason = 'wiped';
  } else {
    reason = 'timeout';
    // Timeout winner: higher remaining HP share of STANDING soldiers (tie goes to defender).
    winner = atkBuilt.standingHpShare > defBuilt.standingHpShare ? 'attacker' : 'defender';
  }

  const makeBreakdown = (
    side: V6xSideId,
    built: ReturnType<typeof buildSideResult>,
  ): CombatRanksSideBreakdown => ({
    ...stats[side],
    standing: built.standing,
    routedSurvivors: built.routedSurvivors,
    killed: built.killed,
  });

  const summary: CombatRanksResult = {
    winner,
    reason,
    durationMs: lastTick * cfg.tickMs,
    attacker: atkBuilt.result,
    defender: defBuilt.result,
    totalDamage: {
      attacker: Math.round(totalDamage.attacker),
      defender: Math.round(totalDamage.defender),
    },
    healingDone: {
      attacker: Math.round(healingDone.attacker),
      defender: Math.round(healingDone.defender),
    },
    breakdown: {
      attacker: makeBreakdown('attacker', atkBuilt),
      defender: makeBreakdown('defender', defBuilt),
    },
    ...(trapTriggered ? { trapTriggered } : {}),
    ...(kit
      ? {
          kit: {
            victoryCalls,
            reflected: Math.round(reflectedDamage),
            stormBlocked,
            burned: { attacker: Math.round(burned.attacker), defender: Math.round(burned.defender) },
          },
        }
      : {}),
  };

  const log: CombatRanksLog = {
    sim_version: cfg.simVersion,
    terrain,
    width: cfg.width,
    height: cfg.height,
    defenderFortLevel: fortLevel,
    squads: logSquads,
    frames: padded,
    events: allEvents,
    summary,
    ...(loadout && (loadout.attackerRelic || loadout.defenderRelic || loadout.defenderTrap)
      ? { loadout }
      : {}),
    ...(kit ? { kit } : {}),
  };

  const alliedLeft = (side: V6xSideId, list: readonly CombatRanksSquadInput[]) => {
    const index = list.findIndex((s) => s.allied);
    if (index < 0) return {};
    const left = units
      .filter((u) => u.side === side && u.inputIndex === index)
      // A divided squad can round up to one man too many: count as `lost` does, never above its start.
      .reduce((n, u) => n + Math.min(u.startN, u.n + u.escaped), 0);
    return { [side]: left };
  };
  const allied = { ...alliedLeft('attacker', attackerIn), ...alliedLeft('defender', defenderIn) };
  return { result: summary, log, ...(Object.keys(allied).length ? { allied } : {}) };
}

const TARGET_NAME: Readonly<Record<RanksTarget, string>> = {
  back: 'للصف الخلفي',
  horse: 'للفرسان',
  front: 'للصف الأمامي',
};

/** What became of the squads that were given a cue or told to divide: only recorded facts. */
function planOutcome(log: CombatRanksLog, side: V6xSideId): string[] {
  const lines: { text: string; weight: number }[] = [];
  log.squads.forEach((s, i) => {
    if (s.side !== side || (s.born && !s.ambush) || (!s.cue && !s.pincer)) return;
    const name = V6_UNIT_NAMES[s.unit].nameAr;
    const mine = new Set([i, ...log.squads.filter((h) => h.born?.from === i).map((h) => h.id)]);
    const own = log.events.filter((e) => e.actor !== undefined && mine.has(e.actor));
    const go = s.cue ? own.find((e) => e.kind === 'go') : undefined;
    const sides = own.filter((e) => e.kind === 'flank' || e.kind === 'rear' || e.kind === 'charge').length;
    const struck = log.frames.some((f) =>
      f.shots?.some(([from]) => mine.has(from) && (!go || f.tick >= go.tick)),
    );
    const at = go ? `${name} اتحرك في الثانية ${Math.round(go.tick / 10)}` : name;
    // Its last rout had no rally after it: these men ran, they were not all cut down.
    const broke = [...mine].some(
      (k) =>
        log.events.filter((e) => e.actor === k && (e.kind === 'rout' || e.kind === 'rally')).at(-1)?.kind ===
        'rout',
    );
    const fell = [...mine].every((k) => (log.frames.at(-1)?.squads[k]?.[2] ?? 0) === 0);
    if (s.cue && !go) {
      const end = broke
        ? 'انهار وهرب وهو لسه مستني'
        : fell
          ? 'اتقتل وهو لسه مستني'
          : 'فضل مستني لحد ما المعركة خلصت';
      lines.push({ text: `${name} ${end}`, weight: 90 });
    } else if (sides) lines.push({ text: `${at} وضرب من الجنب والخلف ${sides} مرات`, weight: 50 + sides });
    else if (struck) lines.push({ text: `${at} وضرب من قدام بس`, weight: 10 });
    else {
      const end = broke ? 'وانهار وهرب قبل ما يضرب' : fell ? 'واتقتل قبل ما يوصل' : 'ومالحقش يضرب';
      lines.push({ text: `${at} ${end}`, weight: 80 });
    }
  });
  log.squads.forEach((s, i) => {
    if (s.side !== side || !s.target || (s.born && !s.ambush)) return;
    const group = RANKS_TARGETS[s.target];
    const isMark = (k: number) => {
      const e = log.squads[k];
      return !!e && e.side !== side && group.includes(e.unit);
    };
    const name = V6_UNIT_NAMES[s.unit].nameAr;
    const goal = TARGET_NAME[s.target];
    if (!log.squads.some((_, k) => isMark(k))) {
      lines.push({ text: `${name} كان رايح ${goal}، ومالقاش، فقاتل عادي`, weight: 85 });
      return;
    }
    const mine = new Set([i, ...log.squads.filter((h) => h.born?.from === i).map((h) => h.id)]);
    const first = log.frames.find((f) => f.shots?.some(([from, to]) => mine.has(from) && isMark(to)));
    lines.push(
      first
        ? { text: `${name} وصل ${goal} في الثانية ${Math.round(first.tick / 10)}`, weight: 60 }
        : { text: `${name} ماوصلش ${goal}`, weight: 82 },
    );
  });
  return lines
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2)
    .map((l) => l.text);
}

/**
 * Pure factual Egyptian Arabic reasons from a Tactical Ranks log ("ليه كسبت / ليه خسرت").
 * Strictly observed counts/events from the stored log — zero advice or speculation.
 */
/**
 * The log as one side may see it: what the other side brought and never used stays hidden (its trap is still in the
 * ground for the next battle). `null` is a stranger with a share link.
 */
export function kitLogFor(log: CombatRanksLog, viewer: V6xSideId | null): CombatRanksLog {
  if (!log.kit) return log;
  const { attackerBuff, attackerPrep, ambush, defenderBuff, trap } = log.kit;
  const seen = (test: (e: CombatRanksEvent) => boolean) => log.events.some(test);
  const mine = (side: V6xSideId) => viewer === side;
  return {
    ...log,
    kit: {
      ...(attackerBuff && (mine('attacker') || seen((e) => e.buff === attackerBuff)) ? { attackerBuff } : {}),
      ...(attackerPrep && (mine('attacker') || seen((e) => e.prep === attackerPrep)) ? { attackerPrep } : {}),
      ...(ambush && (mine('attacker') || seen((e) => e.kind === 'ambush')) ? { ambush } : {}),
      ...(defenderBuff && (mine('defender') || seen((e) => e.buff === defenderBuff)) ? { defenderBuff } : {}),
      ...(trap && (mine('defender') || seen((e) => e.kind === 'kittrap')) ? { trap } : {}),
    },
  };
}

export function whyBattleRanks(log: CombatRanksLog, perspective: V6xSideId = 'attacker'): string[] {
  const me = log.summary.breakdown[perspective];
  const opp = log.summary.breakdown[perspective === 'attacker' ? 'defender' : 'attacker'];
  const lines: string[] = planOutcome(log, perspective);
  const kit = log.summary.kit;
  if (kit) {
    const mine = perspective === 'attacker';
    const weak = log.events.some((e) => e.kind === 'buffoff') ? ' بنص القوة' : '';
    if (kit.victoryCalls)
      lines.push(`نداء النصر ${mine ? 'قوّى فرقك' : 'قوّى فرق العدو'} ${kit.victoryCalls} مرات${weak}`);
    if (log.kit?.attackerBuff === 'sandstorm')
      lines.push(
        kit.stormBlocked
          ? `عاصفة الرمل وقّفت الرمي على ${mine ? 'جيشك' : 'جيش العدو'} أول ${BATTLE_KIT.buffs.sandstorm.ticks / 10} ثواني`
          : 'عاصفة الرمل: محدش كان بيرمي في وقتها',
      );
    const prep = log.kit?.attackerPrep;
    if (prep) {
      const used = log.events.some((e) => e.prep === prep);
      const name = BATTLE_KIT.preps[prep].nameAr;
      const whose = mine ? 'جيشك' : 'جيش العدو';
      if (used)
        lines.push(
          prep === 'war_drums'
            ? `${name} سرّعت ${whose} وقوّت ضربته في الأول`
            : prep === 'trap_guard'
              ? `${name} نزّل ضرر الفخ على ${whose} للربع`
              : `${name} رجّعت فرقة هربانة من ${whose} للقتال`,
        );
      // What was never used stays its owner's secret.
      else if (mine) lines.push(`${name}: جيشك ما احتاجش التجهيزة دي`);
    }
    const sprang = log.events.find((e) => e.kind === 'ambush');
    const shaken = log.events.find((e) => e.kind === 'surprise');
    const victim = shaken?.target === undefined ? undefined : log.squads[shaken.target];
    if (shaken && victim) {
      // Fled within 5 seconds of the surprise: the ambush had a hand in it.
      const fled = log.events.some(
        (e) =>
          e.kind === 'rout' &&
          e.actor === shaken.target &&
          e.tick >= shaken.tick &&
          e.tick <= shaken.tick + 50,
      );
      lines.push(
        `كمين ${mine ? 'جيشك' : 'العدو'} فاجئ ${V6_UNIT_NAMES[victim.unit].nameAr} ${mine ? 'العدو' : 'بتاعك'}${fled ? ' وهرب' : ' وهزّ معنوياته'}`,
      );
    } else if (sprang)
      lines.push(`كمين ${mine ? 'جيشك' : 'العدو'} دخل من الجنب في الثانية ${Math.round(sprang.tick / 10)}`);
    else if (mine && log.kit?.ambush) lines.push('المعركة خلصت قبل ما الكمين يدخل، وفرقته رجعت سليمة');
    if (kit.reflected)
      lines.push(`درع المرآة رجّع الطلقات وأسقط حوالي ${kit.reflected} من ${mine ? 'رماتك' : 'رماة العدو'}`);
    else if (log.events.some((e) => e.buff === 'mirror_shield'))
      lines.push('درع المرآة وقّف كل الطلقات ثانيتين');
    if (log.events.some((e) => e.buff === 'steadfast'))
      lines.push(`الثبات خلّى فرقة منهارة ${mine ? 'من العدو' : 'من جيشك'} تكمّل قتال`);
    const sprung = log.events.find((e) => e.kind === 'kittrap')?.kitTrap;
    const TRAP_LINE: Record<KitTrapId, string> = {
      fire_trench: `خندق النار حرق حوالي ${kit.burned[perspective]} من جيشك و${kit.burned[mine ? 'defender' : 'attacker']} من العدو`,
      sand_pit: `حفرة الرمال غرزت فرقة ${mine ? 'من جيشك' : 'من العدو'}`,
      wood_stakes: `أوتاد الخشب كسرت هجمة فرسان ${mine ? 'جيشك' : 'العدو'} ووقّعت حوالي ${kit.burned.attacker}`,
    };
    if (sprung) lines.push(TRAP_LINE[sprung]);
  }

  if (opp.routs > 0) lines.push(`انهارت معنويات ${opp.routs} فرق للعدو وهربت`);
  if (me.routs > 0) lines.push(`انهارت معنويات ${me.routs} فرق من جيشك`);
  if (me.charges > 0) lines.push(`فرسانك نفّذوا ${me.charges} صدمات قوية`);
  if (opp.charges > 0) lines.push(`فرسان العدو نفّذوا ${opp.charges} صدمات`);
  if (me.braces > 0) lines.push(`رماحك صدّت ${me.braces} صدمة فرسان`);
  if (opp.braces > 0) lines.push(`رماح العدو صدّت ${opp.braces} صدمة من فرسانك`);

  const myFlanks = me.flanks + me.rears;
  const oppFlanks = opp.flanks + opp.rears;
  if (myFlanks >= 2 && myFlanks > oppFlanks) lines.push(`جيشك ضرب من الجنب والخلف (${myFlanks} مرات)`);
  else if (oppFlanks >= 2 && oppFlanks > myFlanks)
    lines.push(`العدو التفّ وضربك من الجنب والخلف (${oppFlanks} مرات)`);

  if (log.summary.trapTriggered) {
    const tName = LOADOUT_V12.traps[log.summary.trapTriggered].nameAr;
    lines.push(`اتفعّل فخ ${tName} في المعركة`);
  }
  if (log.terrain === 'river' && (me.waterTicks > 20 || opp.waterTicks > 20)) {
    lines.push('مياه النهر بطّأت العبور خارج المخاضة');
  } else if (log.terrain === 'forest' && (me.treeCoverShots > 0 || opp.treeCoverShots > 0)) {
    lines.push('غطاء شجر الغابة خفّف ضرر السهام على الجنبين');
  } else if (log.terrain === 'mountain') {
    lines.push('الممر الجبلي الضيّق حدّ من الالتفاف');
  }
  if (me.routedSurvivors > 0) lines.push(`نجا ${me.routedSurvivors} جندي من فرقك المنهارة ورجعوا`);
  if (log.summary.reason === 'timeout') lines.push('انتهى وقت المعركة واتحسمت بنسبة الصحة الصامدة');

  return lines.slice(0, 4);
}
