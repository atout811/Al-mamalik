import { useCallback, useEffect, useState } from 'react';
import {
  ACTIVE_MILESTONE,
  BUILDING_IDS,
  BUILDINGS,
  currentAmount,
  planBuild,
  RESOURCE_IDS,
  RESOURCES,
  shortfall,
  TERRAINS,
  type BuildingId,
  type ResourceAmounts,
  type ResourceCost,
} from '@mamalik/shared';
import { api, type KingdomView } from '../api.ts';
import {
  ERROR_MESSAGES,
  errorMessage,
  formatAmount,
  formatDuration,
  formatGameTime,
  formatRate,
} from '../format.ts';
import { useNow } from '../useNow.ts';

type View = KingdomView['regions'][number];

const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? type;

/** Cost as "خشب 60 · أكل 20". */
function costText(cost: ResourceCost): string {
  return RESOURCES.filter((r) => (cost[r.id] ?? 0) > 0)
    .map((r) => `${r.nameAr} ${cost[r.id]}`)
    .join(' · ');
}

export function Kingdom({
  kingdomId,
  onBack,
  onOpenMap,
}: {
  kingdomId: string;
  onBack: () => void;
  onOpenMap: (seasonId: string) => void;
}) {
  const [kingdom, setKingdom] = useState<KingdomView | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(offset);

  const apply = useCallback((r: { kingdom: KingdomView; serverNow: number }) => {
    setKingdom(r.kingdom);
    setOffset(r.serverNow - Date.now());
  }, []);

  const load = useCallback(
    () =>
      api
        .kingdom(kingdomId)
        .then(apply)
        .catch((err: unknown) => setError(errorMessage(err))),
    [kingdomId, apply],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // When a timer runs out, ask the server what finished (once per entry, after a short grace period).
  const dueId = kingdom?.queue.find((q) => q.completesAt !== null && q.completesAt <= now)?.id ?? null;
  useEffect(() => {
    if (!dueId) return;
    const t = setTimeout(() => void load(), 1200);
    return () => clearTimeout(t);
  }, [dueId, load]);

  async function run(action: () => Promise<{ kingdom: KingdomView; serverNow: number }>) {
    setBusy(true);
    setActionError(null);
    try {
      apply(await action());
    } catch (err) {
      setActionError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!kingdom) return <p className="muted">بنحمّل…</p>;

  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);

  function options(region: View) {
    return BUILDING_IDS.filter((id) => BUILDINGS[id].milestone <= ACTIVE_MILESTONE)
      .map((id) => ({
        id,
        plan: planBuild({
          type: id,
          region: {
            id: region.id,
            terrain: region.terrain,
            hasIron: region.hasIron,
            isCapital: region.id === kingdom?.capitalRegionId,
          },
          buildings: kingdom?.buildings ?? [],
          queue: (kingdom?.queue ?? []).map((q) => ({
            regionId: q.regionId,
            type: q.type,
            status: q.status,
          })),
        }),
      }))
      .filter(
        (o) =>
          o.plan.ok ||
          !['wrong_location', 'no_production_here', 'building_unavailable'].includes(o.plan.error),
      );
  }

  return (
    <div className="stack">
      <button className="link" onClick={onBack}>
        ← المواسم
      </button>
      <header>
        <h2>{kingdom.name}</h2>
        <p className="muted">{kingdom.season.name}</p>
        <button onClick={() => onOpenMap(kingdom.season.id)}>الخريطة</button>
      </header>

      {notStarted && (
        <p className="card notice">
          الموسم بيبدأ {formatGameTime(kingdom.season.startsAt)}. الإنتاج هيشتغل ساعتها.
        </p>
      )}

      <section className="card">
        <h3>المخزن</h3>
        <ul className="resources">
          {RESOURCES.map((r) => {
            const state = kingdom.resources[r.id];
            return (
              <li key={r.id}>
                <span className="res-name">{r.nameAr}</span>
                <span className="res-amount">
                  {formatAmount(have[r.id])}
                  <small> / {formatAmount(state.cap)}</small>
                </span>
                <span className="res-rate">{formatRate(state.ratePerHour)}</span>
              </li>
            );
          })}
        </ul>
        <p className="muted">
          السكان: {kingdom.population} من {kingdom.populationCap}
        </p>
      </section>

      <section className="card">
        <h3>الطابور</h3>
        {kingdom.queue.length === 0 ? (
          <p className="muted">مفيش بناء شغال دلوقتي.</p>
        ) : (
          <ul className="queue">
            {kingdom.queue.map((q) => (
              <li key={q.id}>
                <span>
                  <strong>{buildingName(q.type)}</strong> → مستوى {q.targetLevel}
                  <br />
                  <small className="muted">
                    {q.status === 'in_progress' && q.completesAt !== null
                      ? `باقي ${formatDuration(q.completesAt - now)}`
                      : `مستني دوره (${q.position ?? '؟'})`}
                  </small>
                </span>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => void run(() => api.cancelBuild(kingdomId, q.id))}
                >
                  إلغاء
                </button>
              </li>
            ))}
          </ul>
        )}
        {actionError && <p className="error">{actionError}</p>}
      </section>

      <section className="card">
        <h3>أراضيك</h3>
        <ul className="regions">
          {kingdom.regions.map((region) => {
            const buildings = kingdom.buildings.filter((b) => b.regionId === region.id);
            return (
              <li key={region.id}>
                <strong>
                  {region.name}
                  {region.id === kingdom.capitalRegionId && <span className="tag">العاصمة</span>}
                </strong>
                <span className="muted">
                  {TERRAINS[region.terrain].nameAr}
                  {region.hasIron && ' · فيها حديد'}
                </span>
                {buildings.length > 0 && (
                  <span>{buildings.map((b) => `${buildingName(b.type)} (مستوى ${b.level})`).join('، ')}</span>
                )}
                <details>
                  <summary>ابني أو طوّر</summary>
                  <ul className="options">
                    {options(region).map(({ id, plan }) => {
                      const missing = plan.ok ? shortfall(have as ResourceAmounts, plan.cost) : [];
                      const reason = !plan.ok
                        ? ERROR_MESSAGES[plan.error]
                        : missing.length > 0
                          ? ERROR_MESSAGES.not_enough_resources
                          : null;
                      return (
                        <li key={id}>
                          <span>
                            <strong>{BUILDINGS[id].nameAr}</strong>
                            {plan.ok && (
                              <>
                                {' '}
                                → مستوى {plan.targetLevel}
                                <br />
                                <small className="muted">
                                  {costText(plan.cost)} · {formatDuration(plan.seconds * 1000)}
                                  {!plan.startsNow && ' · هيستنى في الطابور'}
                                </small>
                              </>
                            )}
                            {reason && (
                              <>
                                <br />
                                <small className="error">{reason}</small>
                              </>
                            )}
                          </span>
                          <button
                            disabled={busy || notStarted || reason !== null}
                            onClick={() => void run(() => api.build(kingdomId, region.id, id))}
                          >
                            {plan.ok && plan.targetLevel > 1 ? 'طوّر' : 'ابني'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
