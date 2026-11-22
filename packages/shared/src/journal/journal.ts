import { BUILDINGS, type BuildingId } from '../config/buildings.ts';
import { JOURNAL_LOCAL_HOUR, JOURNAL_TOP_ITEMS } from '../config/season.ts';
import { CATCH_UP, LEADER_BOUNTY } from '../config/lateGame.ts';
import { RESOURCES } from '../config/resources.ts';
import { UNITS, type UnitId } from '../config/units.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { type ScoreRow, type scoreChanges } from '../season/score.ts';
import { addLocalDays, fromLocal, toLocal } from '../time/zoned.ts';

/** Facts about one battle in the journal window, with names already resolved. */
export interface JournalBattle {
  readonly regionName: string;
  readonly attackerName: string;
  /** Null = bandits. */
  readonly defenderName: string | null;
  readonly attackerWon: boolean;
  readonly captured: boolean;
  readonly outcome?: 'captured' | 'vassalised' | 'rebellion' | 'liberated' | null;
  /** Units lost on both sides together; used to order "the biggest fights". */
  readonly casualties: number;
}

/** What one kingdom did in the window, plus its standing at publication time. */
export interface JournalKingdom {
  readonly id: string;
  readonly name: string;
  readonly regions: number;
  readonly resources: Readonly<Record<string, number>>;
  readonly built: readonly { type: string; level: number }[];
  readonly trained: readonly { unit: string; count: number }[];
  readonly incoming: readonly { fromName: string; arrivesAt: UtcMillis }[];
  readonly battlesWon: number;
  readonly battlesLost: number;
  /** Active pacts of this kingdom that end within the next 24 hours. */
  readonly pactsEnding?: readonly JournalPactEnd[];
}

/** A pact that ends within a day of the journal, with the other side's name. */
export interface JournalPactEnd {
  readonly aName: string;
  readonly bName: string;
  readonly endsAt: UtcMillis;
  /** True when it ends before the next Cairo midnight. */
  readonly today: boolean;
}

export interface JournalData {
  /** Season day, 1-based. */
  readonly dayNumber: number;
  readonly playerCount?: number;
  readonly battles: readonly JournalBattle[];
  readonly kingdoms: readonly JournalKingdom[];
  readonly ranking?: readonly ScoreRow[];
  readonly politics?: readonly string[];
  readonly settlements?: readonly string[];
  /** Every pact that ends in the next 24 hours, so nobody finds out by losing a region (round 2). */
  readonly pactsEnding?: readonly JournalPactEnd[];
  readonly pointsChanges?: Readonly<Record<string, ReturnType<typeof scoreChanges>>>;
  /** The season phase and the Great Citadel when the journal was written (round 2 fix B). */
  readonly lateGame?: JournalLateGame;
}

/** Where the season stands: phase, and who holds the citadel. */
export interface JournalLateGame {
  readonly phaseIndex: number;
  readonly phaseNameAr: string;
  readonly citadelOpen: boolean;
  readonly citadelOwnerName: string | null;
  readonly citadelPointsPerHour: number;
}

export const JOURNAL_WINDOW_MS = 24 * MS_PER_HOUR;

/** The next 09:00 Cairo strictly after `after`. Cairo's DST is handled by `fromLocal`. */
export function nextJournalAt(after: UtcMillis): UtcMillis {
  const local = { ...toLocal(after), hour: JOURNAL_LOCAL_HOUR, minute: 0 };
  const today = fromLocal(local);
  if (today > after) return today;
  return fromLocal(addLocalDays(local, 1));
}

/** 'YYYY-MM-DD' of the Cairo calendar day of an instant. */
export function cairoDayKey(t: UtcMillis): string {
  const l = toLocal(t);
  return `${l.year}-${String(l.month).padStart(2, '0')}-${String(l.day).padStart(2, '0')}`;
}

const scoreSource = {
  capital: 'العاصمة',
  vassals: 'التوابع',
  rare: 'الأقاليم النادرة',
  ordinary: 'الأقاليم العادية',
  battles: 'انتصارات المعارك',
  citadel: 'القلعة الكبرى',
} as const;

function pointsLine(data: JournalData, id: string): string {
  const changes = data.pointsChanges?.[id] ?? [];
  return changes
    .map(({ source, change }) => `${change > 0 ? '+' : ''}${change} ${scoreSource[source]}`)
    .join('، ');
}

function battleLines(battles: readonly JournalBattle[]): string[] {
  const wins = new Map<string, JournalBattle[]>();
  const losses: JournalBattle[] = [];
  const lines: string[] = [];
  for (const battle of battles) {
    if (battle.defenderName) lines.push(battleLine(battle));
    else if (!battle.attackerWon) losses.push(battle);
    else {
      const group = wins.get(battle.attackerName) ?? [];
      group.push(battle);
      wins.set(battle.attackerName, group);
    }
  }
  for (const [name, group] of wins) {
    if (group.length === 1 && group[0]) lines.push(battleLine(group[0]));
    else
      lines.push(
        `⚔️ مملكة ${name} كسبت ${group.length} معارك ضد قطاع الطرق في ${[...new Set(group.map((b) => b.regionName))].join('، ')}.`,
      );
  }
  if (losses.length === 1 && losses[0]) lines.push(battleLine(losses[0]));
  else if (losses.length > 0)
    lines.push(
      `🛡️ قطاع الطرق صدّوا ${losses.length} هجمات من ${[...new Set(losses.map((b) => b.attackerName))].join('، ')}.`,
    );
  return lines;
}

function battleLine(b: JournalBattle): string {
  const target = b.defenderName ? `مملكة ${b.defenderName}` : 'قطاع الطرق';
  if (b.outcome === 'vassalised')
    return `🏰 سقطت عاصمة ${target} أمام مملكة ${b.attackerName}، وبقت تابعة ليها.`;
  if (b.outcome === 'liberated')
    return `⚔️ مملكة ${b.attackerName} هزمت حامية ${target} وحرّرت عاصمة ${b.regionName}.`;
  if (b.attackerWon) {
    return b.captured
      ? `⚔️ مملكة ${b.attackerName} ضربت ${target} في ${b.regionName} واخدت الإقليم.`
      : `⚔️ مملكة ${b.attackerName} كسرت ${target} في ${b.regionName}.`;
  }
  return `🛡️ ${target} صدّ مملكة ${b.attackerName} في ${b.regionName}.`;
}

/** The message for the WhatsApp group: public facts only, nothing about anyone's stock or plans. */
export function formatGroupJournal(data: JournalData): string {
  const lines: string[] = [`📰 جرنال الممالك — اليوم ${data.dayNumber}`, ''];

  const count = Math.min(data.playerCount ?? data.kingdoms.length, JOURNAL_TOP_ITEMS);
  const top = [...data.battles].sort((a, b) => b.casualties - a.casualties).slice(0, count);
  if (top.length === 0) {
    lines.push('😴 يوم هادي، مفيش معارك إمبارح.');
  } else {
    lines.push(...battleLines(top));
    if (data.battles.length > top.length) {
      lines.push(`وفيه ${data.battles.length - top.length} معارك تانية أصغر.`);
    }
  }

  const captures = data.battles.filter(
    (b) => b.attackerWon && b.captured && b.defenderName && b.outcome !== 'vassalised',
  );
  if (captures.length > 0) {
    lines.push('', '🏰 أقاليم غيرت إيدها:');
    for (const b of captures) lines.push(`• ${b.regionName} ← مملكة ${b.attackerName}`);
  }

  if (data.politics?.length)
    lines.push('', '🤝 العهود والتجارة', ...data.politics.map((line) => `• ${line}`));
  if (data.settlements?.length)
    lines.push('', '🚩 الاستيطان', ...data.settlements.map((line) => `• ${line}`));
  if (data.pactsEnding?.length)
    lines.push('', '⏳ عهود بتنتهي خلال 24 ساعة', ...data.pactsEnding.map((p) => `• ${pactEndText(p)}`));

  if (data.ranking?.length) {
    lines.push('', '👑 الترتيب بالنقاط');
    for (const k of data.ranking.slice(0, count)) {
      const why = pointsLine(data, k.kingdomId);
      lines.push(`${k.rank}- ${k.name} (${k.points} نقطة)${why ? ` · ${why}` : ''}`);
    }
  }

  const leaders = data.ranking?.filter((entry) => entry.leader).map((entry) => entry.name);
  if (leaders?.length)
    lines.push(
      `🎯 مكافأة المتصدر: الفوز على ${leaders.join('، ')} يدي نقط معركة ×${LEADER_BOUNTY.multiplier}.`,
    );

  const late = data.lateGame;
  if (late) {
    lines.push('', `🏰 المرحلة ${late.phaseIndex} من 3: ${late.phaseNameAr}`);
    if (late.citadelOpen)
      lines.push(
        late.citadelOwnerName
          ? `👑 القلعة الكبرى: مملكة ${late.citadelOwnerName} ماسكاها (${late.citadelPointsPerHour} نقطة كل ساعة)`
          : `👑 القلعة الكبرى لسه من غير صاحب، والنقط (${late.citadelPointsPerHour} كل ساعة) مستنية اللي ياخدها`,
      );
  }

  const hero = [...data.kingdoms].sort((a, b) => b.battlesWon - a.battlesWon)[0];
  if (hero && hero.battlesWon > 0) {
    lines.push('', `🏅 بطل اليوم: مملكة ${hero.name} (${hero.battlesWon} انتصار)`);
  }
  const loser = [...data.kingdoms].sort((a, b) => b.battlesLost - a.battlesLost)[0];
  if (loser && loser.battlesLost > 0) {
    lines.push(`🤦 خيبة اليوم: مملكة ${loser.name} (${loser.battlesLost} هزيمة)`);
  }

  return lines.join('\n');
}

function cairoClock(t: UtcMillis): string {
  const l = toLocal(t);
  return `${String(l.hour).padStart(2, '0')}:${String(l.minute).padStart(2, '0')}`;
}

function pactEndText(p: JournalPactEnd): string {
  return `عهد مملكة ${p.aName} ومملكة ${p.bName} بينتهي ${p.today ? 'النهاردة' : 'بكرة'} ${cairoClock(p.endsAt)} بتوقيت القاهرة`;
}

/** One kingdom's private summary of the last 24 hours. */
export function formatKingdomJournal(data: JournalData, kingdom: JournalKingdom): string {
  const lines: string[] = [`📜 ملخص مملكة ${kingdom.name} — اليوم ${data.dayNumber}`, ''];
  const mine = data.battles.filter((b) => b.attackerName === kingdom.name || b.defenderName === kingdom.name);
  if (mine.length === 0) lines.push('⚔️ مفيش معارك ليك إمبارح.');
  lines.push(...battleLines(mine));
  const why = pointsLine(data, kingdom.id);
  if (why) lines.push(`تغيّر النقاط · ${why}`);

  for (const b of kingdom.built) {
    lines.push(`🏗️ خلص ${BUILDINGS[b.type as BuildingId]?.nameAr ?? b.type} (مستوى ${b.level})`);
  }
  for (const t of kingdom.trained) {
    lines.push(`🪖 خلص تدريب ${t.count} ${UNITS[t.unit as UnitId]?.nameAr ?? t.unit}`);
  }
  for (const i of kingdom.incoming) {
    lines.push(`⚠️ جيش من مملكة ${i.fromName} جاي عليك، هيوصل ${cairoClock(i.arrivesAt)} بتوقيت القاهرة`);
  }
  for (const p of kingdom.pactsEnding ?? []) {
    lines.push(`⏳ ${pactEndText(p)}. جدّده لو عايزه يكمل.`);
  }

  const standing = data.ranking?.find((r) => r.kingdomId === kingdom.id);
  if (standing?.catchUp)
    lines.push(
      `🆘 انت في آخر الترتيب: البناء أسرع ${Math.round((1 - CATCH_UP.buildTimeFactor) * 100)}% والتدريب أرخص ${Math.round((1 - CATCH_UP.trainCostFactor) * 100)}%.`,
    );
  if (standing?.leader)
    lines.push(`🎯 انت المتصدر: اللي يكسبك في معركة ياخد نقط ×${LEADER_BOUNTY.multiplier}.`);

  lines.push('', `🗺️ الأقاليم: ${kingdom.regions}`);
  const stock = RESOURCES.filter((r) => r.id in kingdom.resources && r.id !== 'horses')
    .map((r) => `${r.nameAr} ${Math.floor(kingdom.resources[r.id] ?? 0)}`)
    .join(' | ');
  if (stock) lines.push(`💰 ${stock}`);
  return lines.join('\n');
}
