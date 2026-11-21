import type { KingdomView } from '../api.ts';
import { battleShareInfo, useBattleShare } from '../share/useShare.ts';
import type { Moment } from './moments.ts';
import type { Block } from './panel/blocks.ts';
import { PanelCanvas } from './panel/PanelCanvas.tsx';

export function MomentNotice({
  moment,
  kingdom,
  onShowSource,
  onClose,
}: {
  moment: Moment;
  kingdom: KingdomView;
  onShowSource?: () => void;
  onClose: () => void;
}) {
  const share = useBattleShare(true);
  const battle = moment.kind === 'battle' ? kingdom.battles.find((b) => b.id === moment.battleId) : null;
  const children: Block[] = [
    {
      k: 'text',
      text: moment.line,
      size: 17,
      tone: moment.kind === 'battle' && !moment.won ? 'bad' : 'good',
    },
  ];
  if (battle) children.push(...share(battle.id, battleShareInfo(kingdom.name, battle)));
  if (onShowSource || moment.kind === 'battle') {
    children.push({
      k: 'chips',
      items: [
        ...(onShowSource ? [{ label: 'شوف المكان', onTap: onShowSource }] : []),
        { label: 'اقفل', onTap: onClose },
      ],
    });
  }
  return (
    <PanelCanvas
      mode="float"
      className={children.length === 1 ? 'completion-notice panel-float-note' : 'completion-notice'}
      label="إيه اللي اتغيّر؟"
      model={{ entrance: true, blocks: [{ k: 'card', children }] }}
    />
  );
}
