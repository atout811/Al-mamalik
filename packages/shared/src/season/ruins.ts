import { EXPEDITION_RULES, RUIN_PUZZLES, type RuinPuzzleDef } from '../config/ruins.ts';
import type { SeasonEraId } from '../config/eras.ts';
import { hexCellToOwnFrame } from '../battle/hex/sim.ts';
import type { CombatV6Fighter } from '../battle/hex/types.ts';

export interface ExpeditionChargeState {
  readonly charges: number;
  readonly cap: number;
  /** Timestamp (ms) of the last charge anchor; advances in exact regenMs increments. */
  readonly updatedAtMs: number;
  /** Milliseconds until next charge regenerates, or 0 if full. */
  readonly nextRegenInMs: number;
}

/**
 * Lazy banked charge computation (mirrors lazy resources, Architecture Rule #2).
 * Never ticks on a loop; exact deterministic regeneration at 1 charge / 12 real hours.
 */
export function computeExpeditionCharges(
  storedCharges: number,
  updatedAtMs: number,
  nowMs: number,
  bonusCap = 0,
): ExpeditionChargeState {
  const cap = EXPEDITION_RULES.baseCap + Math.max(0, Math.floor(bonusCap));
  const clampedStored = Math.max(0, Math.min(cap, Math.floor(storedCharges)));
  if (clampedStored >= cap) {
    return { charges: cap, cap, updatedAtMs: Math.max(updatedAtMs, nowMs), nextRegenInMs: 0 };
  }
  const elapsed = Math.max(0, nowMs - updatedAtMs);
  const gained = Math.floor(elapsed / EXPEDITION_RULES.regenMs);
  const charges = Math.min(cap, clampedStored + gained);
  if (charges >= cap) {
    return { charges: cap, cap, updatedAtMs: nowMs, nextRegenInMs: 0 };
  }
  const newUpdatedAt = updatedAtMs + gained * EXPEDITION_RULES.regenMs;
  const nextRegenInMs = Math.max(0, newUpdatedAt + EXPEDITION_RULES.regenMs - nowMs);
  return { charges, cap, updatedAtMs: newUpdatedAt, nextRegenInMs };
}

/** Spend 1 expedition charge; returns null if the player has 0 charges available. */
export function spendExpeditionCharge(
  storedCharges: number,
  updatedAtMs: number,
  nowMs: number,
  bonusCap = 0,
): ExpeditionChargeState | null {
  const cur = computeExpeditionCharges(storedCharges, updatedAtMs, nowMs, bonusCap);
  if (cur.charges < 1) return null;
  // If we were at cap, start the 12h timer from now; otherwise preserve partial progress.
  const anchor = cur.charges >= cur.cap ? nowMs : cur.updatedAtMs;
  const nextCharges = cur.charges - 1;
  return {
    charges: nextCharges,
    cap: cur.cap,
    updatedAtMs: anchor,
    nextRegenInMs: nextCharges >= cur.cap ? 0 : Math.max(0, anchor + EXPEDITION_RULES.regenMs - nowMs),
  };
}

export function availableRuinPuzzles(era: SeasonEraId): readonly RuinPuzzleDef[] {
  return RUIN_PUZZLES.filter((p) => p.minEra <= era);
}

export function getRuinPuzzle(id: RuinPuzzleDef['id']): RuinPuzzleDef {
  const found = RUIN_PUZZLES.find((p) => p.id === id);
  if (!found) throw new Error(`Unknown ruin puzzle: ${id}`);
  return found;
}

/** Convert a ruin puzzle's fixed hex guardian layout into standard CombatV6Fighter[] (defender own-frame). */
export function ruinGuardiansToFighters(puzzle: RuinPuzzleDef): CombatV6Fighter[] {
  return puzzle.guardians.map((g) => {
    const pos = hexCellToOwnFrame(g.c, g.r);
    return { type: g.type, level: g.level, x: pos.x, y: pos.y };
  });
}
