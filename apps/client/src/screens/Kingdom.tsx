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
  type ResourceCost,
} from '@mamalik/shared';
import { api, type KingdomView } from '../api.ts';
import { ERROR_MESSAGES, formatAmount, formatDuration, formatGameTime, formatPerHour } from '../format.ts';
import { buildingIcon, Icon } from '../ui/Icon.tsx';
import { Loading, Panel } from '../ui/Shell.tsx';
import { Army } from './Army.tsx';
import type { KingdomState } from '../useKingdom.ts';

type View = KingdomView['regions'][number];

const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? type;

function Cost({ cost }: { cost: ResourceCost }) {
  return (
    <span className="cost">
      {RESOURCES.filter((r) => (cost[r.id] ?? 0) > 0).map((r) => (
        <span key={r.id}>
          <Icon name={r.id} size={14} label={r.nameAr} />
          {cost[r.id]}
        </span>
      ))}
    </span>
  );
}

export function Kingdom({ state, kingdomId }: { state: KingdomState; kingdomId: string }) {
  const { kingdom, error, actionError, busy, now, run } = state;
  if (error && !kingdom) return <p className="panel error">{error}</p>;
  if (!kingdom) return <Loading />;

  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const day = Math.max(1, Math.floor((now - kingdom.season.startsAt) / 86_400_000) + 1);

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
      <Panel className="banner-panel">
        <h2 className="kingdom-name">{kingdom.name}</h2>
        <p className="muted">
          {kingdom.season.name}
          {!notStarted && ` · اليوم ${day}`}
        </p>
        <p className="rates-title">صافي الموارد في الساعة</p>
        <ul className="rates">
          {RESOURCES.map((r) => (
            <li key={r.id}>
              <Icon name={r.id} size={16} label={r.nameAr} />
              {formatPerHour(kingdom.resources[r.id].ratePerHour)}
            </li>
          ))}
        </ul>
      </Panel>

      {notStarted && (
        <p className="panel notice">
          الموسم بيبدأ {formatGameTime(kingdom.season.startsAt)}. الإنتاج هيشتغل ساعتها.
        </p>
      )}

      <Panel title="البنّايين">
        {kingdom.queue.length === 0 ? (
          <p className="muted center">مفيش بناء شغال دلوقتي. اختار حاجة تبنيها من أراضيك تحت.</p>
        ) : (
          <ul className="queue">
            {kingdom.queue.map((q) => {
              const running = q.status === 'in_progress' && q.completesAt !== null && q.startedAt !== null;
              const progress = running
                ? Math.min(
                    1,
                    (now - (q.startedAt ?? now)) / Math.max(1, (q.completesAt ?? now) - (q.startedAt ?? now)),
                  )
                : 0;
              return (
                <li key={q.id} className={running ? 'running' : 'waiting'}>
                  <span className="medal">
                    <Icon name={buildingIcon(q.type)} size={30} />
                  </span>
                  <span className="queue-body">
                    <strong>
                      {buildingName(q.type)} <small>← مستوى {q.targetLevel}</small>
                    </strong>
                    <span className="bar">
                      <i style={{ inlineSize: `${progress * 100}%` }} />
                    </span>
                    <small className="muted">
                      {running
                        ? `باقي ${formatDuration((q.completesAt ?? now) - now)}`
                        : `مستني دوره (${q.position ?? '؟'})`}
                    </small>
                  </span>
                  <button
                    className="btn small danger"
                    aria-label="إلغاء"
                    disabled={busy}
                    onClick={() => void run(() => api.cancelBuild(kingdomId, q.id))}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {actionError && <p className="error">{actionError}</p>}
      </Panel>

      <Army state={state} kingdomId={kingdomId} />

      <Panel title="أراضيك">
        <ul className="regions">
          {kingdom.regions.map((region) => {
            const buildings = kingdom.buildings.filter((b) => b.regionId === region.id);
            const capital = region.id === kingdom.capitalRegionId;
            return (
              <li key={region.id} className={capital ? 'capital' : ''}>
                <div className="region-head">
                  <strong>{region.name}</strong>
                  {capital && <span className="tag">العاصمة</span>}
                  <span className="muted">
                    {TERRAINS[region.terrain].nameAr}
                    {region.hasIron && ' · فيها حديد'}
                  </span>
                </div>
                {buildings.length > 0 && (
                  <ul className="chips">
                    {buildings.map((b) => (
                      <li key={b.type}>
                        <Icon name={buildingIcon(b.type)} size={18} />
                        {buildingName(b.type)} <b>{b.level}</b>
                      </li>
                    ))}
                  </ul>
                )}
                <details>
                  <summary className="btn secondary small">ابني أو طوّر</summary>
                  <ul className="options">
                    {options(region).map(({ id, plan }) => {
                      const missing = plan.ok
                        ? shortfall(have, plan.cost).map((resource) => {
                            const name = RESOURCES.find((r) => r.id === resource)?.nameAr ?? resource;
                            const amount = Math.ceil((plan.cost[resource] ?? 0) - have[resource]);
                            return `${formatAmount(amount)} ${name}`;
                          })
                        : [];
                      const reason = !plan.ok
                        ? ERROR_MESSAGES[plan.error]
                        : missing.length > 0
                          ? `ناقصك ${missing.join('، ')}`
                          : null;
                      return (
                        <li key={id} className={reason ? 'blocked' : ''}>
                          <span className="medal">
                            <Icon name={buildingIcon(id)} size={28} />
                          </span>
                          <span className="option-body">
                            <strong>
                              {BUILDINGS[id].nameAr}
                              {plan.ok && <small> ← مستوى {plan.targetLevel}</small>}
                            </strong>
                            {plan.ok && (
                              <small className="muted option-meta">
                                <Cost cost={plan.cost} />
                                <span className="time">⏳ {formatDuration(plan.seconds * 1000)}</span>
                                {!plan.startsNow && <span>هيستنى في الطابور</span>}
                              </small>
                            )}
                            {reason && <small className="error">{reason}</small>}
                          </span>
                          <button
                            className="btn small"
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
      </Panel>
    </div>
  );
}
