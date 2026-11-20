import { useMemo, useRef } from 'react';
import type { KingdomView } from '../api.ts';
import { CapitalGrid, type CapitalGridHandle } from '../kingdom/CapitalGrid.tsx';
import { layoutCapital } from '../kingdom/layout.ts';
import { Loading } from '../ui/Shell.tsx';

/** Capital seen from above. Visual only (M2 step 1): editing comes with the fortifications step. */
export function CapitalScreen({ kingdom }: { kingdom: KingdomView | null }) {
  const handle = useRef<CapitalGridHandle | null>(null);
  const placed = useMemo(
    () => (kingdom ? layoutCapital(kingdom.buildings, kingdom.capitalRegionId) : []),
    [kingdom],
  );
  if (!kingdom) return <Loading />;
  return (
    <div className="world-map-wrap">
      <CapitalGrid placed={placed} handle={handle} />
      <div className="map-tools">
        <button className="icon-btn" aria-label="تكبير" onClick={() => handle.current?.zoomBy(1.4)}>
          +
        </button>
        <button className="icon-btn" aria-label="تصغير" onClick={() => handle.current?.zoomBy(1 / 1.4)}>
          −
        </button>
        <button className="icon-btn" aria-label="العاصمة كلها" onClick={() => handle.current?.zoomBy(0)}>
          ⤢
        </button>
      </div>
    </div>
  );
}
