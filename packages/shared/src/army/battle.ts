import {
  BATTLE_DEFENCE_DIVISOR,
  BATTLE_LUCK,
  BATTLE_MAX_ROUNDS,
  BATTLE_ROUND_DAMAGE_SCALE,
} from '../config/battle.ts';
import { TERRAINS, type TerrainId } from '../config/terrain.ts';
import { COUNTER_DAMAGE_MULTIPLIER, UNIT_IDS, UNITS, type UnitId } from '../config/units.ts';
import { createRng } from '../random.ts';
import type { UnitCounts } from './march.ts';

/** The attacker's orders. Milestone 1 only has the withdrawal line. */
export interface BattlePlan {
  /** Withdraw when this share of the army is lost (0..1). Default: fight to the end. */
  readonly retreatLossShare?: number;
}

export interface DefenceRules {
  readonly terrain: TerrainId;
}

export interface BattleRound {
  readonly round: number;
  readonly attacker: UnitCounts;
  readonly defender: UnitCounts;
}

export interface BattleLog {
  readonly terrain: TerrainId;
  readonly attackerBefore: UnitCounts;
  readonly defenderBefore: UnitCounts;
  /** Head counts at the end of each round. */
  readonly rounds: readonly BattleRound[];
  readonly attackerAfter: UnitCounts;
  readonly defenderAfter: UnitCounts;
  readonly outcome: 'attacker_won' | 'defender_won';
  /** Why it ended. */
  readonly ending: 'no_defenders' | 'defenders_wiped' | 'attackers_wiped' | 'retreat' | 'round_limit';
}

export interface BattleResult {
  readonly result: 'attacker_won' | 'defender_won';
  readonly log: BattleLog;
}

type Fractional = Partial<Record<UnitId, number>>;

const total = (u: Fractional): number => UNIT_IDS.reduce((s, id) => s + (u[id] ?? 0), 0);

/** Whole-unit snapshot; fractions under half a unit vanish. */
function snapshot(u: Fractional): UnitCounts {
  const out: Partial<Record<UnitId, number>> = {};
  for (const id of UNIT_IDS) {
    const n = Math.round(u[id] ?? 0);
    if (n > 0) out[id] = n;
  }
  return out;
}

/** Damage multiplier of `from` against `to`: counters hit harder, countered units hit softer. */
function matchup(from: UnitId, to: UnitId): number {
  if (UNITS[from].strongAgainst.includes(to)) return COUNTER_DAMAGE_MULTIPLIER;
  if (UNITS[from].weakAgainst.includes(to)) return 1 / COUNTER_DAMAGE_MULTIPLIER;
  return 1;
}

const effectiveHp = (id: UnitId): number => UNITS[id].hp * (1 + UNITS[id].defence / BATTLE_DEFENCE_DIVISOR);

/** Units one side loses this round: the other side's damage, spread over its unit types by hp pool. */
function damageAgainst(
  from: Fractional,
  to: Fractional,
  strength: (id: UnitId) => number,
  luck: number,
): Fractional {
  const pool = {} as Record<UnitId, number>;
  let poolTotal = 0;
  for (const id of UNIT_IDS) {
    pool[id] = (to[id] ?? 0) * effectiveHp(id);
    poolTotal += pool[id];
  }
  const dealt: Fractional = {};
  if (poolTotal === 0) return dealt;
  let damage = 0;
  for (const f of UNIT_IDS) {
    const n = from[f] ?? 0;
    if (n === 0) continue;
    let mult = 0;
    for (const t of UNIT_IDS) mult += (pool[t] / poolTotal) * matchup(f, t);
    damage += n * UNITS[f].attack * strength(f) * mult;
  }
  damage *= BATTLE_ROUND_DAMAGE_SCALE * luck;
  for (const id of UNIT_IDS) {
    if (pool[id] > 0) dealt[id] = (damage * (pool[id] / poolTotal)) / effectiveHp(id);
  }
  return dealt;
}

function remove(units: Fractional, losses: Fractional): Fractional {
  const out: Fractional = {};
  for (const id of UNIT_IDS) {
    const left = (units[id] ?? 0) - (losses[id] ?? 0);
    if (left >= 0.5) out[id] = left;
  }
  return out;
}

/**
 * Deterministic battle: same input and seed give the same result and log, always. Rounds are simultaneous.
 * Terrain strengthens the defender; defending archers get the forest bonus. Luck is drawn per side per
 * round from the seed, at most ±BATTLE_LUCK. No siege or heroes yet (M1).
 */
export function simulateBattle(
  attacker: UnitCounts,
  plan: BattlePlan,
  defender: UnitCounts,
  defenceRules: DefenceRules,
  seed: string,
): BattleResult {
  const rng = createRng(seed);
  const terrain = TERRAINS[defenceRules.terrain];
  let a: Fractional = { ...attacker };
  let d: Fractional = { ...defender };
  const attackerStart = total(a);
  const rounds: BattleRound[] = [];
  let ending: BattleLog['ending'] = 'round_limit';

  const defenderStrength = (id: UnitId): number =>
    terrain.defenceMultiplier * (id === 'archer' ? terrain.defendingArcherMultiplier : 1);

  if (total(d) === 0) ending = 'no_defenders';
  else {
    for (let round = 1; round <= BATTLE_MAX_ROUNDS; round++) {
      const luckA = 1 + (rng.next() * 2 - 1) * BATTLE_LUCK;
      const luckD = 1 + (rng.next() * 2 - 1) * BATTLE_LUCK;
      const hitOnD = damageAgainst(a, d, () => 1, luckA);
      const hitOnA = damageAgainst(d, a, defenderStrength, luckD);
      a = remove(a, hitOnA);
      d = remove(d, hitOnD);
      rounds.push({ round, attacker: snapshot(a), defender: snapshot(d) });
      if (total(a) === 0) {
        ending = 'attackers_wiped';
        break;
      }
      if (total(d) === 0) {
        ending = 'defenders_wiped';
        break;
      }
      const lost = 1 - total(a) / attackerStart;
      if (plan.retreatLossShare !== undefined && lost >= plan.retreatLossShare) {
        ending = 'retreat';
        break;
      }
    }
  }

  const outcome = ending === 'no_defenders' || ending === 'defenders_wiped' ? 'attacker_won' : 'defender_won';
  return {
    result: outcome,
    log: {
      terrain: defenceRules.terrain,
      attackerBefore: snapshot(attacker),
      defenderBefore: snapshot(defender),
      rounds,
      attackerAfter: snapshot(a),
      defenderAfter: snapshot(d),
      outcome,
      ending,
    },
  };
}
