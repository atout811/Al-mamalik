import { isSimV4Log, type BattleReplayView } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { SideNames } from './narration.ts';
import { asLegacy } from './v5Adapter.ts';

/** Side names for the arena: bandits and the training dummy have no kingdom. */
export function replayNames(b: Pick<BattleReplayView, 'attacker' | 'defender' | 'kind'>): SideNames {
  return {
    attacker: b.attacker.name ?? 'جيش',
    defender: b.defender.name ?? (b.kind === 'training' ? 'جيش التدريب' : 'قطاع الطرق'),
  };
}

/** The WhatsApp message (GDD §13): one short line about the fight, then the link to the replay. */
export function arenaShareMessage(
  b: Pick<BattleReplayView, 'attacker' | 'defender' | 'kind' | 'regionName' | 'winner' | 'effect' | 'log'>,
  link: string,
): string {
  const n = replayNames(b);
  const place = b.regionName ? `معركة ${b.regionName}` : 'ساحة التدريب';
  const outcome =
    b.winner === 'attacker'
      ? b.effect.occupied
        ? `${n.attacker} كسب واحتل الإقليم`
        : `${n.attacker} كسب`
      : `${n.defender} صمد`;
  const log = asLegacy(b.log);
  const dur = isSimV4Log(log)
    ? `${arDigits(Math.ceil(log.durationMs / 1000))} ثانية`
    : `${arDigits(log.summary.rounds)} جولة`;
  return `⚔️ ${place}: ${n.attacker} ضد ${n.defender}\n${outcome} في ${dur}\nاتفرج عليها: ${link}`;
}
