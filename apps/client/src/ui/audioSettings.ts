// The player's two audio switches: music and sound effects, each on or off, kept in localStorage.
// Both default to on. Before this split there was one "muted" switch that silenced everything: a player who had
// muted keeps silence (both off) until they choose otherwise.

export type AudioSettings = { music: boolean; sfx: boolean };
export type AudioSettingKey = keyof AudioSettings;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export const AUDIO_KEYS: Record<AudioSettingKey, string> = { music: 'mamalik.music', sfx: 'mamalik.sfx' };
const LEGACY_MUTED = 'mamalik.muted';

function get(store: Store | undefined, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function readAudioSettings(store: Store | undefined): AudioSettings {
  const legacyMuted = get(store, LEGACY_MUTED) === '1';
  const flag = (key: AudioSettingKey) => {
    const value = get(store, AUDIO_KEYS[key]);
    return value === null ? !legacyMuted : value === '1';
  };
  return { music: flag('music'), sfx: flag('sfx') };
}

/** The settings after flipping one switch; the choice is stored when storage allows it. */
export function writeAudioSetting(
  store: Store | undefined,
  current: AudioSettings,
  key: AudioSettingKey,
  value: boolean,
): AudioSettings {
  try {
    store?.setItem(AUDIO_KEYS[key], value ? '1' : '0');
  } catch {
    // The choice still applies for this visit.
  }
  return { ...current, [key]: value };
}

export const AUDIO_TITLES: Record<AudioSettingKey, string> = { music: 'الموسيقى', sfx: 'الأصوات' };

/** A settings row's value: on or off. */
export function audioSettingValue(on: boolean): string {
  return on ? 'شغالة' : 'مقفولة';
}
