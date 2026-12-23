import { describe, expect, it, vi } from 'vitest';
import type { MapViewKingdom, MessageThreadsView, PrivateMessage } from '@mamalik/shared';

vi.mock('../ui/kit/index.ts', () => ({ COLORS: {}, WORLD: {}, kitText: vi.fn() }));
vi.mock('../api.ts', () => ({ api: {} }));
const { breakLongWords, chatSheet, messageContacts, messageTime } = await import('./messagesCard.ts');
const { mergeNewest, newlyUnread } = await import('./useMessages.ts');
const { newsTabs } = await import('./newsTabs.ts');

const msg = (id: number, mine = false): PrivateMessage => ({ id, mine, text: `م${id}`, at: id });
const ids = (list: readonly PrivateMessage[]) => list.map((m) => m.id);
const view = (id: number, unread: number, mine = false): MessageThreadsView => ({
  threads: [{ kingdomId: 'b', last: msg(id, mine), unread }],
  unread,
});

describe('merging pages', () => {
  it('adds new messages after the older ones already loaded', () => {
    const r = mergeNewest([msg(1), msg(2), msg(3)], false, {
      messages: [msg(2), msg(3), msg(4)],
      more: true,
    });
    expect(ids(r.messages)).toEqual([1, 2, 3, 4]);
    expect(r.more).toBe(false);
  });
  it('starts again from the new page when there is a gap', () => {
    const r = mergeNewest([msg(1)], false, { messages: [msg(8), msg(9)], more: true });
    expect(ids(r.messages)).toEqual([8, 9]);
    expect(r.more).toBe(true);
  });
});

it('announces only messages that arrived since the last look', () => {
  expect(newlyUnread(null, view(5, 1))).toEqual([]);
  expect(newlyUnread(view(5, 1), view(5, 1))).toEqual([]);
  expect(newlyUnread(view(5, 1), view(6, 2))).toEqual(['b']);
  expect(newlyUnread(view(5, 0), view(6, 0, true))).toEqual([]);
});

it('lists every other kingdom, conversations first', () => {
  const kingdoms = ['a', 'c', 'b'].map((id) => ({ id, name: id })) as unknown as MapViewKingdom[];
  expect(messageContacts(kingdoms, 'a', view(5, 2)).map((c) => [c.kingdom.id, c.unread])).toEqual([
    ['b', 2],
    ['c', 0],
  ]);
});

it('shows Cairo time and splits endless words', () => {
  const at = Date.UTC(2026, 11, 23, 13, 5);
  expect(messageTime(at, at + 1000)).toBe('٣:٠٥ م');
  expect(messageTime(at, at + 86_400_000)).toContain('الأربعاء');
  expect(messageTime(at, at + 8 * 86_400_000)).toBe('٢٣/١٢ ٣:٠٥ م');
  expect(
    breakLongWords(`يا ${'ه'.repeat(40)}`)
      .split(' ')
      .map((w) => w.length),
  ).toEqual([2, 18, 18, 4]);
});

it('keeps the field pinned and blocks sending until the conversation loads', () => {
  const model = (messages: PrivateMessage[] | null) =>
    chatSheet({
      name: 'منى',
      chat: { peerId: 'b', messages, more: false, sent: 0, error: null },
      now: 0,
      draft: '',
      sending: false,
      onDraft: () => undefined,
      onSend: () => undefined,
      onOlder: () => undefined,
      onRetry: () => undefined,
      onClose: () => undefined,
    }).bottomBar?.[0];
  expect(model(null)).toMatchObject({ k: 'input', action: { disabled: true } });
  expect(model([msg(1)])).toMatchObject({ k: 'input', action: { disabled: false } });
});

it('marks the active tab and counts unread messages', () => {
  const go = () => undefined;
  const [row] = newsTabs('inbox', {
    onSwitchMessages: go,
    onSwitchJournal: go,
    onSwitchDiwan: go,
    unreadMessages: 3,
  });
  expect(row?.k === 'chips' && row.items.map((i) => [i.on, i.badge])).toEqual([
    [true, undefined],
    [false, 3],
    [false, undefined],
    [false, undefined],
  ]);
  expect(newsTabs('diwan', {})).toEqual([]);
});
