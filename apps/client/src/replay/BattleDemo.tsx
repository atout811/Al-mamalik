/** Dev-only page (`?battledemo=siege|field`): plays a made-up battle with no server, for screenshots and recordings. */
import { fieldBattleDefence, simulateBattleV2 } from '@mamalik/shared';
import {
  DEFENCE_RULES,
  fortressLayout,
  autoAttackDraft,
  autoGarrisonOrders,
  STARTER_LAYOUTS,
  type SimPiece,
} from '@mamalik/shared';
import { attackBoardFromDraft, defendBoardFromOrders, emptyAttackBoard } from './planBoard.ts';
import { PlanBoard } from './PlanBoard.tsx';
import { ReplayPlayer } from './ReplayPlayer.tsx';
import { sampleBattle } from './sample.ts';

const field = () => {
  const def = fieldBattleDefence('forest', 1, { spearman: 14, archer: 6 });
  return simulateBattleV2(
    { spearman: 30, archer: 10 },
    { side: 'N' },
    def.layout,
    def.garrison,
    { terrain: 'forest', field: def.field },
    'demo:bandits',
  ).log;
};

const KEEP = (STARTER_LAYOUTS.find((l) => l.id === 'keep')?.pieces ?? []) as SimPiece[];
const ARMY = { ram: 2, catapult: 2, spearman: 24, archer: 10, knight: 6 };
const HOME = { archer: 14, spearman: 12, swordsman: 8 };

/** `?battledemo=plan-attack|plan-defend` (add `&auto` for the auto plan): the plan boards with sample data. */
function PlanDemo({ kind }: { kind: string }) {
  const auto = new URLSearchParams(location.search).has('auto');
  if (kind === 'plan-attack') {
    const snap = {
      regionId: 'r',
      seenAt: 0,
      terrain: 'plains' as const,
      pieces: KEEP,
      units: { spearman: 12, archer: 8 },
    };
    const fill = (b: ReturnType<typeof emptyAttackBoard>) => ({
      ...b,
      waveOf: Object.fromEntries(Object.keys(ARMY).map((u) => [u, b.waveOf[u as keyof typeof ARMY] ?? 0])),
    });
    const start = auto ? attackBoardFromDraft(autoAttackDraft(snap, ARMY)) : emptyAttackBoard();
    return (
      <PlanBoard
        model={{
          mode: 'attack',
          title: 'خطة الهجوم على عاصمة إمارة الدلتا',
          terrain: 'plains',
          pieces: KEEP,
          foe: snap.units,
          known: true,
          army: ARMY,
          initial: fill(start),
          auto: () => fill(attackBoardFromDraft(autoAttackDraft(snap, ARMY))),
          onSave: () => undefined,
          onClose: () => undefined,
        }}
      />
    );
  }
  const saved = auto
    ? autoGarrisonOrders(HOME, true)
    : { wall: {}, gate: {}, rule: 'reserve_to_breach' as const };
  return (
    <PlanBoard
      model={{
        mode: 'defend',
        title: 'خطة دفاع العاصمة',
        terrain: 'plains',
        pieces: KEEP,
        stationed: HOME,
        initial: defendBoardFromOrders(HOME, saved),
        auto: () => defendBoardFromOrders(HOME, autoGarrisonOrders(HOME, true)),
        onSave: () => undefined,
        onClose: () => undefined,
      }}
    />
  );
}

/** Same castle, same garrison (archers placed on the south wall), two different attack plans. */
function planReplay(flank: boolean) {
  const army = { ram: 2, catapult: 3, spearman: 30, swordsman: 16, archer: 10, knight: 6 };
  const home = {
    wall: { archer: 12 },
    gate: { spearman: 6 },
    reserve: {},
    rule: 'reserve_to_breach' as const,
    params: DEFENCE_RULES.reserve_to_breach.params,
    posts: [
      { col: 6, row: 19 },
      { col: 13, row: 19 },
    ],
  };
  const plan = flank
    ? { side: 'W' as const, lanes: { knight: 'left' as const }, siegeTarget: { col: 0, row: 6 } }
    : { side: 'S' as const };
  return simulateBattleV2(army, plan, fortressLayout(), home, { terrain: 'plains' }, 'demo').log;
}

export function BattleDemo({ kind }: { kind: string }) {
  if (kind.startsWith('plan-replay'))
    return (
      <ReplayPlayer
        log={planReplay(kind === 'plan-replay-flank')}
        title={kind === 'plan-replay-flank' ? 'الخطة: جناح غرب وسور محدد' : 'الخطة: هجوم من الجنوب مباشرة'}
        onClose={() => undefined}
      />
    );
  if (kind.startsWith('plan-')) return <PlanDemo kind={kind} />;
  const bandits = kind === 'field';
  return (
    <ReplayPlayer
      log={bandits ? field() : sampleBattle().log}
      title={
        bandits ? 'معركة غابة الشمال: مملكة النيل ضد قطاع الطرق' : 'حصار قلعة: مملكة النيل ضد إمارة الدلتا'
      }
      neutralDefender={bandits}
      onClose={() => undefined}
    />
  );
}
