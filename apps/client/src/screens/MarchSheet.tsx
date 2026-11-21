import { useEffect, useMemo, useState } from 'react';
import {
  buildAttackPlan,
  isUnitId,
  previewAttack,
  unitTotal,
  UNITS,
  type ScoutSnapshot,
  type SiegeLog,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { DEMO, DEMO_MARCH_MS } from '../demo.ts';
import { formatDuration, formatGameTime } from '../format.ts';
import { routePreview } from '../map/mapLive.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { pickerBlocks } from '../ui/panel/picker.ts';
import type { KingdomState } from '../useKingdom.ts';
import { visualDemo } from '../ui/visualDemo.ts';
import { draftFromPlanner, initialPlanner, plannerBlocks, type PlannerState } from './AttackPlanner.tsx';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const sideName = { N: 'الشمال', E: 'الشرق', S: 'الجنوب', W: 'الغرب' };

/** Confirm a march: which units, where, how long, what lies on the road. The map's drag and the card both end here. */
export function MarchSheet({
  state,
  map,
  from,
  to,
  onClose,
}: {
  state: KingdomState;
  map: MapView;
  from: string | null;
  to: string | null;
  onClose: () => void;
}) {
  const { kingdom, busy, now, run, actionError } = state;
  const stationed = (kingdom?.armies ?? []).filter(
    (a): a is KingdomView['armies'][number] & { regionId: string } =>
      a.status === 'stationed' && !!a.regionId,
  );
  const [source, setSource] = useState(from ?? stationed[0]?.regionId ?? '');
  const [target, setTarget] = useState(to ?? '');
  const [picking, setPicking] = useState<'source' | 'target' | null>(null);
  const army = stationed.find((a) => a.regionId === source);
  const [send, setSend] = useState<Record<string, number>>({});
  const units = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, n] of Object.entries(army?.units ?? {})) out[id] = Math.min(n ?? 0, send[id] ?? n ?? 0);
    return out;
  }, [army, send]);
  const chosen = Object.fromEntries(Object.entries(units).filter(([, n]) => n > 0));
  const route =
    source && target && unitTotal(chosen) > 0 ? routePreview(map, source, target, chosen, now) : null;
  const targetRegion = map.regions.find((r) => r.id === (route?.blockedAt ?? target));
  const nameOf = (id: string) => map.regions.find((r) => r.id === id)?.name ?? '؟';
  const enemy = targetRegion?.ownerKingdomId && targetRegion.ownerKingdomId !== map.myKingdomId;
  const enemyCapital = !!enemy && !!targetRegion?.isCapital;
  const kingdomId = kingdom?.id;
  const [planner, setPlanner] = useState<PlannerState>(initialPlanner);
  const [scout, setScout] = useState<ScoutSnapshot | null | undefined>(undefined);
  const [preview, setPreview] = useState<SiegeLog | null>(null);
  useEffect(() => {
    setScout(undefined);
    if (!enemyCapital || !kingdomId) return;
    let live = true;
    api
      .scout(kingdomId, target)
      .then((r) => live && setScout(r.scout))
      .catch(() => live && setScout(null));
    return () => {
      live = false;
    };
  }, [enemyCapital, target, kingdomId]);
  /** The plan the sheet shows is exactly what `march` sends. */
  const plan = enemyCapital ? buildAttackPlan(draftFromPlanner(planner, !!scout), chosen) : undefined;
  const bandits = !targetRegion?.ownerKingdomId && (targetRegion?.banditTroops ?? 0) > 0;
  const title = `${nameOf(source)} ← ${target ? nameOf(target) : 'اختار الوجهة'}`;

  let blocks: Block[];
  if (picking === 'source') {
    blocks = pickerBlocks(
      stationed.map((a) => ({ id: a.regionId, label: `جيش ${nameOf(a.regionId)}` })),
      source,
      (id) => {
        setSource(id);
        setSend({});
        setPicking(null);
      },
      () => setPicking(null),
    );
  } else if (picking === 'target') {
    blocks = pickerBlocks(
      map.regions
        .filter((r) => r.id !== source)
        .map((r) => ({
          id: r.id,
          label: r.name,
          sub: r.ownerName ? r.ownerName : r.banditTroops > 0 ? 'قطاع طرق' : 'أرض فاضية',
        })),
      target,
      (id) => {
        setTarget(id);
        setPicking(null);
      },
      () => setPicking(null),
    );
  } else {
    blocks = [];
    if (stationed.length > 1)
      blocks.push({
        k: 'row',
        title: 'الجيش',
        value: source ? nameOf(source) : '؟',
        onTap: () => setPicking('source'),
      });
    if (!to)
      blocks.push({
        k: 'row',
        title: 'الوجهة',
        value: target ? nameOf(target) : 'اختار…',
        onTap: () => setPicking('target'),
      });
    for (const [id, n] of Object.entries(army?.units ?? {}))
      blocks.push({
        k: 'stepper',
        label: `${unitName(id)} (من ${n})`,
        value: units[id] ?? 0,
        min: 0,
        max: n ?? 0,
        onChange: (v) => setSend((s) => ({ ...s, [id]: v })),
      });
    if (!army) blocks.push({ k: 'text', text: 'مفيش جيش واقف هنا.', tone: 'muted' });
    if (route) {
      const arrival = DEMO && !visualDemo ? now + DEMO_MARCH_MS : (route.arrivesAt ?? now);
      if (route.blockedAt)
        blocks.push({
          k: 'text',
          tone: 'bad',
          text: `الجيش هيقف ويحارب عند حصن ${nameOf(route.blockedAt)}.`,
        });
      if (route.entrySide) blocks.push({ k: 'text', text: `الدخول من ${sideName[route.entrySide]}` });
      blocks.push(
        {
          k: 'text',
          text: `⏳ ${formatDuration(arrival - now)} · يوصل ${formatGameTime(arrival)}`,
        },
        { k: 'text', text: 'على الطريق:', tone: 'muted', size: 15 },
        ...route.stops.map((s): Block => ({
          k: 'text',
          size: 15,
          tone: s.hostile ? 'bad' : 'ink',
          text: `${s.name} · ${s.label}`,
        })),
      );
    }
    if (enemyCapital && scout !== undefined)
      blocks.push(...plannerBlocks(scout, chosen, planner, setPlanner));
    if (enemyCapital && scout) {
      blocks.push(
        {
          k: 'button',
          label: 'معاينة الهجوم',
          color: 'red',
          disabled: unitTotal(chosen) === 0,
          onTap: () => plan && setPreview(previewAttack(scout, chosen, plan, `preview:${target}`).log),
        },
        { k: 'text', size: 13, tone: 'muted', text: 'تقدير بس: الفخاخ مش باينة، وممكن فيه جنود ما شفناهم.' },
      );
    }
    if (enemy) blocks.push({ k: 'text', tone: 'bad', text: 'هتحارب صاحب الأرض عند الوصول، وهيجيله إنذار.' });
    if (bandits) blocks.push({ k: 'text', tone: 'muted', text: 'قطاع طرق: هتحارب الحامية.' });
    if (actionError) blocks.push({ k: 'text', tone: 'bad', text: actionError });
    blocks.push({
      k: 'button',
      label: 'يلا',
      disabled: busy || !route || unitTotal(chosen) === 0,
      onTap: () =>
        void run(() => api.march(kingdom?.id ?? '', source, target, chosen, plan), false).then((sent) => {
          if (sent) onClose();
        }),
    });
  }

  return (
    <>
      <PanelCanvas mode="modal" model={{ title, blocks, onClose }} label="ابعت جيش" />
      {preview && (
        <ReplayPlayer
          log={preview}
          placed={[]}
          role="attacker"
          title="معاينة (تقدير)"
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
