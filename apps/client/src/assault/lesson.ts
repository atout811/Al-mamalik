/**
 * The training battle: a small assault that Sanad leads the player through. It is fought on the phone because nothing
 * in the season depends on it. The battle stands still while it waits for the player, so it cannot be lost by reading.
 */
import { assault } from '@mamalik/shared';
import { alive, type Battle, type Kind, type Setup } from './engine.ts';
import type { Fight } from './fight.ts';

/** One way in, through the gate, and a few guards behind it. */
const LAND = assault.draw('stay', ['...F...', 'T......', '...w...', '..p....', '.......', '###G###']);

export const LESSON: Setup = {
  plan: LAND,
  terrain: 'plain',
  attack: { army: { shieldbearer: 16, swordsman: 16, archer: 16 } },
  defence: { army: { archer: 12, halberdier: 14 } },
};

const DROP: Readonly<Partial<Record<Kind, string>>> = {
  shieldbearer: 'أنا سند. دوس على الأرض المنوّرة ونزّلني',
  swordsman: 'نزّل هدّام: بيكسر البوابة أسرع',
  archer: 'نزّل وتر ورانا: بيضرب من بعيد',
};
/** Between two squads the battle goes on this long, so each is seen to walk in. */
const WALK = 1300;
/** Sanad asks for his skill once he fights, or has this much left. */
const HURT = 0.93;

export interface LessonStep {
  readonly text: string;
  /** Where the hand points: the land to drop on, or the card of this number. */
  readonly at: 'land' | number | null;
  /** The battle waits for him. */
  readonly waits: boolean;
}

export function lessonStep(b: Battle, picked: number | null): LessonStep {
  const next = b.hand.find((c) => c.id === picked) ?? b.hand[0];
  if (next) {
    const last = Math.max(-WALK, ...b.events.flatMap((e) => (e.what === 'drop' ? [e.t] : [])));
    return { text: DROP[next.kind] ?? '', at: 'land', waits: b.t - last >= WALK };
  }
  const sanad = b.squads.find((s) => s.mine && s.kind === 'shieldbearer');
  if (
    sanad &&
    sanad.card !== null &&
    alive(sanad) &&
    !sanad.used &&
    (sanad.hp < sanad.max * HURT || sanad.state === 'fight')
  )
    return { text: 'بيضربوني! دوس على كارتي أرفع الدروع', at: sanad.card, waits: true };
  const inside = b.gate.open || b.walls.some((w) => w.down);
  return {
    text: inside ? 'خلّي فرقة عند الراية لحد ما تبقى بتاعتك' : 'هدّام هيفتح لنا الطريق، وكلنا ندخل',
    at: null,
    waits: false,
  };
}

export const lessonFight = (back: Fight['back']): Fight => ({
  mode: 'try',
  lesson: true,
  setup: LESSON,
  seed: 1,
  orders: [],
  owner: false,
  known: false,
  title: 'معركة تدريب',
  back,
});
