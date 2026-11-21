import { CATCH_UP, LEADER_BOUNTY } from '../config/lateGame.ts';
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
  /** Of `battlesWon`, the attacks that beat the #1 kingdom (they count 1.5×). */
  bountyWins?: number;
  /** Points from hours holding the Great Citadel, already added up by the server. */
  citadelPoints?: number;
}

export type ScoreBreakdown = {
  capital: number;
  vassals: number;
  rare: number;
  ordinary: number;
  battles: number;
  citadel: number;
};

export interface ScoreRow {
  kingdomId: string;
  name: string;
  points: number;
  rank: number;
  breakdown: ScoreBreakdown;
  /** In the bottom group: faster building and cheaper training (GDD § مساعدة اللي ورا). */
  catchUp: boolean;
  /** The #1 kingdom: whoever beats it earns 1.5× battle points. */
  leader: boolean;
}

/** Points one battle win counts for, with the bounty for beating the leader. */
export const battleWinPoints = (vsLeader: boolean): number =>
  Math.round(POINTS.battleWon * (vsLeader ? LEADER_BOUNTY.multiplier : 1));

/** How many kingdoms count as "bottom": 3, or a third of a small season (at least one). */
export const bottomGroupSize = (players: number): number =>
  Math.max(1, Math.min(CATCH_UP.bottomCount, Math.ceil(players * CATCH_UP.bottomShareOfPlayers)));

/** Gold mines, pastures (horses) and iron mountains are "rare" land. */
export const isRareRegion = (r: Pick<ScoreRegion, 'terrain' | 'hasIron'>) =>
  r.terrain === 'gold_mine' || r.terrain === 'pasture' || r.hasIron;

export function scoreKingdom(k: ScoreInput): Omit<ScoreRow, 'rank' | 'catchUp' | 'leader'> {
  let rare = 0;
  let ordinary = 0;
  for (const r of k.regions) {
    // The citadel pays by the hour (breakdown.citadel), not as land.
    if (r.isCapital || r.terrain === 'great_citadel') continue;
    if (isRareRegion(r)) rare += POINTS.rareRegion;
    else ordinary += POINTS.ordinaryRegion;
  }
  const bounty = k.bountyWins ?? 0;
  const breakdown = {
    capital: k.isVassal ? 0 : POINTS.independentCapital,
    vassals: k.vassals * POINTS.perVassal,
    rare,
    ordinary,
    battles: (k.battlesWon - bounty) * battleWinPoints(false) + bounty * battleWinPoints(true),
    citadel: k.citadelPoints ?? 0,
  };
  const points =
    breakdown.capital + breakdown.vassals + rare + ordinary + breakdown.battles + breakdown.citadel;
  return { kingdomId: k.kingdomId, name: k.name, points, breakdown };
}

export function scoreChanges(current: ScoreBreakdown, previous: Partial<ScoreBreakdown>) {
  return (Object.keys(current) as (keyof ScoreBreakdown)[]).flatMap((source) => {
    const change = current[source] - (previous[source] ?? 0);
    return change ? [{ source, change }] : [];
  });
}

/** Highest points first; ties share a rank (1, 2, 2, 4). */
export function rankScores(kingdoms: readonly ScoreInput[]): ScoreRow[] {
  const rows = kingdoms.map(scoreKingdom).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const top = rows[0]?.points ?? 0;
  const bottom = bottomGroupSize(rows.length);
  const ranked: ScoreRow[] = [];
  rows.forEach((row, i) => {
    const previous = ranked[i - 1];
    const fewer = rows.filter((o) => o.points < row.points).length;
    ranked.push({
      ...row,
      rank: previous && previous.points === row.points ? previous.rank : i + 1,
      // Everyone level (day one) is nobody's "bottom" and nobody's "leader".
      catchUp: row.points < top && fewer < bottom,
      leader: row.points === top && rows.some((o) => o.points < top),
    });
  });
  return ranked;
}
