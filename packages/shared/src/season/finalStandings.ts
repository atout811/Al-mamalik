import { arabicDigits, type JournalScoreRow } from '../journal/journal.ts';

export const SEASON_TITLES = {
  king: 'ملك الموسم',
  war: 'أمير الحرب',
  defence: 'الصامد',
  fox: 'الثعلب',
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

/** A broken pact (GDD §10). It succeeded if the betrayer won the first battle against the victim after it. */
export interface SeasonBetrayalFact {
  betrayerId: string;
  succeeded: boolean;
}

/** The journal's ordering breaks title ties. Battle and betrayal awards require a positive count. */
export function finalStandings(
  ranking: readonly JournalScoreRow[],
  battles: readonly SeasonBattleFact[],
  betrayals: readonly SeasonBetrayalFact[] = [],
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
  const wins = new Map<string, number>();
  for (const b of betrayals) if (b.succeeded) wins.set(b.betrayerId, (wins.get(b.betrayerId) ?? 0) + 1);
  const war = leader(kills);
  const fox = leader(wins);
  const defence = leader(defences);
  return ranking.map((row, index) => ({
    ...row,
    titles: [
      ...(index === 0 ? ['king' as const] : []),
      ...(row.kingdomId === war ? ['war' as const] : []),
      ...(row.kingdomId === defence ? ['defence' as const] : []),
      ...(row.kingdomId === fox ? ['fox' as const] : []),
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

export const formatFinalJournal = (
  standings: readonly FinalStanding[],
  story: readonly string[] = [],
): string => [SEASON_END_TITLE, ...standings.map(finalStandingLine), ...story].join('\n');

/** One battle of the season, as the finale story tells it. Names are display names. */
export interface StoryBattle {
  attacker: string;
  /** null for bandits. */
  defender: string | null;
  region: string;
  day: number;
  /** Soldiers lost on both sides. */
  losses: number;
  attackerWon: boolean;
  occupied: boolean;
}

export interface StoryBetrayal {
  day: number;
  betrayer: string;
  victim: string;
}

const MAX_BETRAYAL_LINES = 3;

/** Arabic count noun: 3–10 take the plural, everything else the singular. */
const counted = (n: number, one: string, many: string) =>
  `${arabicDigits(n)} ${n >= 3 && n <= 10 ? many : one}`;

/** Leader of a tally; the earliest name in `order` wins ties, and a zero count gives nobody. */
function top(counts: ReadonlyMap<string, number>, order: readonly string[]): [string, number] | null {
  let best: [string, number] | null = null;
  for (const name of order) {
    const n = counts.get(name) ?? 0;
    if (n > 0 && (!best || n > best[1])) best = [name, n];
  }
  return best;
}

/**
 * The season's story for the finale and the Book of Kings (decision 2026-12-14): neutral, factual lines.
 * Betrayals are told as events, with no counters or rankings of who was betrayed.
 */
export function seasonStory(input: {
  standings: readonly FinalStanding[];
  battles: readonly StoryBattle[];
  betrayals: readonly StoryBetrayal[];
}): string[] {
  const { standings, battles, betrayals } = input;
  const order = standings.map((s) => s.name);
  const lines: string[] = [];
  const king = standings[0];
  if (king) lines.push(`👑 ${king.name} ملك الموسم بـ ${arabicDigits(king.points)} نقطة`);

  const conquests = new Map<string, number>();
  const holds = new Map<string, number>();
  for (const b of battles) {
    if (b.occupied && b.attackerWon) conquests.set(b.attacker, (conquests.get(b.attacker) ?? 0) + 1);
    if (b.defender && !b.attackerWon) holds.set(b.defender, (holds.get(b.defender) ?? 0) + 1);
  }
  const conqueror = top(conquests, order);
  if (conqueror) lines.push(`⚔️ ${conqueror[0]} احتل ${counted(conqueror[1], 'إقليم', 'أقاليم')}`);

  const players = battles.filter((b) => b.defender !== null);
  const biggest = (players.length ? players : battles).reduce<StoryBattle | null>(
    (best, b) => (!best || b.losses > best.losses ? b : best),
    null,
  );
  if (biggest && biggest.losses > 0) {
    const winner = biggest.attackerWon ? biggest.attacker : (biggest.defender ?? 'قطاع الطرق');
    lines.push(
      `🔥 أكبر معركة يوم ${arabicDigits(biggest.day)} في ${biggest.region}: ${biggest.attacker} ضد ${biggest.defender ?? 'قطاع الطرق'}، وكسبها ${winner}`,
    );
  }

  const wall = top(holds, order);
  if (wall) lines.push(`🛡️ ${wall[0]} صد ${counted(wall[1], 'هجوم', 'هجمات')}`);

  for (const b of [...betrayals].sort((x, y) => x.day - y.day).slice(0, MAX_BETRAYAL_LINES))
    lines.push(`🗡️ يوم ${arabicDigits(b.day)}: ${b.betrayer} نقض العهد مع ${b.victim}`);
  return lines;
}

/** Who tapped "I'm in" for the next season, once a season has ended (decision 2026-12-14). */
export interface NextSeasonVotes {
  /** Display names, in the order they voted. */
  readonly ready: readonly string[];
  /** Current room members. */
  readonly members: number;
  readonly mine: boolean;
}

/** One ended season in the room's Book of Kings. */
export interface BookOfKingsSeason {
  readonly number: number;
  readonly endedAt: number;
  readonly standings: readonly FinalStanding[];
  readonly story: readonly string[];
}

export interface BookOfKingsView {
  readonly roomName: string;
  /** Newest first. */
  readonly seasons: readonly BookOfKingsSeason[];
}
