import { useCallback, useEffect, useState } from 'react';
import { syncGameFiles } from './gameFiles.ts';

/** A smaller update downloads behind the game without a screen. */
const SHOW_FROM_BYTES = 1_500_000;
/** After this long the player may enter while the rest downloads. */
const OFFER_SKIP_MS = 20_000;

export interface GameFilesState {
  /** 0..1 while the download screen should show; null when the game may open. */
  readonly progress: number | null;
  readonly canSkip: boolean;
  readonly skip: () => void;
}

let started = false;

/** Starts the one download of this visit as soon as the app opens, so it also uses the time spent signing in. */
export function useGameFiles(enabled: boolean): GameFilesState {
  const [progress, setProgress] = useState<number | null>(null);
  const [canSkip, setCanSkip] = useState(false);
  const [skipped, setSkipped] = useState(false);

  useEffect(() => {
    if (!enabled || started) return;
    started = true;
    let timer: number | undefined;
    syncGameFiles((done, total) => {
      if (total < SHOW_FROM_BYTES) return;
      timer ??= window.setTimeout(() => setCanSkip(true), OFFER_SKIP_MS);
      setProgress(Math.floor((done / total) * 100) / 100);
    })
      .catch((err: unknown) => console.warn('game files:', err))
      .finally(() => {
        window.clearTimeout(timer);
        setProgress(null);
      });
  }, [enabled]);

  return { progress: skipped ? null : progress, canSkip, skip: useCallback(() => setSkipped(true), []) };
}
