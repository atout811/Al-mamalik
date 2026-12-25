/**
 * Sanad telling what happens at the castle, over a season map that is already open: the camera goes from my capital to
 * the castle, and the storm or the scorpion comes up when it gets there. He says what is at stake and nothing about how
 * she is beaten.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BEAST } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { formatDuration } from '../format.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import type { SeasonMapScene } from '../season/SeasonMapScene.ts';
import { kitText } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

/** `at: 'home'` lines move on by themselves: the camera answers them. */
interface Beat {
  readonly at: 'home' | 'castle';
  readonly say: string;
  readonly next?: string;
}
export type Tale =
  | { readonly of: 'storm' }
  | {
      readonly of: 'here';
      readonly players: number;
      readonly health: number;
      readonly hours: number;
      /** The lesson comes next. */ readonly lesson: boolean;
    };

export const thousands = (n: number): string =>
  n >= 1000 ? `${arDigits(Math.round(n / 1000))} ألف` : arDigits(n);

export const talesBeats = (tale: Tale): readonly Beat[] =>
  tale.of === 'storm'
    ? [
        { at: 'home', say: 'إيه ده؟! في دوامة رمل قامت عند القلعة!' },
        { at: 'castle', say: 'الظاهر إن في حاجة هتحصل هناك. خلّي عينك على القلعة.', next: 'ماشي' },
      ]
    : [
        { at: 'home', say: 'إيه ده؟! الحق، أم العقارب ظهرت عند القلعة!' },
        { at: 'castle', say: 'دي مش حد يقدر عليها لوحده. لازم كلنا نهجم ونهزمها سوا.', next: 'كمّل' },
        {
          at: 'castle',
          say: `إحنا ${arDigits(tale.players)}، ودمها ${thousands(tale.health)} علينا كلنا. كل واحد يهاجمها مرة كل ${arDigits(formatDuration(BEAST.event.everyHours * 3_600_000))}، واللي بينزل ما بيرجعش.`,
          next: 'كمّل',
        },
        {
          at: 'castle',
          say: `قدامنا ${tale.hours > 1 ? `${arDigits(tale.hours)} ساعة` : 'أقل من ساعة'}. لو عدّت وهي واقفة، كل واحد هيخسر نص الأراضي اللي احتلها، إلا اللي عليه درع الغياب.`,
          next: tale.lesson ? 'كمّل' : 'يلا',
        },
        ...(tale.lesson
          ? [
              {
                at: 'castle' as const,
                say: 'قبل ما تدخل عليها، تعالى أوريك بتقود فرقك إزاي.',
                next: 'وريني',
              },
            ]
          : []),
      ];

/** Height of Sanad's sheet on the screen. */
const SHEET = 322;

const sanadSays = (text: string): Block => {
  const h = 92;
  return {
    k: 'custom',
    h,
    sig: `story:${text}`,
    draw: ({ scene, parent, w }) => {
      const g = scene.add.graphics();
      g.fillStyle(0xfff3cc, 0.98).fillRoundedRect(0, 0, w, h, 14);
      g.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(0, 0, w, h, 14);
      const face = drawFighterToken(scene, 'shieldbearer', 1, { r: 24, badge: false }).setPosition(
        w - 42,
        52,
      );
      const t = kitText(scene, w - 84, h / 2, text, { size: 17, bold: true, width: w - 98 }).setOrigin(
        1,
        0.5,
      );
      if (t.height > h - 10) t.setScale((h - 10) / t.height);
      parent.add([g, face, t]);
    },
  };
};

export function BeastTelling({
  scene,
  tale,
  onDone,
}: {
  scene: RefObject<SeasonMapScene | null>;
  tale: Tale;
  onDone: () => void;
}) {
  const [beat, setBeat] = useState(0);
  const [ready, setReady] = useState(false);
  // The numbers he opened with: the map refreshes under him.
  const beats = useRef(talesBeats(tale)).current;
  const stage = useRef(tale.of).current;
  useEffect(() => {
    if (ready) return;
    const t = window.setInterval(() => scene.current?.ready && setReady(true), 100);
    return () => window.clearInterval(t);
  }, [ready, scene]);

  useEffect(() => {
    const s = scene.current;
    if (!ready || !s) return;
    s.staged = true;
    return () => {
      s.staged = false;
    };
  }, [ready, scene]);

  const now = beats[beat];
  useEffect(() => {
    if (!ready || now?.at !== 'home') return;
    const s = scene.current;
    s?.focusHome(SHEET);
    // The storm is there from the start: she comes out of it, once the camera has arrived.
    s?.setOmen('storm');
    const fly = window.setTimeout(() => s?.focusOmen(SHEET), 1900);
    const come = window.setTimeout(() => s?.setOmen(stage), 2900);
    const on = window.setTimeout(() => setBeat((b) => b + 1), stage === 'storm' ? 4600 : 6400);
    return () => [fly, come, on].forEach((t) => window.clearTimeout(t));
  }, [ready, now, scene, stage]);

  const model = useMemo<PanelModel | null>(() => {
    if (!ready || !now) return null;
    return {
      blocks: [
        sanadSays(now.say),
        now.next
          ? {
              k: 'button',
              label: now.next,
              w: 220,
              onTap: () => (beat + 1 < beats.length ? setBeat(beat + 1) : onDone()),
            }
          : {
              k: 'button',
              label: 'تخطّي',
              color: 'grey',
              w: 150,
              onTap: () => {
                scene.current?.setOmen(stage);
                onDone();
              },
            },
      ],
    };
  }, [ready, now, beat, beats, onDone, scene, stage]);
  return model && <PanelCanvas mode="sheet" label="سند" model={model} />;
}
