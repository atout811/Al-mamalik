import { finalStandingLine, SEASON_END_TITLE, type FinalStanding } from '@mamalik/shared';

export interface ShareBattleSummary {
  regionName: string;
  attackerName: string;
  defenderName: string | null;
  result: 'attacker_won' | 'defender_won';
  captured: boolean;
}

/** The WhatsApp message: one short Arabic line about the fight, then the link. */
export function shareMessage(b: ShareBattleSummary, link: string): string {
  const who = `${b.attackerName} ضد ${b.defenderName ?? 'قطاع الطرق'}`;
  const outcome =
    b.result === 'attacker_won' ? (b.captured ? 'المهاجم كسب واحتل الإقليم' : 'المهاجم كسب') : 'المدافع صمد';
  return `⚔️ معركة ${b.regionName} في الممالك\n${who} — ${outcome}\nشوف تفاصيل المعركة: ${link}`;
}

/** Format the season-end standings for sharing on WhatsApp. */
export function formatFinaleShare(
  standings: readonly FinalStanding[],
  roomName?: string,
  story: readonly string[] = [],
): string {
  const head = roomName ? `👑 ${SEASON_END_TITLE} — ${roomName}` : `👑 ${SEASON_END_TITLE}`;
  const tale = story.length ? ['', 'حكاية الموسم:', ...story] : [];
  return [head, ...standings.map((row) => finalStandingLine(row)), ...tale].join('\n');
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

/**
 * Share text via the native Web Share sheet (`navigator.share`, one tap to WhatsApp on phones),
 * falling back to clipboard copy on desktop or when Web Share is unavailable.
 */
export async function shareOrCopy(text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}
