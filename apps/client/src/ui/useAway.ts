import { useCallback, useEffect, useRef, useState } from 'react';
import type { KingdomView } from '../api.ts';
import { AWAY_MIN_MS, awaySummary, readSeen, snapshotSeen, writeSeen, type AwaySummary } from './away.ts';
import { play } from './sound.ts';

const SAVE_EVERY_MS = 30_000;

/**
 * The return card. `last seen` is stored on this device: when the app opens (or comes back to the front) after
 * `AWAY_MIN_MS`, build the summary once the fresh kingdom has loaded. While the card is up the stamp is not moved,
 * so closing the app without reading it shows the card again.
 */
export function useAway(
  kingdom: KingdomView | null,
  readNow: () => number,
  burst: AwaySummary | null,
  clearBurst: () => void,
) {
  const [card, setCard] = useState<AwaySummary | null>(null);
  const latest = useRef({ kingdom, readNow, card });
  latest.current = { kingdom, readNow, card };
  const checked = useRef<string | null>(null);

  const check = useCallback(() => {
    const { kingdom: k, readNow: now } = latest.current;
    if (!k) return;
    const t = now();
    const seen = readSeen(k.id);
    if (seen && t - seen.at >= AWAY_MIN_MS) {
      const summary = awaySummary(k, seen, t);
      if (summary) {
        setCard(summary);
        play('page');
        return;
      }
    }
    writeSeen(k.id, snapshotSeen(k, t));
  }, []);

  // First load of each kingdom.
  const id = kingdom?.id ?? null;
  useEffect(() => {
    if (!id || checked.current === id) return;
    checked.current = id;
    check();
  }, [id, check]);

  // Keep the stamp fresh while the player is looking; check again when the app returns to the front.
  useEffect(() => {
    const stamp = () => {
      const { kingdom: k, readNow: now, card: open } = latest.current;
      if (k && !open) writeSeen(k.id, snapshotSeen(k, now()));
    };
    const onVisibility = () => {
      if (document.hidden) stamp();
      else window.setTimeout(check, 1500);
    };
    const timer = window.setInterval(() => {
      if (!document.hidden) stamp();
    }, SAVE_EVERY_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stamp);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stamp);
    };
  }, [check]);

  // Several results at once while the app was open (B2) arrive as the same kind of card.
  useEffect(() => {
    if (!burst) return;
    setCard((open) => open ?? burst);
    play('page');
    clearBurst();
  }, [burst, clearBurst]);

  const dismiss = useCallback(() => {
    const { kingdom: k, readNow: now } = latest.current;
    setCard(null);
    if (k) writeSeen(k.id, snapshotSeen(k, now()));
  }, []);
  return { card, dismiss };
}
