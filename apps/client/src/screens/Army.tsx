import { useEffect, useState, type ReactNode } from 'react';
import {
  ACTIVE_MILESTONE,
  currentAmount,
  isUnitId,
  planTraining,
  RESOURCE_IDS,
  RESOURCES,
  shortfall,
  UNIT_IDS,
  UNITS,
  type ResourceAmounts,
  type UnitId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { ERROR_MESSAGES, formatDuration, formatGameTime } from '../format.ts';
import { ENDINGS } from '../share/endings.ts';
import { useBattleShare } from '../share/useShare.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { isSiegeLog } from '../replay/state.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type { KingdomState } from '../useKingdom.ts';
import { MarchSheet } from './MarchSheet.tsx';

const TRAINABLE = UNIT_IDS.filter((u) => UNITS[u].milestone <= ACTIVE_MILESTONE);
const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const unitList = (units: Partial<Record<string, number>>): string => {
  const entries = Object.entries(units).filter(([, n]) => (n ?? 0) > 0);
  return entries.length === 0 ? 'فاضي' : entries.map(([id, n]) => `${n} ${unitName(id)}`).join(' · ');
};
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;

/**
 * The army half of the command page as panel blocks (alerts, battle reports, training, armies), plus the overlays
 * it opens (march sheet, battle replay).
 */
export function useArmyBlocks(
  state: KingdomState,
  kingdomId: string,
): { blocks: Block[]; overlay: ReactNode } {
  const { kingdom, now, busy, run } = state;
  const [map, setMap] = useState<MapView | null>(null);
  const [replaying, setReplaying] = useState<KingdomView['battles'][number] | null>(null);
  const [marchFrom, setMarchFrom] = useState<string | null | undefined>(undefined);
  const [unit, setUnit] = useState<UnitId>('spearman');
  const [count, setCount] = useState(10);
  const share = useBattleShare();
  const seasonId = kingdom?.season.id;
  useEffect(() => {
    if (!seasonId) return;
    api
      .map(seasonId)
      .then((r) => setMap(r.map))
      .catch(() => setMap(null));
  }, [seasonId]);
  if (!kingdom) return { blocks: [], overlay: null };

  const regionName = (id: string | null) =>
    kingdom.regions.find((r) => r.id === id)?.name ?? map?.regions.find((r) => r.id === id)?.name ?? '؟';
  const stationed = kingdom.armies.filter((a) => a.status === 'stationed');
  const marching = kingdom.armies.filter((a) => a.status === 'marching');
  const blocks: Block[] = [];

  if (kingdom.incoming.length > 0)
    blocks.push({
      k: 'card',
      title: 'إنذار!',
      children: kingdom.incoming.map((i): Block => ({
        k: 'row',
        title: `جيش من ${i.fromKingdomName} جاي على ${regionName(i.targetRegionId)}`,
        subtitle: `يوصل ${formatGameTime(i.arrivesAt)} (بعد ${formatDuration(i.arrivesAt - now)}) · الحجم مجهول`,
        icon: iconKey(ICON.sword),
        h: 70,
      })),
    });

  if (kingdom.battles.length > 0) {
    const reports: Block[] = [];
    for (const b of kingdom.battles) {
      const mine = b.role === 'attacker' ? b.result === 'attacker_won' : b.result === 'defender_won';
      const [before, after] =
        b.role === 'attacker'
          ? [b.log.attackerBefore, b.log.attackerAfter]
          : [b.log.defenderBefore, b.log.defenderAfter];
      const [eBefore, eAfter] =
        b.role === 'attacker'
          ? [b.log.defenderBefore, b.log.defenderAfter]
          : [b.log.attackerBefore, b.log.attackerAfter];
      reports.push(
        { k: 'heading', text: `${mine ? 'نصر' : 'هزيمة'} في ${b.regionName}`, tone: mine ? 'good' : 'bad' },
        { k: 'text', tone: 'muted', size: 14, text: formatGameTime(b.foughtAt) },
        {
          k: 'text',
          size: 15,
          text: `${b.role === 'attacker' ? 'هجمت على' : 'هاجمك'} ${b.opponentName ?? 'قطاع طرق'}${
            b.captured ? (b.role === 'attacker' ? ' · احتليت الإقليم' : ' · الإقليم سقط') : ''
          }`,
        },
        { k: 'text', size: 15, text: `جيشك: ${unitList(before)} ← ${unitList(after)}` },
        { k: 'text', size: 15, text: `العدو: ${unitList(eBefore)} ← ${unitList(eAfter)}` },
        {
          k: 'text',
          size: 14,
          tone: 'muted',
          text: `${'rounds' in b.log ? `${b.log.rounds.length} جولات · ` : ''}${ENDINGS[b.log.ending] ?? ''}`,
        },
      );
      if (isSiegeLog(b.log))
        reports.push({ k: 'button', label: 'شوف الإعادة', color: 'red', onTap: () => setReplaying(b) });
      reports.push(
        ...share(b.id, {
          regionName: b.regionName,
          attackerName: b.role === 'attacker' ? kingdom.name : (b.opponentName ?? 'قطاع الطرق'),
          defenderName: b.role === 'attacker' ? b.opponentName : kingdom.name,
          result: b.result,
          captured: b.captured,
        }),
        { k: 'gap', h: 4 },
      );
    }
    blocks.push({ k: 'card', title: 'تقارير المعارك', children: reports });
  }

  // Training
  const def = UNITS[unit];
  const level =
    kingdom.buildings.find((b) => b.regionId === kingdom.capitalRegionId && b.type === def.trainedAt)
      ?.level ?? 0;
  const plan = planTraining({
    unit,
    count,
    buildingLevel: level,
    populationHeadroom: kingdom.populationCap - kingdom.population - kingdom.militaryPopulation,
  });
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const missing = plan.ok ? shortfall(have as ResourceAmounts, plan.cost) : [];
  const reason = !plan.ok
    ? ERROR_MESSAGES[plan.error]
    : missing.length > 0
      ? ERROR_MESSAGES.not_enough_resources
      : null;
  const training: Block[] = [
    {
      k: 'chips',
      items: TRAINABLE.map((u) => ({ label: UNITS[u].nameAr, on: u === unit, onTap: () => setUnit(u) })),
    },
    { k: 'stepper', label: 'العدد', value: count, min: 1, max: 500, onChange: setCount },
  ];
  if (plan.ok)
    training.push({
      k: 'text',
      tone: 'muted',
      size: 15,
      text: `⏳ ${formatDuration(plan.seconds * 1000)} · ${Object.entries(plan.cost)
        .map(([r, n]) => `${n} ${resName(r)}`)
        .join(' ، ')}`,
    });
  if (reason) training.push({ k: 'text', tone: 'bad', size: 15, text: reason });
  training.push({
    k: 'button',
    label: 'درّب',
    disabled: busy || reason !== null,
    onTap: () => void run(() => api.train(kingdomId, unit, count)),
  });
  for (const t of kingdom.training) {
    const running = t.status === 'in_progress' && t.completesAt !== null;
    training.push(
      {
        k: 'row',
        title: `${t.count} ${unitName(t.unit)}`,
        subtitle: running
          ? `باقي ${formatDuration((t.completesAt ?? now) - now)}`
          : `مستني دوره (${t.position ?? '؟'})`,
        icon: iconKey(ICON.sword),
        h: 66,
      },
      {
        k: 'button',
        label: 'إلغاء',
        color: 'red',
        w: 120,
        disabled: busy,
        onTap: () => void run(() => api.cancelTraining(kingdomId, t.id)),
      },
    );
  }
  blocks.push({ k: 'card', title: 'التدريب', children: training });

  // Armies
  const armies: Block[] = [];
  if (stationed.length === 0 && marching.length === 0)
    armies.push({ k: 'text', tone: 'muted', center: true, text: 'مفيش جيوش لسه. درّب جنود من فوق.' });
  for (const a of stationed)
    armies.push(
      {
        k: 'row',
        title: regionName(a.regionId),
        subtitle: unitList(a.units),
        icon: iconKey(ICON.shield),
        h: 66,
      },
      { k: 'button', label: 'ابعت جيش', w: 180, onTap: () => setMarchFrom(a.regionId) },
    );
  for (const a of marching)
    armies.push({
      k: 'row',
      title: `ماشي لـ ${regionName(a.targetRegionId)}`,
      subtitle: `${unitList(a.units)}\nيوصل ${formatGameTime(a.arrivesAt ?? now)} (بعد ${formatDuration((a.arrivesAt ?? now) - now)})`,
      icon: iconKey(ICON.sword),
      h: 78,
    });
  if (state.actionError) armies.push({ k: 'text', tone: 'bad', text: state.actionError });
  blocks.push({ k: 'card', title: 'الجيوش', children: armies });

  const overlay = (
    <>
      {marchFrom !== undefined && map && (
        <MarchSheet
          key={marchFrom ?? 'any'}
          state={state}
          map={map}
          from={marchFrom}
          to={null}
          onClose={() => setMarchFrom(undefined)}
        />
      )}
      {replaying && isSiegeLog(replaying.log) && (
        <ReplayPlayer
          key={replaying.id}
          log={replaying.log}
          placed={[]}
          role={replaying.role}
          title={replaying.regionName}
          onClose={() => setReplaying(null)}
        />
      )}
    </>
  );
  return { blocks, overlay };
}
