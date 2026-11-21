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
const samples = new Map<SfxName, Promise<AudioBuffer | undefined>>();
const VOLUME: Partial<Record<SfxName, number>> = { tap: 0.22, page: 0.28, hit: 0.28, hitHeavy: 0.34 };

function sample(audio: AudioContext, name: SfxName) {
  const cached = samples.get(name);
  if (cached) return cached;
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

export function play(name: SfxName): void {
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
  tapped = true;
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
