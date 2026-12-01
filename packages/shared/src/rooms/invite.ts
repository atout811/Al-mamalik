import { ROOM } from '../config/rooms.ts';

const VALID = new RegExp(`^[${ROOM.inviteAlphabet}]{${ROOM.inviteCodeLength}}$`);

/** What a player typed or pasted (any case, spaces, dashes, or a whole invite link) → the bare code. */
export function normalizeInviteCode(input: string): string {
  const fromLink = /[?&]join=([^&#\s]+)/i.exec(input)?.[1] ?? input;
  return fromLink.toUpperCase().replace(/[\s\-_.]/g, '');
}

export const isInviteCode = (code: string): boolean => VALID.test(code);

/** The code from `nextRandom()` values in [0, 1), one per character (the caller supplies the randomness). */
export function inviteCodeFrom(randoms: readonly number[]): string {
  if (randoms.length !== ROOM.inviteCodeLength) throw new RangeError('one random value per character');
  const a = ROOM.inviteAlphabet;
  return randoms.map((r) => a[Math.min(a.length - 1, Math.floor(r * a.length))]).join('');
}

/** The link friends open from WhatsApp: the app with `?join=CODE`, which opens straight into joining. */
export const inviteLink = (origin: string, code: string): string =>
  `${origin.replace(/\/+$/, '')}/?join=${code}`;
