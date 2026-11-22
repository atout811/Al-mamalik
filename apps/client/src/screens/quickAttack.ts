/**
 * Attack in two taps (design review C4): tap a hostile region, tap "هاجم بكل جيشي". This hook picks the army, asks the
 * server for the same march preview the full sheet uses, and sends the normal `march` command. The server still
 * validates everything; this only saves the form.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  autoAttackDraft,
  buildAttackPlan,
  intelAgeHours,
  rangeText,
  unitTotal,
  type BattleEstimate,
  type UnitCounts,
} from '@mamalik/shared';
import { api, type MapView, type MarchPreview } from '../api.ts';
import { DEMO, DEMO_MARCH_MS } from '../demo.ts';
import { ODDS_AR, ODDS_LABELS_AR, formatDuration } from '../format.ts';
import { routePreview, type RoutePreview } from '../map/mapLive.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type { KingdomState } from '../useKingdom.ts';
import { visualDemo } from '../ui/visualDemo.ts';
import { DEFAULT_GOAL, effectiveBurn, type GoalChoice } from './goalPicker.ts';

export type QuickAttack = {
  /** Region the army leaves from, or null when no army can go. */
  source: string | null;
  units: UnitCounts;
  route: RoutePreview | null;
  info: MarchPreview | null;
  estimate: BattleEstimate | null;
  /** Why the button is off (no army, no road), or null. */
  blocked: string | null;
  /** Red button text: sending breaks a pact or runs the food out. */
  label: string;
  risky: boolean;
  canSend: boolean;
  send: () => void;
  /** What a won fight should do (M5 step 8). */
  goal: GoalChoice;
  setGoal: (next: GoalChoice) => void;
};

/** The biggest stationed army that has a road to the target. */
export function pickArmy(
  state: KingdomState,
  map: Pick<MapView, 'regions' | 'edges' | 'myKingdomId'>,
  targetId: string,
  now: number,
): { source: string; units: UnitCounts; route: RoutePreview } | null {
  let best: { source: string; units: UnitCounts; route: RoutePreview } | null = null;
  for (const a of state.kingdom?.armies ?? []) {
    if (a.status !== 'stationed' || !a.regionId || unitTotal(a.units) === 0) continue;
    const route = routePreview(map, a.regionId, targetId, a.units, now);
    if (!route) continue;
    if (!best || unitTotal(a.units) > unitTotal(best.units))
      best = { source: a.regionId, units: a.units, route };
  }
  return best;
}

export function useQuickAttack(
  state: KingdomState,
  map: MapView,
  targetId: string,
  enabled: boolean,
  onSent: () => void,
): QuickAttack {
  const { kingdom, now, busy, run } = state;
  const picked = useMemo(
    () => (enabled ? pickArmy(state, map, targetId, now) : null),
    // The army list changes on refresh; the clock only matters for the arrival time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, kingdom?.armies, map, targetId],
  );
  const target = map.regions.find((r) => r.id === targetId);
  const enemyCapital =
    !!target?.ownerKingdomId && target.ownerKingdomId !== map.myKingdomId && target.isCapital;
  const plan = useMemo(
    () =>
      enemyCapital && picked ? buildAttackPlan(autoAttackDraft(null, picked.units), picked.units) : undefined,
    [enemyCapital, picked],
  );
  const [preview, setPreview] = useState<{ key: string; info: MarchPreview | null } | null>(null);
  const [goal, setGoal] = useState<GoalChoice>(DEFAULT_GOAL);
  // A goal chosen for one region does not carry over to the next card.
  useEffect(() => setGoal(DEFAULT_GOAL), [targetId]);
  const kingdomId = kingdom?.id;
  const key = JSON.stringify([
    kingdomId,
    picked?.source,
    picked?.units,
    targetId,
    target?.ownerKingdomId,
    plan,
    goal,
  ]);
  useEffect(() => {
    if (!kingdomId || !picked) return;
    let active = true;
    const timer = setTimeout(() => {
      void api
        .marchPreview(kingdomId, picked.source, targetId, picked.units, plan, [], undefined, {
          goal: goal.goal,
          ...(goal.burnTarget ? { burnTarget: goal.burnTarget } : {}),
        })
        .then((info) => active && setPreview({ key, info }))
        .catch(() => active && setPreview({ key, info: null }));
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [kingdomId, picked, targetId, plan, goal, key]);

  // Polling refreshes the quote without removing the active button for the same order.
  const info = preview?.key === key ? preview.info : null;
  const estimate: BattleEstimate | null =
    info?.estimate ?? (preview?.key === key ? { source: 'unknown', outlook: 'unknown' } : null);
  const goesNegative =
    !!info && (info.upkeep.foodRunsOutAt !== null || info.upkeep.warnings.some((w) => w.newlyNegative));
  const breakPact = info?.breakPactId;
  const burnTarget = effectiveBurn(goal, info?.goal);
  const goalBlocked =
    goal.goal !== 'capture' &&
    ((goal.goal !== 'siege' && info?.goal?.goal !== goal.goal) || !!info?.goal?.blocked);
  const blocked = !picked
    ? (kingdom?.armies ?? []).some((a) => a.status === 'stationed' && unitTotal(a.units) > 0)
      ? 'مفيش طريق للجيش لهنا'
      : 'مفيش جيش واقف. درّب جنود الأول'
    : null;
  return {
    source: picked?.source ?? null,
    units: picked?.units ?? {},
    route: picked?.route ?? null,
    info,
    estimate,
    blocked,
    label: breakPact ? 'انقض العهد وهاجم' : goesNegative ? 'هاجم برضه' : 'هاجم بكل جيشي',
    risky: !!breakPact || goesNegative,
    canSend: !!picked && !!estimate && !busy && !goalBlocked && !(goal.goal === 'burn' && !burnTarget),
    goal,
    setGoal,
    send: () => {
      if (!picked || !kingdomId) return;
      void run(
        () =>
          api.march(kingdomId, picked.source, targetId, picked.units, plan, breakPact, [], undefined, {
            goal: goal.goal,
            ...(burnTarget ? { burnTarget } : {}),
          }),
        false,
      ).then((sent) => {
        if (sent) onSent();
      });
    },
  };
}

/** The preview strip: odds, estimated losses, arrival. Two short lines, so the sheet stays small. */
export function previewStrip(q: QuickAttack, now: number): Block[] {
  if (q.blocked) return [{ k: 'text', tone: 'bad', size: 15, text: q.blocked }];
  if (!q.route) return [];
  const arrival = DEMO && !visualDemo ? now + DEMO_MARCH_MS : (q.info?.arrivesAt ?? q.route.arrivesAt ?? now);
  const e = q.estimate;
  const odds = e
    ? `${ODDS_LABELS_AR[e.outlook]}${ODDS_AR[e.outlook] ? ` (${ODDS_AR[e.outlook]})` : ''}`
    : 'بنجمع التقدير…';
  const blocks: Block[] = [
    {
      k: 'text',
      size: 16,
      tone: e?.outlook === 'unfavorable' ? 'bad' : e?.outlook === 'favorable' ? 'good' : 'ink',
      text: `التقدير: ${odds}`,
    },
    {
      k: 'text',
      size: 15,
      tone: 'muted',
      text: `${e?.attackerLosses ? `خسائر محتملة ${rangeText(e.attackerLosses)} · ` : ''}يوصل بعد ${formatDuration(arrival - now)}${e?.seenAt !== undefined ? ` · رصد من ${intelAgeHours(e.seenAt, now)} ساعة` : ''}`,
    },
  ];
  if (q.info?.breakPactId)
    blocks.push({ k: 'text', size: 15, tone: 'bad', text: 'ده هينقض العهد وعلامة ناقض العهد هتظهر للكل.' });
  else if (q.risky)
    blocks.push({
      k: 'text',
      size: 15,
      tone: 'bad',
      text: 'الأكل هيخلص أو الدخل هينزل بالسالب. راجع الخطة.',
    });
  return blocks;
}
