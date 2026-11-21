/** Dev-only page (`?battledemo=siege|field`): plays a made-up battle with no server, for screenshots and recordings. */
import { fieldBattleDefence, simulateBattleV2 } from '@mamalik/shared';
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

export function BattleDemo({ kind }: { kind: string }) {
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
