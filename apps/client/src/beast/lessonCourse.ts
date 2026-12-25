/**
 * Sanad's lesson before a player's first fight with the scorpion: the hands-on orders, one at a time, in a fight where
 * nobody falls. It teaches the controls and that marked ground is about to be struck. How she is beaten is for the
 * players to find out (owner, 2026-12-25), so no line here says which squad answers which blow.
 */
import { BEAST, BeastFight, type V6xType } from '@mamalik/shared';
import type { Point } from '../replayV6/ranksLayout.ts';

const TEAM: readonly V6xType[] = ['shieldbearer', 'cavalry', 'sapper', 'archer'];
const [SHIELD, HORSE, SAPPER] = [0, 1, 2] as const;
const STEPS = ['move', 'attack', 'tap', 'swipe', 'dodge', 'end'] as const;
export type LessonStep = (typeof STEPS)[number];

export const LESSON_TEXT: Readonly<Record<LessonStep, string>> = {
  move: 'أنا سند. حط صباعك على فرقة واسحبها لحد الدايرة.',
  attack: 'كده تمشي. عشان تهاجم، اسحب برق عليها هي.',
  tap: 'كل فرقة ليها قدرة تحت. في قدرات بدوسة: دوس على قفل الدروع.',
  swipe: 'وفي قدرات بتوجّهها: اسحب من زرار شعلة للدايرة وسيب.',
  dodge: 'لما الأرض تتعلّم، الضربة نازلة هنا. اسحب فرقتك بعيد!',
  end: 'برافو، دي كل الأوامر. بتتهزم إزاي بقى؟ دي عليك إنت.',
};
const AGAIN = 'اتلسعت! في التدريب محدش بيقع. اسحبها برّه الدايرة.';

export const lessonFight = () =>
  new BeastFight({ units: TEAM, seed: 'sanad', health: Infinity, lesson: true });

/** Which step the player is on; it moves on only when the order was really given. */
export class LessonCourse {
  private at = 0;
  /** Where the squad or the fire has to go in the steps that have a place. */
  mark: Point | null = { x: 60, y: 420 };
  again = false;
  private wait = 0;
  private seen = 0;

  constructor(private readonly fight: BeastFight) {}

  get step(): LessonStep {
    return STEPS[this.at] ?? 'end';
  }

  get text(): string {
    return this.step === 'dodge' && this.again ? AGAIN : LESSON_TEXT[this.step];
  }

  private next() {
    this.at += 1;
    this.mark = null;
    this.wait = this.fight.tick;
    const { fires } = this.fight.log.beast;
    this.seen = fires.length;
    if (this.step === 'swipe') this.mark = this.fight.spot(SAPPER, { x: 200, y: 265 });
  }

  /** Once a tick. */
  follow() {
    const { fight, mark, step } = this;
    const squads = fight.view();
    const near = (p: Point, r: number) => !!mark && Math.hypot(p.x - mark.x, p.y - mark.y) < r;
    if (step === 'move' && squads.some((s) => near(s, 34))) this.next();
    else if (step === 'attack' && fight.log.beast.damage > 0 && squads.some((s) => s.attacking)) this.next();
    else if (step === 'tap' && squads[SHIELD]?.skillOn) this.next();
    else if (step === 'swipe' && fight.log.beast.fires.slice(this.seen).some((f) => near(f, 60))) this.next();
    else if (step === 'dodge') this.dodge();
  }

  private dodge() {
    const { fight } = this;
    const act = fight.log.beast.acts.at(-1);
    if (!act || act.kind !== 'sting' || (this.again && fight.tick > act.until + 25)) {
      // A breath to read the line before the ground is marked.
      if (fight.tick < this.wait + 18) return;
      fight.threaten(SAPPER);
      return;
    }
    if (fight.tick !== act.until) return;
    if (fight.struck) this.again = true;
    else this.next();
  }

  /** The way the hand shows: from a squad or its button to a place. */
  hand(): { from: { squad: number; button: boolean }; to: Point | null } | null {
    const { step, mark } = this;
    if (step === 'move') return { from: { squad: SHIELD, button: false }, to: mark };
    if (step === 'attack')
      return { from: { squad: HORSE, button: false }, to: { x: BEAST.home.x + 30, y: BEAST.home.y + 40 } };
    if (step === 'tap') return { from: { squad: SHIELD, button: true }, to: null };
    if (step === 'swipe') return { from: { squad: SAPPER, button: true }, to: mark };
    return null;
  }
}
