import { describe, expect, it } from 'vitest';
import { AUDIO_KEYS, audioSettingValue, readAudioSettings, writeAudioSetting } from './audioSettings.ts';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('audio settings', () => {
  it('defaults both switches on', () => {
    expect(readAudioSettings(memory())).toEqual({ music: true, sfx: true });
    expect(readAudioSettings(undefined)).toEqual({ music: true, sfx: true });
  });

  it('keeps each switch on its own', () => {
    const store = memory();
    let settings = readAudioSettings(store);
    settings = writeAudioSetting(store, settings, 'music', false);
    expect(settings).toEqual({ music: false, sfx: true });
    expect(store.data.get(AUDIO_KEYS.music)).toBe('0');
    settings = writeAudioSetting(store, settings, 'sfx', false);
    settings = writeAudioSetting(store, settings, 'music', true);
    expect(settings).toEqual({ music: true, sfx: false });
  });

  it('reads the stored choice on the next launch', () => {
    const store = memory();
    writeAudioSetting(store, readAudioSettings(store), 'music', false);
    expect(readAudioSettings(store)).toEqual({ music: false, sfx: true });
  });

  it('keeps a player who muted everything before the split silent', () => {
    expect(readAudioSettings(memory({ 'mamalik.muted': '1' }))).toEqual({ music: false, sfx: false });
    expect(readAudioSettings(memory({ 'mamalik.muted': '1', 'mamalik.music': '1' }))).toEqual({
      music: true,
      sfx: false,
    });
    expect(readAudioSettings(memory({ 'mamalik.muted': '0', 'mamalik.music': '0' }))).toEqual({
      music: false,
      sfx: true,
    });
  });

  it('still applies a choice when storage refuses it', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readAudioSettings(broken)).toEqual({ music: true, sfx: true });
    expect(writeAudioSetting(broken, { music: true, sfx: true }, 'sfx', false)).toEqual({
      music: true,
      sfx: false,
    });
  });

  it('labels a row on or off', () => {
    expect(audioSettingValue(true)).toBe('شغالة');
    expect(audioSettingValue(false)).toBe('مقفولة');
  });
});
