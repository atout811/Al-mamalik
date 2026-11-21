/**
 * The attacker's drawn plan: UI state ("draft") → `AttackPlanV2`, plus the scout snapshot and the
 * preview run. Pure. The client builds the plan with `buildAttackPlan`, the server runs the very same
 * `sanitizeAttackPlan` on whatever arrives, so a plan drawn on screen equals the plan the sim reads.
 */
import type { UnitCounts } from '../army/march.ts';
import { isUnitId } from '../army/training.ts';
import { BATTLE_PLAN } from '../config/siege.ts';
import { UNIT_IDS, type UnitId } from '../config/units.ts';
import type { TerrainId } from '../config/terrain.ts';
import { resolveGarrison, EMPTY_GARRISON_ORDERS } from '../garrison/garrison.ts';
import { simulateBattleV2 } from './sim.ts';
import {
  APPROACH_SIDES,
  LANES,
  TARGET_PRIORITIES,
  type Lane,
  type PlanCell,
  type ApproachSide,
  type AttackPlanV2,
  type SiegeLog,
  type SiegeResult,
  type SimPiece,
  type TargetPriority,
} from './types.ts';

/** What the attack-drawing screen holds. */
export interface AttackDraft {
  readonly side?: ApproachSide;
  /** Wave order, first wave first. Empty = one wave with everything. */
  readonly waves: readonly (readonly UnitId[])[];
  readonly targetPriority?: TargetPriority;
  readonly retreatLossShare?: number;
  readonly lanes?: Readonly<Partial<Record<UnitId, Lane>>>;
  readonly siegeTarget?: PlanCell;
}

export const MAX_WAVES = BATTLE_PLAN.maxWaves;

/** Cleans a raw plan (from the API or the UI): drops unknown units, repeats and empty waves; clamps the share. */
export function sanitizeAttackPlan(raw: unknown): AttackPlanV2 {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: {
    side?: ApproachSide;
    waves?: UnitId[][];
    targetPriority?: TargetPriority;
    retreatLossShare?: number;
    lanes?: Partial<Record<UnitId, Lane>>;
    siegeTarget?: PlanCell;
  } = {};
  const side = r['side'];
  if (typeof side === 'string' && (APPROACH_SIDES as readonly string[]).includes(side))
    out.side = side as ApproachSide;
  const prio = r['targetPriority'];
  if (typeof prio === 'string' && (TARGET_PRIORITIES as readonly string[]).includes(prio))
    out.targetPriority = prio as TargetPriority;
  if (Array.isArray(r['waves'])) {
    const seen = new Set<UnitId>();
    const waves: UnitId[][] = [];
    for (const w of (r['waves'] as unknown[]).slice(0, MAX_WAVES)) {
      if (!Array.isArray(w)) continue;
      const wave: UnitId[] = [];
      for (const u of w as unknown[]) {
        if (typeof u === 'string' && isUnitId(u) && !seen.has(u)) {
          seen.add(u);
          wave.push(u);
        }
      }
      if (wave.length > 0) waves.push(wave);
    }
    if (waves.length > 0) out.waves = waves;
  }
  const s = r['retreatLossShare'];
  if (typeof s === 'number' && Number.isFinite(s) && s > 0 && s < 1) out.retreatLossShare = s;
  const lanes = r['lanes'];
  if (lanes && typeof lanes === 'object') {
    const clean: Partial<Record<UnitId, Lane>> = {};
    for (const [u, l] of Object.entries(lanes as Record<string, unknown>)) {
      if (isUnitId(u) && typeof l === 'string' && l !== 'centre' && (LANES as readonly string[]).includes(l))
        clean[u] = l as Lane;
    }
    if (Object.keys(clean).length > 0) out.lanes = clean;
  }
  const t = r['siegeTarget'] as Record<string, unknown> | undefined;
  if (t && typeof t === 'object') {
    const { col, row } = t;
    if (
      typeof col === 'number' &&
      typeof row === 'number' &&
      Number.isInteger(col) &&
      Number.isInteger(row) &&
      col >= 0 &&
      row >= 0 &&
      col < 20 &&
      row < 20
    )
      out.siegeTarget = { col, row };
  }
  return out;
}

/** Draft → plan. Only the army's own unit types are kept. */
export function buildAttackPlan(draft: AttackDraft, army: UnitCounts): AttackPlanV2 {
  const have = new Set(UNIT_IDS.filter((u) => (army[u] ?? 0) > 0));
  return sanitizeAttackPlan({
    ...draft,
    waves: draft.waves.map((w) => w.filter((u) => have.has(u))),
  });
}

/** What the attacker last saw of an enemy capital. Traps and the defence rule are never in it. */
export interface ScoutSnapshot {
  readonly regionId: string;
  readonly seenAt: number;
  readonly terrain: TerrainId;
  readonly pieces: readonly SimPiece[];
  /** Defenders as counted then. */
  readonly units: UnitCounts;
  readonly unitsConcealed?: boolean;
}

/** Last-seen data taken from a battle log the attacker fought there: shape of the walls, not hidden traps. */
export function snapshotFromLog(log: SiegeLog, regionId: string, seenAt: number): ScoutSnapshot {
  return {
    regionId,
    seenAt,
    terrain: log.terrain,
    pieces: log.structures
      .filter((s) => s.kind !== 'spikes' && s.kind !== 'oil')
      .map((s) => ({ kind: s.kind, col: s.col, row: s.row })),
    units: log.field?.stance === 'ambush' ? {} : log.defenderBefore,
    ...(log.field?.stance === 'ambush' ? { unitsConcealed: true } : {}),
  };
}

/** Preview: sim v2 on what the attacker knows (all defenders in reserve, rule unknown). An estimate only. */
export function previewAttack(
  snapshot: ScoutSnapshot,
  army: UnitCounts,
  plan: AttackPlanV2,
  seed = 'preview',
): SiegeResult {
  return simulateBattleV2(
    army,
    plan,
    snapshot.pieces,
    resolveGarrison(snapshot.units, EMPTY_GARRISON_ORDERS),
    { terrain: snapshot.terrain },
    seed,
  );
}

/** The wave picker keeps a wave number (0, 1, 2…) per unit type; this turns it into ordered waves. */
export function wavesFromMap(waveOf: Readonly<Partial<Record<UnitId, number>>>): UnitId[][] {
  const groups = new Map<number, UnitId[]>();
  for (const u of UNIT_IDS) {
    const w = waveOf[u];
    if (w === undefined) continue;
    groups.set(w, [...(groups.get(w) ?? []), u]);
  }
  const keys = [...groups.keys()].sort((a, b) => a - b);
  // Everything in a single wave is the same as no waves at all.
  return keys.length <= 1 ? [] : keys.map((k) => groups.get(k) as UnitId[]);
}
