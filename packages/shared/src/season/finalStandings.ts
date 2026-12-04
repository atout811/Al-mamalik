import { arabicDigits, type JournalScoreRow } from '../journal/journal.ts';

export const SEASON_TITLES = {
  king: 'ملك الموسم',
  war: 'أمير الحرب',
  defence: 'الصامد',
} as const;

export interface FinalStanding extends JournalScoreRow {
  readonly titles: readonly (keyof typeof SEASON_TITLES)[];
}

export interface SeasonBattleFact {
  attackerId: string;
  defenderId: string | null;
  attackerLost: number;
  defenderLost: number;
  defenderWon: boolean;
}

/** The journal's ordering breaks title ties. Battle awards require a positive count. */
export function finalStandings(
  ranking: readonly JournalScoreRow[],
  battles: readonly SeasonBattleFact[],
): FinalStanding[] {
  const kills = new Map<string, number>();
  const defences = new Map<string, number>();
  for (const battle of battles) {
    // Bandits have no kingdom, so these fights don't count towards player-vs-player titles.
    const { attackerId, defenderId, attackerLost, defenderLost, defenderWon } = battle;
    if (!defenderId) continue;
    kills.set(attackerId, (kills.get(attackerId) ?? 0) + defenderLost);
    kills.set(defenderId, (kills.get(defenderId) ?? 0) + attackerLost);
    if (defenderWon) defences.set(defenderId, (defences.get(defenderId) ?? 0) + 1);
  }
  const leader = (counts: ReadonlyMap<string, number>) =>
    ranking.reduce<{ id: string | null; count: number }>(
      (best, { kingdomId }) => {
        const count = counts.get(kingdomId) ?? 0;
        return count > best.count ? { id: kingdomId, count } : best;
      },
      { id: null, count: 0 },
    ).id;
  const war = leader(kills);
  const defence = leader(defences);
  return ranking.map((row, index) => ({
    ...row,
    titles: [
      ...(index === 0 ? ['king' as const] : []),
      ...(row.kingdomId === war ? ['war' as const] : []),
      ...(row.kingdomId === defence ? ['defence' as const] : []),
    ],
  }));
}

export const SEASON_END_TITLE = 'الموسم خلص';

export function finalStandingLine(row: FinalStanding): string {
  const titles = row.titles.map((title) => SEASON_TITLES[title]);
  return [
    `${row.titles.includes('king') ? '👑 ' : ''}${arabicDigits(row.rank)}. ${row.name} · ${arabicDigits(row.points)} نقطة`,
    ...titles,
  ].join(' · ');
}

export const formatFinalJournal = (standings: readonly FinalStanding[]): string =>
  [SEASON_END_TITLE, ...standings.map(finalStandingLine)].join('\n');
