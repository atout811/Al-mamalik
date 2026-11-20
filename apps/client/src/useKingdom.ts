import { useCallback, useEffect, useState } from 'react';
import { api, type KingdomView } from './api.ts';
import { errorMessage } from './format.ts';
import { play } from './ui/sound.ts';
import { useNow } from './useNow.ts';

type Reply = { kingdom: KingdomView; serverNow: number };

export interface KingdomState {
  kingdom: KingdomView | null;
  error: string | null;
  actionError: string | null;
  busy: boolean;
  /** Server time, ticking every second. */
  now: number;
  run: (action: () => Promise<Reply>) => Promise<void>;
}

/** Loads one kingdom and keeps it fresh. Shared by the resource bar and the kingdom screen. */
export function useKingdom(kingdomId: string | null): KingdomState {
  const [kingdom, setKingdom] = useState<KingdomView | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(offset);

  const apply = useCallback((r: Reply) => {
    setKingdom(r.kingdom);
    setOffset(r.serverNow - Date.now());
  }, []);

  const load = useCallback(async () => {
    if (!kingdomId) return;
    try {
      apply(await api.kingdom(kingdomId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [kingdomId, apply]);

  useEffect(() => {
    setKingdom(null);
    void load();
  }, [load]);

  // When a timer runs out, ask the server what finished (once per entry, after a short grace period).
  const dueId =
    kingdom?.queue.find((q) => q.completesAt !== null && q.completesAt <= now)?.id ??
    kingdom?.training.find((t) => t.completesAt !== null && t.completesAt <= now)?.id ??
    (kingdom?.fort.order && kingdom.fort.order.completesAt <= now ? kingdom.fort.order.id : undefined) ??
    kingdom?.armies.find((a) => a.status === 'marching' && a.arrivesAt !== null && a.arrivesAt <= now)?.id ??
    kingdom?.incoming.find((i) => i.arrivesAt <= now)?.armyId ??
    null;
  useEffect(() => {
    if (!dueId) return;
    const t = setTimeout(() => void load().then(() => play('confirm')), 1200);
    return () => clearTimeout(t);
  }, [dueId, load]);

  const run = useCallback(
    async (action: () => Promise<Reply>) => {
      setBusy(true);
      setActionError(null);
      try {
        apply(await action());
        play('confirm');
      } catch (err) {
        setActionError(errorMessage(err));
        play('error');
        await load();
      } finally {
        setBusy(false);
      }
    },
    [apply, load],
  );

  return { kingdom, error, actionError, busy, now, run };
}
