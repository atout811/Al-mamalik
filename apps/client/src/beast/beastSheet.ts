/** Her sheet during and after the event, and her line in the menu. */
import { BEAST, beastLossShare, type BeastEventView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { formatDuration } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { line, PORTRAIT } from './beastCards.ts';
import { thousands } from './BeastTelling.tsx';

export type BeastShown = Exclude<BeastEventView, { stage: 'omen' }>;
const REWARD_AR = { food: 'أكل', wood: 'خشب', stone: 'حجر', iron: 'حديد', gold: 'دهب' } as const;

const TRIES = ['', 'محاولة واحدة', 'محاولتين', `${arDigits(3)} محاولات`, `${arDigits(4)} محاولات`];

/** What he stands to lose if she stays, as things are now. */
const stake = (view: BeastShown, me: string): string => {
  const mine = view.fighters.find((f) => f.kingdomId === me)?.damage ?? 0;
  const share = Math.round(beastLossShare(mine, view.health, view.players) * 100);
  const least = Math.round(BEAST.loss.least * 100);
  return share <= least
    ? `عملت اللي عليك: لو فضلت واقفة هتخسر ${arDigits(least)} في المية بس من الأقاليم اللي أخدتها.`
    : `لو فضلت واقفة هتخسر ${arDigits(share)} في المية من الأقاليم اللي أخدتها. كل ما تضربها أكتر تخسر أقل.`;
};

export function beastSheet(input: {
  readonly view: BeastShown;
  readonly now: number;
  readonly me: string | null;
  readonly nameOf: (kingdomId: string) => string;
  /** A fight was left half way and can go on. */
  readonly left: boolean;
  readonly busy: boolean;
  readonly onFight: () => void;
  readonly onClose: () => void;
}): PanelModel {
  const { view, now, me, nameOf } = input;
  const here = view.stage === 'here';
  const blocks: Block[] = [{ k: 'title', text: 'أم العقارب', color: 'blue' }];
  if (here || view.stage === 'survived')
    blocks.push(PORTRAIT, {
      k: 'bar',
      fill: view.left / view.health,
      label: `فاضل ${thousands(view.left)} من ${thousands(view.health)}`,
    });
  const over = here && now >= view.closesAt;
  const next = view.nextAt === null ? null : formatDuration(Math.max(0, view.nextAt - now));
  // A try may have come since the map was read.
  const tries = Math.min(BEAST.stored, view.tries + (view.nextAt !== null && view.nextAt <= now ? 1 : 0));
  // Above everything else, so a short phone still says why the button is off.
  if (here && me && !over && !input.left)
    blocks.push(
      line(
        tries
          ? `معاك ${TRIES[tries] ?? arDigits(tries)}${next && view.tries === tries ? `، والجاية بعد ${arDigits(next)}` : ''}.`
          : `محاولاتك خلصت. الجاية بعد ${arDigits(next ?? '')}.`,
        { center: true },
      ),
    );
  if (over) blocks.push(line('الوقت خلص. مستنيين آخر معركة.', { tone: 'gold', center: true }));
  else if (here)
    blocks.push(
      line(`قدامكم ${arDigits(formatDuration(view.closesAt - now))}.`, { tone: 'gold', center: true }),
      ...(me ? [line(stake(view, me), { center: true })] : []),
    );
  else if (view.stage === 'slain') {
    const r = view.mine?.reward;
    blocks.push(
      line('وقّعتوها! الرمل هدي والقلعة رجعت أمان.', { tone: 'good', center: true }),
      line(
        r
          ? `نصيبك وصل المخزن: ${(Object.keys(REWARD_AR) as (keyof typeof REWARD_AR)[])
              .map((k) => `${arDigits(r[k])} ${REWARD_AR[k]}`)
              .join('، ')}`
          : 'مهاجمتهاش، فمفيش نصيب.',
        { center: true },
      ),
    );
  } else {
    const lost = view.mine?.lost ?? [];
    blocks.push(
      line('الوقت خلص وهي لسه واقفة.', { tone: 'bad', center: true }),
      line(
        lost.length
          ? `خسرت ${lost.join('، ')}. جنودك رجعوا سالمين، والأقاليم دي بقت مع قطاع الطرق.`
          : 'أقاليمك سليمة المرة دي.',
        { center: true },
      ),
    );
  }
  if (view.fighters.length) {
    blocks.push({ k: 'heading', text: 'مين نزّل كام' });
    view.fighters.forEach((f, i) =>
      blocks.push({
        k: 'row',
        title: `${arDigits(i + 1)}. ${nameOf(f.kingdomId)}${f.kingdomId === me ? ' (انت)' : ''}`,
        value: arDigits(f.damage),
        h: 52,
      }),
    );
  } else if (here) blocks.push(line('لسه محدش هاجمها.', { tone: 'muted', center: true }));
  if (!here || !me) return { blocks, maxHeight: 0.9, onClose: input.onClose };
  return {
    blocks,
    maxHeight: 0.9,
    onClose: input.onClose,
    /** Pinned, so a short phone always shows the way on. */
    bottomBar: [
      {
        k: 'button',
        label: input.left ? 'كمّل المعركة' : 'هاجمها',
        disabled: input.busy || (!input.left && (over || !tries)),
        w: 290,
        onTap: input.onFight,
      },
    ],
  };
}

export const beastRow = (view: BeastShown, now: number): string =>
  view.stage === 'slain'
    ? 'وقعت'
    : view.stage === 'survived'
      ? 'كسبت المرة دي'
      : `فاضل ${thousands(view.left)} · ${arDigits(formatDuration(Math.max(0, view.closesAt - now)))}`;
