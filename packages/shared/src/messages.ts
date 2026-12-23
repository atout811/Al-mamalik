/** Private messages: the command, the text rules and the shapes the server sends. */
import { z } from 'zod';
import { MESSAGES } from './config/messages.ts';
import type { UtcMillis } from './resources/currentAmount.ts';

/** One line of plain text: control and direction-override characters become spaces. */
export function cleanMessage(text: string): string {
  return text
    .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export const SendMessageCommand = z.strictObject({
  /** Made by the client once per message, so a retry never sends it twice. */
  clientId: z.string().uuid(),
  text: z.string().max(2000).transform(cleanMessage).pipe(z.string().min(1).max(MESSAGES.maxLength)),
});
export type SendMessageCommand = z.infer<typeof SendMessageCommand>;

/** Everything from this kingdom up to this message was read. */
export const ReadMessagesCommand = z.strictObject({ upTo: z.number().int().positive() });

export interface PrivateMessage {
  /** Grows with every message, so it also orders them. */
  readonly id: number;
  readonly mine: boolean;
  readonly text: string;
  readonly at: UtcMillis;
}

export interface MessageThread {
  readonly kingdomId: string;
  readonly last: PrivateMessage;
  readonly unread: number;
}

/** Conversations that have at least one message, newest first. */
export interface MessageThreadsView {
  readonly threads: readonly MessageThread[];
  readonly unread: number;
}

/** One page of a conversation, oldest first. */
export interface MessagePage {
  readonly messages: readonly PrivateMessage[];
  /** There are older messages than the first one here. */
  readonly more: boolean;
}
