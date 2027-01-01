/** "معركة تدريب": Sanad's first battle, a small assault. Opened by the first question, the lobby and the season menu. */
import { useRef } from 'react';
import { AssaultGame } from '../assault/AssaultGame.tsx';
import { lessonFight } from '../assault/lesson.ts';

export function TrainingBattle({ onClose, nextLabel = 'تمام' }: { onClose: () => void; nextLabel?: string }) {
  const close = useRef(onClose);
  close.current = onClose;
  const fight = useRef(lessonFight({ label: nextLabel, go: () => close.current() }));
  return <AssaultGame shown={{ fight: fight.current }} />;
}
