/** What makes one corridor look and sound different from the next. The fights, the path and the pages are the same. */
import type { PowerId } from '@mamalik/shared';
import type { Onset } from '../den/den.ts';
import type { Squad } from '../turns/duel.ts';
import type { Anatomy } from './creature.ts';

export interface StageWords {
  readonly name: string;
  /** What it asks for, and the one rule it adds. `#` is the number who have to fall. */
  readonly goal: string;
  readonly rule: string;
  readonly won: string;
}
export interface Look {
  readonly power: PowerId;
  /** The corridor, and the beast at its end. */
  readonly path: string;
  readonly beast: string;
  /** Short, over the page where the army is drawn up against it. */
  readonly foe: string;
  /** In the order of the path; the beast stands at its end. */
  readonly stages: readonly StageWords[];
  /** The place each stage is painted in (`den-…`), and what stands for it on the path, the beast last. */
  readonly painted: readonly string[];
  readonly pictures: readonly string[];
  /** The texture of the corridor's sign, on the button and the cards. */
  readonly sign: string;
  /** Said once the power is lent to him: on the trial page for the rest of the corridor, in a season for one battle. */
  readonly lent: string;
  readonly tried: string;
  /** On the last card. */
  readonly triumph: string;
  readonly owned: string;
  /** What is left of it stays for the next time. */
  readonly worn: string;
  /** What he is told before the beast, each with a picture. */
  readonly warns: readonly { readonly icon: string; readonly text: string }[];
  /** A squad that is worth something else here. */
  readonly does?: Readonly<Partial<Record<Squad, string>>>;
  /** Over the place while he looks at the path. */
  readonly shade: number;
  /** The body of the beast at its end; none: the scorpion's. */
  readonly body?: Anatomy;
}
export const SIDES = ['شمال', 'النص', 'يمين'] as const;
export const COMES: Record<Onset, string> = { arrows: 'سهام', rocks: 'صخور', charge: 'هجوم' };
