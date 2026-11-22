import {
  BUILDINGS,
  CAPITAL_SIEGE,
  DIPLOMACY,
  currentAmount,
  economyRisks,
  RESOURCE_IDS,
  RESOURCES,
  STARVATION_LOSS_PER_HOUR,
  UPKEEP_WARNING_HOURS,
  type BuildingId,
} from '@mamalik/shared';
import { useState } from 'react';
import { api } from '../api.ts';
import { formatDuration, formatGameTime, formatPerHour } from '../format.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { KingdomState } from '../useKingdom.ts';
import { useArmyBlocks, type ArmySheet } from './Army.tsx';

const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? 'مبنى';

/** The command centre: your name and rates, the builders' queue, then armies and training. */
export function Command({
  state,
  kingdomId,
  sheet,
  setSheet,
  closeSheet,
}: {
  state: KingdomState;
  kingdomId: string;
  sheet: ArmySheet | null;
  setSheet: (sheet: ArmySheet) => void;
  closeSheet: () => void;
}) {
  const { kingdom, error, busy, now, run } = state;
  const army = useArmyBlocks(state, kingdomId, sheet, setSheet, closeSheet);
  const [tab, setTab] = useState<'armies' | 'builders' | 'reports'>('armies');
  if (error && !kingdom)
    return (
      <PanelCanvas model={{ blocks: [{ k: 'card', children: [{ k: 'text', text: error, tone: 'bad' }] }] }} />
    );
  if (!kingdom) return null;

  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const day = Math.max(1, Math.floor((now - kingdom.season.startsAt) / 86_400_000) + 1);

  const head: Block[] = [
    { k: 'title', text: kingdom.name, color: 'blue' },
    {
      k: 'text',
      center: true,
      tone: 'cream',
      text: `${kingdom.season.name}${notStarted ? '' : ` · اليوم ${day}`}`,
    },
  ];
  const blocks: Block[] = [
    {
      k: 'card',
      title: 'صافي الموارد في الساعة',
      children: [
        {
          k: 'chips',
          items: RESOURCES.map((r) => ({
            label: `${r.nameAr} ${formatPerHour(kingdom.resources[r.id].ratePerHour)}`,
            on: false,
          })),
        },
      ],
    },
  ];
  if (notStarted)
    blocks.push({
      k: 'card',
      children: [
        {
          k: 'text',
          text: `الموسم بيبدأ ${formatGameTime(kingdom.season.startsAt)}. الإنتاج هيشتغل ساعتها.`,
        },
      ],
    });

  const defence: Block = {
    k: 'card',
    title: 'أوامر الدفاع وقت الغياب',
    children: [
      {
        k: 'text',
        text: `بعد ${CAPITAL_SIEGE.defenceModeAfterHours} ساعة غياب، الرماة بيمسكوا أماكن السور الفاضية والرماحين بيمسكوا البوابة. توزيعك المحفوظ بيفضل شغّال.`,
      },
      {
        k: 'button',
        label: kingdom.standingDefence ? 'وقّف التوزيع التلقائي' : 'فعّل التوزيع التلقائي',
        disabled: busy,
        onTap: () => void run(() => api.standingDefence(kingdomId, !kingdom.standingDefence), false),
      },
      ...(kingdom.protectedUntil && kingdom.protectedUntil > now
        ? [{ k: 'text', text: `العاصمة محمية لحد ${formatGameTime(kingdom.protectedUntil)}.` } as Block]
        : []),
    ],
  };

  const builders: Block[] = [];
  if (kingdom.queue.length === 0)
    builders.push({
      k: 'text',
      center: true,
      tone: 'muted',
      text: 'مفيش بناء شغال دلوقتي. اختار حاجة تبنيها من أراضيك تحت.',
    });
  for (const q of kingdom.queue) {
    const running = q.status === 'in_progress' && q.completesAt !== null && q.startedAt !== null;
    const progress = running
      ? Math.min(1, (now - (q.startedAt ?? now)) / Math.max(1, (q.completesAt ?? now) - (q.startedAt ?? now)))
      : 0;
    builders.push(
      {
        k: 'row',
        title: `${buildingName(q.type)} ← مستوى ${q.targetLevel}`,
        subtitle: running
          ? `باقي ${formatDuration((q.completesAt ?? now) - now)}`
          : `مستني دوره (${q.position ?? '؟'})`,
        icon: iconKey(ICON.hammer),
        h: 66,
      },
      { k: 'bar', fill: Math.round(progress * 50) / 50 },
      {
        k: 'button',
        label: 'إلغاء',
        color: 'grey',
        w: 120,
        disabled: busy,
        onTap: () => void run(() => api.cancelBuild(kingdomId, q.id)),
      },
    );
  }
  for (const { resource, ratePerHour, emptyInHours } of economyRisks(kingdom.resources, now)) {
    const name = RESOURCES.find((r) => r.id === resource)?.nameAr ?? 'مورد';
    const empty =
      emptyInHours === 0
        ? resource === 'food'
          ? `المخزون خلص والجيش بيخسر ${STARVATION_LOSS_PER_HOUR * 100}% كل ساعة`
          : 'المخزون خلص'
        : emptyInHours !== null && emptyInHours <= UPKEEP_WARNING_HOURS
          ? `المخزون هيخلص خلال ${formatDuration(emptyInHours * 3_600_000)}`
          : '';
    blocks.push({
      k: 'text',
      tone: 'bad',
      text: [`${name} ${formatPerHour(ratePerHour)}`, empty].filter(Boolean).join(' · '),
    });
  }
  if (kingdom.pacts.length > 0)
    blocks.push({
      k: 'card',
      title: 'العهود الساريّة',
      children: kingdom.pacts.flatMap((p): Block[] => {
        const left = p.endsAt - now;
        const soon = left <= DIPLOMACY.endWarningHours * 3_600_000;
        return [
          {
            k: 'row',
            title: `عهد مع ${p.withName}`,
            subtitle: `ينتهي ${formatGameTime(p.endsAt)} (بعد ${formatDuration(left)})${p.noticeBy ? ' · فيه إنذار إنهاء' : ''}${p.renewalBy ? (p.renewalBy === kingdomId ? ' · طلبت التجديد' : ' · الطرف التاني طلب التجديد') : ''}`,
            icon: iconKey(ICON.shield),
            h: 78,
          },
          ...(soon && !p.noticeBy && p.renewalBy !== kingdomId
            ? [
                {
                  k: 'button',
                  label: p.renewalBy ? 'وافق على التجديد' : 'جدّد العهد',
                  disabled: busy,
                  onTap: () => void run(() => api.renewPact(kingdomId, p.id), false),
                } as Block,
              ]
            : []),
        ];
      }),
    });
  blocks.push({ k: 'card', title: 'البنّايين', children: builders });
  const tabs: Block = {
    k: 'chips',
    items: [
      {
        label: `الجيوش${kingdom.armies.length ? ` (${kingdom.armies.length})` : ''}`,
        on: tab === 'armies',
        onTap: () => setTab('armies'),
      },
      { label: 'البنّايين والإنتاج', on: tab === 'builders', onTap: () => setTab('builders') },
      {
        label: `التقارير${kingdom.battles.length ? ` (${kingdom.battles.length})` : ''}`,
        on: tab === 'reports',
        onTap: () => setTab('reports'),
      },
    ],
  };
  const body =
    tab === 'armies'
      ? [...army.armies, defence]
      : tab === 'builders'
        ? blocks
        : army.reports.length > 0
          ? army.reports
          : [
              {
                k: 'text',
                center: true,
                tone: 'muted',
                text: 'نتايج معاركك هتظهر هنا بعد أول قتال.',
              } as Block,
            ];

  return (
    <>
      <PanelCanvas model={{ blocks: [...head, ...army.alert, tabs, ...body] }} label="مركز القيادة" />
      {army.overlay}
    </>
  );
}
