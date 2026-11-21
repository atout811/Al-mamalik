import { POINTS } from '../config/points.ts';
import type { TerrainId } from '../config/terrain.ts';

export interface ScoreRegion {
  terrain: TerrainId;
  hasIron: boolean;
  isCapital: boolean;
}

export interface ScoreInput {
  kingdomId: string;
  name: string;
  regions: readonly ScoreRegion[];
  isVassal: boolean;
  vassals: number;
  battlesWon: number;
}

export type ScoreBreakdown = {
  capital: number;
  vassals: number;
  rare: number;
  ordinary: number;
  battles: number;
};

export interface ScoreRow {
  kingdomId: string;
  name: string;
  points: number;
  rank: number;
  breakdown: ScoreBreakdown;
}

/** Gold mines, pastures (horses) and iron mountains are "rare" land. */
export const isRareRegion = (r: Pick<ScoreRegion, 'terrain' | 'hasIron'>) =>
  r.terrain === 'gold_mine' || r.terrain === 'pasture' || r.hasIron;

export function scoreKingdom(k: ScoreInput): Omit<ScoreRow, 'rank'> {
  let rare = 0;
  let ordinary = 0;
  for (const r of k.regions) {
    if (r.isCapital) continue;
    if (isRareRegion(r)) rare += POINTS.rareRegion;
    else ordinary += POINTS.ordinaryRegion;
  }
  const breakdown = {
    capital: k.isVassal ? 0 : POINTS.independentCapital,
    vassals: k.vassals * POINTS.perVassal,
    rare,
    ordinary,
    battles: k.battlesWon * POINTS.battleWon,
  };
  const points = breakdown.capital + breakdown.vassals + rare + ordinary + breakdown.battles;
  return { kingdomId: k.kingdomId, name: k.name, points, breakdown };
}

export function scoreChanges(current: ScoreBreakdown, previous: ScoreBreakdown) {
  return (Object.keys(current) as (keyof ScoreBreakdown)[]).flatMap((source) => {
    const change = current[source] - previous[source];
    return change ? [{ source, change }] : [];
  });
}

/** Highest points first; ties share a rank (1, 2, 2, 4). */
export function rankScores(kingdoms: readonly ScoreInput[]): ScoreRow[] {
  const rows = kingdoms.map(scoreKingdom).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  return rows
    .map((row, i) => ({
      ...row,
      rank: i > 0 && rows[i - 1]?.points === row.points ? 0 : i + 1,
    }))
    .reduce<ScoreRow[]>((out, row) => {
      out.push({ ...row, rank: row.rank || (out[out.length - 1]?.rank ?? 1) });
      return out;
    }, []);
}
