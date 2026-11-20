/**
 * Short UI sounds, synthesised with Web Audio so there are no sound files to download.
 * Muting is remembered on this device only.
 */
const KEY = 'mamalik.muted';
let ctx: AudioContext | null = null;
let muted = readMuted();
const listeners = new Set<(muted: boolean) => void>();

function readMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(KEY, value ? '1' : '0');
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
  for (const l of listeners) l(value);
}

export function onMutedChange(listener: (muted: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type SoundName = 'tap' | 'confirm' | 'error' | 'page';

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(
  a: AudioContext,
  freq: number,
  start: number,
  length: number,
  volume: number,
  type: OscillatorType,
): void {
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(a.destination);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

export function play(name: SoundName): void {
  if (muted) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  switch (name) {
    case 'tap': // a soft wooden knock
      tone(a, 420, t, 0.07, 0.12, 'triangle');
      tone(a, 210, t, 0.05, 0.06, 'sine');
      break;
    case 'page': // two quick notes, like turning a page
      tone(a, 520, t, 0.08, 0.06, 'triangle');
      tone(a, 700, t + 0.05, 0.1, 0.05, 'triangle');
      break;
    case 'confirm': // a small oud-like rising chime (maqam hijaz steps)
      tone(a, 392, t, 0.18, 0.1, 'triangle');
      tone(a, 415.3, t + 0.07, 0.18, 0.09, 'triangle');
      tone(a, 523.3, t + 0.14, 0.35, 0.1, 'triangle');
      break;
    case 'error':
      tone(a, 180, t, 0.18, 0.12, 'square');
      break;
  }
}
