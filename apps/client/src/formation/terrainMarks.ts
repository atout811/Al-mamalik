/**
 * What the formation editor marks on its board for the region's terrain (pure). It reads the sim's own
 * per-cell list (`terrainCellEffects`), so the editor and the battle can never disagree.
 * - `cells`: my half, by editor column (0 = front line, next to the no-man's land);
 * - `gap`: the no-man's land, `near` = the column next to my front (the river lanes, the ford);
 * - `fordRow`: the river's ford lane, labelled "المخاضة هنا".
 */
import {
  BATTLE_SIM,
  terrainCellEffects,
  type SimSideId,
  type SimTerrain,
  type TerrainEffectKind,
} from '@mamalik/shared';

export interface TerrainMark {
  readonly col: number;
  readonly row: number;
  readonly effect: TerrainEffectKind;
  readonly text: string;
}

export interface GapMark {
  /** True for the gap column next to my front line. */
  readonly near: boolean;
  readonly row: number;
  readonly effect: TerrainEffectKind;
  readonly text: string;
}

export interface TerrainMarks {
  readonly cells: readonly TerrainMark[];
  readonly gap: readonly GapMark[];
  readonly fordRow: number | null;
}

export const FORD_LABEL = 'المخاضة هنا';

export function terrainMarks(terrain: SimTerrain, me: SimSideId, fordKey?: string): TerrainMarks {
  const { cols, gap } = BATTLE_SIM.board;
  const all = terrainCellEffects(terrain, fordKey);
  const cells = all
    .filter((e) => e.side === me && e.col !== null)
    .map((e) => ({ col: e.col ?? 0, row: e.y, effect: e.effect, text: e.text }));
  const gapMarks = all
    .filter((e) => e.side === null && (e.effect === 'water' || e.effect === 'ford'))
    .map((e) => ({
      near: me === 'defender' ? e.x === cols + gap - 1 : e.x === cols,
      row: e.y,
      effect: e.effect,
      text: e.text,
    }));
  const ford = gapMarks.find((g) => g.effect === 'ford');
  return { cells, gap: gapMarks, fordRow: ford ? ford.row : null };
}

/** Board x of a terrain feature (sim coordinates) as seen from my half: editor column, or gap column. */
export function featureSpot(
  x: number,
  me: SimSideId,
): { kind: 'mine'; col: number } | { kind: 'gap'; near: boolean } | { kind: 'theirs' } {
  const { cols, gap } = BATTLE_SIM.board;
  if (me === 'defender') {
    if (x >= cols + gap) return { kind: 'mine', col: x - cols - gap };
    if (x >= cols) return { kind: 'gap', near: x === cols + gap - 1 };
    return { kind: 'theirs' };
  }
  if (x < cols) return { kind: 'mine', col: cols - 1 - x };
  if (x < cols + gap) return { kind: 'gap', near: x === cols };
  return { kind: 'theirs' };
}
