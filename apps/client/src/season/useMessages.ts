/** Private messages on the season map: what the server says, the open conversation and the drafts. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanMessage,
  type MessagePage,
  type MessageThreadsView,
  type PrivateMessage,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { errorMessage } from '../format.ts';
import type { ChatState } from './messagesCard.ts';

/** Real time, not game time: how often to look for new messages while the game is on screen. */
const LIST_POLL_MS = 20_000;
const CHAT_POLL_MS = 4_000;

/** Adds the newest page to what is already shown. A page that does not reach it replaces it, so no gap is hidden. */
export function mergeNewest(
  shown: readonly PrivateMessage[] | null,
  shownMore: boolean,
  page: MessagePage,
): { messages: readonly PrivateMessage[]; more: boolean } {
  const last = shown?.at(-1)?.id;
  const first = page.messages[0]?.id;
  if (!shown || last === undefined || first === undefined || (page.more && first > last)) return page;
  const older = shown.filter((m) => m.id < first);
  return { messages: [...older, ...page.messages], more: older.length ? shownMore : page.more };
}

/** Conversations with more unread messages than before. */
export function newlyUnread(before: MessageThreadsView | null, after: MessageThreadsView): string[] {
  if (!before) return [];
  return after.threads
    .filter((t) => {
      const old = before.threads.find((o) => o.kingdomId === t.kingdomId);
      return t.unread > 0 && !t.last.mine && t.last.id > (old?.last.id ?? 0);
    })
    .map((t) => t.kingdomId);
}

export function useMessages(
  roomId: string,
  onNew: (kingdomIds: string[]) => void,
  onError: (message: string) => void,
) {
  const [view, setView] = useState<MessageThreadsView | null>(null);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [sending, setSending] = useState(false);
  const viewRef = useRef<MessageThreadsView | null>(null);
  const peer = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const olderRef = useRef(false);
  /** The message being sent: a retry of the same text keeps its id, so it can never arrive twice. */
  const attempt = useRef<{ peer: string; text: string; id: string } | null>(null);
  const callbacks = useRef({ onNew, onError });
  callbacks.current = { onNew, onError };

  const apply = useCallback((next: MessageThreadsView) => {
    const fresh = newlyUnread(viewRef.current, next).filter((id) => id !== peer.current);
    viewRef.current = next;
    setView(next);
    if (fresh.length) callbacks.current.onNew(fresh);
  }, []);

  const refresh = useCallback(async () => {
    apply((await api.messageThreads(roomId)).messages);
  }, [apply, roomId]);

  const pull = useCallback(
    async (peerId: string) => {
      const { page } = await api.messagePage(roomId, peerId);
      if (peer.current !== peerId) return;
      setChat((cur) =>
        cur?.peerId === peerId ? { ...cur, ...mergeNewest(cur.messages, cur.more, page), error: null } : cur,
      );
      const received = page.messages.filter((m) => !m.mine).at(-1);
      const known = viewRef.current?.threads.find((t) => t.kingdomId === peerId);
      const unread = !known || known.unread > 0 || (received && received.id > known.last.id);
      if (received && unread && !document.hidden)
        apply((await api.readMessages(roomId, peerId, received.id)).messages);
    },
    [apply, roomId],
  );

  const load = useCallback(
    (peerId: string) => {
      setChat((cur) => (cur?.peerId === peerId ? { ...cur, error: null } : cur));
      pull(peerId).catch((err: unknown) =>
        setChat((cur) => (cur?.peerId === peerId ? { ...cur, error: errorMessage(err) } : cur)),
      );
    },
    [pull],
  );

  const open = useCallback(
    (peerId: string) => {
      peer.current = peerId;
      setChat({ peerId, messages: null, more: false, sent: 0, error: null });
      load(peerId);
    },
    [load],
  );
  const close = useCallback(() => {
    peer.current = null;
    setChat(null);
  }, []);

  const older = useCallback(() => {
    const first = chat?.messages?.[0]?.id;
    if (!chat || first === undefined || olderRef.current) return;
    olderRef.current = true;
    api
      .messagePage(roomId, chat.peerId, first)
      .then(({ page }) =>
        setChat((cur) =>
          cur?.peerId === chat.peerId && cur.messages?.[0]?.id === first
            ? { ...cur, messages: [...page.messages, ...cur.messages], more: page.more }
            : cur,
        ),
      )
      .catch((err: unknown) => callbacks.current.onError(errorMessage(err)))
      .finally(() => (olderRef.current = false));
  }, [chat, roomId]);

  const draft = chat ? (drafts[chat.peerId] ?? '') : '';
  const setDraft = useCallback((text: string) => {
    const id = peer.current;
    if (id) setDrafts((cur) => ({ ...cur, [id]: text }));
  }, []);

  const send = useCallback(() => {
    const text = cleanMessage(draft);
    if (!chat?.messages || !text || sendingRef.current) return;
    const { peerId } = chat;
    const last = attempt.current;
    const id = last?.peer === peerId && last.text === text ? last.id : crypto.randomUUID();
    attempt.current = { peer: peerId, text, id };
    sendingRef.current = true;
    setSending(true);
    api
      .sendMessage(roomId, peerId, { clientId: id, text })
      .then(({ message }) => {
        attempt.current = null;
        // Words typed while it was on its way stay in the field.
        setDrafts((cur) => (cur[peerId] === draft ? { ...cur, [peerId]: '' } : cur));
        setChat((cur) =>
          cur?.peerId === peerId
            ? {
                ...cur,
                messages: [...(cur.messages ?? []).filter((m) => m.id !== message.id), message].sort(
                  (a, b) => a.id - b.id,
                ),
                sent: cur.sent + 1,
              }
            : cur,
        );
        void refresh().catch(() => undefined);
      })
      .catch((err: unknown) => callbacks.current.onError(errorMessage(err)))
      .finally(() => {
        sendingRef.current = false;
        setSending(false);
      });
  }, [chat, draft, refresh, roomId]);

  const peerId = chat?.peerId ?? null;
  useEffect(() => {
    const look = () => {
      if (document.hidden) return;
      void (peerId ? pull(peerId) : refresh()).catch(() => undefined);
    };
    if (!peerId) look();
    const timer = window.setInterval(look, peerId ? CHAT_POLL_MS : LIST_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [peerId, pull, refresh]);

  return { view, chat, draft, sending, open, close, older, setDraft, send, retry: load, refresh };
}
