import {
  BUILDINGS,
  hoursUntilEmpty,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  RESOURCES,
  currentAmount,
  type BuildingId,
  type ResourceId,
} from '@mamalik/shared';
import type { KingdomView } from '../api.ts';
import { formatAmount, formatDuration, formatRate } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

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
const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? 'مبنى';
export const defenceText = (estimate: number) => `المهاجم محتاج حوالي ${estimate} جندي`;

/** Where one resource comes from and goes, opened from the HUD (moved out of the deleted Guidance screen). */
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
