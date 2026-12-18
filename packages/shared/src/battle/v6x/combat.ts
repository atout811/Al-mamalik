/**
 * Combat V6 production entry (`sim_version` 10). The server calls `simulateCombatV6`, stores `log` (jsonb) and
 * reads `result`; the client replays `log`.
 *
 * Rules in one place:
 * - 12v12 single fighters (1..12 per side), 7 types, levels 1..4 (kingdom-wide), one battle-level terrain.
 * - Defender edge: everything the DEFENDER DEALS is multiplied by `defenderEdge` (1.10, config). Chosen over
 *   "less damage taken" because it is one multiplier at one place (`dealDamage`), it also scales skills, zones and
 *   passives, and it never lengthens the defender's survival maths (armor, shields, heals stay untouched).
 * - Winner: a side wiped out loses. At the time limit (`maxDurationMs`) the side with the larger remaining HP
 *   share wins; an exact tie goes to the defender. There is no draw.
 * - Luck only from the seed (`createRng`), never `Math.random`.
 *
 * Log format (`CombatV6Log`, replay-only, about 50-80 KB for 12v12):
 * - `units`: static data per fighter (`id` = attackers 0..n-1 then defenders n..n+m-1).
 * - `frames`: `[t, rows]` every `frameIntervalMs` (400) plus the final state; `rows[i]` = `[x, y, hp, mana%, flags]`
 *   for unit id `i`. `flags` is a bitmask, see `COMBAT_V6_FLAG`. x/y have one decimal, hp is an integer.
 * - `events`: moves are in frames; attacks, skills, hits, dashes, heals, zones, passives, deaths, end.
 * - `summary`: the same object as `result`.
 */
import { BATTLE_SIM_V6X, V6X_TERRAINS, V6X_TYPES, type BattleSimV6xConfig, type V6xPriority, type V6xStance, type V6xTerrain, type V6xType } from '../../config/battleSimV6x.ts';
import { simulateBattleV6x } from './sim.ts';
import type { V6xArena, V6xEvent, V6xLog, V6xLogUnit, V6xPassiveId, V6xSideId, V6xSkillId } from './types.ts';

export const COMBAT_V6_MAX_PER_SIDE = 12;

export interface CombatV6Fighter {
  readonly type: V6xType;
  /** 1..4 */
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly stance?: V6xStance;
  readonly priority?: V6xPriority;
}

export interface CombatV6Input {
  readonly attacker: readonly CombatV6Fighter[];
  readonly defender: readonly CombatV6Fighter[];
  readonly terrain: V6xTerrain;
  readonly seed: string;
}

export interface CombatV6TypeCount {
  readonly start: number;
  readonly remaining: number;
  readonly lost: number;
}

export interface CombatV6Survivor {
  /** Index in that side's input array. */
  readonly index: number;
  readonly type: V6xType;
  readonly level: number;
  /** Remaining HP / max HP, 0..1 (3 decimals). */
  readonly hpShare: number;
}

export interface CombatV6SideResult {
  readonly start: number;
  readonly remaining: number;
  readonly lost: number;
  readonly byType: Readonly<Record<V6xType, CombatV6TypeCount>>;
  readonly survivors: readonly CombatV6Survivor[];
  /** Total remaining HP / total max HP of the side. */
  readonly hpShare: number;
}

export interface CombatV6Result {
  readonly winner: V6xSideId;
  readonly reason: 'wiped' | 'timeout';
  readonly durationMs: number;
  readonly attacker: CombatV6SideResult;
  readonly defender: CombatV6SideResult;
  readonly totalDamage: Readonly<Record<V6xSideId, number>>;
  readonly healingDone: Readonly<Record<V6xSideId, number>>;
  readonly casts: Readonly<Record<V6xSkillId, number>>;
  readonly passiveProcs: Readonly<Record<V6xPassiveId, number>>;
  readonly firstCastMs: number | null;
}

/** Bit flags of a frame row. */
export const COMBAT_V6_FLAG = {
  alive: 1,
  /** Set = facing -1 (left); clear = facing +1. */
  faceLeft: 2,
  stunned: 4,
  burning: 8,
  slowed: 16,
  shredded: 32,
  wall: 64,
  brace: 128,
  taunted: 256,
  retreating: 512,
} as const;

/** `[x, y, hp, mana 0..100, flags]` */
export type CombatV6Row = readonly [number, number, number, number, number];
export type CombatV6Frame = readonly [t: number, rows: readonly CombatV6Row[]];
export type CombatV6Event = Exclude<V6xEvent, { kind: 'member' }>;
export type CombatV6LogUnit = Omit<V6xLogUnit, 'members'>;

export interface CombatV6Log {
  readonly sim_version: 10;
  readonly terrain: V6xTerrain;
  readonly arena: V6xArena;
  readonly frameIntervalMs: number;
  readonly units: readonly CombatV6LogUnit[];
  readonly frames: readonly CombatV6Frame[];
  readonly events: readonly CombatV6Event[];
  readonly summary: CombatV6Result;
}

function validateSide(name: string, fighters: readonly CombatV6Fighter[], cfg: BattleSimV6xConfig): void {
  if (!Array.isArray(fighters)) throw new RangeError(`${name}: fighters must be an array`);
  if (fighters.length < 1) throw new RangeError(`${name}: at least 1 fighter is required`);
  if (fighters.length > COMBAT_V6_MAX_PER_SIDE) {
    throw new RangeError(`${name}: at most ${COMBAT_V6_MAX_PER_SIDE} fighters (got ${fighters.length})`);
  }
  fighters.forEach((f, i) => {
    if (!(V6X_TYPES as readonly string[]).includes(f.type)) throw new RangeError(`${name}[${i}]: unknown type ${String(f.type)}`);
    if (!Number.isInteger(f.level) || f.level < cfg.levels.min || f.level > cfg.levels.max) {
      throw new RangeError(`${name}[${i}]: level must be an integer ${cfg.levels.min}-${cfg.levels.max}`);
    }
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) throw new RangeError(`${name}[${i}]: x and y must be finite numbers`);
  });
}

export function validateCombatV6Input(input: CombatV6Input, cfg: BattleSimV6xConfig = BATTLE_SIM_V6X): void {
  validateSide('attacker', input.attacker, cfg);
  validateSide('defender', input.defender, cfg);
  if (!(V6X_TERRAINS as readonly string[]).includes(input.terrain)) throw new RangeError(`unknown terrain ${String(input.terrain)}`);
  if (typeof input.seed !== 'string' || input.seed.length === 0) throw new RangeError('seed must be a non-empty string');
}

const emptyCounts = (): Record<V6xType, { start: number; remaining: number; lost: number }> =>
  Object.fromEntries(V6X_TYPES.map((t) => [t, { start: 0, remaining: 0, lost: 0 }])) as Record<V6xType, { start: number; remaining: number; lost: number }>;

export function simulateCombatV6(
  input: CombatV6Input,
  cfg: BattleSimV6xConfig = BATTLE_SIM_V6X,
): { result: CombatV6Result; log: CombatV6Log } {
  validateCombatV6Input(input, cfg);
  const toSide = (fs: readonly CombatV6Fighter[]) => ({
    units: fs.map((f) => ({
      type: f.type,
      level: f.level,
      x: f.x,
      y: f.y,
      ...(f.stance ? { stance: f.stance } : {}),
      ...(f.priority ? { priority: f.priority } : {}),
    })),
  });
  const { log: raw } = simulateBattleV6x('solo12', toSide(input.attacker), toSide(input.defender), input.seed, cfg, input.terrain);
  const last = raw.frames[raw.frames.length - 1]!;
  const sums: Record<V6xSideId, { hp: number; max: number }> = { attacker: { hp: 0, max: 0 }, defender: { hp: 0, max: 0 } };
  const sideRes = (side: V6xSideId): CombatV6SideResult => {
    const byType = emptyCounts();
    const survivors: CombatV6Survivor[] = [];
    let index = 0;
    for (const u of raw.units) {
      if (u.side !== side) continue;
      const snap = last.units[u.id]!;
      byType[u.type].start += 1;
      sums[side].max += u.maxHp;
      sums[side].hp += Math.max(0, snap.hp);
      if (snap.alive) {
        byType[u.type].remaining += 1;
        survivors.push({ index, type: u.type, level: u.level, hpShare: Math.round((snap.hp / u.maxHp) * 1000) / 1000 });
      } else byType[u.type].lost += 1;
      index += 1;
    }
    const start = side === 'attacker' ? input.attacker.length : input.defender.length;
    return {
      start,
      remaining: survivors.length,
      lost: start - survivors.length,
      byType,
      survivors,
      hpShare: Math.round((sums[side].hp / sums[side].max) * 1000) / 1000,
    };
  };
  const s = raw.summary;
  const result: CombatV6Result = {
    winner: s.winner,
    reason: s.reason,
    durationMs: s.durationMs,
    attacker: sideRes('attacker'),
    defender: sideRes('defender'),
    totalDamage: s.totalDamage,
    healingDone: s.healingDone,
    casts: s.casts,
    passiveProcs: s.passiveProcs,
    firstCastMs: s.firstCastMs,
  };
  return { result, log: compactLog(raw, result, cfg) };
}

function compactLog(raw: V6xLog, result: CombatV6Result, cfg: BattleSimV6xConfig): CombatV6Log {
  const F = COMBAT_V6_FLAG;
  const step = cfg.logFrameIntervalMs;
  const frames: CombatV6Frame[] = [];
  raw.frames.forEach((fr, i) => {
    if (fr.t % step !== 0 && i !== raw.frames.length - 1) return;
    const rows = fr.units.map(
      (u): CombatV6Row => [
        u.x,
        u.y,
        Math.round(u.hp),
        Math.round(u.mana * 100),
        (u.alive ? F.alive : 0) |
          (u.facing < 0 ? F.faceLeft : 0) |
          (u.stunned ? F.stunned : 0) |
          (u.burning ? F.burning : 0) |
          (u.slowed ? F.slowed : 0) |
          (u.shredded ? F.shredded : 0) |
          (u.wall ? F.wall : 0) |
          (u.brace ? F.brace : 0) |
          (u.taunted ? F.taunted : 0) |
          (u.retreating ? F.retreating : 0),
      ],
    );
    frames.push([fr.t, rows]);
  });
  return {
    sim_version: cfg.simVersion,
    terrain: raw.terrain,
    arena: raw.arena,
    frameIntervalMs: step,
    units: raw.units.map(({ members: _m, ...u }) => u),
    frames,
    events: raw.events.filter((e): e is CombatV6Event => e.kind !== 'member'),
    summary: result,
  };
}
