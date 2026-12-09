import { useSyncExternalStore } from 'react';
import { AUDIO_TITLES, audioSettingValue, type AudioSettings } from '../audioSettings.ts';
import { audioPreferences, onAudioChange, setAudioPreference } from '../sound.ts';
import type { Block } from './blocks.ts';

/** The title screen's top: ribbon with the game name and its line. */
export const TITLE_LEAD: Block[] = [
  { k: 'gap', h: 24 },
  { k: 'title', text: 'الممالك', color: 'red' },
  { k: 'text', text: 'ابني مملكتك، واعقد أحلافك، واحذر من صاحبك', center: true, tone: 'cream', size: 16 },
  { k: 'gap', h: 6 },
];

export function useAudioPreferences() {
  return useSyncExternalStore(onAudioChange, audioPreferences);
}

/** The two audio rows (music, sound effects): tap to switch; the change applies at once. */
export function audioRows(settings: AudioSettings, h?: number): Block[] {
  return (['music', 'sfx'] as const).map((key) => ({
    k: 'row' as const,
    title: AUDIO_TITLES[key],
    value: audioSettingValue(settings[key]),
    ...(h ? { h } : {}),
    onTap: () => setAudioPreference(key, !audioPreferences()[key]),
  }));
}

/** Just the music row, for screens outside a season (rooms): same setting and storage as the season menu. */
export function musicRow(settings: AudioSettings, h?: number): Block {
  return audioRows(settings, h)[0] as Block;
}
