/**
 * "جيوشي" sheet: kingdom-wide overview of active warnings, forces on the road, and region forces.
 * Gives players a 1-tap way to jump to any moving force or region with soldiers.
 */
import type { MapArmyView, MapWarningView, SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { aidBrief } from './aidCard.ts';
import { unitsLine } from './armyCard.ts';
import { headCount, unitsOf } from './armyView.ts';
import { dangerChip } from './buildUi.ts';
import { activeWarnings, chipTime } from './marchView.ts';
import type { RegionTab } from './regionBuildCard.ts';
import { countTotal } from './trainView.ts';

const regionName = (map: SeasonMapView, id: string | null | undefined) =>
  map.regions.find((r) => r.id === id)?.name ?? 'إقليم';

/** One line: past three kinds, the two biggest and how many soldiers are left out. The region's card lists them all. */
function shortUnits(units: Parameters<typeof unitsLine>[0]): string {
  const kinds = Object.entries(units).filter(([, n]) => (n ?? 0) > 0);
  if (kinds.length <= 3) return unitsLine(units);
  const top = Object.fromEntries(kinds.sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 2));
  return `${unitsLine(top)} · و${arDigits(countTotal(units) - countTotal(top))}\u00A0غيرهم`;
}

function armyAction(map: SeasonMapView, a: MapArmyView): string {
  if (a.status === 'idle') return `واقف في ${regionName(map, a.regionId)}`;
  if (a.status === 'moving') {
    return `تحريك لـ ${regionName(map, a.targetRegionId ?? a.to)}`;
  }
  if (a.status === 'marching') {
    return `هجوم على ${regionName(map, a.targetRegionId ?? a.to)}`;
  }
  if (map.assaults?.some((q) => q.armyId === a.id))
    return `على باب ${regionName(map, a.targetRegionId ?? a.to)}: مستنيك`;
  if (a.status === 'fighting') return `بيحارب في ${regionName(map, a.targetRegionId ?? a.to)}`;
  return `راجع لـ ${regionName(map, a.targetRegionId ?? a.to)}`;
}

export function myArmiesSheet(opts: {
  map: SeasonMapView;
  now: number;
  onFocusArmy: (army: MapArmyView) => void;
  onFocusRegion: (regionId: string, tab: RegionTab) => void;
  onFocusWarning: (warning: MapWarningView) => void;
  /** Opens the battle an army of mine waits for. */
  onAssault: (assaultId: string) => void;
  onClose: () => void;
}): PanelModel {
  const { map, now } = opts;
  const blocks: Block[] = [];
  const warnings = activeWarnings(map, now);

  if (warnings.length > 0) {
    blocks.push(dangerChip(`⚠ فيه ${arDigits(warnings.length)} هجوم جاي على أرضك`));
    for (const w of warnings) {
      const attacker = map.kingdoms.find((k) => k.id === w.attackerKingdomId)?.name ?? 'عدو';
      blocks.push({
        k: 'row',
        title: `${attacker} جاي على ${regionName(map, w.regionId)}`,
        subtitle: `يوصل بعد ${chipTime(w.arrivesAt - now)} · جهّز الدفاع`,
        value: '‹',
        h: 64,
        onTap: () => opts.onFocusWarning(w),
      });
    }
  }

  const movingArmies = map.armies.filter((a) => a.mine && a.status !== 'idle');
  const forceRegions = map.regions.filter(
    (r) => r.ownerId === map.myKingdomId && countTotal(r.garrison ?? {}) > 0,
  );
  const stationedCount = forceRegions.reduce((n, r) => n + countTotal(r.garrison ?? {}), 0);
  const transitCount = movingArmies.reduce((n, a) => n + headCount(a), 0);
  const abroad = (map.aid ?? []).filter(
    (aid) => aid.senderId === map.myKingdomId && aid.status !== 'requested',
  );
  const abroadCount = abroad.reduce((n, aid) => n + aid.count, 0);
  const totalTroops = stationedCount + transitCount + abroadCount;

  blocks.push({
    k: 'text',
    size: 14,
    text: `إجمالي قواتك: ${arDigits(totalTroops)} جندي · في الأقاليم: ${arDigits(stationedCount)} · ${transitCount ? `في الطريق: ${arDigits(transitCount)}` : 'مفيش حد في الطريق'}${abroadCount ? ` · عند الحلفاء: ${arDigits(abroadCount)}` : ''}`,
  });

  if (movingArmies.length > 0) {
    blocks.push({ k: 'heading', text: `قوات في الطريق (${arDigits(movingArmies.length)})` });
    for (const a of movingArmies) {
      blocks.push({
        k: 'row',
        title: `${armyAction(map, a)} (${arDigits(headCount(a))}\u00A0جندي)`,
        subtitle: shortUnits(unitsOf(a)),
        value: a.arrivesAt && a.arrivesAt > now ? chipTime(a.arrivesAt - now) : '‹',
        h: 68,
        onTap: () => {
          const waits = map.assaults?.find((q) => q.armyId === a.id);
          if (waits) opts.onAssault(waits.id);
          else opts.onFocusArmy(a);
        },
      });
    }
  }

  if (abroad.length > 0) {
    blocks.push({ k: 'heading', text: 'جنودك عند حلفاءك' });
    for (const aid of abroad)
      blocks.push({
        k: 'row',
        title: `${aid.regionName} (${arDigits(aid.count)} جندي)`,
        subtitle: aidBrief(aid, map, now),
        value: '‹',
        h: 64,
        onTap: () => opts.onFocusRegion(aid.targetRegionId, 'army'),
      });
  }

  if (forceRegions.length > 0) {
    blocks.push({ k: 'heading', text: `قوات الأقاليم (${arDigits(forceRegions.length)})` });
    for (const r of forceRegions) {
      const n = countTotal(r.garrison ?? {});
      const guests =
        (map.aid ?? []).find(
          (aid) => aid.targetRegionId === r.id && aid.side === 'defence' && aid.status === 'defending',
        )?.count ?? 0;
      blocks.push({
        k: 'row',
        title: `${r.name ?? 'إقليم'} (${arDigits(n)} ${guests ? `+ ${arDigits(guests)} حليف` : 'جندي'})`,
        subtitle: shortUnits(r.garrison ?? {}),
        value: '‹',
        h: 64,
        onTap: () => opts.onFocusRegion(r.id, 'army'),
      });
    }
  }

  if (totalTroops === 0) {
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'text',
          text: 'مفيش قوات عندك لسه. ابني ثكنة ودرّب أول فرقة عشان تتحرك وتوسّع مملكتك.',
          center: true,
          tone: 'muted',
          size: 15,
        },
      ],
    });
  }

  if (totalTroops === 0) {
    const mine = map.kingdoms.find((k) => k.id === map.myKingdomId);
    const barracksRegion = map.regions.find(
      (r) => r.ownerId === map.myKingdomId && (r.slots ?? []).some((s) => s.building === 'barracks'),
    );
    const trainTarget =
      barracksRegion?.id ??
      mine?.capitalRegionId ??
      map.regions.find((r) => r.ownerId === map.myKingdomId)?.id ??
      null;
    if (trainTarget) {
      blocks.push({
        k: 'button',
        label: 'روح للتدريب',
        color: 'blue',
        onTap: () => opts.onFocusRegion(trainTarget, 'train'),
      });
    }
  }

  return {
    title: 'جيوشك',
    maxHeight: 0.74,
    onClose: opts.onClose,
    blocks,
  };
}
