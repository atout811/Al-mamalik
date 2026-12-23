import { expect, it } from 'vitest';
import { MESSAGES } from './config/messages.ts';
import { cleanMessage, SendMessageCommand } from './messages.ts';

const clientId = '11111111-1111-4111-8111-111111111111';
const ok = (text: string) => SendMessageCommand.safeParse({ clientId, text }).success;

it('keeps one clean line of text', () => {
  expect(cleanMessage('  نهجم\nالليلة\t\u202eسر  ')).toBe('نهجم الليلة سر');
  expect(cleanMessage('👨‍👩‍👧 تمام')).toBe('👨‍👩‍👧 تمام');
});

it('refuses empty and too long messages', () => {
  expect(ok(' \n ')).toBe(false);
  expect(ok('ا'.repeat(MESSAGES.maxLength))).toBe(true);
  expect(ok('ا'.repeat(MESSAGES.maxLength + 1))).toBe(false);
});
