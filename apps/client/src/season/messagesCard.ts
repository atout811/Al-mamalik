/** Private messages (GDD §10): the list of kingdoms to write to, and one conversation. */
import {
  GAME_TIME_ZONE,
  MESSAGES,
  type MapViewKingdom,
  type MessageThreadsView,
  type PrivateMessage,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, WORLD } from '../ui/kit/index.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { resolveKingdomHex } from './factionArt.ts';
import { newsTabs, type NewsTabHandlers } from './newsTabs.ts';

const ROW_H = 68;
/** Longest run of letters drawn without a break, so "ههههه…" stays inside its card at 360 px. */
const LONGEST_WORD = 18;

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: GAME_TIME_ZONE });
const weekday = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: GAME_TIME_ZONE, weekday: 'long' });
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: GAME_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Cairo time of a message: the hour today, the weekday this week, the date before that. */
export function messageTime(at: number, now: number): string {
  const [h = 0, m = 0] = clock.format(at).split(':').map(Number);
  const time = arDigits(`${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`);
  const day = dayKey.format(at);
  if (day === dayKey.format(now)) return time;
  if (now - at < 6 * 86_400_000) return `${weekday.format(at)} ${time}`;
  const [, month = '', date = ''] = day.split('-');
  return `${arDigits(`${Number(date)}/${Number(month)}`)} ${time}`;
}

export const breakLongWords = (text: string): string =>
  text
    .split(' ')
    .map((word) => {
      const letters = [...word];
      if (letters.length <= LONGEST_WORD) return word;
      const parts: string[] = [];
      for (let i = 0; i < letters.length; i += LONGEST_WORD)
        parts.push(letters.slice(i, i + LONGEST_WORD).join(''));
      return parts.join(' ');
    })
    .join(' ');

export type MessageContact = { kingdom: MapViewKingdom; last: PrivateMessage | null; unread: number };

/** Every other kingdom: conversations first (newest on top), then the rest by name. */
export function messageContacts(
  kingdoms: readonly MapViewKingdom[],
  myId: string | null,
  view: MessageThreadsView | null,
): MessageContact[] {
  return kingdoms
    .filter((k) => k.id !== myId)
    .map((kingdom) => {
      const thread = view?.threads.find((t) => t.kingdomId === kingdom.id);
      return { kingdom, last: thread?.last ?? null, unread: thread?.unread ?? 0 };
    })
    .sort(
      (a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0) || a.kingdom.name.localeCompare(b.kingdom.name, 'ar'),
    );
}

/** One line cut with "…" to fit. */
function lineText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  maxW: number,
  o: Parameters<typeof kitText>[4],
) {
  let t = kitText(scene, x, y, text, o);
  if (t.width > maxW) {
    const letters = [...text];
    const keep = Math.max(1, Math.floor((letters.length * maxW) / t.width) - 2);
    t.destroy();
    t = kitText(scene, x, y, `${letters.slice(0, keep).join('')}…`, o);
    if (t.width > maxW) t.setScale(maxW / t.width);
  }
  return t.setOrigin(1, 0.5);
}

function contactRow(c: MessageContact, now: number, onTap: () => void): Block {
  const preview = c.last ? `${c.last.mine ? 'إنت: ' : ''}${c.last.text}` : 'ابدأ الكلام';
  const time = c.last ? messageTime(c.last.at, now) : '';
  return {
    k: 'custom',
    h: ROW_H,
    sig: `contact:${c.kingdom.id}:${c.kingdom.name}:${c.last?.id ?? 0}:${c.unread}:${time}`,
    data: onTap,
    draw: ({ scene, parent, w, latest, scrolled }) => {
      const g = scene.add.graphics();
      g.fillStyle(c.unread ? 0xf7ebd0 : WORLD.paper, 1).fillRoundedRect(0, 0, w, ROW_H, 12);
      g.lineStyle(c.unread ? 2.5 : 1.5, WORLD.ink, c.unread ? 1 : 0.75).strokeRoundedRect(0, 0, w, ROW_H, 12);
      g.fillStyle(resolveKingdomHex(c.kingdom.color), 1).fillCircle(w - 20, 23, 8);
      g.lineStyle(1.5, WORLD.ink, 1).strokeCircle(w - 20, 23, 8);
      parent.add(g);
      const right = w - 38;
      const stamp = kitText(scene, 12, 23, time, { size: 12, color: COLORS.inkSoft }).setOrigin(0, 0.5);
      parent.add(stamp);
      parent.add(
        lineText(scene, right, 23, c.kingdom.name, right - stamp.width - 22, { size: 16, bold: true }),
      );
      parent.add(
        lineText(scene, right, 48, preview, right - (c.unread ? 44 : 14), {
          size: 14,
          bold: c.unread > 0,
          color: c.unread ? COLORS.ink : COLORS.inkSoft,
        }),
      );
      if (c.unread) {
        parent.add(scene.add.circle(24, 48, 11, 0x8a2a20).setStrokeStyle(1.5, WORLD.ink));
        const count = c.unread > 9 ? `${arDigits(9)}+` : arDigits(c.unread);
        parent.add(
          kitText(scene, 24, 48, count, {
            size: 12,
            bold: true,
            color: COLORS.cream,
            align: 'center',
          }).setOrigin(0.5),
        );
      }
      const zone = scene.add.zone(0, 0, w, ROW_H).setOrigin(0, 0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => g.setAlpha(0.8));
      zone.on('pointerout', () => g.setAlpha(1));
      zone.on('pointerup', () => {
        g.setAlpha(1);
        if (!scrolled()) (latest().data as (() => void) | undefined)?.();
      });
      parent.add(zone);
    },
  };
}

/** The "الرسايل" tab: every other kingdom, with the last line said. */
export function messagesSheet(
  o: {
    kingdoms: readonly MapViewKingdom[];
    myId: string | null;
    view: MessageThreadsView | null;
    now: number;
    onOpen: (kingdomId: string) => void;
    onClose: () => void;
  } & NewsTabHandlers,
): PanelModel {
  const contacts = messageContacts(o.kingdoms, o.myId, o.view);
  const blocks: Block[] = !o.view
    ? [{ k: 'text', text: 'بنحمّل', center: true, tone: 'muted' }]
    : contacts.length
      ? contacts.map((c) => contactRow(c, o.now, () => o.onOpen(c.kingdom.id)))
      : [{ k: 'text', text: 'لسه مفيش ممالك تانية في الغرفة.', center: true, tone: 'muted' }];
  return {
    title: 'الأخبار',
    maxHeight: 0.88,
    onClose: o.onClose,
    topBar: newsTabs('messages', { ...o, unreadMessages: o.view?.unread ?? 0 }),
    blocks,
  };
}

export type ChatState = {
  peerId: string;
  /** Null while the first page loads. */
  messages: readonly PrivateMessage[] | null;
  more: boolean;
  /** Counts my sent messages, so sending always shows the end. */
  sent: number;
  error: string | null;
};

/** One conversation: older messages on top, the field pinned at the bottom. */
export function chatSheet(o: {
  name: string;
  chat: ChatState;
  now: number;
  draft: string;
  sending: boolean;
  onDraft: (text: string) => void;
  onSend: () => void;
  onOlder: () => void;
  onRetry: () => void;
  onClose: () => void;
}): PanelModel {
  const { messages, more, error, peerId, sent } = o.chat;
  const blocks: Block[] = [];
  if (!messages)
    blocks.push(
      ...(error
        ? ([
            { k: 'text', text: error, center: true, tone: 'bad' },
            { k: 'button', label: 'جرّب تاني', onTap: o.onRetry },
          ] satisfies Block[])
        : ([{ k: 'text', text: 'بنحمّل', center: true, tone: 'muted' }] satisfies Block[])),
    );
  else {
    if (more) blocks.push({ k: 'button', label: 'رسايل أقدم', color: 'grey', onTap: o.onOlder });
    if (!messages.length)
      blocks.push({
        k: 'text',
        text: `الكلام هنا بينك وبين ${o.name} بس. مش بيظهر في الجرنال ولا عند باقي الممالك.`,
        size: 15,
        center: true,
        tone: 'muted',
      });
    for (const m of messages)
      blocks.push({
        k: 'bubble',
        text: breakLongWords(m.text),
        meta: messageTime(m.at, o.now),
        mine: m.mine,
      });
  }
  return {
    title: o.name,
    maxHeight: 0.92,
    onClose: o.onClose,
    stickToEnd: true,
    scrollKey: `chat:${peerId}:${messages ? 1 : 0}:${sent}`,
    blocks,
    bottomBar: [
      {
        k: 'input',
        id: 'chat',
        label: 'اكتب رسالة',
        value: o.draft,
        maxLength: MESSAGES.maxLength,
        onChange: o.onDraft,
        onEnter: o.onSend,
        action: { label: 'ابعت', disabled: o.sending || !messages, onTap: o.onSend },
      },
    ],
  };
}
