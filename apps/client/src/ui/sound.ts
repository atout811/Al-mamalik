import type { SfxName } from './gameArt.ts';

import { readAudioSettings, writeAudioSetting, type AudioSettingKey } from './audioSettings.ts';

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

// Read once at load, before any tap can start the music.
let preferences = readAudioSettings(storage());
const listeners = new Set<() => void>();
export const audioPreferences = () => preferences;
export function onAudioChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Flip music or sound effects; applies at once (music stops or starts without a reload). */
export function setAudioPreference(key: AudioSettingKey, value: boolean): void {
  preferences = writeAudioSetting(storage(), preferences, key, value);
  if (gain) gain.gain.value = preferences.sfx ? 1 : 0;
  updateMusic();
  for (const listener of listeners) listener();
}

let tapped = false;
let context: AudioContext | undefined;
let gain: GainNode | undefined;
type SoundName = SfxName | 'waterStep' | 'beastRoar' | 'beastHurt' | 'beastDie';
const samples = new Map<SoundName, Promise<AudioBuffer | undefined>>();
const VOLUME: Partial<Record<SoundName, number>> = {
  tap: 0.22,
  page: 0.28,
  hit: 0.28,
  hitHeavy: 0.34,
  win: 0.3,
  lose: 0.2,
  waterStep: 0.28,
  // Heard all through a battle: under the blows and the traps.
  arrows: 0.05,
  arrowsHit: 0.081,
  clash: 0.068,
  heal: 0.034,
  potThrow: 0.062,
  potSmash: 0.093,
  aimed: 0.112,
  mirror: 0.087,
  shieldWall: 0.186,
  storm: 0.093,
  horn: 0.062,
  sandPit: 0.124,
  charge: 0.192,
  brace: 0.186,
  breach: 0.174,
  stakes: 0.174,
  fireTrap: 0.155,
  burst: 0.18,
  beastRoar: 0.32,
  beastHurt: 0.22,
  beastDie: 0.34,
};

/** A short splash with a second, quieter spray. Generated once for this audio context. */
function waterStep(audio: AudioContext): AudioBuffer {
  const duration = 0.23;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
  const data = buffer.getChannelData(0);
  let low = 0;
  let state = 17;
  for (let i = 0; i < data.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const white = state / 0x80000000 - 1;
    low += (white - low) * 0.23;
    const t = i / audio.sampleRate;
    const spray = Math.max(0, t - 0.042);
    const envelope =
      Math.min(1, t * 150) * Math.exp(-23 * t) + Math.min(0.4, spray * 25) * Math.exp(-25 * spray);
    data[i] = (low * 0.8 + white * 0.13) * envelope;
  }
  return buffer;
}

function sample(audio: AudioContext, name: SoundName) {
  const cached = samples.get(name);
  if (cached) return cached;
  if (name === 'waterStep') {
    const generated = Promise.resolve(waterStep(audio));
    samples.set(name, generated);
    return generated;
  }
  const loading = fetch(`/assets/sfx/${name}.ogg`)
    .then((response) => {
      if (!response.ok) throw new Error('Sound unavailable');
      return response.arrayBuffer();
    })
    .then((bytes) => audio.decodeAudioData(bytes))
    .catch(() => {
      samples.delete(name);
      return undefined;
    });
  samples.set(name, loading);
  return loading;
}

/** Fetches sounds ahead, so the first one of each kind is not late. */
export function prepare(names: readonly SoundName[]): void {
  if (!preferences.sfx || !context) return;
  for (const name of names) void sample(context, name);
}

export function play(name: SoundName): void {
  if (!preferences.sfx || document.hidden || !context || !gain) return;
  const audio = context;
  const output = gain;
  void sample(audio, name).then((buffer) => {
    if (!buffer || !preferences.sfx || document.hidden || audio.state !== 'running') return;
    const source = audio.createBufferSource();
    const level = audio.createGain();
    level.gain.value = VOLUME[name] ?? 0.5;
    source.buffer = buffer;
    source.connect(level).connect(output);
    source.start();
    source.onended = () => {
      source.disconnect();
      level.disconnect();
    };
  });
}

// The files themselves are quiet: iPhones ignore an audio element's volume and would play them at full loudness.
const TRACKS = {
  ambient: 'market-soft.mp3',
  battle: 'battle-soft.mp3',
} as const;
let track: keyof typeof TRACKS = 'ambient';
let loadedTrack: keyof typeof TRACKS | undefined;
let music: HTMLAudioElement | undefined;
let pace = 1;

export function setBattleMusic(active: boolean): void {
  track = active ? 'battle' : 'ambient';
  updateMusic();
}

/** How fast the music runs: a little over 1 presses on, 0 is silence until it is set again. */
export function setMusicPace(rate: number): void {
  pace = rate;
  updateMusic();
}

function updateMusic(): void {
  if (!pace || !tapped || !preferences.music || document.hidden) {
    music?.pause();
    return;
  }
  if (!music) {
    music = new Audio();
    music.preload = 'none';
    music.loop = true;
  }
  if (loadedTrack !== track) {
    loadedTrack = track;
    music.src = `/assets/music/${TRACKS[track]}`;
  }
  // A new file starts at the default rate.
  music.defaultPlaybackRate = music.playbackRate = pace;
  if (music.paused) void music.play().catch(() => undefined);
}

function tap(): void {
  if (!tapped) {
    tapped = true;
    // Opening the audio device (new AudioContext) and the music take tens of ms on a phone. The first tap of a
    // visit usually opens a card: let that card draw first. The tap still counts as the user's gesture then
    // (the browser keeps it active for a few seconds).
    requestAnimationFrame(() => window.setTimeout(cue, 0));
    return;
  }
  cue();
}

function cue(): void {
  if (preferences.sfx && typeof AudioContext !== 'undefined') {
    try {
      if (!context) {
        context = new AudioContext();
        gain = context.createGain();
        gain.connect(context.destination);
      }
      if (context.state !== 'running') {
        void context.resume().then(
          () => play('tap'),
          () => undefined,
        );
      } else play('tap');
    } catch {
      // Audio is optional on devices without an available output.
    }
  }
  updateMusic();
}

/** Phaser canvases and native controls share one tap cue. Dragging and pinching stay quiet. */
export function listenForAudioGestures(root: HTMLElement): void {
  const taps = new Map<number, { x: number; y: number; at: number }>();
  const surface = (event: Event) =>
    (event.target as Element | null)?.closest('canvas, button:not(:disabled), summary, input:not(:disabled)');
  const tolerance = 8;
  root.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isTrusted) return;
      if (!event.isPrimary) taps.clear();
      else if (event.button === 0 && surface(event)) {
        taps.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp });
      }
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (event) => {
      const start = taps.get(event.pointerId);
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > tolerance) {
        taps.delete(event.pointerId);
      }
    },
    true,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      const start = taps.get(event.pointerId);
      taps.delete(event.pointerId);
      if (
        start &&
        event.isTrusted &&
        event.timeStamp - start.at < 450 &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <= tolerance
      )
        tap();
    },
    true,
  );
  document.addEventListener('pointercancel', (event) => taps.delete(event.pointerId), true);
  root.addEventListener(
    'click',
    (event) => {
      if (event.isTrusted && event.detail === 0 && surface(event)) tap();
    },
    true,
  );
  document.addEventListener('visibilitychange', updateMusic);
}
