/**
 * The daily journal (GDD §13, step 10): what happened in the last 24 hours, as data and as a WhatsApp-ready
 * Egyptian Arabic text. Pure functions; the server gathers the facts and stores `JournalData` in
 * `chronicle_entries.data`, the text is rebuilt from it with the app's link base.
 */
import type { DailyDecree } from '../config/decrees.ts';
import { CASTLE_POWER_AR, type CastlePower, type LandmarkKind } from '../config/landmarks.ts';
import { ERA_OPENING_AR, type EraOpening } from '../season/eras.ts';
import { landmarkLabel } from '../season/landmarks.ts';
import { JOURNAL_SCORE } from '../config/points.ts';
import { JOURNAL_LOCAL_HOUR, JOURNAL_TOP_ITEMS } from '../config/season.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { addLocalDays, fromLocal, toLocal } from '../time/zoned.ts';
import type { FinalStanding } from '../season/finalStandings.ts';

const ERA_ICON: Readonly<Record<EraOpening, string>> = { war: '⚔️', secrets: '🏺', castle: '🏰' };

export const JOURNAL_KIND = 'daily';
export const FINAL_JOURNAL_KIND = 'season_end';
export const JOURNAL_WINDOW_MS = 24 * MS_PER_HOUR;

/** The next 09:00 Cairo strictly after `after`. Cairo's DST is handled by `fromLocal`. */
export function nextJournalAt(after: UtcMillis): UtcMillis {
  const local = { ...toLocal(after), hour: JOURNAL_LOCAL_HOUR, minute: 0 };
  const today = fromLocal(local);
  if (today > after) return today;
  return fromLocal(addLocalDays(local, 1));
}

/**
 * Fast test seasons (speed > 1) publish the journal at the end of every game day, counted from the start,
 * instead of at 09:00 Cairo. A normal season keeps the 09:00 rhythm.
 */
export function nextJournalAtFor(speed: number, startsAt: UtcMillis, after: UtcMillis): UtcMillis {
  if (speed <= 1) return nextJournalAt(after);
  const period = (24 * MS_PER_HOUR) / speed;
  return startsAt + (Math.floor((after - startsAt) / period) + 1) * period;
}

/** The journal's window (the last game day) in real ms. */
export const journalWindowMs = (speed: number): number => JOURNAL_WINDOW_MS / Math.max(1, speed);

/**
 * The journal's day key. Normal seasons: the Cairo date. Fast seasons: the start date plus the number of game
 * days gone, so each game day has its own key and the day number reads the same way.
 */
export function journalDayKey(speed: number, startsAt: UtcMillis, at: UtcMillis): string {
  if (speed <= 1) return cairoDayKey(at);
  const days = Math.round((at - startsAt) / ((24 * MS_PER_HOUR) / speed));
  const d = addLocalDays(toLocal(startsAt), days);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' of the Cairo calendar day of an instant. */
export function cairoDayKey(t: UtcMillis): string {
  const l = toLocal(t);
  return `${l.year}-${String(l.month).padStart(2, '0')}-${String(l.day).padStart(2, '0')}`;
}

export interface JournalBattle {
  readonly battleId: string;
  /** The public replay link token (anyone with it may watch). */
  readonly token: string;
  readonly regionName: string;
  readonly attackerName: string;
  /** Null = bandits. */
  readonly defenderName: string | null;
  readonly attackerWon: boolean;
  readonly occupied: boolean;
  /** Units lost on both sides together; orders "the biggest fights". */
  readonly casualties: number;
  /** Combat V6 only: the field it was fought on. */
  readonly terrain?: 'plain' | 'forest' | 'mountain' | 'river';
  /** Combat V6 only: a protected core was beaten, so the win is loot, not land. */
  readonly core?: boolean;
  /** Combat V6 only: the core's 4 h loot shield was up, so nothing was taken. */
  readonly lootShielded?: boolean;
}

/** Combat V6: a march that found the region empty and took it without a fight. */
export interface JournalWalkover {
  readonly regionName: string;
  readonly attackerName: string;
  /** Null = bandits. */
  readonly defenderName: string | null;
  /** The region holds the castle or a tower. */
  readonly landmark?: LandmarkKind;
}

export interface JournalRegionChange {
  readonly regionName: string;
  /** Null = bandits. */
  readonly fromName: string | null;
  readonly toName: string;
  /** The region holds the castle or a tower. */
  readonly landmark?: LandmarkKind;
}

export interface JournalScoreRow {
  readonly kingdomId: string;
  readonly name: string;
  readonly regions: number;
  readonly richRegions: number;
  readonly battlesWon: number;
  readonly points: number;
  readonly rank: number;
}

export interface JournalHero {
  readonly name: string;
  readonly count: number;
}

export interface JournalData {
  readonly finalStandings?: readonly FinalStanding[];
  /** The season story told at the finale (decision 2026-12-14). */
  readonly story?: readonly string[];
  /** Season day, 1-based. */
  readonly dayNumber: number;
  readonly shielded?: readonly string[];
  readonly campaigns?: readonly string[];
  readonly pacts?: readonly { a: string; b: string }[];
  readonly betrayals?: readonly { attacker: string; victim: string }[];
  readonly tomorrowDecree?: DailyDecree;
  /** Combat V6 only: regions taken without a fight in the window. */
  readonly walkovers?: readonly JournalWalkover[];
  /** Combat V6 only: objective points each kingdom earned in the window (highest first). */
  readonly objectives?: readonly { name: string; points: number }[];
  /** Landmark seasons: the castle powers announced in the window. */
  /** What opened since the last journal, and with the castle the whole list of alliances. */
  readonly era?: {
    readonly opened: readonly EraOpening[];
    readonly alliances?: readonly { a: string; b: string }[];
  };
  readonly castlePowers?: readonly { name: string; power: CastlePower }[];
  /** The biggest fights of the window, most casualties first (at most JOURNAL_TOP_ITEMS). */
  readonly battles: readonly JournalBattle[];
  /** How many battles there were in all. */
  readonly battleTotal: number;
  readonly changes: readonly JournalRegionChange[];
  readonly ranking: readonly JournalScoreRow[];
  /** Most wins in the window. */
  readonly hero: JournalHero | null;
  /** Most losses in the window. */
  readonly flop: JournalHero | null;
}

export function scorePoints(regions: number, richRegions: number, battlesWon: number): number {
  const ordinary = Math.max(0, regions - richRegions);
  return (
    ordinary * JOURNAL_SCORE.region +
    richRegions * JOURNAL_SCORE.richRegion +
    battlesWon * JOURNAL_SCORE.battleWon
  );
}

/** Ranks by points, then wins, then name, so the order never flips between two writes of the same day. */
export function rankJournalScores(
  rows: readonly Omit<JournalScoreRow, 'points' | 'rank'>[],
): JournalScoreRow[] {
  const scored = rows.map((r) => ({ ...r, points: scorePoints(r.regions, r.richRegions, r.battlesWon) }));
  scored.sort(
    (a, b) => b.points - a.points || b.battlesWon - a.battlesWon || a.name.localeCompare(b.name, 'ar'),
  );
  let rank = 0;
  let prev: JournalScoreRow | null = null;
  return scored.map((r, i) => {
    // Equal points share a rank.
    if (!prev || prev.points !== r.points) rank = i + 1;
    const row = { ...r, rank };
    prev = row;
    return row;
  });
}

/** Most wins and most losses in a battle list, with the defender's side of bandit fights left out. */
export function dayHeroes(
  battles: readonly { attackerName: string; defenderName: string | null; attackerWon: boolean }[],
): { hero: JournalHero | null; flop: JournalHero | null } {
  const wins = new Map<string, number>();
  const losses = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const b of battles) {
    bump(b.attackerWon ? wins : losses, b.attackerName);
    if (b.defenderName) bump(b.attackerWon ? losses : wins, b.defenderName);
  }
  const top = (m: Map<string, number>): JournalHero | null => {
    const best = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))[0];
    return best ? { name: best[0], count: best[1] } : null;
  };
  const hero = top(wins);
  let flop = top(losses);
  // The same kingdom never takes both titles.
  if (hero && flop && hero.name === flop.name) {
    flop =
      [...losses.entries()]
        .filter(([n]) => n !== hero.name)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))
        .map(([name, count]) => ({ name, count }))[0] ?? null;
  }
  return { hero, flop };
}

/** The most casualties first, ties by region name, cut to the top items. */
export function topBattles<T extends { casualties: number; regionName: string }>(
  battles: readonly T[],
  limit: number = JOURNAL_TOP_ITEMS,
): T[] {
  return [...battles]
    .sort((a, b) => b.casualties - a.casualties || a.regionName.localeCompare(b.regionName, 'ar'))
    .slice(0, limit);
}

/** Arabic-Indic digits (for text only; ids and links stay Latin). */
export const arabicDigits = (n: number | string): string =>
  String(n).replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));

const kingdom = (name: string) => `مملكة ${name}`;

const TERRAIN_AR = { plain: 'سهل', forest: 'غابة', mountain: 'جبل', river: 'نهر' } as const;

export function journalBattleLine(b: JournalBattle, withIcon = true): string {
  const target = b.defenderName ? kingdom(b.defenderName) : 'قطاع الطرق';
  const icon = withIcon ? (b.attackerWon ? '⚔️ ' : '🛡️ ') : '';
  const where = b.terrain ? ` (${TERRAIN_AR[b.terrain]})` : '';
  if (b.attackerWon) {
    if (b.core)
      return b.lootShielded
        ? `${icon}${kingdom(b.attackerName)} كسبت معركة ${b.regionName}${where} في قلب ${target}، والغنيمة محمية`
        : `${icon}${kingdom(b.attackerName)} كسبت معركة ${b.regionName}${where} في قلب ${target} وخدت الغنيمة`;
    return b.occupied
      ? `${icon}${kingdom(b.attackerName)} أخدت ${b.regionName}${where} من ${target}`
      : `${icon}${kingdom(b.attackerName)} كسبت معركة ${b.regionName}${where} ضد ${target}`;
  }
  return `${icon}${target} صدّ هجوم ${kingdom(b.attackerName)} على ${b.regionName}${where}`;
}

/** The replay link for a battle. `base` is the app's public address (no trailing slash). */
export const replayLink = (base: string, token: string): string => `${base.replace(/\/$/, '')}/s/${token}`;

export function journalPoliticsLines(data: JournalData): string[] {
  const lines: string[] = [];
  if (data.tomorrowDecree)
    lines.push(`مرسوم بكرة · ${data.tomorrowDecree.title} · ${data.tomorrowDecree.line}`);
  if (data.shielded?.length) lines.push(`في درع غياب · ${data.shielded.join('، ')}`);
  for (const campaign of data.campaigns ?? []) lines.push(campaign);
  for (const p of data.pacts ?? []) lines.push(`${p.a} و${p.b} عملوا عهد عدم اعتداء`);
  for (const b of data.betrayals ?? []) lines.push(`${b.attacker} نقض العهد مع ${b.victim}`);
  return lines;
}

/** The opening of an era. The war comes with who holds what, the castle with who stands with whom. */
export function journalEraLines(data: JournalData): string[] {
  const lines = (data.era?.opened ?? []).flatMap((kind) => {
    const text = ERA_OPENING_AR[kind];
    const extra =
      kind === 'war'
        ? [
            `🗺️ الأراضي: ${[...data.ranking]
              .sort((a, b) => b.regions - a.regions)
              .map((r) => `${r.name} ${arabicDigits(r.regions)}`)
              .join('، ')}`,
          ]
        : [];
    return [`${ERA_ICON[kind]} ${text.title}`, text.line, ...extra];
  });
  const alliances = data.era?.alliances;
  if (alliances)
    lines.push(
      alliances.length
        ? `🤝 الأحلاف: ${alliances.map((p) => `${p.a} مع ${p.b}`).join('، ')}`
        : '🤝 الأحلاف: مفيش، كل واحد لوحده',
    );
  return lines;
}

/** The castle and the towers: who took them, and the powers announced. Their regions are left out of the other lists. */
export function journalLandmarkLines(data: JournalData): string[] {
  const from = (name: string | null) => (name ? kingdom(name) : 'قطاع الطرق');
  return [
    ...data.changes.flatMap((c) =>
      c.landmark
        ? [`🚩 ${kingdom(c.toName)} خدت ${landmarkLabel(c.landmark, c.regionName)} من ${from(c.fromName)}`]
        : [],
    ),
    ...(data.walkovers ?? []).flatMap((w) =>
      w.landmark
        ? [
            `🚩 ${kingdom(w.attackerName)} خدت ${landmarkLabel(w.landmark, w.regionName)} من ${from(w.defenderName)} من غير معركة`,
          ]
        : [],
    ),
    ...(data.castlePowers ?? []).map(
      (p) => `✨ ${kingdom(p.name)} اختارت قوة ${CASTLE_POWER_AR[p.power]} من القلعة`,
    ),
  ];
}

/** The message for the WhatsApp group: public facts only. */
export function formatGroupJournal(data: JournalData, linkBase: string): string {
  const lines: string[] = [`📰 جرنال الممالك — اليوم ${arabicDigits(data.dayNumber)}`, ''];

  const era = journalEraLines(data);
  if (era.length) lines.push(...era, '');
  const politics = journalPoliticsLines(data);
  if (politics.length) lines.push(...politics, '');
  const [lead, ...others] = data.battles;
  if (!lead) {
    lines.push(data.walkovers?.length ? '😴 مفيش معارك إمبارح.' : '😴 يوم هادي، مفيش معارك إمبارح.');
  } else {
    lines.push('خبر اليوم', journalBattleLine(lead));
    if (linkBase) lines.push(`▶️ اتفرج: ${replayLink(linkBase, lead.token)}`);
    if (others.length) lines.push('', 'معارك تانية');
    for (const b of others) {
      lines.push(journalBattleLine(b));
      if (linkBase) lines.push(`▶️ اتفرج: ${replayLink(linkBase, b.token)}`);
    }
    const rest = data.battleTotal - data.battles.length;
    if (rest > 0) lines.push(`معارك تانية في اليوم: ${arabicDigits(rest)}`);
  }

  const landmarks = journalLandmarkLines(data);
  if (landmarks.length) lines.push('', ...landmarks);

  const changes = data.changes.filter((c) => !c.landmark);
  if (changes.length > 0) {
    lines.push('', '🏰 أقاليم غيرت إيدها:');
    for (const c of changes)
      lines.push(
        `• ${c.regionName}: ${c.fromName ? kingdom(c.fromName) : 'قطاع الطرق'} ← ${kingdom(c.toName)}`,
      );
  }

  const walkovers = (data.walkovers ?? []).filter((w) => !w.landmark);
  if (walkovers.length) {
    lines.push('', '🏳️ اتاخدت من غير معركة:');
    for (const w of walkovers)
      lines.push(
        `• ${w.regionName}: ${kingdom(w.attackerName)} دخلتها من غير معركة${w.defenderName ? ` (كانت ${kingdom(w.defenderName)})` : ''}`,
      );
  }

  if (data.objectives?.length)
    lines.push(
      '',
      `⭐ نقاط الأهداف إمبارح: ${data.objectives.map((o) => `${kingdom(o.name)} +${arabicDigits(o.points)}`).join('، ')}`,
    );

  if (data.ranking.length > 0) {
    lines.push('', '👑 الترتيب بالنقاط');
    for (const r of data.ranking)
      lines.push(
        `${arabicDigits(r.rank)}- ${kingdom(r.name)}: ${arabicDigits(r.points)} نقطة (${arabicDigits(r.regions)} أقاليم، ${arabicDigits(r.battlesWon)} انتصار)`,
      );
  }

  if (data.hero || data.flop) lines.push('');
  if (data.hero)
    lines.push(`🏅 بطل اليوم: ${kingdom(data.hero.name)} (${arabicDigits(data.hero.count)} انتصار)`);
  if (data.flop)
    lines.push(`🤦 خيبة اليوم: ${kingdom(data.flop.name)} (${arabicDigits(data.flop.count)} هزيمة)`);
  return lines.join('\n');
}

/** A kingdom's standing for the map chip: rank (ties share), points, and how many kingdoms are ranked. */
export function rankOf(
  ranking: readonly Pick<JournalScoreRow, 'kingdomId' | 'rank' | 'points'>[],
  kingdomId: string | null,
): { rank: number; points: number; total: number } | null {
  const row = kingdomId ? ranking.find((r) => r.kingdomId === kingdomId) : undefined;
  return row ? { rank: row.rank, points: row.points, total: ranking.length } : null;
}
