import {
  BUILDINGS,
  banditEstimate,
  rangeText,
  hoursUntilEmpty,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  dayOneQuests,
  FIRST_TRAINING,
  firstTrainingStep,
  RESOURCES,
  suggestedBuild,
  todaysMoves,
  currentAmount,
  nearbyEmptyLand,
  type BuildingId,
  type QuestId,
  type ResourceCost,
  type ResourceId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { ERROR_MESSAGES, formatAmount, formatDuration, formatRate } from '../format.ts';
import type { KingdomState } from '../useKingdom.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

const QUEST_LABEL: Record<QuestId, string> = {
  farm: 'ابني مزرعة',
  spearmen: `درّب ${FIRST_TRAINING.count} حاملي رمح`,
  land: 'خد أول إقليم',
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

export function objective(kingdom: KingdomView): string {
  if (kingdom.quests.builtFarm && !kingdom.quests.settledLand) return 'استوطن الأرض الفاضية';
  const next = dayOneQuests(kingdom.quests).find((s) => !s.complete);
  return next ? QUEST_LABEL[next.id] : 'شوف التحركات المقترحة';
}

export function Guidance({
  state,
  map,
  onBuild,
  onRegion,
  onMarch,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  onBuild: (regionId: string, type: BuildingId) => void;
  onRegion: (id: string) => void;
  onMarch: (id: string) => void;
  onClose: () => void;
}) {
  const { kingdom, now, busy, run } = state;
  if (!kingdom) return null;
  const moves = todaysMoves(kingdom, map, now);
  const quests = dayOneQuests(kingdom.quests);
  const active = quests.find((step) => !step.complete);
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
      h: 58,
      title: QUEST_LABEL[step.id],
      subtitle: step.claimed ? 'استلمت المكافأة' : `المكافأة ${costText(step.reward)}`,
      value: step.complete ? '✓' : step.unlocked ? `${step.progress}/${step.goal}` : 'مقفولة',
    };
    if (step.complete && step.unlocked && !step.claimed && seasonOpen)
      return [
        summary,
        {
          k: 'chips',
          items: [
            {
              label: 'استلم المكافأة',
              disabled: busy,
              onTap: () => void run(() => api.claimQuest(kingdom.id, step.id)),
            },
          ],
        },
      ];
    if (step !== active || !seasonOpen) return [summary];

    if (step.id === 'land') {
      const camp = moves.bandits;
      const enRoute = kingdom.armies.some((a) => a.status === 'marching' && a.targetRegionId === camp?.id);
      return [
        summary,
        ...(enRoute
          ? [{ k: 'text' as const, size: 14, text: 'جيشك في الطريق للإقليم.' }]
          : camp && armyOnLand
            ? [
                {
                  k: 'chips' as const,
                  items: [{ label: `ابعت جيش لـ ${camp.name}`, onTap: () => onMarch(camp.id) }],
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
    const training = step.id === 'spearmen' ? firstTrainingStep(kingdom, now) : null;
    const prerequisite = step.id === 'farm' ? 'farm' : training?.kind === 'build' ? training.building : null;
    if (prerequisite) {
      const waiting = kingdom.queue.find((q) => q.type === prerequisite);
      const option = suggestedBuild(kingdom, now, prerequisite);
      return [
        summary,
        {
          k: 'text',
          size: 14,
          text: waiting?.completesAt
            ? `${buildingName(prerequisite)} هتخلص بعد ${formatDuration(waiting.completesAt - now)}.`
            : waiting
              ? `${buildingName(prerequisite)} في طابور البناء.`
              : option
                ? `مكان البناء: ${regionName(option.regionId)}`
                : `استنى لحد ما تقدر تبني ${buildingName(prerequisite)}.`,
        },
        ...(option && !waiting
          ? [
              {
                k: 'chips' as const,
                items: [
                  {
                    label: `افتح بناء ${buildingName(prerequisite)}`,
                    onTap: () => onBuild(option.regionId, prerequisite),
                  },
                ],
              },
            ]
          : []),
      ];
    }
    if (training?.kind === 'waiting') return [summary, { k: 'text', size: 14, text: 'الدفعة في التدريب.' }];
    if (training?.kind === 'blocked')
      return [summary, { k: 'text', size: 14, text: ERROR_MESSAGES[training.error] }];
    if (training?.kind !== 'order') return [summary];
    return [
      summary,
      { k: 'text', size: 14, text: costText(training.cost) },
      {
        k: 'chips',
        items: [
          {
            label: `درّب ${training.count} حاملي رمح`,
            disabled: busy,
            onTap: () => void run(() => api.train(kingdom.id, training.unit, training.count), false),
          },
        ],
      },
    ];
  });
  children.push({
    k: 'row',
    h: 68,
    title: 'استوطن الأرض الفاضية',
    value: kingdom.quests.settledLand ? '✓' : emptyLand && seasonOpen ? 'افتح' : '',
    ...(settling ? { subtitle: 'المستوطنين اتحركوا' } : emptyLand ? { subtitle: emptyLand.name } : {}),
    ...(!kingdom.quests.settledLand && emptyLand && seasonOpen
      ? { onTap: () => onRegion(settling?.regionId ?? emptyLand.id) }
      : {}),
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
