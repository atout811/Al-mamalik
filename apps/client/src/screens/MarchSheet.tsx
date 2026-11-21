import { useEffect, useMemo, useState } from 'react';
import {
  buildAttackPlan,
  isUnitId,
  previewAttack,
  unitTotal,
  UNITS,
  type ScoutSnapshot,
  type SiegeLog,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { formatDuration, formatGameTime } from '../format.ts';
import { routePreview } from '../map/mapLive.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import type { KingdomState } from '../useKingdom.ts';
import { AttackPlanner, draftFromPlanner, initialPlanner, type PlannerState } from './AttackPlanner.tsx';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const sideName = { N: 'الشمال', E: 'الشرق', S: 'الجنوب', W: 'الغرب' };

/** Confirm a march: which units, where, how long, what lies on the road. The map's drag and the card both end here. */
export function MarchSheet({
  state,
  map,
  from,
  to,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  from: string | null;
  to: string | null;
  onClose: () => void;
}) {
  const { kingdom, busy, now, run, actionError } = state;
  const stationed = (kingdom?.armies ?? []).filter(
    (a): a is KingdomView['armies'][number] & { regionId: string } =>
      a.status === 'stationed' && !!a.regionId,
  );
  const [source, setSource] = useState(from ?? stationed[0]?.regionId ?? '');
  const [target, setTarget] = useState(to ?? '');
  const army = stationed.find((a) => a.regionId === source);
  const [send, setSend] = useState<Record<string, number>>({});
  const units = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, n] of Object.entries(army?.units ?? {})) out[id] = Math.min(n ?? 0, send[id] ?? n ?? 0);
    return out;
  }, [army, send]);
  const chosen = Object.fromEntries(Object.entries(units).filter(([, n]) => n > 0));
  const route =
    source && target && unitTotal(chosen) > 0 ? routePreview(map, source, target, chosen, now) : null;
  const targetRegion = map.regions.find((r) => r.id === (route?.blockedAt ?? target));
  const nameOf = (id: string) => map.regions.find((r) => r.id === id)?.name ?? '؟';
  const enemy = targetRegion?.ownerKingdomId && targetRegion.ownerKingdomId !== map.myKingdomId;
  const enemyCapital = !!enemy && !!targetRegion?.isCapital;
  const kingdomId = kingdom?.id;
  const [planner, setPlanner] = useState<PlannerState>(initialPlanner);
  const [scout, setScout] = useState<ScoutSnapshot | null | undefined>(undefined);
  const [preview, setPreview] = useState<SiegeLog | null>(null);
  useEffect(() => {
    setScout(undefined);
    if (!enemyCapital || !kingdomId) return;
    let live = true;
    api
      .scout(kingdomId, target)
      .then((r) => live && setScout(r.scout))
      .catch(() => live && setScout(null));
    return () => {
      live = false;
    };
  }, [enemyCapital, target, kingdomId]);
  /** The plan the sheet shows is exactly what `march` sends. */
  const plan = enemyCapital ? buildAttackPlan(draftFromPlanner(planner, !!scout), chosen) : undefined;
  const bandits = !targetRegion?.ownerKingdomId && (targetRegion?.banditTroops ?? 0) > 0;

  return (
    <div className="march-sheet" role="dialog" aria-label="ابعت جيش" dir="rtl">
      <div className="sheet-head">
        <strong>
          {nameOf(source)} ← {target ? nameOf(target) : 'اختار الوجهة'}
        </strong>
        <button className="icon-btn" aria-label="اقفل" onClick={onClose}>
          ×
        </button>
      </div>
      {stationed.length > 1 && (
        <select
          aria-label="الجيش"
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setSend({});
          }}
        >
          {stationed.map((a) => (
            <option key={a.id} value={a.regionId}>
              جيش {nameOf(a.regionId)}
            </option>
          ))}
        </select>
      )}
      {!to && (
        <select aria-label="الوجهة" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">اختار الوجهة…</option>
          {map.regions
            .filter((r) => r.id !== source)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} {r.ownerName ? `(${r.ownerName})` : r.banditTroops > 0 ? '(قطاع طرق)' : ''}
              </option>
            ))}
        </select>
      )}
      <div className="sheet-units">
        {Object.entries(army?.units ?? {}).map(([id, n]) => (
          <label key={id}>
            {unitName(id)} <small className="muted">من {n}</small>
            <input
              type="number"
              min={0}
              max={n}
              value={units[id] ?? 0}
              onChange={(e) => setSend({ ...send, [id]: Math.max(0, Math.floor(Number(e.target.value))) })}
            />
          </label>
        ))}
        {!army && <small className="muted">مفيش جيش واقف هنا.</small>}
      </div>
      {route && (
        <div className="sheet-route">
          {route.blockedAt && (
            <small className="error">الجيش هيقف ويحارب عند حصن {nameOf(route.blockedAt)}.</small>
          )}
          {route.entrySide && <small>الدخول من {sideName[route.entrySide]}</small>}
          <small>
            ⏳ <b>{formatDuration((route.arrivesAt ?? now) - now)}</b> · يوصل{' '}
            <bdi>{formatGameTime(route.arrivesAt ?? now)}</bdi>
          </small>
          <small className="muted">على الطريق:</small>
          <ul>
            {route.stops.map((s) => (
              <li key={s.id} className={s.hostile ? 'error' : ''}>
                {s.name} · {s.label}
              </li>
            ))}
          </ul>
        </div>
      )}
      {enemyCapital && scout !== undefined && (
        <AttackPlanner snapshot={scout} army={chosen} value={planner} onChange={setPlanner} />
      )}
      {enemyCapital && scout && (
        <>
          <button
            className="btn small secondary"
            disabled={unitTotal(chosen) === 0}
            onClick={() => plan && setPreview(previewAttack(scout, chosen, plan, `preview:${target}`).log)}
          >
            معاينة الهجوم
          </button>
          <small className="preview-note">تقدير بس: الفخاخ مش باينة، وممكن فيه جنود ما شفناهم.</small>
        </>
      )}
      {preview && (
        <ReplayPlayer
          log={preview}
          placed={[]}
          role="attacker"
          title="معاينة (تقدير)"
          onClose={() => setPreview(null)}
        />
      )}
      {enemy && <small className="error">هتحارب صاحب الأرض عند الوصول، وهيجيله إنذار.</small>}
      {bandits && <small className="muted">قطاع طرق: هتحارب الحامية.</small>}
      {actionError && <p className="error">{actionError}</p>}
      <button
        className="btn"
        disabled={busy || !route || unitTotal(chosen) === 0}
        onClick={() =>
          void run(() => api.march(kingdom?.id ?? '', source, target, chosen, plan)).then(onClose)
        }
      >
        يلا
      </button>
    </div>
  );
}
