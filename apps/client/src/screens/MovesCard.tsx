import {
  BUILDINGS,
  banditEstimate,
  dayOneQuests,
  rangeText,
  todaysMoves,
  type BuildingId,
} from '@mamalik/shared';
import type { MapView } from '../api.ts';
import { formatDuration } from '../format.ts';
import type { KingdomState } from '../useKingdom.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { readyByRegion, type ReadyItem } from '../ui/ready.ts';

/**
 * "Today's 3 moves" (design review B4): the three best next steps, each row a doorway that flies the map to the
 * place and rings it. Built from `todaysMoves` plus what is ready to collect.
 */
export function MovesCard({
  state,
  map,
  ready,
  onBuild,
  onRegion,
  onCollect,
  onQuests,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  ready: readonly ReadyItem[];
  onBuild: (regionId: string, type: BuildingId) => void;
  onRegion: (regionId: string) => void;
  onCollect: (regionId: string) => void;
  onQuests: () => void;
  onClose: () => void;
}) {
  const { kingdom, now } = state;
  if (!kingdom) return null;
  const moves = todaysMoves(kingdom, map, now);
  const regionName = (id: string) =>
    kingdom.regions.find((r) => r.id === id)?.name ?? map.regions.find((r) => r.id === id)?.name ?? 'إقليمك';
  const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? 'مبنى';
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const rows: Block[] = [];
  if (moves.incoming) {
    const { targetRegionId, arrivesAt } = moves.incoming;
    rows.push({
      k: 'row',
      title: 'جيش جاي عليك',
      subtitle: `${regionName(targetRegionId)} · بعد ${formatDuration(arrivesAt - now)}`,
      value: '!',
      h: 68,
      onTap: go(() => onRegion(targetRegionId)),
    });
  }
  const crate = readyByRegion(ready)[0];
  if (crate) {
    rows.push({
      k: 'row',
      title: `استلم ${ready.length} جاهز`,
      subtitle: regionName(crate.regionId),
      value: '›',
      h: 68,
      onTap: go(() => onCollect(crate.regionId)),
    });
  }
  if (moves.upgrade) {
    const { type, level, regionId } = moves.upgrade;
    rows.push({
      k: 'row',
      title: `طوّر ${buildingName(type)}`,
      subtitle: `${regionName(regionId)} · مستوى ${level}`,
      value: '›',
      h: 68,
      onTap: go(() => onBuild(regionId, type)),
    });
  }
  if (moves.bandits) {
    const { id, name, banditTroops, banditRange } = moves.bandits;
    rows.push({
      k: 'row',
      title: 'أضعف قطاع طرق',
      subtitle: `${name} · حوالي ${banditRange ? rangeText(banditRange) : banditEstimate(banditTroops)}`,
      value: '›',
      h: 68,
      onTap: go(() => onRegion(id)),
    });
  }
  const three = rows.slice(0, 3);
  const questsOpen = dayOneQuests(kingdom.quests).some((s) => !s.complete);
  const blocks: Block[] = [
    ...(three.length
      ? three
      : [
          {
            k: 'text' as const,
            tone: 'muted' as const,
            center: true,
            text: 'أول ما بناء يخلص أو جيش يقرب، هتلاقي الخطوة الجاية هنا.',
          },
        ]),
    ...(questsOpen
      ? [
          {
            k: 'row' as const,
            title: 'مهام أول يوم',
            subtitle: 'ابني، درّب، وخد أول إقليم',
            value: '›',
            h: 58,
            onTap: go(onQuests),
          },
        ]
      : []),
  ];
  return (
    <PanelCanvas mode="modal" label="تحركات النهارده" model={{ title: 'تحركات النهارده', blocks, onClose }} />
  );
}
