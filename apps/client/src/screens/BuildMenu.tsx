import {
  ACTIVE_MILESTONE,
  BUILDING_IDS,
  BUILDINGS,
  currentAmount,
  planBuild,
  RESOURCE_IDS,
  RESOURCES,
  shortfall,
  type ResourceCost,
} from '@mamalik/shared';
import { api, type KingdomView } from '../api.ts';
import { ERROR_MESSAGES, formatAmount, formatDuration } from '../format.ts';
import { buildingIcon, Icon } from '../ui/Icon.tsx';
import type { KingdomState } from '../useKingdom.ts';

type View = KingdomView['regions'][number];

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

/** What can be built or upgraded in one of my regions (moved here from the old Kingdom tab). */
export function BuildMenu({ state, region }: { state: KingdomState; region: View }) {
  const { kingdom, busy, now, run } = state;
  if (!kingdom) return null;
  const kingdomId = kingdom.id;
  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const options = BUILDING_IDS.filter((id) => BUILDINGS[id].milestone <= ACTIVE_MILESTONE)
    .map((id) => ({
      id,
      plan: planBuild({
        type: id,
        region: {
          id: region.id,
          terrain: region.terrain,
          hasIron: region.hasIron,
          isCapital: region.id === kingdom.capitalRegionId,
        },
        buildings: kingdom.buildings,
        queue: kingdom.queue.map((q) => ({ regionId: q.regionId, type: q.type, status: q.status })),
      }),
    }))
    .filter(
      (o) =>
        o.plan.ok || !['wrong_location', 'no_production_here', 'building_unavailable'].includes(o.plan.error),
    );
  return (
    <ul className="options">
      {options.map(({ id, plan }) => {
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
  );
}
