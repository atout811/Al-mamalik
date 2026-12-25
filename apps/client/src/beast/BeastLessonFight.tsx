/** Sanad's lesson, played. Nothing of it is kept. */
import { useMemo, useRef } from 'react';
import { BEAST } from '@mamalik/shared';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import { battleOf, resultOf } from './beastCards.ts';
import { BeastLayer } from './beastLayer.ts';
import { BeastLesson } from './beastLesson.ts';
import { lessonFight } from './lessonCourse.ts';

export function BeastLessonFight({ onDone }: { onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  const lesson = useMemo(() => {
    const made = lessonFight();
    const card = resultOf(BEAST.health, made.log);
    return {
      card,
      log: made.log,
      battle: battleOf(made.log),
      layer: new BeastLayer(made.log, { now: BEAST.health, full: BEAST.health }),
      controls: new BeastLesson(
        made,
        () => card,
        () => done.current(),
      ),
    };
  }, []);
  return (
    <ReplayPlayerV6
      battle={lesson.battle}
      log={lesson.log}
      viewer="attacker"
      guest={lesson.layer}
      live={lesson.controls}
      card={lesson.card}
      onClose={() => done.current()}
    />
  );
}
