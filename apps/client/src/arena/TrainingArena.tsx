/**
 * Training arena (GDD §8 "ساحة التدريب"): pick a dummy army and a ground, watch your formation fight it.
 * The player's side is the formation passed in (the formation editor's "جرّب"), else the standard sample army.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  DUMMY_ARMIES,
  DUMMY_IDS,
  SIM_TERRAINS,
  type BattleReplayView,
  type DummyId,
  type SimSquadInput,
  type SimTerrain,
} from '@mamalik/shared';
import { api, type BattleListItem } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { play } from '../ui/sound.ts';
import { ArenaPlayer } from './ArenaPlayer.tsx';
import { losses } from './timeline.ts';

export const TERRAIN_AR: Record<SimTerrain, string> = {
  plain: 'سهل',
  forest: 'غابة',
  river: 'نهر',
  mountain: 'جبل',
};

type Toast = NonNullable<PanelModel['toast']>;

export function TrainingArena({
  roomId,
  onClose,
  squads,
  armyName,
  originalSquads,
  initialTerrain = 'plain',
}: {
  roomId: string;
  onClose: () => void;
  /** My formation to try; omitted = the sample army. */
  squads?: SimSquadInput[];
  armyName?: string;
  originalSquads?: SimSquadInput[];
  initialTerrain?: SimTerrain;
}) {
  const [terrain, setTerrain] = useState<SimTerrain>(initialTerrain);
  const [busy, setBusy] = useState<DummyId | null>(null);
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const [comparison, setComparison] = useState<{
    original: BattleReplayView;
    revised: BattleReplayView;
  } | null>(null);
  const [compare, setCompare] = useState(false);
  const [past, setPast] = useState<BattleListItem[] | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const loadPast = useCallback(() => {
    api
      .roomBattles(roomId)
      .then(({ battles }) => setPast(battles.filter((b) => b.kind === 'training').slice(0, 5)))
      .catch(() => setPast([]));
  }, [roomId]);
  useEffect(loadPast, [loadPast]);

  const fail = (err: unknown) => setToast({ id: Date.now(), text: errorMessage(err), kind: 'bad' });

  const run = (dummy: DummyId, ground: SimTerrain = terrain, single = false) => {
    if (busy) return;
    play('march');
    setBusy(dummy);
    const request =
      !single && compare && squads && originalSquads
        ? api
            .compareTraining(roomId, { dummy, terrain: ground, original: originalSquads, revised: squads })
            .then((result) => setComparison(result))
        : api
            .training(roomId, { dummy, terrain: ground, ...(squads ? { squads } : {}) })
            .then(({ battle: b }) => setBattle(b));
    request.catch(fail).finally(() => setBusy(null));
  };
  const open = (id: string) => {
    api
      .replay(id)
      .then(({ battle: b }) => setBattle(b))
      .catch(fail);
  };

  if (battle) {
    const dummy = battle.effect.dummy;
    return (
      <ArenaPlayer
        battle={battle}
        viewer="attacker"
        {...(dummy
          ? {
              // Same dummy, same ground, the formation being tried: the why card's "جرّب تاني".
              onRetry: () => run(dummy, battle.log.terrain, true),
            }
          : {})}
        onClose={() => {
          setBattle(null);
          loadPast();
        }}
        onAgain={() => {
          setBattle(null);
          loadPast();
        }}
      />
    );
  }

  if (comparison) {
    const summary = (b: BattleReplayView) =>
      `${b.winner === 'attacker' ? 'انتصار' : 'هزيمة'} · خسائر ${arDigits(losses(b.log, 'attacker').lost)}`;
    return (
      <PanelCanvas
        mode="modal"
        label="مقارنة التدريب"
        model={{
          title: 'مقارنة التدريب',
          blocks: [
            { k: 'text', text: 'نفس الخصم والأرض وظروف التجربة.', size: 14 },
            {
              k: 'row',
              title: 'التشكيلة المحفوظة',
              subtitle: summary(comparison.original),
              value: 'إعادة ‹',
              h: 64,
              onTap: () => setBattle(comparison.original),
            },
            {
              k: 'row',
              title: 'التشكيلة المعدّلة',
              subtitle: summary(comparison.revised),
              value: 'إعادة ‹',
              h: 64,
              onTap: () => setBattle(comparison.revised),
            },
            {
              k: 'button',
              label: 'جرّب تاني',
              onTap: () => {
                setComparison(null);
                loadPast();
              },
            },
          ],
          onClose,
          ...(toast ? { toast } : {}),
        }}
      />
    );
  }

  const blocks: Block[] = [
    {
      k: 'text',
      text: 'جرّب جيشك قدام جيش وهمي. مفيش خساير بجد، والمعركة بتتحسب زي الحقيقية بالظبط.',
      size: 15,
    },
    ...(squads?.length && originalSquads?.length
      ? [
          {
            k: 'chips' as const,
            items: [
              { label: 'جرّب المعدّلة', on: !compare, onTap: () => setCompare(false) },
              { label: 'قارن بالمحفوظة', on: compare, onTap: () => setCompare(true) },
            ],
          },
        ]
      : []),
    { k: 'heading', text: 'الأرض' },
    {
      k: 'chips',
      items: SIM_TERRAINS.map((t) => ({
        label: TERRAIN_AR[t],
        on: t === terrain,
        onTap: () => setTerrain(t),
      })),
    },
    { k: 'heading', text: 'اختار الخصم' },
    ...DUMMY_IDS.map((id): Block => ({
      k: 'row',
      title: busy === id ? 'بنجهّز الساحة…' : DUMMY_ARMIES[id].nameAr,
      subtitle: DUMMY_ARMIES[id].hintAr,
      value: `${arDigits(DUMMY_ARMIES[id].side.squads.reduce((n, s) => n + s.size, 0))} عسكري`,
      h: 64,
      onTap: () => run(id),
    })),
    {
      k: 'text',
      text: squads
        ? `جيشك هنا هو ${armyName ?? 'تشكيلتك'}.`
        : 'جيشك هنا هو الجيش النموذجي. افتح تشكيلة أي إقليم وجرّبها من هناك.',
      size: 14,
      tone: 'muted',
    },
  ];
  if (past?.length) {
    blocks.push({ k: 'heading', text: 'آخر تدريباتك' });
    for (const b of past)
      blocks.push({
        k: 'row',
        title: b.won ? 'كسبت' : 'خسرت',
        subtitle: 'اتفرج تاني',
        value: b.won ? '✓' : '✗',
        onTap: () => open(b.id),
      });
  } else if (past) {
    blocks.push({ k: 'text', text: 'لسه ماتدربتش. اختار خصم من فوق.', size: 14, tone: 'muted' });
  }

  return (
    <PanelCanvas
      mode="modal"
      label="ساحة التدريب"
      model={{
        title: 'ساحة التدريب',
        maxHeight: 0.92,
        blocks,
        onClose,
        ...(toast ? { toast } : {}),
      }}
    />
  );
}
