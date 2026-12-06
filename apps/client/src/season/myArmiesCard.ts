/**
 * "جيوشي" sheet: kingdom-wide overview of active warnings, standing/marching armies, and waiting reserves.
 * Gives players a 1-tap way to jump to any army or train their first squad when they have none.
 */
import { ARMY_RULES, type MapArmyView, type MapWarningView, type SeasonMapView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { unitsLine } from './armyCard.ts';
import { headCount, unitsOf } from './armyView.ts';
import { dangerChip } from './buildUi.ts';
import { activeWarnings, arrivalText } from './marchView.ts';
import type { RegionTab } from './regionBuildCard.ts';
import { countTotal } from './trainView.ts';

const regionName = (map: SeasonMapView, id: string | null | undefined) =>
  map.regions.find((r) => r.id === id)?.name ?? 'إقليم';

function armySubtitle(map: SeasonMapView, a: MapArmyView, now: number): string {
  const units = unitsLine(unitsOf(a));
  if (a.status === 'idle') return `واقف في ${regionName(map, a.regionId)} — ${units}`;
  if (a.status === 'moving') {
    const eta = a.arrivesAt ? ` — يوصل ${arrivalText(a.arrivesAt, now)}` : '';
    return `ماشي لـ ${regionName(map, a.targetRegionId ?? a.to)}${eta}`;
  }
  if (a.status === 'marching') {
    const eta = a.arrivesAt ? ` — ${arrivalText(a.arrivesAt, now)}` : '';
    return `طالع على ${regionName(map, a.targetRegionId ?? a.to)}${eta}`;
  }
  if (a.status === 'fighting') return `بيحارب في ${regionName(map, a.targetRegionId ?? a.to)}`;
  const eta = a.arrivesAt ? ` — يوصل ${arrivalText(a.arrivesAt, now)}` : '';
  return `راجع لـ ${regionName(map, a.targetRegionId ?? a.to)}${eta}`;
}

export function myArmiesSheet(opts: {
  map: SeasonMapView;
  now: number;
  onFocusArmy: (army: MapArmyView) => void;
  onFocusRegion: (regionId: string, tab: RegionTab) => void;
  onFocusWarning: (warning: MapWarningView) => void;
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
        title: `هجوم من ${attacker} على ${regionName(map, w.regionId)}`,
        subtitle: `يوصل ${arrivalText(w.arrivesAt, now)} · دوس للتفاصيل وتجهيز الدفاع`,
        value: '‹',
        h: 64,
        onTap: () => opts.onFocusWarning(w),
      });
    }
  }

  const armies = map.armies.filter((a) => a.mine);
  blocks.push({
    k: 'text',
    size: 14,
    text: `الجيوش: ${arDigits(armies.length)}/${arDigits(ARMY_RULES.maxArmies)} · جاهز: ${arDigits(armies.filter((a) => a.status === 'idle').length)} · في مهمة: ${arDigits(armies.filter((a) => a.status !== 'idle').length)}`,
  });
  const reserveRegions = map.regions.filter(
    (r) => r.ownerId === map.myKingdomId && countTotal(r.garrison ?? {}) > 0,
  );

  if (armies.length > 0) {
    blocks.push({ k: 'heading', text: `الجيوش (${arDigits(armies.length)})` });
    for (const a of armies) {
      blocks.push({
        k: 'row',
        title: `${a.name ?? 'جيش'} (${arDigits(headCount(a))} جندي)`,
        subtitle: armySubtitle(map, a, now),
        value: '‹',
        h: 68,
        onTap: () => opts.onFocusArmy(a),
      });
    }
  }

  if (reserveRegions.length > 0) {
    blocks.push({ k: 'heading', text: 'جنود احتياطي' });
    blocks.push({
      k: 'text',
      size: 14,
      tone: 'muted',
      text: 'الاحتياطي مش جيش جاهز للهجوم. شوف الجيوش الموجودة فوق.',
    });
    for (const r of reserveRegions) {
      const n = countTotal(r.garrison ?? {});
      blocks.push({
        k: 'row',
        title: `${r.name ?? 'إقليم'} (${arDigits(n)} جندي)`,
        subtitle: unitsLine(r.garrison ?? {}),
        value: '‹',
        h: 64,
        onTap: () => opts.onFocusRegion(r.id, 'army'),
      });
    }
  }

  const totalTroops =
    armies.reduce((n, a) => n + headCount(a), 0) +
    reserveRegions.reduce((n, r) => n + countTotal(r.garrison ?? {}), 0);

  if (armies.length === 0 && reserveRegions.length === 0) {
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'text',
          text: 'مفيش جيوش عندك لسه. ابني ثكنة ودرّب أول فرقة عشان تتحرك وتوسّع مملكتك.',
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
