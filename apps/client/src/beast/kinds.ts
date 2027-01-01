/** What the game says of each monster that comes to a season, and its picture. */
import { BEAST_WORDS, type BeastKind } from '@mamalik/shared';
import { arDigits } from '../digits.ts';

export interface KindWords {
  readonly name: string;
  readonly pose: string;
  /* Sanad's telling: `players`, `blood`, `tries` and `hours` are ready to be read. */
  readonly seen: string;
  readonly together: string;
  readonly numbers: (players: string, blood: string, tries: string) => string;
  readonly stake: (hours: string) => string;
  /* Its sheet and its line in the menu. */
  readonly fight: string;
  /** What he loses if it stays; `least`: he has done his part. */
  readonly loses: (percent: number, least: boolean) => string;
  readonly fell: string;
  readonly away: string;
  readonly stayed: string;
  readonly untouched: string;
  readonly down: string;
  readonly won: string;
  /* A fight with it. */
  readonly slain: string;
  readonly dealt: (damage: string) => string;
  readonly left: (damage: string, left: string) => string;
  readonly retreat: string;
  readonly flees: string;
  readonly beaten: string;
}
export const KINDS: Readonly<Record<BeastKind, KindWords>> = {
  scorpion: {
    name: BEAST_WORDS.scorpion.name,
    pose: 'pose',
    seen: 'إيه ده؟! الحق، أم العقارب ظهرت عند القلعة!',
    together: 'دي مش حد يقدر عليها لوحده. لازم كلنا نهجم ونهزمها سوا.',
    numbers: (players, blood, tries) =>
      `إحنا ${players}، ودمها ${blood} علينا كلنا. ${tries} واللي بينزل من دمها ما بيرجعش.`,
    stake: (hours) =>
      `قدامنا ${hours}. لو عدّت وهي واقفة، اللي مضربهاش هيخسر نص الأقاليم اللي أخدها. وكل ما تضربها أكتر تخسر أقل.`,
    fight: 'هاجمها',
    loses: (percent, least) =>
      least
        ? `عملت اللي عليك: لو فضلت واقفة هتخسر ${arDigits(percent)} في المية بس من الأقاليم اللي أخدتها.`
        : `لو فضلت واقفة هتخسر ${arDigits(percent)} في المية من الأقاليم اللي أخدتها. كل ما تضربها أكتر تخسر أقل.`,
    fell: 'وقّعتوها! الرمل هدي والقلعة رجعت أمان.',
    away: 'مهاجمتهاش، فمفيش نصيب.',
    stayed: 'الوقت خلص وهي لسه واقفة.',
    untouched: 'لسه محدش هاجمها.',
    down: 'وقعت',
    won: 'كسبت المرة دي',
    slain: 'أم العقارب وقعت خالص!',
    dealt: (damage) => `نزّلت ${damage} من دمها`,
    left: (damage, left) => `اتحسبلك ${damage}. فاضل من دمها ${left}`,
    retreat: 'اللي نزّلته من دمها محسوب، بس المحاولة دي خلصت.',
    flees: 'هربت منكم!',
    beaten: 'وقّعتها!',
  },
  rukh: {
    name: BEAST_WORDS.rukh.name,
    pose: 'rukh/pose',
    seen: 'إيه ده؟! الحق، الرخ بيلف فوق القلعة!',
    together: 'ده مش حد يقدر عليه لوحده. لازم كلنا نهجم ونهزمه سوا.',
    numbers: (players, blood, tries) =>
      `إحنا ${players}، ودمه ${blood} علينا كلنا. ${tries} واللي بينزل من دمه ما بيرجعش.`,
    stake: (hours) =>
      `قدامنا ${hours}. لو عدّت وهو لسه عايش، اللي مضربهوش هيخسر نص الأقاليم اللي أخدها. وكل ما تضربه أكتر تخسر أقل.`,
    fight: 'هاجمه',
    loses: (percent, least) =>
      least
        ? `عملت اللي عليك: لو فضل عايش هتخسر ${arDigits(percent)} في المية بس من الأقاليم اللي أخدتها.`
        : `لو فضل عايش هتخسر ${arDigits(percent)} في المية من الأقاليم اللي أخدتها. كل ما تضربه أكتر تخسر أقل.`,
    fell: 'وقّعتوه! السما هديت والقلعة رجعت أمان.',
    away: 'مهاجمتوش، فمفيش نصيب.',
    stayed: 'الوقت خلص وهو لسه فوق القلعة.',
    untouched: 'لسه محدش هاجمه.',
    down: 'وقع',
    won: 'كسب المرة دي',
    slain: 'الرخ وقع خالص!',
    dealt: (damage) => `نزّلت ${damage} من دمه`,
    left: (damage, left) => `اتحسبلك ${damage}. فاضل من دمه ${left}`,
    retreat: 'اللي نزّلته من دمه محسوب، بس المحاولة دي خلصت.',
    flees: 'هرب منكم!',
    beaten: 'وقّعته!',
  },
};
