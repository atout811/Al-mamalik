/**
 * The room's Book of Kings ("سجل الملوك", GDD §12, decision 2026-12-14): every ended season with its
 * titles and its neutral story. Pure data for `PanelScene`; no betrayal counters or rankings.
 */
import { finalStandingLine, type BookOfKingsView, type NextSeasonVotes } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

/** The story lines of a season, as one card. Empty for seasons that ended before stories were told. */
export function storyBlocks(story: readonly string[]): Block[] {
  if (!story.length) return [];
  return [{ k: 'card', children: story.map((text) => ({ k: 'text' as const, text, size: 14 })) }];
}

export function bookOfKingsSheet(opts: {
  readonly book: BookOfKingsView | null;
  readonly error?: string | null;
  readonly onClose: () => void;
}): PanelModel {
  const { book } = opts;
  const blocks: Block[] = [];
  if (opts.error) blocks.push({ k: 'text', text: opts.error, tone: 'bad', center: true });
  else if (!book) blocks.push({ k: 'text', text: 'بنفتح السجل…', tone: 'muted', center: true });
  else if (!book.seasons.length)
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'text',
          text: 'لسه مفيش موسم خلص في الغرفة دي. أول ما موسم يخلص، ملوكه وحكايته هيتكتبوا هنا.',
          center: true,
          tone: 'muted',
        },
      ],
    });
  else
    for (const season of book.seasons) {
      blocks.push({ k: 'heading', text: `الموسم ${arDigits(season.number)}`, tone: 'gold' });
      blocks.push({
        k: 'card',
        children: season.standings
          .filter((row) => row.titles.length > 0)
          .map((row) => ({
            k: 'text' as const,
            text: finalStandingLine(row),
            size: 15,
            tone: row.titles.includes('king') ? ('gold' as const) : ('ink' as const),
          })),
      });
      blocks.push(...storyBlocks(season.story), { k: 'gap', h: 8 });
    }
  return {
    title: book ? `سجل الملوك · ${book.roomName}` : 'سجل الملوك',
    maxHeight: 0.88,
    onClose: opts.onClose,
    blocks,
  };
}

/** Who is ready for the next season, and the "I'm in" button until this player has tapped it. */
export function nextSeasonBlocks(
  votes: NextSeasonVotes | undefined,
  busy: boolean,
  onVote: () => void,
): Block[] {
  if (!votes) return [];
  const count = `${arDigits(votes.ready.length)} من ${arDigits(votes.members)}`;
  return [
    {
      k: 'text' as const,
      size: 14,
      tone: 'muted' as const,
      text: votes.ready.length
        ? `جاهزين للموسم الجاي (${count}): ${votes.ready.join('، ')}`
        : 'لسه محدش قال إنه معاكم في الموسم الجاي.',
    },
    votes.mine
      ? { k: 'text' as const, size: 14, tone: 'good' as const, text: 'انت قلت إنك معاهم ✓' }
      : {
          k: 'button' as const,
          label: busy ? 'بنسجل…' : 'أنا معاكم',
          disabled: busy,
          onTap: onVote,
        },
  ];
}
