import { useEffect, useState, type ReactNode } from 'react';
import {
  recruitHeadroom,
  ACTIVE_MILESTONE,
  ARMY_ABROAD_UPKEEP_MULTIPLIER,
  VASSALAGE,
  armyUpkeep,
  currentAmount,
  isUnitId,
  previewTraining,
  RESOURCE_IDS,
  RESOURCES,
  shortfall,
  UNIT_IDS,
  UNITS,
  type ResourceAmounts,
  type UnitId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import {
  ERROR_MESSAGES,
  formatBill,
  formatDeadline,
  formatDuration,
  formatGameTime,
  formatPerHour,
} from '../format.ts';
import { armyName, customArmyName, renameArmy } from '../armyNames.ts';
import { ENDINGS } from '../share/endings.ts';
import { battleShareInfo, useBattleShare } from '../share/useShare.ts';
import { LiveBattle } from '../replay/LiveBattle.tsx';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { isSiegeLog } from '../replay/state.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type { KingdomState } from '../useKingdom.ts';
import { RebellionSheet } from './RebellionSheet.tsx';
import { effectLine } from './goalPicker.ts';
import { MarchSheet } from './MarchSheet.tsx';
import { growthHintBlocks } from '../kingdom/peoplePanel.ts';

const TRAINABLE = UNIT_IDS.filter((u) => UNITS[u].milestone <= ACTIVE_MILESTONE);
const LAST_TRAIN = 'mamalik.lasttrain.';
function readTraining(kingdomId: string): { unit: UnitId; count: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_TRAIN + kingdomId) ?? 'null') as {
      unit?: unknown;
      count?: unknown;
    } | null;
    return v && typeof v.unit === 'string' && isUnitId(v.unit) && typeof v.count === 'number' && v.count >= 1
      ? { unit: v.unit, count: v.count }
      : null;
  } catch {
    return null;
  }
}
function rememberTraining(kingdomId: string, unit: UnitId, count: number): void {
  try {
    localStorage.setItem(LAST_TRAIN + kingdomId, JSON.stringify({ unit, count }));
  } catch {
    // The shortcut just does not appear without storage.
  }
}
const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : 'جنود');
const unitList = (units: Partial<Record<string, number>>): string => {
  const entries = Object.entries(units).filter(([, n]) => (n ?? 0) > 0);
  return entries.length === 0 ? 'فاضي' : entries.map(([id, n]) => `${n} ${unitName(id)}`).join(' · ');
};
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';
const perHourText = formatBill;

export type ArmySheet =
  | { kind: 'rebellion' }
  | { kind: 'live'; id: string }
  | { kind: 'replay'; battle: KingdomView['battles'][number] }
  | { kind: 'march'; from: string | null };

/**
 * The army half of the command page as panel blocks (alerts, battle reports, training, armies), plus the overlays
 * it opens (march sheet, battle replay).
 */
export function useArmyBlocks(
  state: KingdomState,
  kingdomId: string,
  sheet: ArmySheet | null,
  setSheet: (sheet: ArmySheet) => void,
  closeSheet: () => void,
): { alert: Block[]; armies: Block[]; reports: Block[]; overlay: ReactNode } {
  const { kingdom, now, busy, run } = state;
  const [map, setMap] = useState<MapView | null>(null);
  const replaying = sheet?.kind === 'replay' ? sheet.battle : null;
  const [unit, setUnit] = useState<UnitId>('spearman');
  const [count, setCount] = useState(10);
  const [dismissing, setDismissing] = useState<{ regionId: string; unit: UnitId; count: number } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const [, setNameTick] = useState(0);
  const share = useBattleShare();
  const seasonId = kingdom?.season.id;
  useEffect(() => {
    if (!seasonId) return;
    api
      .map(seasonId)
      .then((r) => setMap(r.map))
      .catch(() => setMap(null));
  }, [seasonId]);
  if (!kingdom) return { alert: [], armies: [], reports: [], overlay: null };

  const regionName = (id: string | null) =>
    kingdom.regions.find((r) => r.id === id)?.name ?? map?.regions.find((r) => r.id === id)?.name ?? '؟';
  const stationed = kingdom.armies.filter((a) => a.status === 'stationed');
  const marching = kingdom.armies.filter((a) => a.status === 'marching');
  /** The incoming-attack card first, then the rest, grouped for the command tabs (design review C2). */
  const alert: Block[] = [];
  const reportBlocks: Block[] = [];
  const armyBlocks: Block[] = [];

  const capitalArmy = stationed.find((a) => a.regionId === kingdom.capitalRegionId);
  if (kingdom.vassalage)
    alert.push({
      k: 'card',
      title: `عاصمتك تحت حامية ${kingdom.vassalage.overlordName}`,
      children: [
        {
          k: 'text',
          text: `أقاليمك لسه معاك وبتدفع ${VASSALAGE.tributePct}% من الإنتاج. اختار جنود من العاصمة واهزم الحامية عشان تتحرر. أول ${VASSALAGE.capitalFoodReserveTroops} جندي في العاصمة محميين من المجاعة.`,
        },
        kingdom.vassalage.fightAt
          ? { k: 'text', text: `الثورة هتبدأ ${formatGameTime(kingdom.vassalage.fightAt)}.` }
          : {
              k: 'button',
              label: 'اختار جيش الثورة',
              disabled: busy || !capitalArmy,
              onTap: () => setSheet({ kind: 'rebellion' }),
            },
      ],
    });
  if (kingdom.furyUntil && kingdom.furyUntil > now)
    alert.push({
      k: 'text',
      tone: 'good',
      text: `غضب الثوار: إنتاج وتدريب أسرع ${VASSALAGE.furyBonusPct}% لحد ${formatGameTime(kingdom.furyUntil)}.`,
    });
  // Fights running now: open one to watch it unfold at the game clock's pace (M5 step 7).
  if (kingdom.liveBattles.length > 0)
    alert.push({
      k: 'card',
      title: 'مباشر الآن',
      children: kingdom.liveBattles.map((b): Block => ({
        k: 'row',
        title: `معركة ${b.regionName}${b.role === 'ally' ? ' (حليفك)' : ''}`,
        subtitle: `${b.attackerName} ضد ${b.defenderName ?? 'قطاع طرق'} · تخلص بعد ${formatDuration(b.endsAt - now)}`,
        value: 'اتفرج',
        icon: iconKey(ICON.sword),
        onTap: () => setSheet({ kind: 'live', id: b.id }),
        h: 70,
      })),
    });
  if (kingdom.incoming.length > 0)
    alert.push({
      k: 'card',
      title: 'إنذار!',
      children: kingdom.incoming.map((i): Block => ({
        k: 'row',
        title: `جيش من ${i.fromKingdomName} جاي على ${regionName(i.targetRegionId)}`,
        subtitle: `يوصل ${formatDeadline(i.arrivesAt, now)} · الحجم مجهول`,
        icon: iconKey(ICON.sword),
        h: 70,
      })),
    });

  const effectBlocks = (b: (typeof kingdom.battles)[number]): Block[] => {
    const line = effectLine(b.effect, b.role);
    return line ? [{ k: 'text', size: 15, tone: 'gold', text: line }] : [];
  };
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
            b.outcome === 'vassalised'
              ? ' · العاصمة سقطت وبقى صاحبها تابع، وأقاليمه فضلت معاه'
              : b.outcome === 'liberated'
                ? ` · العاصمة اتحررت. غضب الثوار: إنتاج وتدريب أسرع ${VASSALAGE.furyBonusPct}% لمدة ${VASSALAGE.furyHours} ساعة`
                : b.outcome === 'rebellion'
                  ? ' · حامية الاحتلال صدّت الثورة'
                  : b.captured
                    ? b.role === 'attacker'
                      ? ' · احتليت الإقليم'
                      : ' · الإقليم سقط'
                    : ''
          }`,
        },
        ...effectBlocks(b),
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
        reports.push({
          k: 'button',
          label: 'شوف الإعادة',
          onTap: () => setSheet({ kind: 'replay', battle: b }),
        });
      reports.push(...share(b.id, battleShareInfo(kingdom.name, b)), { k: 'gap', h: 4 });
    }
    reportBlocks.push({ k: 'card', title: 'تقارير المعارك', children: reports });
  }

  // Training
  const headroom = recruitHeadroom(kingdom.population, kingdom.militaryPopulation);
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  const rates = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) {
    have[id] = currentAmount(kingdom.resources[id], now);
    rates[id] = kingdom.resources[id].ratePerHour;
  }
  const previewFor = (u: UnitId, n: number) =>
    previewTraining({
      costFactor: kingdom.bonuses?.trainCostFactor ?? 1,
      unit: u,
      count: n,
      buildingLevel:
        kingdom.buildings.find((b) => b.regionId === kingdom.capitalRegionId && b.type === UNITS[u].trainedAt)
          ?.level ?? 0,
      populationHeadroom: headroom,
      stock: have,
      ratesPerHour: rates,
    });
  const trainPreview = previewFor(unit, count);
  /** One tap trains right away, but only when it is plainly fine: affordable and no income going negative. */
  const quickOk = (u: UnitId, n: number) => {
    const pv = previewFor(u, n);
    return (
      pv.plan.ok &&
      shortfall(have as ResourceAmounts, pv.plan.cost).length === 0 &&
      !pv.warnings.some((w) => w.newlyNegative)
    );
  };
  const trainNow = (u: UnitId, n: number) =>
    void run(() => api.train(kingdomId, u, n), false).then((ok) => {
      if (ok) rememberTraining(kingdomId, u, n);
    });
  const last = readTraining(kingdomId);
  const plan = trainPreview.plan;
  const missing = plan.ok ? shortfall(have as ResourceAmounts, plan.cost) : [];
  const reason = !plan.ok
    ? ERROR_MESSAGES[plan.error]
    : missing.length > 0
      ? ERROR_MESSAGES.not_enough_resources
      : null;
  const training: Block[] = [
    ...growthHintBlocks(
      kingdom.population,
      kingdom.populationCap,
      kingdom.people.populationChangePerHour,
      busy,
      () => void run(() => api.setPopularity(kingdom.id, { tax: 'low' }), false),
    ),
    {
      k: 'chips',
      items: TRAINABLE.map((u) => ({ label: UNITS[u].nameAr, on: u === unit, onTap: () => setUnit(u) })),
    },
    {
      k: 'chips',
      items: [
        ...[5, 10].map((n) => ({
          label: `درّب +${n}`,
          disabled: busy || !quickOk(unit, n),
          onTap: () => trainNow(unit, n),
        })),
        ...(last
          ? [
              {
                label: `زي المرة اللي فاتت: ${last.count} ${unitName(last.unit)}`,
                disabled: busy || !quickOk(last.unit, last.count),
                onTap: () => trainNow(last.unit, last.count),
              },
            ]
          : []),
      ],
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
  training.push({
    k: 'text',
    tone: 'muted',
    size: 15,
    text: `المصاريف بعد التدريب: ${perHourText(trainPreview.upkeepPerHour)} كل ساعة وهما في أراضيك (الأكل ×${ARMY_ABROAD_UPKEEP_MULTIPLIER} برّه). بياخدوا ${trainPreview.populationNeeded} مكان من السكان.`,
  });
  if (trainPreview.populationShortfall > 0)
    training.push({
      k: 'text',
      tone: 'bad',
      size: 15,
      text: `ناقص ${trainPreview.populationShortfall} مكان في السكان (المتاح ${Math.max(0, headroom)}). ابني بيوت أو سرّح جنود.`,
    });
  for (const w of trainPreview.warnings)
    training.push({
      k: 'text',
      tone: 'bad',
      size: 15,
      text: `تحذير: دخل ${resName(w.resource)} هينزل من ${formatPerHour(w.before)} لـ ${formatPerHour(w.after)} في الساعة${w.newlyNegative ? ' (هيبقى بالسالب)' : ''}.`,
    });
  if (reason) training.push({ k: 'text', tone: 'bad', size: 15, text: reason });
  training.push({
    k: 'button',
    label: trainPreview.warnings.some((w) => w.newlyNegative) ? 'درّب برضه' : 'درّب',
    disabled: busy || reason !== null,
    color: 'red' as const,
    onTap: () => trainNow(unit, count),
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
        color: 'grey',
        w: 120,
        disabled: busy,
        onTap: () => void run(() => api.cancelTraining(kingdomId, t.id)),
      },
    );
  }
  armyBlocks.push({ k: 'card', title: 'التدريب', children: training });

  // Armies
  const armies: Block[] = [];
  if (stationed.length === 0 && marching.length === 0)
    armies.push({
      k: 'text',
      tone: 'muted',
      center: true,
      text: 'درّب أول جنودك من قسم التدريب فوق. بعد ما يخلصوا هتلاقي جيشك هنا.',
    });
  for (const a of stationed) {
    const own = Object.entries(a.units).filter(([, n]) => (n ?? 0) > 0) as [UnitId, number][];
    const open = dismissing && dismissing.regionId === a.regionId ? dismissing : null;
    armies.push(
      {
        k: 'row',
        title: armyName(a, regionName),
        subtitle: unitList(a.units),
        icon: iconKey(ICON.shield),
        h: 66,
      },
      {
        k: 'buttons',
        items: [
          { label: 'ابعت جيش', onTap: () => setSheet({ kind: 'march', from: a.regionId }) },
          {
            label: 'غيّر الاسم',
            color: 'grey',
            onTap: () =>
              setRenaming(
                renaming?.id === a.id
                  ? null
                  : { id: a.id, value: customArmyName(a.id) ?? armyName(a, regionName) },
              ),
          },
          {
            label: open ? 'اقفل التسريح' : 'سرّح جنود',
            color: 'grey',
            onTap: () =>
              setDismissing(
                open ? null : { regionId: a.regionId ?? '', unit: own[0]?.[0] ?? 'spearman', count: 1 },
              ),
          },
        ],
      },
    );
    if (renaming?.id === a.id)
      armies.push(
        {
          k: 'input',
          id: `army-name-${a.id}`,
          label: 'اسم الجيش',
          value: renaming.value,
          maxLength: 24,
          onChange: (v) => (renaming.value = v),
        },
        {
          k: 'button',
          label: 'احفظ الاسم',
          w: 180,
          onTap: () => {
            renameArmy(a.id, renaming.value);
            setRenaming(null);
            setNameTick((n) => n + 1);
          },
        },
      );
    if (open) {
      const have = a.units[open.unit] ?? 0;
      const saves = armyUpkeep({ [open.unit]: open.count }, false, ARMY_ABROAD_UPKEEP_MULTIPLIER);
      armies.push(
        {
          k: 'chips',
          items: own.map(([id, n]) => ({
            label: `${unitName(id)} (${n})`,
            on: id === open.unit,
            onTap: () => setDismissing({ ...open, unit: id, count: Math.min(open.count, n) }),
          })),
        },
        {
          k: 'stepper',
          label: 'العدد',
          value: Math.min(open.count, Math.max(1, have)),
          min: 1,
          max: Math.max(1, have),
          onChange: (n) => setDismissing({ ...open, count: n }),
        },
        {
          k: 'text',
          size: 14,
          tone: 'muted',
          text: `التسريح نهائي ومفيش استرجاع للتكلفة. بيفضّي ${open.count * UNITS[open.unit].populationCost} مكان في السكان وبيوفر ${perHourText(saves)} كل ساعة.`,
        },
        {
          k: 'button',
          label: 'سرّح',
          color: 'red',
          disabled: busy || have < 1,
          onTap: () =>
            void run(() => api.dismiss(kingdomId, open.regionId, { [open.unit]: open.count }), false).then(
              (ok) => {
                if (ok) setDismissing(null);
              },
            ),
        },
      );
    }
  }
  for (const a of marching) {
    armies.push({
      k: 'row',
      title: `${armyName(a, regionName)} · ${a.returning ? 'راجع لـ' : 'ماشي لـ'} ${regionName(a.targetRegionId)}`,
      subtitle: `${unitList(a.units)}\nيوصل ${formatDeadline(a.arrivesAt ?? now, now)}`,
      icon: iconKey(ICON.sword),
      h: 78,
    });
    if (!a.returning)
      armies.push({
        k: 'button',
        label: 'رجّع الجيش',
        w: 180,
        disabled: busy,
        onTap: () => void run(() => api.recall(kingdomId, a.id)),
      });
  }
  armyBlocks.push({ k: 'card', title: 'الجيوش', children: armies });

  const overlay = (
    <>
      {sheet?.kind === 'rebellion' && capitalArmy && kingdom.vassalage && (
        <RebellionSheet
          key={capitalArmy.id}
          state={state}
          kingdomId={kingdomId}
          army={capitalArmy}
          onClose={closeSheet}
        />
      )}
      {sheet?.kind === 'march' && map && (
        <MarchSheet
          key={sheet.from ?? 'any'}
          state={state}
          map={map}
          from={sheet.from}
          to={null}
          onClose={closeSheet}
        />
      )}
      {sheet?.kind === 'live' && (
        <LiveBattle
          battleId={sheet.id}
          role={kingdom.liveBattles.find((b) => b.id === sheet.id)?.role ?? 'defender'}
          onClose={closeSheet}
        />
      )}
      {replaying && isSiegeLog(replaying.log) && (
        <ReplayPlayer
          key={replaying.id}
          log={replaying.log}
          neutralDefender={replaying.role === 'attacker' && replaying.opponentName === null}
          role={replaying.role}
          title={replaying.regionName}
          onClose={closeSheet}
        />
      )}
    </>
  );
  return { alert, armies: armyBlocks, reports: reportBlocks, overlay };
}
