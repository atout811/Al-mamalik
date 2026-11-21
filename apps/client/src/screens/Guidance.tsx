import { useEffect, useRef, useState } from 'react';
import {
  BUILDINGS,
  banditEstimate,
  dayOneQuests,
  FIRST_TRAINING,
  firstTrainingStep,
  RESOURCES,
  suggestedBuild,
  todaysMoves,
  currentAmount,
  type BuildingId,
  type Completion,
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
  upkeep: 'مصاريف الجيش',
  siege: 'إنتاج وقفه الحصار',
  tributeOut: 'جزية بتدفعها',
  tributeIn: 'جزية من التوابع',
  other: 'تعديلات الإنتاج',
};
const costText = (cost: ResourceCost) =>
  RESOURCES.filter((r) => cost[r.id])
    .map((r) => `${cost[r.id]} ${r.nameAr}`)
    .join(' · ');
const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? type;
export const defenceText = (estimate: number) => `المهاجم محتاج حوالي ${estimate} جندي`;

export function objective(kingdom: KingdomView): string {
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
  const { kingdom, now, busy, run, actionError } = state;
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
            onTap: () => void run(() => api.train(kingdom.id, training.unit, training.count)),
          },
        ],
      },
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
    const { id, name, banditTroops } = moves.bandits;
    suggestions.push({
      k: 'row',
      title: 'أضعف قطاع طرق',
      subtitle: `${name} · حوالي ${banditEstimate(banditTroops)}`,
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
    ...(actionError ? [{ k: 'text' as const, text: actionError, tone: 'bad' as const }] : []),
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
  const name = RESOURCES.find((r) => r.id === resource)?.nameAr ?? resource;
  const snapshot = kingdom.resources[resource];
  const sources = kingdom.resourceBreakdown[resource];
  const blocks: Block[] = [
    {
      k: 'text',
      text: `في المخزن ${formatAmount(currentAmount(snapshot, now))} من ${formatAmount(snapshot.cap)}`,
    },
    ...sources.map((source): Block => {
      const label =
        source.kind === 'building'
          ? `${buildingName(source.building)} · ${kingdom.regions.find((r) => r.id === source.regionId)?.name ?? ''}`
          : SOURCE_LABEL[source.kind];
      return { k: 'text', size: 16, text: `${label}   ${formatRate(source.rate)}` };
    }),
    { k: 'heading', text: `الصافي ${formatRate(snapshot.ratePerHour)}` },
  ];
  return <PanelCanvas mode="modal" model={{ title: name, blocks, onClose }} />;
}

export function CompletionNotice({ results }: { results: Completion[] }) {
  const seen = useRef(new Set(results.map((r) => r.id)));
  const [pending, setPending] = useState<Completion[]>([]);
  useEffect(() => {
    const next = results.filter((r) => !seen.current.has(r.id)).reverse();
    if (!next.length) return;
    for (const r of next) seen.current.add(r.id);
    setPending((queue) => [...queue, ...next]);
  }, [results]);
  const shown = pending[0];
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setPending((queue) => queue.slice(1)), 4200);
    return () => window.clearTimeout(timer);
  }, [shown]);
  return shown ? (
    <PanelCanvas
      mode="float"
      className="completion-notice panel-float-note"
      label="نتيجة آخر أمر"
      model={{ blocks: [{ k: 'card', children: [{ k: 'text', text: shown.line, size: 15, tone: 'good' }] }] }}
    />
  ) : null;
}
