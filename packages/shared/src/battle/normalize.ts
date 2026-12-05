import {
  BATTLE_SIM,
  NORMALIZED_COMBAT,
  SIM_UNITS,
  type BattleSimConfig,
  type SimAnyUnit,
} from '../config/battleSim.ts';
import type { SimArena, SimSide, SimSquadInput } from './types.ts';
import { simulateBattle } from './sim.ts';
import { squadMayStandOn } from './placement.ts';

interface Cell {
  readonly col: number;
  readonly row: number;
}

/**
 * Rebuild a side's squads from troop totals rather than user-selected stack sizes.
 * Existing positions are preferences, not extra units. Explicit reserves remain in reserve;
 * overflow beyond the deployment cap also becomes reserve. No troops disappear.
 */
export function normalizeSquads(
  side: SimSide,
  boardCap: number,
  squadSize: number = NORMALIZED_COMBAT.squadSize,
  cfg: BattleSimConfig = BATTLE_SIM,
): SimSide {
  const { cols, rows } = cfg.board;
  if (
    !Number.isInteger(squadSize) ||
    squadSize < 1 ||
    !Number.isInteger(boardCap) ||
    boardCap < 1 ||
    boardCap > cols * rows
  ) {
    throw new RangeError('Invalid normalization limits');
  }
  const total = side.squads.reduce((n, s) => n + s.size, 0);
  if (
    total > NORMALIZED_COMBAT.maxInputSoldiers ||
    side.squads.some(
      (s) =>
        !Number.isInteger(s.size) || s.size < 1 || !(SIM_UNITS as readonly SimAnyUnit[]).includes(s.unit),
    )
  ) {
    throw new RangeError('Invalid normalization troops');
  }
  const occupiedInput = new Set<string>();
  for (const s of side.squads) {
    if ((s.col === null) !== (s.row === null)) throw new RangeError('Invalid normalization cell');
    if (s.col === null || s.row === null) continue;
    const k = `${s.col},${s.row}`;
    if (
      !Number.isInteger(s.col) ||
      !Number.isInteger(s.row) ||
      s.col < 0 ||
      s.col >= cols ||
      s.row < 0 ||
      s.row >= rows ||
      occupiedInput.has(k)
    )
      throw new RangeError('Invalid normalization cell');
    occupiedInput.add(k);
  }
  const pieceAt = new Map((side.fortPieces ?? []).map((p) => [`${p.col},${p.row}`, p.piece]));
  const occupied = new Set<string>();
  const key = (c: Cell) => `${c.col},${c.row}`;
  const available: Cell[] = Array.from({ length: cols }, (_, col) =>
    Array.from({ length: rows }, (_, row) => ({ col, row })),
  )
    .flat()
    .sort(
      (a, b) =>
        a.col - b.col || Math.abs(a.row - (rows - 1) / 2) - Math.abs(b.row - (rows - 1) / 2) || a.row - b.row,
    );
  const mayStand = (unit: SimSquadInput['unit'], c: Cell): boolean =>
    squadMayStandOn(unit, pieceAt.get(`${c.col},${c.row}`));
  const planned: { squad: SimSquadInput; preferred: Cell | null }[] = [];
  const explicitReserves: SimSquadInput[] = [];
  for (const unit of SIM_UNITS) {
    const placed = side.squads.filter((s) => s.unit === unit && s.col !== null && s.row !== null);
    const reserve = side.squads.filter((s) => s.unit === unit && s.col === null && s.row === null);
    const split = (n: number): number[] => {
      const parts: number[] = [];
      while (n > 0) {
        const size = Math.min(n, squadSize);
        parts.push(size);
        n -= size;
      }
      return parts;
    };
    const active = split(placed.reduce((n, s) => n + s.size, 0));
    active.forEach((size, i) => {
      const anchor = placed[i];
      const preferred =
        anchor && anchor.col !== null && anchor.row !== null ? { col: anchor.col, row: anchor.row } : null;
      // Merged stacks keep the order of the first placed squad of the unit that carries one.
      const order = placed.find((s) => s.order !== undefined)?.order;
      planned.push({
        squad: { unit, size, col: null, row: null, ...(order !== undefined ? { order } : {}) },
        preferred,
      });
    });
    for (const size of split(reserve.reduce((n, s) => n + s.size, 0)))
      explicitReserves.push({ unit, size, col: null, row: null });
  }
  // Preserve explicit cells before filling empty cells; never let generated units displace a chosen position.
  const output: SimSquadInput[] = [];
  const deferred: SimSquadInput[] = [];
  let deployed = 0;
  for (const { squad, preferred } of planned) {
    if (
      preferred &&
      available.some((c) => key(c) === key(preferred)) &&
      mayStand(squad.unit, preferred) &&
      !occupied.has(key(preferred)) &&
      deployed < boardCap
    ) {
      output.push({ ...squad, ...preferred });
      occupied.add(key(preferred));
      deployed++;
    } else deferred.push(squad);
  }
  for (const squad of deferred) {
    const cell =
      deployed < boardCap
        ? available.find((c) => !occupied.has(key(c)) && mayStand(squad.unit, c))
        : undefined;
    if (cell) {
      output.push({ ...squad, ...cell });
      occupied.add(key(cell));
      deployed++;
    } else output.push(squad);
  }
  return { ...side, squads: [...output, ...explicitReserves] };
}

/** Isolated development replay; the server's live battle resolver still uses simulateBattle. */
export function simulateNormalizedBattle(
  attacker: SimSide,
  defender: SimSide,
  arena: SimArena,
  seed: string | number,
) {
  const boardCap = BATTLE_SIM.maxSquads;
  // A separate rule version keeps experimental logs recognizable. Allow overflow reserves without
  // expanding the number of active squads on either side.
  const maxSquads =
    Math.ceil(NORMALIZED_COMBAT.maxInputSoldiers / NORMALIZED_COMBAT.squadSize) + 2 * SIM_UNITS.length;
  return simulateBattle(
    normalizeSquads(attacker, boardCap),
    normalizeSquads(defender, boardCap),
    arena,
    seed,
    { ...BATTLE_SIM, maxSquads, simVersion: BATTLE_SIM.simVersion + 1 },
  );
}
