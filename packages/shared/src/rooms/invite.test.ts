import { describe, expect, it } from 'vitest';
import { ROOM } from '../config/rooms.ts';
import { CreateRoomCommand, JoinRoomCommand } from '../commands.ts';
import { inviteCodeFrom, inviteLink, isInviteCode, normalizeInviteCode } from './invite.ts';

describe('invite codes', () => {
  it('normalizes typed and pasted codes and links', () => {
    expect(normalizeInviteCode(' abc-d23 ')).toBe('ABCD23');
    expect(normalizeInviteCode('https://x.app/?join=k7m2pq')).toBe('K7M2PQ');
    expect(normalizeInviteCode('https://x.app/?playtest=bot2&join=K7M2PQ#x')).toBe('K7M2PQ');
  });

  it('accepts only the unambiguous alphabet at the right length', () => {
    expect(isInviteCode('K7M2PQ')).toBe(true);
    expect(isInviteCode('K7M2P')).toBe(false);
    expect(isInviteCode('K7M2PO')).toBe(false);
    expect(isInviteCode('K1M2PQ')).toBe(false);
  });

  it('builds codes from supplied randomness, always valid', () => {
    expect(inviteCodeFrom([0, 0, 0, 0, 0, 0])).toBe('AAAAAA');
    expect(isInviteCode(inviteCodeFrom([0.999999, 0.5, 0.1, 0.2, 0.3, 1]))).toBe(true);
    expect(() => inviteCodeFrom([0])).toThrow(RangeError);
  });

  it('makes the invite link', () => {
    expect(inviteLink('https://x.app/', 'K7M2PQ')).toBe('https://x.app/?join=K7M2PQ');
  });

  it('room commands trim names and normalize codes', () => {
    expect(CreateRoomCommand.parse({ name: '  الشلة  ' }).name).toBe('الشلة');
    expect(CreateRoomCommand.safeParse({ name: '   ' }).success).toBe(false);
    expect(CreateRoomCommand.safeParse({ name: 'x'.repeat(ROOM.nameMax + 1) }).success).toBe(false);
    expect(JoinRoomCommand.parse({ code: 'k7m-2pq' }).code).toBe('K7M2PQ');
    expect(JoinRoomCommand.safeParse({ code: 'K7M2PO' }).success).toBe(false);
  });
});
