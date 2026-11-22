import { useEffect, useMemo, useRef, useState } from 'react';
import {
  autoAttackDraft,
  buildAttackPlan,
  CAPITAL_SIEGE,
  intelAgeHours,
  MS_PER_HOUR,
  OPEN_FIELD,
  rangeText,
  SCOUTING,
  TRUCE_END_LOCAL_HOUR,
  TRUCE_START_LOCAL_HOUR,
  troopShare,
  unitTotal,
  WAR_CARD,
  warOdds,
  type AttackGoal,
  type UnitCounts,
} from '@mamalik/shared';
import { api, type MapView, type MarchPreview } from '../api.ts';
import { DEMO } from '../demo.ts';
import { errorMessage, formatBill, formatDuration, formatGameTime } from '../format.ts';
import { routePreview } from '../map/mapLive.ts';
import type { Block } from '../ui/panel/blocks.ts';
import type { KingdomState } from '../useKingdom.ts';
import { DEFAULT_GOAL, effectiveBurn, type GoalChoice } from './goalPicker.ts';

export type AttackDraft = { units: UnitCounts; goal: GoalChoice };
type Preset = 'all' | 'half' | 'enough';
const PRESETS = { all: 'كله', half: 'النص', enough: 'اللي يكفي' } as const;
const ACTIONS = {
  capture: 'احتل',
  plunder: 'انهب',
  burn: 'احرق',
  siege: 'حاصر',
} satisfies Record<AttackGoal, string>;

export function attackLabel(
  goal: AttackGoal,
  count: number,
  { capital = false, occupied = false, certainLoss = false, breakPact = false } = {},
): string {
  if (certainLoss) return 'هاجم برضه';
  if (breakPact) return 'انقض العهد وهاجم';
  const verb = goal === 'capture' && capital ? (occupied ? 'حرّر' : 'اخضع') : ACTIONS[goal];
  return `${verb} بـ${count} جندي`;
}

export function attackLossText(winShare: number | null, losses?: { min: number; max: number }) {
  if (winShare === 0)
    return `هتخسر لحد ما ينسحبوا (حوالي \u2066${Math.round(OPEN_FIELD.attackerRetreatShare * 100)}%\u2069)`;
  return losses ? `هتخسر حوالي ${rangeText(losses)} جندي` : null;
}

/** Pick the biggest army that can reach the selected region without first fighting somewhere else. */
function pickArmy(state: KingdomState, map: MapView, targetId: string) {
  let best: { source: string; units: UnitCounts } | null = null;
  for (const a of state.kingdom?.armies ?? []) {
    if (a.status !== 'stationed' || !a.regionId || unitTotal(a.units) === 0) continue;
    const route = routePreview(map, a.regionId, targetId, a.units, state.now);
    if (!route || route.blockedAt) continue;
    if (!best || unitTotal(a.units) > unitTotal(best.units)) best = { source: a.regionId, units: a.units };
  }
  return best;
}

export function useQuickAttack(
  state: KingdomState,
  map: MapView,
  targetId: string,
  enabled: boolean,
  onSent: () => void,
) {
  const { kingdom, now, busy, run } = state;
  const picked = useMemo(
    () => (enabled ? pickArmy(state, map, targetId) : null),
    // Arrival comes from the server. The clock does not change which army can travel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, kingdom?.armies, map, targetId],
  );
  const target = map.regions.find((r) => r.id === targetId);
  const player = !!target?.ownerKingdomId;
  const capital = player && !!target.isCapital;
  const [goal, setGoal] = useState<GoalChoice>(DEFAULT_GOAL);
  const [choice, setChoice] = useState<{ preset: Preset; enough?: UnitCounts }>({ preset: 'all' });
  const units = useMemo(() => {
    if (!picked) return {};
    if (choice.preset === 'half') return troopShare(picked.units, 0.5);
    return choice.enough ?? picked.units;
  }, [choice, picked]);
  const [revision, refreshPreview] = useState(0);
  const armyKey = JSON.stringify(picked);
  const requestKey = JSON.stringify([
    armyKey,
    targetId,
    target?.ownerKingdomId,
    target?.occupiedById,
    units,
    goal,
    capital,
    revision,
    Math.floor(now / 60_000),
  ]);
  const enoughQuote = useRef<{ armyKey: string; revision: number; units: UnitCounts | null }>(null);
  const [result, setResult] = useState<{
    key: string;
    armyKey: string;
    info?: MarchPreview;
    error?: string;
  }>();
  const kingdomId = kingdom?.id;
  useEffect(() => {
    if (!kingdomId || !picked) return;
    let active = true;
    const plan = capital ? buildAttackPlan(autoAttackDraft(null, units), units) : undefined;
    const cached = enoughQuote.current;
    const findEnough = player && (cached?.armyKey !== armyKey || cached.revision !== revision);
    void api
      .marchPreview(
        kingdomId,
        picked.source,
        targetId,
        units,
        plan,
        [],
        undefined,
        { goal: goal.goal, ...(goal.burnTarget ? { burnTarget: goal.burnTarget } : {}) },
        findEnough,
      )
      .then((info) => {
        if (!active) return;
        if (findEnough) enoughQuote.current = { armyKey, revision, units: info.enoughUnits ?? null };
        setResult({ key: requestKey, armyKey, info });
      })
      .catch((error: unknown) => {
        if (active) setResult({ key: requestKey, armyKey, error: errorMessage(error) });
      });
    return () => {
      active = false;
    };
    // The request key tracks order values so a background snapshot with equal data cannot interrupt a tap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kingdomId, player, requestKey]);

  const last = result?.armyKey === armyKey ? result.info : undefined;
  const expired =
    last?.estimate.source === 'adjacent' &&
    last.estimate.seenAt !== undefined &&
    now - last.estimate.seenAt >= SCOUTING.freshHours * MS_PER_HOUR;
  useEffect(() => {
    if (expired) refreshPreview((n) => n + 1);
  }, [expired]);

  const info = result?.key === requestKey && !expired ? result.info : undefined;
  const quote = enoughQuote.current;
  const enough = quote?.armyKey === armyKey && quote.revision === revision && !expired ? quote.units : null;
  const goals = last?.warGoals ?? [];
  const winShare = info?.winShare ?? info?.estimate.winShare ?? null;
  const certainLoss = player && winShare === 0;
  const breakPact = !!info?.warBreaksPact;
  const burnTarget = effectiveBurn(goal, info?.goal);
  const count = unitTotal(units);
  const source = picked?.source ?? null;
  const protectedUntil = target?.protectedUntil ?? 0;
  const blocked = !picked
    ? (kingdom?.armies ?? []).some((a) => a.status === 'stationed' && unitTotal(a.units) > 0)
      ? 'مفيش طريق مفتوح للجيش لهنا'
      : 'مفيش جيش جاهز. درّب جنود الأول.'
    : result?.key === requestKey && result.error
      ? result.error
      : capital && count < CAPITAL_SIEGE.minAttackers
        ? `هجوم العاصمة محتاج ${CAPITAL_SIEGE.minAttackers} جندي على الأقل.`
        : capital && info && protectedUntil > info.arrivesAt
          ? `العاصمة محمية لحد ${formatGameTime(protectedUntil)}.`
          : null;
  const canSend =
    !!info &&
    info.targetRegionId === targetId &&
    !busy &&
    !blocked &&
    (!player || goals.includes(goal.goal)) &&
    !info.goal?.blocked &&
    (goal.goal !== 'burn' || !!burnTarget);
  const scoutable = map.edges.some(({ a, b }) => {
    const from = a === targetId ? b : b === targetId ? a : null;
    return !!from && map.regions.some((r) => r.id === from && r.ownerKingdomId === map.myKingdomId);
  });
  const [scouted, setScouted] = useState<{ min: number; max: number; seenAt: number }>();
  const defenders =
    !expired && last?.estimate.source === 'adjacent' && last.estimate.defenders
      ? { ...last.estimate.defenders, seenAt: last.estimate.seenAt ?? now }
      : !picked && scouted && now - scouted.seenAt < SCOUTING.freshHours * MS_PER_HOUR
        ? scouted
        : null;
  const sendScout = () => {
    if (!kingdomId || busy || !scoutable || DEMO) return;
    void run(async () => {
      const { visible } = await api.sendScout(kingdomId, targetId);
      if (visible.kind === 'adjacent' && visible.seenAt !== undefined)
        setScouted({ ...visible.troops, seenAt: visible.seenAt });
      return api.kingdom(kingdomId);
    }).then((ok) => {
      if (ok) refreshPreview((n) => n + 1);
    });
  };
  const inFlight = useRef(false);
  const send = () => {
    if (!canSend || !source || !kingdomId || inFlight.current) return;
    inFlight.current = true;
    const plan = capital ? buildAttackPlan(autoAttackDraft(null, units), units) : undefined;
    void run(
      () =>
        api.march(kingdomId, source, targetId, units, plan, info.breakPactId, [], undefined, {
          goal: goal.goal,
          ...(burnTarget ? { burnTarget } : {}),
        }),
      false,
    ).then((sent) => {
      inFlight.current = false;
      if (sent) onSent();
    });
  };
  return {
    source,
    units,
    sourceUnits: picked?.units ?? {},
    goal,
    setGoal,
    info,
    last,
    goals,
    count,
    blocked,
    winShare,
    defenders,
    scoutable,
    sendScout,
    label: attackLabel(goal.goal, count, {
      capital,
      occupied: !!target?.occupiedById,
      certainLoss,
      breakPact,
    }),
    holdMs: certainLoss || breakPact ? WAR_CARD.holdToConfirmMs : null,
    canSend,
    send,
    presets: (['all', 'half', ...(enough ? (['enough'] as const) : [])] as const).map((preset) => ({
      label: PRESETS[preset],
      on: choice.preset === preset,
      onTap: () => setChoice(preset === 'enough' && enough ? { preset, enough } : { preset }),
    })),
  };
}

export function warPreviewBlocks(q: ReturnType<typeof useQuickAttack>, now: number): Block[] {
  const odds = warOdds(q.winShare);
  const blocks: Block[] = [
    {
      k: 'steps',
      total: WAR_CARD.oddsSteps.length,
      filled: odds?.filled ?? 0,
      label: odds
        ? `فرصتك ${odds.label}`
        : q.info || !q.source || q.blocked
          ? 'الفرصة مجهولة'
          : 'بنحسب فرصتك…',
      tone: !odds ? 'muted' : odds.filled >= 4 ? 'good' : odds.filled <= 2 ? 'bad' : 'ink',
    },
  ];
  const loss = attackLossText(q.winShare, q.info?.estimate.attackerLosses);
  if (q.info) {
    const { arrivesAt, truceDelayHours, upkeep } = q.info;
    const warning =
      upkeep.foodRunsOutAt !== null
        ? ' · الأكل ممكن يخلص'
        : upkeep.warnings.some((w) => w.newlyNegative)
          ? ' · الدخل هينزل بالسالب'
          : '';
    blocks.push({
      k: 'text',
      size: 15,
      text: `يوصلوا بعد ${formatDuration(arrivesAt - now)}${loss ? ` · ${loss}` : ''}`,
    });
    if (truceDelayHours > 0)
      blocks.push({
        k: 'text',
        tone: 'muted',
        size: 15,
        text: `منهم ${formatDuration(truceDelayHours * MS_PER_HOUR)} هدنة الليل (${TRUCE_START_LOCAL_HOUR} لـ${TRUCE_END_LOCAL_HOUR} الصبح)`,
      });
    blocks.push({
      k: 'text',
      size: 15,
      tone: warning ? 'bad' : 'ink',
      text: `التموين ${formatBill(upkeep.whileAway)}/س${warning}`,
    });
  }
  if (q.last?.warBreaksPact) {
    const end = q.last.pactEndsAt;
    blocks.push({
      k: 'text',
      size: 15,
      tone: 'bad',
      text: `${end !== undefined ? `عهد لحد ${formatGameTime(end)}. ` : ''}الهجوم هينقض العهد والكل هيعرف.`,
    });
  }
  if (q.blocked) blocks.push({ k: 'text', size: 15, tone: 'bad', text: q.blocked });
  return blocks;
}

export function defendersText(defenders: ReturnType<typeof useQuickAttack>['defenders'], now: number) {
  if (!defenders) return 'عدد الحامية مجهول';
  const age = intelAgeHours(defenders.seenAt, now);
  return `الحامية حوالي \u2066${rangeText(defenders)}\u2069 · كشف ${age === 0 ? 'دلوقتي' : `من ${age} ساعة`}`;
}
