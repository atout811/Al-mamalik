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

export async function copyText(text: string | Promise<string>): Promise<boolean> {
  try {
    if (typeof text !== 'string' && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      // Ask for clipboard access during the tap, while the share link is being prepared.
      const content = text.then((value) => new Blob([value], { type: 'text/plain' }));
      void content.catch(() => undefined);
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]);
    } else {
      await navigator.clipboard.writeText(typeof text === 'string' ? text : await text);
    }
    return true;
  } catch {
    return false;
  }
}
