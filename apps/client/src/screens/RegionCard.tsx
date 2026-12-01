import { useState } from 'react';
import {
  BUILDINGS,
  banditLoot,
  lootText,
  POINTS,
  SCOUTING,
  defenceEstimate,
  describeLateGame,
  LEADER_BOUNTY,
  rangeText,
  productionPerHour,
  SITE_DEFS,
  TERRAINS,
  unitTotal,
  type BuildingId,
} from '@mamalik/shared';
import type { MapRegion, MapView } from '../api.ts';
import { DEMO } from '../demo.ts';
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
import { RESOURCE_ICONS } from '../ui/tsAssets.ts';
import type { KingdomState } from '../useKingdom.ts';
import { buildBlocks } from './BuildMenu.tsx';
import { defenceText } from './ResourceDetails.tsx';
import { defendersText, useQuickAttack, warPreviewBlocks, type AttackDraft } from './quickAttack.ts';
import { goalBlocks } from './goalPicker.ts';
import { regionDefenceBlocks, wallName } from './regionDefence.ts';

/** The sheet that rises when a region is tapped. Mine: build and send troops. Neutral and enemy: what to expect. */
export function RegionCard({
  region,
  info,
  state,
  live,
  myKingdomId,
  map,
  onSend,
  onClose,
  guidedType,
  onOpenSite,
}: {
  region: AtlasRegion;
  info: MapRegion | undefined;
  state: KingdomState;
  live: LiveLayer;
  myKingdomId: string;
  map: MapView;
  onSend: (from: string | null, to: string | null, draft?: AttackDraft) => void;
  onClose: () => void;
  guidedType?: BuildingId | undefined;
  onOpenSite: (key: string) => void;
}) {
  const [building, setBuilding] = useState(!!guidedType);
  const [showMore, setShowMore] = useState(false);
  const hostile =
    !!region.detail && region.detail.ownerKingdomId !== myKingdomId && region.fog.kind !== 'unseen';
  const owner = region.detail?.ownerKingdomId;
  const ownVassal = !!owner && state.kingdom?.vassals.some((v) => v.id === owner);
  const ownOverlord = !!owner && owner === state.kingdom?.vassalage?.overlordId;
  const quick = useQuickAttack(
    state,
    map,
    region.id,
    hostile && !ownVassal && !ownOverlord && !!(owner || region.detail?.banditTroops),
    onClose,
  );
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
  const sites = region.fog.kind === 'visible' ? (info.sites ?? []) : [];
  const siteItems = sites.map(({ key, kind, workers }) => ({
    icon: RESOURCE_ICONS[SITE_DEFS[kind].resource],
    label: mine ? `${SITE_DEFS[kind].nameAr} · ${workers}` : SITE_DEFS[kind].nameAr,
    onTap: () => onOpenSite(key),
  }));
  const siteChips: Block[] = siteItems.length ? [{ k: 'chips', items: siteItems }] : [];
  if (!d.ownerKingdomId && d.banditTroops === 0 && kingdom) {
    // Settling was deleted in v2-cleanup: empty land is shown, not claimed from here.
    const blocks: Block[] = [
      { k: 'text', text: 'أرض فاضية', tone: 'muted' },
      { k: 'text', text: `${points} نقطة آخر الموسم`, tone: 'good' },
      ...siteChips,
    ];
    return <PanelCanvas mode="sheet" model={{ title: d.name, onClose, blocks }} label={d.name} />;
  }
  const view = kingdom?.regions.find((r) => r.id === region.id);
  const here = kingdom?.buildings.filter((b) => b.regionId === region.id) ?? [];
  const troops = live.garrison.get(region.id) ?? 0;
  const fort = here.find((b) => b.type === 'fort')?.level ?? 0;
  const supplied = live.supplied.has(region.id);
  const headline = `${TERRAINS[d.terrain].nameAr}${d.isCapital ? ' · عاصمة' : ''}${info.hasIron ? ' · فيها حديد' : ''}`;
  const defence =
    mine && d.isCapital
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
      color: 'grey',
      onTap: guidedType ? onClose : () => setBuilding(false),
    });
    return <PanelCanvas mode="sheet" model={{ title: d.name, onClose, blocks }} label={d.name} />;
  }

  const details: Block[] = [{ k: 'text', text: headline, tone: 'muted' }];
  if (info.occupiedByName)
    details.push({
      k: 'text',
      tone: 'bad',
      text: `حامية ${info.occupiedByName} ماسكة العاصمة. هزيمة الحامية تحرّر صاحب العاصمة.`,
    });
  if (info.protectedUntil && info.protectedUntil > state.now)
    details.push({ k: 'text', text: `العاصمة محمية لحد ${formatGameTime(info.protectedUntil)}.` });
  if (region.fog.kind === 'visible' && defence !== null)
    details.push({ k: 'text', text: defenceText(defence) });
  if (d.terrain === 'great_citadel' && map.lateGame) {
    const mineRow = map.scores.find((s) => s.kingdomId === myKingdomId);
    const line = describeLateGame(map.lateGame, mineRow, map.scores.length, myKingdomId, state.now).citadel;
    if (line) details.push({ k: 'text', tone: 'good', text: line.ar });
  }
  if (produces)
    details.push({
      k: 'text',
      text: `بتنتج ${resourceName(produces)}${points > 0 ? ` · بـ ${points} نقطة آخر الموسم` : ''}`,
    });

  let summary = '';
  const entries: { label: string; onTap: () => void }[] = [];
  const main: Block[] = [];
  if (mine) {
    summary = d.isCapital
      ? `${headline} · الحامية ${troops}`
      : `ملكك · ${headline} · الإمداد ${supplied ? 'متصل' : 'مقطوع'}`;
    if (view?.exposed)
      details.push({
        k: 'text',
        tone: 'bad',
        text: 'الإقليم مكشوف. مفيش حامية وفيه مملكة تانية على الحدود.',
      });
    if (here.length > 0)
      details.push({
        k: 'chips',
        items: here.map((b) => {
          const out = productionPerHour(b.type as BuildingId, b.level, land);
          return {
            label: `${BUILDINGS[b.type as BuildingId]?.nameAr ?? 'مبنى'} ${b.level}${out ? ` · ${formatPerHour(out.ratePerHour)}` : ''}`,
            on: false,
          };
        }),
      });
    details.push(
      { k: 'text', text: `الحامية: ${troops} جندي · الحصن: ${fort > 0 ? `مستوى ${fort}` : 'لسه ما اتبناش'}` },
      {
        k: 'text',
        tone: supplied ? 'good' : 'bad',
        text: supplied ? 'خط الإمداد متصل بالعاصمة' : 'خط الإمداد مقطوع عن العاصمة',
      },
    );
    if (live.sieged.has(region.id)) details.push({ k: 'text', tone: 'bad', text: 'تحت الحصار' });
    if (troops > 0)
      details.push({ k: 'text', size: 14, tone: 'muted', text: 'أو اضغط مطوّل على الإقليم واسحب لأي وجهة.' });
    if (d.isCapital) {
      main.push({
        k: 'buttons',
        items: [{ label: 'ابعت جيش', disabled: troops === 0, onTap: () => onSend(region.id, null) }],
      });
      if (view) entries.push({ label: 'ابني أو طوّر', onTap: () => setBuilding(true) });
    } else {
      if (view && kingdom) {
        main.push(...regionDefenceBlocks(state, kingdom, map, view, fort, troops));
        entries.push({ label: 'ابني أو طوّر', onTap: () => setBuilding(true) });
      }
      if (troops > 0) entries.push({ label: 'ابعت جيش', onTap: () => onSend(region.id, null) });
    }
  } else {
    const rivalId = d.ownerKingdomId;
    if (rivalId) {
      summary = `${d.isCapital ? 'عاصمة' : 'ملك'} ${d.ownerName ?? ''}`;
      const output = sites
        .filter(({ ratePerHour }) => ratePerHour > 0)
        .map(
          ({ kind, ratePerHour }) =>
            `${resourceName(SITE_DEFS[kind].resource)} ${formatPerHour(ratePerHour)}/س`,
        )
        .join(' · ');
      const score = d.isCapital && !info.occupiedById ? POINTS.perVassal : points;
      const reward = [
        output ? `بيطلع ${output}` : produces && !d.isCapital ? `مورد الأرض ${resourceName(produces)}` : null,
        score > 0 ? `${score} نقطة آخر الموسم` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      if (reward) main.push({ k: 'text', text: reward, size: 15, tone: 'good' });
      if (!d.isCapital && d.fortLevel && region.fog.kind === 'visible')
        main.push({ k: 'text', size: 15, text: `${wallName(d.fortLevel)} (${d.fortLevel})` });
      if (ownVassal || ownOverlord) {
        main.push({
          k: 'text',
          text: ownVassal ? 'دي أرض تابعة ليك.' : 'دي أرض المملكة اللي إنت تابع ليها.',
        });
      } else {
        if (quick.defenders)
          main.push({ k: 'text', size: 15, text: defendersText(quick.defenders, state.now) });
        else
          main.push({
            k: 'chips',
            items: [
              { label: defendersText(null, state.now) },
              {
                label: quick.scoutable ? `ابعت كشّاف · ${SCOUTING.borderScoutGold} دهب` : 'ابعت كشّاف من حدودك',
                disabled: state.busy || !quick.scoutable || DEMO,
                onTap: quick.sendScout,
              },
            ],
          });
        if (quick.source) {
          main.push(
            ...goalBlocks(quick.goal, quick.setGoal, quick.info?.goal ?? quick.last?.goal, {
              goals: quick.goals,
              isCapital: d.isCapital,
              occupied: !!info.occupiedById,
            }),
            {
              k: 'text',
              size: 15,
              text: `${quick.count} من ${unitTotal(quick.sourceUnits)} جندي`,
            },
            { k: 'chips', items: quick.presets },
          );
        }
        main.push(...warPreviewBlocks(quick, state.now));
        if (quick.source && (!quick.last || quick.goals.length)) {
          if (quick.holdMs)
            main.push({ k: 'text', size: 14, tone: 'bad', text: 'دوس مطوّل على الزر عشان تأكد.' });
          main.push({
            k: 'button',
            label: quick.label,
            color: 'red',
            w: 300,
            disabled: !quick.canSend,
            ...(quick.holdMs ? { holdMs: quick.holdMs } : {}),
            onTap: quick.send,
          });
        }
      }
      if (map.scores.find((s) => s.kingdomId === (info.occupiedById ?? rivalId))?.leader)
        details.push({
          k: 'text',
          tone: 'good',
          text: `المتصدر في الترتيب: لو كسبته في معركة نقط المعركة ×${LEADER_BOUNTY.multiplier}`,
        });
      if (info.oathbreakerUntil && info.oathbreakerUntil > state.now)
        details.push({
          k: 'text',
          tone: 'bad',
          text: `ناقض العهد لحد ${formatGameTime(info.oathbreakerUntil)}`,
        });
      if (region.fog.kind === 'last-seen')
        details.push({ k: 'text', text: `آخر مشاهدة · ${formatGameTime(region.fog.seenAt)}` });
      if (live.sieged.has(region.id)) details.push({ k: 'text', tone: 'bad', text: 'محاصَر' });
    } else {
      const text =
        d.banditTroops > 0
          ? `قطاع طرق · حوالي ${info.banditRange ? rangeText(info.banditRange) : banditEstimate(d.banditTroops)} مقاتل`
          : 'أرض فاضية من غير حامية';
      summary = text;
      details.push({ k: 'text', text });
      const loot = lootText(banditLoot(info));
      if (loot) main.push({ k: 'text', text: `الغنيمة · ${loot}`, tone: 'good' });
      main.push(...warPreviewBlocks(quick, state.now), {
        k: 'button',
        label: 'طهّر الأرض وخدها',
        color: 'red',
        w: 300,
        disabled: !quick.canSend,
        onTap: quick.send,
      });
    }
  }

  const links: { label: string; onTap: () => void }[] = [];
  if (hostile && owner && d.isCapital && quick.source)
    links.push({
      label: 'ارسم الخطة',
      onTap: () => onSend(quick.source, region.id, { units: quick.units, goal: quick.goal }),
    });
  if (entries.length > 0 || details.length > 1)
    links.push({ label: 'المزيد…', onTap: () => setShowMore(true) });

  if (showMore)
    return (
      <PanelCanvas
        mode="sheet"
        model={{
          title: d.name,
          onClose,
          blocks: [
            ...details,
            ...entries.map((e): Block => ({
              k: 'row',
              title: e.label,
              value: '›',
              h: 56,
              onTap: e.onTap,
            })),
            { k: 'button', label: 'رجوع', color: 'grey', w: 160, onTap: () => setShowMore(false) },
          ],
        }}
        label={d.name}
      />
    );
  const first: Block[] = [{ k: 'text', text: summary, tone: 'muted', size: 15 }];
  const hostilePlayer = hostile && !!owner;
  if (!hostilePlayer && !(mine && !d.isCapital)) first.push(...siteChips);
  first.push(...main);
  const footer = [...links, ...(hostilePlayer || (mine && !d.isCapital) ? siteItems : [])];
  if (footer.length) first.push({ k: 'chips', items: footer });
  return (
    <PanelCanvas
      mode="sheet"
      model={{ title: d.name, onClose, blocks: first, regionDefenceArt: mine && !d.isCapital }}
      label={d.name}
    />
  );
}
