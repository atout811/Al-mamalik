import { useState } from 'react';
import {
  BUILDINGS,
  defenceEstimate,
  describeLateGame,
  LEADER_BOUNTY,
  rangeText,
  productionPerHour,
  TERRAINS,
  type BuildingId,
} from '@mamalik/shared';
import type { MapRegion, MapView } from '../api.ts';
import { formatGameTime, formatPerHour } from '../format.ts';
import {
  banditEstimate,
  producedResource,
  regionPoints,
  resourceName,
  type LiveLayer,
} from '../map/mapLive.ts';
import type { AtlasRegion } from '../map/mapStyle.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { KingdomState } from '../useKingdom.ts';
import { buildBlocks } from './BuildMenu.tsx';
import { defenceText } from './Guidance.tsx';

/** The sheet that rises when a region is tapped. Mine: build and send troops. Neutral and enemy: what to expect. */
export function RegionCard({
  region,
  info,
  state,
  live,
  myKingdomId,
  map,
  onSend,
  onOpenCapital,
  onOpenPolitics,
  onOpenField,
  onClose,
  guidedType,
}: {
  region: AtlasRegion;
  info: MapRegion | undefined;
  state: KingdomState;
  live: LiveLayer;
  myKingdomId: string;
  map: MapView;
  onSend: (from: string | null, to: string | null) => void;
  onOpenCapital: () => void;
  onOpenPolitics: (rivalId: string) => void;
  onOpenField: () => void;
  onClose: () => void;
  guidedType?: BuildingId | undefined;
}) {
  const [building, setBuilding] = useState(!!guidedType);
  const d = region.detail;
  const kingdom = state.kingdom;
  if (!d || !info) {
    return (
      <PanelCanvas
        mode="sheet"
        model={{
          title: 'إقليم مجهول',
          onClose,
          blocks: [{ k: 'text', text: 'محجوب بالضباب. ابعت كشّاف أو جيش يقرّب منه.' }],
        }}
      />
    );
  }
  const mine = d.ownerKingdomId === myKingdomId;
  const land = { terrain: d.terrain, hasIron: info.hasIron };
  const produces = producedResource(land);
  const points = info.occupiedById ? 0 : regionPoints({ ...land, isCapital: d.isCapital });
  const view = kingdom?.regions.find((r) => r.id === region.id);
  const here = kingdom?.buildings.filter((b) => b.regionId === region.id) ?? [];
  const troops = live.garrison.get(region.id) ?? 0;
  const fort = here.find((b) => b.type === 'fort')?.level ?? 0;
  const supplied = live.supplied.has(region.id);
  const headline = `${TERRAINS[d.terrain].nameAr}${d.isCapital ? ' · عاصمة' : ''}${info.hasIron ? ' · فيها حديد' : ''}`;
  const hasArmyElsewhere = (kingdom?.armies ?? []).some((a) => a.status === 'stationed' && a.regionId);
  const defence = mine
    ? defenceEstimate({
        ...land,
        troops,
        fortLevel: fort,
        ...(d.isCapital && kingdom ? { pieces: kingdom.fort.pieces } : {}),
      })
    : null;

  const blocks: Block[] = [];
  if (mine && building && view) {
    blocks.push(...buildBlocks(state, view, guidedType), {
      k: 'button',
      label: 'رجوع',
      color: 'red',
      onTap: guidedType ? onClose : () => setBuilding(false),
    });
    return <PanelCanvas mode="sheet" model={{ title: d.name, onClose, blocks }} label={d.name} />;
  }

  blocks.push({ k: 'text', text: headline, tone: 'muted' });
  if (info.occupiedByName)
    blocks.push({
      k: 'text',
      tone: 'bad',
      text: `حامية ${info.occupiedByName} ماسكة العاصمة. هزيمة الحامية تحرّر صاحب العاصمة.`,
    });
  if (info.protectedUntil && info.protectedUntil > state.now)
    blocks.push({
      k: 'text',
      text: `العاصمة محمية لحد ${formatGameTime(info.protectedUntil)}.`,
    });
  if (region.fog.kind === 'visible' && defence !== null)
    blocks.push({ k: 'text', text: defenceText(defence) });
  if (d.terrain === 'great_citadel' && map.lateGame) {
    const mineRow = map.scores.find((s) => s.kingdomId === myKingdomId);
    const line = describeLateGame(map.lateGame, mineRow, map.scores.length, myKingdomId, state.now).citadel;
    if (line) blocks.push({ k: 'text', tone: 'good', text: line.ar });
  }
  if (produces)
    blocks.push({
      k: 'text',
      text: `بتنتج ${resourceName(produces)}${points > 0 ? ` · بـ ${points} نقطة آخر الموسم` : ''}`,
    });

  if (mine) {
    if (view?.exposed)
      blocks.push({ k: 'text', tone: 'bad', text: 'الإقليم مكشوف. مفيش حامية وفيه مملكة تانية على الحدود.' });
    if (here.length > 0)
      blocks.push({
        k: 'chips',
        items: here.map((b) => {
          const out = productionPerHour(b.type as BuildingId, b.level, land);
          return {
            label: `${BUILDINGS[b.type as BuildingId]?.nameAr ?? b.type} ${b.level}${out ? ` · ${formatPerHour(out.ratePerHour)}` : ''}`,
            on: false,
          };
        }),
      });
    blocks.push(
      { k: 'text', text: `الحامية: ${troops} جندي · الحصن: ${fort > 0 ? `مستوى ${fort}` : 'لسه ما اتبناش'}` },
      {
        k: 'text',
        tone: supplied ? 'good' : 'bad',
        text: supplied ? 'خط الإمداد متصل بالعاصمة' : 'خط الإمداد مقطوع عن العاصمة',
      },
    );
    if (live.sieged.has(region.id)) blocks.push({ k: 'text', tone: 'bad', text: 'تحت الحصار' });
    const actions: { label: string; color?: 'blue' | 'red'; disabled?: boolean; onTap?: () => void }[] = [];
    if (d.isCapital) actions.push({ label: 'ادخل العاصمة', onTap: onOpenCapital });
    else actions.push({ label: 'دفاع الإقليم', onTap: onOpenField });
    if (view) actions.push({ label: 'ابني أو طوّر', color: 'red', onTap: () => setBuilding(true) });
    actions.push({
      label: 'ابعت جيش',
      color: 'red',
      disabled: troops === 0,
      onTap: () => onSend(region.id, null),
    });
    for (let i = 0; i < actions.length; i += 2) blocks.push({ k: 'buttons', items: actions.slice(i, i + 2) });
    if (troops > 0)
      blocks.push({ k: 'text', size: 14, tone: 'muted', text: 'أو اضغط مطوّل على الإقليم واسحب لأي وجهة.' });
  } else if (d.ownerKingdomId) {
    const rivalId = d.ownerKingdomId;
    blocks.push({ k: 'text', text: `ملك ${d.ownerName}${d.isCapital ? ' · عاصمته' : ''}` });
    if (map.scores.find((s) => s.kingdomId === (info.occupiedById ?? rivalId))?.leader)
      blocks.push({
        k: 'text',
        tone: 'good',
        text: `المتصدر في الترتيب: لو كسبته في معركة نقط المعركة ×${LEADER_BOUNTY.multiplier}`,
      });
    if (info.oathbreakerUntil && info.oathbreakerUntil > state.now)
      blocks.push({
        k: 'text',
        tone: 'bad',
        text: `ناقض العهد لحد ${formatGameTime(info.oathbreakerUntil)}`,
      });
    blocks.push(
      region.fog.kind === 'last-seen'
        ? { k: 'text', text: `آخر مشاهدة · ${formatGameTime(region.fog.seenAt)}` }
        : { k: 'text', tone: 'muted', text: 'حجم الحامية مجهول لحد ما تكشفه.' },
    );
    if (live.sieged.has(region.id)) blocks.push({ k: 'text', tone: 'bad', text: 'محاصَر' });
    blocks.push({
      k: 'buttons',
      items: [
        { label: 'عهود وتجارة', onTap: () => onOpenPolitics(rivalId) },
        { label: 'هاجم', color: 'red', disabled: !hasArmyElsewhere, onTap: () => onSend(null, region.id) },
      ],
    });
  } else {
    blocks.push(
      {
        k: 'text',
        text:
          d.banditTroops > 0
            ? `قطاع طرق · حوالي ${info.banditRange ? rangeText(info.banditRange) : banditEstimate(d.banditTroops)} مقاتل`
            : 'أرض فاضية من غير حامية',
      },
      { k: 'button', label: 'ابعت جيش', disabled: !hasArmyElsewhere, onTap: () => onSend(null, region.id) },
    );
  }
  return <PanelCanvas mode="sheet" model={{ title: d.name, onClose, blocks }} label={d.name} />;
}
