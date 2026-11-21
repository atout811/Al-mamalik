import { useEffect, useRef, useState } from 'react';
import type { KingdomView, MapView } from '../api.ts';
import { momentCue, newFeedback, type Moment } from './moments.ts';
import { play } from './sound.ts';

const NOTICE_MS = 4200;
const BATTLE_MIN_MS = 6500;
const IMPACT_LEAD_MS = 240;

export function useMoments(kingdom: KingdomView | null, map: MapView | null, serverNow: number) {
  const previous = useRef<KingdomView | null>(null);
  const [queue, setQueue] = useState<{ kingdomId: string; moments: Moment[] } | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = kingdom;
    if (!kingdom || !before || before.id !== kingdom.id || before === kingdom) return;
    const { starts, moments } = newFeedback(
      before,
      kingdom,
      serverNow,
      (id) =>
        kingdom.regions.find((r) => r.id === id)?.name ??
        map?.regions.find((r) => r.id === id)?.name ??
        'الإقليم',
    );
    for (const cue of starts) play(cue);
    if (moments.length) {
      setQueue((pending) => ({
        kingdomId: kingdom.id,
        moments: [...(pending?.kingdomId === kingdom.id ? pending.moments : []), ...moments],
      }));
    }
  }, [kingdom, map, serverNow]);

  const moments = queue?.kingdomId === kingdom?.id ? queue?.moments : undefined;
  const active = moments?.[0] ?? null;
  const hasNext = (moments?.length ?? 0) > 1;
  const dismiss = () =>
    setQueue((pending) =>
      pending && pending.moments[0] === active ? { ...pending, moments: pending.moments.slice(1) } : pending,
    );

  useEffect(() => {
    if (!active) return;
    if (active.kind !== 'battle') {
      play(momentCue(active));
      return;
    }
    const impactDelay = active.arrival ? 160 : 0;
    if (active.arrival) play('arrival');
    const impact = window.setTimeout(() => play('hit'), impactDelay);
    const outcome = window.setTimeout(() => play(momentCue(active)), impactDelay + IMPACT_LEAD_MS);
    return () => {
      window.clearTimeout(impact);
      window.clearTimeout(outcome);
    };
  }, [active]);

  useEffect(() => {
    // Keep the share action on the last result until it is dismissed or another notice is ready.
    if (!active || (active.kind === 'battle' && !hasNext)) return;
    const timer = window.setTimeout(
      () =>
        setQueue((pending) =>
          pending && pending.moments[0] === active
            ? { ...pending, moments: pending.moments.slice(1) }
            : pending,
        ),
      active.kind === 'battle' ? BATTLE_MIN_MS : NOTICE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [active, hasNext]);
  return { active, dismiss };
}
