import {
  BUILDINGS,
  banditEstimate,
  rangeText,
  hoursUntilEmpty,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  dayOneQuests,
  activeDayOneStep,
  RESOURCES,
  suggestedBuild,
  todaysMoves,
  currentAmount,
  nearbyEmptyLand,
  type BuildingId,
  type QuestStepId,
  type ResourceCost,
  type ResourceId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { formatAmount, formatDuration, formatRate } from '../format.ts';
import type { KingdomState } from '../useKingdom.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

const QUEST_LABEL: Record<QuestStepId, string> = {
  farm: 'ابني مزرعة',
  barracks: 'ابني ثكنة',
  land: 'خد أول أرض: ابعت جيشك على المعسكر الصغير جنبك',
  settle: 'استوطن الأرض الفاضية',
};
const SOURCE_LABEL = {
  capital: 'إنتاج العاصمة',
  sites: 'مواقع الموارد',
  upkeep: 'مصاريف الجيش',
  people: 'الشعب (ضرايب وأكل)',
  siege: 'إنتاج وقفه الحصار',
  tributeOut: 'جزية بتدفعها',
  tributeIn: 'جزية من التوابع',
  other: 'تعديلات الإنتاج',
};
const costText = (cost: ResourceCost) =>
  RESOURCES.filter((r) => cost[r.id])
    .map((r) => `${cost[r.id]} ${r.nameAr}`)
    .join(' · ');
const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? 'مبنى';
export const defenceText = (estimate: number) => `المهاجم محتاج حوالي ${estimate} جندي`;

export function objective(next: QuestStepId | null): string {
  return next ? QUEST_LABEL[next] : 'شوف التحركات المقترحة';
}

export function Guidance({
  state,
  map,
  onBuild,
  onRegion,
  onCamp,
  camp,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  onBuild: (regionId: string, type: BuildingId) => void;
  onRegion: (id: string) => void;
  onCamp: (id: string) => void;
  camp: MapView['regions'][number] | null;
  onClose: () => void;
}) {
  const { kingdom, now, busy, run } = state;
  if (!kingdom) return null;
  const moves = todaysMoves(kingdom, map, now);
  const quests = dayOneQuests(kingdom.quests);
  const active = activeDayOneStep(kingdom.quests, kingdom.queue);
  const regionName = (id: string) => map.regions.find((r) => r.id === id)?.name ?? 'إقليمك';
  const armyOnLand = kingdom.armies.some(
    (a) => a.status === 'stationed' && a.regionId && Object.values(a.units).some((n) => n),
  );
  const seasonOpen =
    kingdom.season.status !== 'ended' && now >= kingdom.season.startsAt && now < kingdom.season.endsAt;
  const emptyLand = nearbyEmptyLand(map)[0];
  const settling = map.settlements?.find((s) => s.kingdomId === kingdom.id);
  const children: Block[] = quests.flatMap((step): Block[] => {
    const summary: Block = {
      k: 'row',
      h: step.id === 'land' ? 82 : 58,
      ...(step.id === 'land' ? { wrapTitle: true } : {}),
      title: QUEST_LABEL[step.id],
      ...(step.reward
        ? { subtitle: step.claimed ? 'استلمت المكافأة' : `المكافأة ${costText(step.reward)}` }
        : {}),
      value: step.complete ? '✓' : step.id === active ? 'دلوقتي' : '',
    };
    const id = step.id;
    if (id !== 'settle' && step.complete && step.unlocked && !step.claimed && seasonOpen)
      return [
        summary,
        {
          k: 'chips',
          items: [
            {
              label: 'استلم المكافأة',
              disabled: busy,
              onTap: () => void run(() => api.claimQuest(kingdom.id, id)),
            },
          ],
        },
      ];
    if (id !== active || !seasonOpen) return [summary];

    if (id === 'land') {
      const enRoute = kingdom.armies.some((a) => a.status === 'marching' && a.targetRegionId === camp?.id);
      return [
        summary,
        ...(enRoute
          ? [{ k: 'text' as const, size: 14, text: 'جيشك في الطريق للإقليم.' }]
          : camp && armyOnLand
            ? [
                {
                  k: 'chips' as const,
                  items: [{ label: 'ورّيني المعسكر', onTap: () => onCamp(camp.id) }],
                },
              ]
            : [
                {
                  k: 'text' as const,
                  size: 14,
                  text: armyOnLand ? 'اختار إقليم محايد من الخريطة.' : 'درّب جيش عشان تقدر تبعته.',
                },
              ]),
      ];
    }
    if (id === 'settle') {
      const target = settling?.regionId ?? emptyLand?.id;
      return [
        {
          ...summary,
          ...(target ? { onTap: () => onRegion(target) } : {}),
          subtitle: settling ? 'المستوطنين اتحركوا' : (emptyLand?.name ?? 'دوّر على أرض فاضية جنب حدودك'),
        },
      ];
    }
    const option = suggestedBuild(
      { ...kingdom, regions: kingdom.regions.filter((r) => r.id === kingdom.capitalRegionId) },
      now,
      id,
    );
    return [
      summary,
      option
        ? {
            k: 'chips',
            items: [{ label: `افتح بناء ${buildingName(id)}`, onTap: () => onBuild(option.regionId, id) }],
          }
        : { k: 'text', size: 14, text: `استنى لحد ما تقدر تبني ${buildingName(id)}.` },
    ];
  });
  const suggestions: Block[] = [];
  if (moves.incoming) {
    const { targetRegionId, arrivesAt } = moves.incoming;
    suggestions.push({
      k: 'row',
      title: 'جيش جاي عليك',
      subtitle: `${regionName(targetRegionId)} · ${formatDuration(arrivesAt - now)}`,
      h: 68,
      value: 'افتح',
      onTap: () => onRegion(targetRegionId),
    });
  }
  if (moves.bandits) {
    const { id, name, banditTroops, banditRange } = moves.bandits;
    suggestions.push({
      k: 'row',
      title: 'أضعف قطاع طرق',
      subtitle: `${name} · حوالي ${banditRange ? rangeText(banditRange) : banditEstimate(banditTroops)}`,
      value: 'افتح',
      h: 68,
      onTap: () => onRegion(id),
    });
  }
  if (moves.upgrade) {
    const { type, level, regionId } = moves.upgrade;
    suggestions.push({
      k: 'row',
      title: `طوّر ${buildingName(type)}`,
      subtitle: `${regionName(regionId)} · مستوى ${level}`,
      value: 'افتح',
      h: 68,
      onTap: () => onBuild(regionId, type),
    });
  }
  const blocks: Block[] = [
    { k: 'card', title: 'مهام أول يوم', children },
    ...(suggestions.length ? [{ k: 'card' as const, title: 'تحركات النهارده', children: suggestions }] : []),
    ...(kingdom.results.length
      ? [
          {
            k: 'card' as const,
            title: 'إيه اللي اتغيّر؟',
            children: kingdom.results.map(({ line }) => ({ k: 'text' as const, size: 15, text: line })),
          },
        ]
      : []),
  ];
  return <PanelCanvas mode="modal" model={{ title: 'خطوتك الجاية', blocks, onClose }} />;
}

export function ResourceDetails({
  kingdom,
  resource,
  now,
  onClose,
}: {
  kingdom: KingdomView;
  resource: ResourceId;
  now: number;
  onClose: () => void;
}) {
  const name = RESOURCES.find((r) => r.id === resource)?.nameAr ?? 'مورد';
  const snapshot = kingdom.resources[resource];
  const sources = kingdom.resourceBreakdown[resource];
  const empty = hoursUntilEmpty(snapshot, now);
  const amount = currentAmount(snapshot, now);
  const blocks: Block[] = [
    {
      k: 'text',
      text: `في المخزن ${formatAmount(amount)}${amount > snapshot.cap ? ' · فوق السعة' : ' من'} ${formatAmount(snapshot.cap)}`,
    },
    ...sources.map((source): Block => {
      const label =
        source.kind === 'building'
          ? `${buildingName(source.building)} · ${kingdom.regions.find((r) => r.id === source.regionId)?.name ?? ''}`
          : SOURCE_LABEL[source.kind];
      return { k: 'text', size: 16, text: `${label}   ${formatRate(source.rate)}` };
    }),
    { k: 'heading', text: `الصافي ${formatRate(snapshot.ratePerHour)}` },
    ...(snapshot.ratePerHour < 0
      ? [{ k: 'text' as const, tone: 'bad' as const, text: 'الصرف أعلى من الدخل.' }]
      : []),
    ...(empty !== null && empty <= UPKEEP_WARNING_HOURS
      ? [
          {
            k: 'text' as const,
            tone: 'bad' as const,
            text:
              empty === 0
                ? resource === 'food'
                  ? `المخزون خلص. الجيش بيخسر ${STARVATION_LOSS_PER_HOUR * 100}% من جنوده كل ساعة.`
                  : 'المخزون خلص.'
                : `المخزون هيخلص خلال ${formatDuration(empty * 3_600_000)}.`,
          },
        ]
      : []),
  ];
  return <PanelCanvas mode="modal" model={{ title: name, blocks, onClose }} />;
}
