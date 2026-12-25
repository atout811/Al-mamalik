/** Her sheet during and after the event, and her line in the menu. */
import type { BeastEventView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { formatDuration } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { line, PORTRAIT } from './beastCards.ts';
import { thousands } from './BeastTelling.tsx';

export type BeastShown = Exclude<BeastEventView, { stage: 'omen' }>;
const REWARD_AR = { food: 'أكل', wood: 'خشب', stone: 'حجر', iron: 'حديد', gold: 'دهب' } as const;

export function beastSheet(input: {
  readonly view: BeastShown;
  readonly now: number;
  readonly me: string | null;
  readonly nameOf: (kingdomId: string) => string;
  readonly onFight: () => void;
  readonly onLesson: () => void;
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
  const wait = here && view.nextAt !== null && view.nextAt > now ? view.nextAt - now : 0;
  // Above everything else, so a short phone still says why the button is off.
  if (wait && !over)
    blocks.push(line(`تقدر تهاجمها تاني بعد ${arDigits(formatDuration(wait))}.`, { center: true }));
  if (over) blocks.push(line('الوقت خلص. مستنيين آخر معركة.', { tone: 'gold', center: true }));
  else if (here)
    blocks.push(
      line(
        `قدامكم ${arDigits(formatDuration(view.closesAt - now))}. لو فضلت واقفة، كل واحد يخسر نص اللي احتله.`,
        {
          tone: 'gold',
          center: true,
        },
      ),
      line('اللي عليه درع الغياب أراضيه سليمة.', { tone: 'muted', center: true }),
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
          ? `خسرت ${lost.join('، ')}. جنودك رجعوا سالمين، والأراضي بقت مع قطاع الطرق.`
          : 'أراضيك سليمة المرة دي.',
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
  blocks.push({ k: 'row', title: 'شرح سند تاني', value: '‹', h: 52, onTap: input.onLesson });
  return {
    blocks,
    maxHeight: 0.9,
    onClose: input.onClose,
    /** Pinned, so a short phone always shows the way on. */
    bottomBar: [
      {
        k: 'button',
        label: 'هاجمها',
        disabled: over || wait > 0,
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
