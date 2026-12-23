/**
 * The journal screen of a running season (step 10), built only from the panel kit: today's entry open and older
 * days folded, battle rows that open the replay, region changes, the score table, the day's hero and flop, and a
 * "انسخ للواتس" button. Before the first 09:00 there is an empty state.
 */
import {
  arabicDigits,
  finalStandingLine,
  journalBattleLine,
  journalEraLines,
  journalLandmarkLines,
  journalPoliticsLines,
  type FinalStanding,
  type JournalBattle,
} from '@mamalik/shared';
import type { JournalEntry } from '../api.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

const kingdom = (n: string) => `مملكة ${n}`;

export function finalStandingBlocks(standings: readonly FinalStanding[]): Block[] {
  return [
    {
      k: 'card',
      children: standings.map((row) => ({
        k: 'text',
        text: finalStandingLine(row),
        size: 16,
        tone: row.titles.includes('king') ? 'gold' : 'ink',
      })),
    },
  ];
}

/** One battle row: who fought where, and what came of it. */
export function battleRow(b: JournalBattle, onWatch: () => void): Block {
  return {
    k: 'row',
    title: journalBattleLine(b, false),
    value: 'إعادة ‹',
    // Two lines hold about 32 letters at 360 px; the V6 line also names the field and can take four.
    h: journalBattleLine(b, false).length > 32 ? 100 : 72,
    wrapTitle: true,
    onTap: onWatch,
  };
}

/** The lines under the battles: region changes, the score table, hero and flop. */
export function entryLines(e: JournalEntry): string[] {
  const lines = [...journalEraLines(e), ...journalLandmarkLines(e), ...journalPoliticsLines(e)];
  for (const c of e.changes.filter((x) => !x.landmark))
    lines.push(
      `🏰 ${c.regionName}: ${c.fromName ? kingdom(c.fromName) : 'قطاع الطرق'} ← ${kingdom(c.toName)}`,
    );
  for (const w of (e.walkovers ?? []).filter((x) => !x.landmark))
    lines.push(
      `🏳️ ${w.regionName}: ${kingdom(w.attackerName)} دخلتها من غير معركة${w.defenderName ? ` (كانت ${kingdom(w.defenderName)})` : ''}`,
    );
  if (e.objectives?.length)
    lines.push(
      `⭐ نقاط الأهداف: ${e.objectives.map((o) => `${kingdom(o.name)} +${arabicDigits(o.points)}`).join('، ')}`,
    );
  for (const r of e.ranking)
    lines.push(`${arabicDigits(r.rank)}- ${kingdom(r.name)}: ${arabicDigits(r.points)} نقطة`);
  if (e.hero) lines.push(`🏅 بطل اليوم: ${kingdom(e.hero.name)} (${arabicDigits(e.hero.count)} انتصار)`);
  if (e.flop) lines.push(`🤦 خيبة اليوم: ${kingdom(e.flop.name)} (${arabicDigits(e.flop.count)} هزيمة)`);
  return lines;
}

export interface JournalUi {
  /** Entry ids that are unfolded. */
  open: ReadonlySet<string>;
  /** Entry id whose share/copy button just ran, and whether it worked. */
  copied: { id: string; ok: boolean; shared?: boolean } | null;
  toggle: (id: string) => void;
  watch: (token: string) => void;
  copy: (e: JournalEntry) => void;
  onClose: () => void;
  onSwitchInbox?: () => void;
  onSwitchDiwan?: () => void;
}

export function journalSheet(
  entries: JournalEntry[] | null,
  error: string | null,
  ui: JournalUi,
): PanelModel {
  const blocks: Block[] = [];
  if (error) blocks.push({ k: 'card', children: [{ k: 'text', text: error, tone: 'bad' }] });
  else if (!entries) blocks.push({ k: 'text', text: 'بنحمّل', center: true, tone: 'muted' });
  else if (entries.length === 0)
    blocks.push({
      k: 'card',
      children: [
        { k: 'text', text: 'لسه مفيش جرنال', center: true },
        {
          k: 'text',
          text: `أول عدد بيطلع الساعة ${arabicDigits(9)} الصبح بتوقيت القاهرة، فيه أهم المعارك والترتيب.`,
          size: 15,
          tone: 'muted',
          center: true,
        },
      ],
    });
  else
    for (const e of entries) {
      const open = ui.open.has(e.id);
      blocks.push({
        k: 'row',
        title: e.finalStandings ? 'الموسم خلص' : `اليوم ${arabicDigits(e.dayNumber)}`,
        ...(e.finalStandings
          ? {}
          : {
              subtitle: e.battleTotal
                ? `${arabicDigits(e.battleTotal)} معارك`
                : e.walkovers?.length
                  ? 'من غير معارك'
                  : 'يوم هادي',
            }),
        value: open ? '⌄' : '‹',
        h: 64,
        onTap: () => ui.toggle(e.id),
      });
      if (!open) continue;
      if (e.finalStandings) {
        blocks.push(...finalStandingBlocks(e.finalStandings), {
          k: 'button',
          label:
            ui.copied?.id === e.id
              ? ui.copied.shared
                ? 'اتبعتت ✓'
                : ui.copied.ok
                  ? 'اتنسخ ✓'
                  : 'انسخه بإيدك'
              : 'ابعت للواتس',
          onTap: () => ui.copy(e),
        });
        continue;
      }
      const [lead, ...others] = e.battles;
      if (!lead)
        blocks.push({
          k: 'text',
          text: e.walkovers?.length ? '😴 مفيش معارك.' : '😴 يوم هادي، مفيش معارك.',
          center: true,
          tone: 'muted',
        });
      else
        blocks.push({
          k: 'card',
          title: 'خبر اليوم',
          children: [battleRow(lead, () => ui.watch(lead.token))],
        });
      for (const b of others) blocks.push(battleRow(b, () => ui.watch(b.token)));
      const rest = e.battleTotal - e.battles.length;
      if (rest > 0)
        blocks.push({
          k: 'text',
          text: `معارك تانية في اليوم: ${arabicDigits(rest)}`,
          size: 14,
          tone: 'muted',
        });
      const lines = entryLines(e);
      if (lines.length)
        blocks.push({ k: 'card', children: lines.map((text): Block => ({ k: 'text', text, size: 15 })) });
      const label =
        ui.copied?.id === e.id
          ? ui.copied.shared
            ? 'اتبعتت ✓'
            : ui.copied.ok
              ? 'اتنسخ ✓'
              : 'انسخه بإيدك'
          : 'ابعت للواتس';
      blocks.push({ k: 'button', label, onTap: () => ui.copy(e) }, { k: 'gap', h: 8 });
    }
  return {
    title: ui.onSwitchInbox || ui.onSwitchDiwan ? 'الأخبار' : 'الجرنال',
    maxHeight: 0.92,
    onClose: ui.onClose,
    ...(ui.onSwitchInbox || ui.onSwitchDiwan
      ? {
          topBar: [
            {
              k: 'chips' as const,
              items: [
                ...(ui.onSwitchInbox ? [{ label: 'التقارير', on: false, onTap: ui.onSwitchInbox }] : []),
                { label: 'الجرنال', on: true },
                ...(ui.onSwitchDiwan ? [{ label: 'الديوان', on: false, onTap: ui.onSwitchDiwan }] : []),
              ],
            },
          ],
        }
      : {}),
    blocks,
  };
}
