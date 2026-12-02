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
  initialTerrain = 'plain',
}: {
  roomId: string;
  onClose: () => void;
  /** My formation to try; omitted = the sample army. */
  squads?: SimSquadInput[];
  armyName?: string;
  initialTerrain?: SimTerrain;
}) {
  const [terrain, setTerrain] = useState<SimTerrain>(initialTerrain);
  const [busy, setBusy] = useState<DummyId | null>(null);
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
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

  const run = (dummy: DummyId) => {
    if (busy) return;
    play('march');
    setBusy(dummy);
    api
      .training(roomId, { dummy, terrain, ...(squads ? { squads } : {}) })
      .then(({ battle: b }) => setBattle(b))
      .catch(fail)
      .finally(() => setBusy(null));
  };
  const open = (id: string) => {
    api
      .replay(id)
      .then(({ battle: b }) => setBattle(b))
      .catch(fail);
  };

  if (battle)
    return (
      <ArenaPlayer
        battle={battle}
        viewer="attacker"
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

  const blocks: Block[] = [
    {
      k: 'text',
      text: 'جرّب جيشك قدام جيش وهمي. مفيش خساير بجد، والمعركة بتتحسب زي الحقيقية بالظبط.',
      size: 15,
    },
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
