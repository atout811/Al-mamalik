// Parked for v2 (see docs/progress.md); not wired.
import { useState } from 'react';
import { rangeText, unitTotal, UNITS, VASSALAGE, type UnitId } from '@mamalik/shared';
import { api, type KingdomView, type RebellionPreview } from '../api.ts';
import { errorMessage, formatGameTime, ODDS_LABELS_AR } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { KingdomState } from '../useKingdom.ts';

export function RebellionSheet({
  state,
  kingdomId,
  army,
  onClose,
}: {
  state: KingdomState;
  kingdomId: string;
  army: KingdomView['armies'][number];
  onClose: () => void;
}) {
  const [selection, setSelection] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<{ reply: RebellionPreview; orderKey: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const available = Object.entries(army.units).filter((entry): entry is [string, number] => !!entry[1]);
  const units = Object.fromEntries(
    available.map(([id, count]) => [id, Math.min(count, selection[id] ?? count)]),
  );
  const order = { armyId: army.id, units };
  const orderKey = JSON.stringify(units);
  const currentPreview = preview?.orderKey === orderKey ? preview.reply : null;
  const blocks: Block[] = [
    { k: 'text', text: `جيش العاصمة. اختار مين يقاتل وسيب الباقي في الاحتياطي.` },
    ...available.map(([id, count]): Block => ({
      k: 'stepper',
      label: UNITS[id as UnitId].nameAr,
      min: 0,
      max: count,
      value: units[id] ?? 0,
      onChange: (value) => {
        setSelection({ ...selection, [id]: value });
        setPreview(null);
      },
    })),
    {
      k: 'button',
      label: 'عاين الثورة',
      disabled: loading || !unitTotal(units),
      onTap: () => {
        setLoading(true);
        setError(null);
        void api
          .previewRebellion(kingdomId, order)
          .then((reply) => setPreview({ reply, orderKey }))
          .catch((err: unknown) => setError(errorMessage(err)))
          .finally(() => setLoading(false));
      },
    },
  ];
  if (error) blocks.push({ k: 'text', tone: 'bad', text: error });
  if (currentPreview) {
    const { estimate } = currentPreview;
    blocks.push(
      {
        k: 'text',
        text: `حامية ${currentPreview.occupierName}: ${estimate.defenders ? rangeText(estimate.defenders) : 'عدد مجهول'} · ${ODDS_LABELS_AR[estimate.outlook]}${estimate.attackerLosses ? ` · خسائر محتملة ${rangeText(estimate.attackerLosses)}` : ''}`,
      },
      {
        k: 'text',
        text: `القتال ${formatGameTime(currentPreview.firesAt)}. لو كسبت، هتتحرر وإنتاجك وتدريبك هيزيدوا ${VASSALAGE.furyBonusPct}% لمدة ${VASSALAGE.furyHours} ساعة.`,
      },
      {
        k: 'button',
        label: 'أعلن الثورة بالجيش ده',
        color: 'red',
        disabled: state.busy || loading,
        onTap: () =>
          void state
            .run(() => api.rebel(kingdomId, order), false)
            .then((ok) => {
              if (ok) onClose();
            }),
      },
    );
  }
  return <PanelCanvas mode="modal" model={{ title: 'الثورة', onClose, blocks }} label="الثورة" />;
}
