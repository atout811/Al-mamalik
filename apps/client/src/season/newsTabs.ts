/** The tabs shared by the four sheets of "الأخبار": reports, journal, diwan and private messages. */
import type { Block } from '../ui/panel/blocks.ts';

export type NewsTab = 'inbox' | 'journal' | 'diwan' | 'messages';

export type NewsTabHandlers = {
  onSwitchInbox?: (() => void) | undefined;
  onSwitchJournal?: (() => void) | undefined;
  onSwitchDiwan?: (() => void) | undefined;
  onSwitchMessages?: (() => void) | undefined;
  /** Private messages I have not read. */
  unreadMessages?: number | undefined;
};

/** The pinned tab row, or nothing when the sheet stands alone. */
export function newsTabs(active: NewsTab, h: NewsTabHandlers): Block[] {
  const tabs: { id: NewsTab; label: string; go: (() => void) | undefined; badge?: number }[] = [
    { id: 'inbox', label: 'التقارير', go: h.onSwitchInbox },
    { id: 'messages', label: 'الرسايل', go: h.onSwitchMessages, badge: h.unreadMessages ?? 0 },
    { id: 'journal', label: 'الجرنال', go: h.onSwitchJournal },
    { id: 'diwan', label: 'الديوان', go: h.onSwitchDiwan },
  ];
  if (!tabs.some((t) => t.go)) return [];
  return [
    {
      k: 'chips',
      even: true,
      items: tabs
        .filter((t) => t.id === active || t.go)
        .map((t) => ({
          label: t.label,
          on: t.id === active,
          ...(t.badge ? { badge: t.badge } : {}),
          ...(t.id !== active && t.go ? { onTap: t.go } : {}),
        })),
    },
  ];
}
