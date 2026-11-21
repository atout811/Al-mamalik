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
  type BuildingId,
} from '@mamalik/shared';
import { api, type KingdomView } from '../api.ts';
import { DEMO, DEMO_BUILD_MS } from '../demo.ts';
import { ERROR_MESSAGES, formatAmount, formatDuration } from '../format.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type { KingdomState } from '../useKingdom.ts';

type View = KingdomView['regions'][number];

const costText = (cost: ResourceCost): string =>
  RESOURCES.filter((r) => (cost[r.id] ?? 0) > 0)
    .map((r) => `${cost[r.id]} ${r.nameAr}`)
    .join(' · ');

/** What can be built or upgraded in one of my regions, as panel rows. Tapping an enabled row orders the work. */
export function buildBlocks(state: KingdomState, region: View, only?: BuildingId): Block[] {
  const { kingdom, busy, now, run } = state;
  if (!kingdom) return [];
  const kingdomId = kingdom.id;
  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const options = BUILDING_IDS.filter(
    (id) => (!only || id === only) && BUILDINGS[id].milestone <= ACTIVE_MILESTONE,
  )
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
        timeFactor: kingdom.bonuses?.buildTimeFactor ?? 1,
      }),
    }))
    .filter(
      (o) =>
        o.plan.ok || !['wrong_location', 'no_production_here', 'building_unavailable'].includes(o.plan.error),
    );
  return options.map(({ id, plan }): Block => {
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
    const title = plan.ok ? `${BUILDINGS[id].nameAr} ← مستوى ${plan.targetLevel}` : BUILDINGS[id].nameAr;
    const sub = plan.ok
      ? `${costText(plan.cost)} · ⏳ ${formatDuration(DEMO ? DEMO_BUILD_MS : plan.seconds * 1000)}${plan.startsNow ? '' : ' · هيستنى في الطابور'}${reason ? `\n${reason}` : ''}`
      : (reason ?? '');
    const canBuild = !(busy || notStarted || reason !== null);
    return {
      k: 'row',
      title,
      subtitle: sub,
      icon: iconKey(ICON.hammer),
      h: 78,
      ...(canBuild
        ? {
            value: plan.ok && plan.targetLevel > 1 ? 'طوّر' : 'ابني',
            onTap: () => void run(() => api.build(kingdomId, region.id, id), false),
          }
        : {}),
    };
  });
}
