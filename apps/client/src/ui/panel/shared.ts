import { useEffect, useState } from 'react';
import { isMuted, onMutedChange } from '../sound.ts';
import type { Block } from './blocks.ts';

/** The title screen's top: ribbon with the game name and its line. */
export const TITLE_LEAD: Block[] = [
  { k: 'gap', h: 24 },
  { k: 'title', text: 'الممالك', color: 'red' },
  { k: 'text', text: 'ابني مملكتك، واعقد أحلافك، واحذر من صاحبك', center: true, tone: 'cream', size: 16 },
  { k: 'gap', h: 6 },
];

export function useMuted(): boolean {
  const [muted, set] = useState(isMuted);
  useEffect(() => onMutedChange(set), []);
  return muted;
}
