import type { SharedBattleView } from '../api.ts';

/** The WhatsApp message: one short Arabic line about the fight, then the link. */
export function shareMessage(
  b: Pick<SharedBattleView, 'regionName' | 'attackerName' | 'defenderName' | 'result' | 'captured'>,
  link: string,
): string {
  const who = `${b.attackerName} ضد ${b.defenderName ?? 'قطاع الطرق'}`;
  const outcome =
    b.result === 'attacker_won' ? (b.captured ? 'المهاجم كسب واحتل الإقليم' : 'المهاجم كسب') : 'المدافع صمد';
  return `⚔️ معركة ${b.regionName} في الممالك\n${who} — ${outcome}\nشوف تفاصيل المعركة: ${link}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
