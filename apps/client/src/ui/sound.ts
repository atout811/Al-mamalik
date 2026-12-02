import type { SfxName } from './tsAssets.ts';

type Preferences = { muted: boolean; music: boolean };

function read(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === '1';
  } catch {
    return fallback;
  }
}

const KEYS = { muted: 'mamalik.muted', music: 'mamalik.music' };
let preferences = { muted: read(KEYS.muted, false), music: read(KEYS.music, true) };
const listeners = new Set<() => void>();
export const audioPreferences = () => preferences;
export function onAudioChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAudioPreference(key: keyof Preferences, value: boolean): void {
  preferences = { ...preferences, [key]: value };
  try {
    localStorage.setItem(KEYS[key], value ? '1' : '0');
  } catch {
    // The choice still applies for this visit.
  }
  if (gain) gain.gain.value = preferences.muted ? 0 : 1;
  updateMusic();
  for (const listener of listeners) listener();
}

let tapped = false;
let context: AudioContext | undefined;
let gain: GainNode | undefined;
type SoundName = SfxName | 'waterStep';
const samples = new Map<SoundName, Promise<AudioBuffer | undefined>>();
const VOLUME: Partial<Record<SoundName, number>> = {
  tap: 0.22,
  page: 0.28,
  hit: 0.28,
  hitHeavy: 0.34,
  step: 0.25,
  waterStep: 0.28,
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

export function play(name: SoundName): void {
  if (preferences.muted || document.hidden || !context || !gain) return;
  const audio = context;
  const output = gain;
  void sample(audio, name).then((buffer) => {
    if (!buffer || preferences.muted || document.hidden || audio.state !== 'running') return;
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

const TRACKS = {
  ambient: 'Loop_Market_Day_0.mp3',
  battle: 'battle_8.mp3',
} as const;
let track: keyof typeof TRACKS = 'ambient';
let loadedTrack: keyof typeof TRACKS | undefined;
let music: HTMLAudioElement | undefined;

export function setBattleMusic(active: boolean): void {
  track = active ? 'battle' : 'ambient';
  updateMusic();
}

function updateMusic(): void {
  if (!tapped || preferences.muted || !preferences.music || document.hidden) {
    music?.pause();
    return;
  }
  if (!music) {
    music = new Audio();
    music.preload = 'none';
    music.loop = true;
    music.volume = 0.22;
  }
  if (loadedTrack !== track) {
    loadedTrack = track;
    music.src = `/assets/music/${TRACKS[track]}`;
  }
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
  if (!preferences.muted && typeof AudioContext !== 'undefined') {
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
