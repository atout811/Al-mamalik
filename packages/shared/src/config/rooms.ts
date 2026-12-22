/** Rooms: a friend group's home for seasons (GDD §2). See docs/decisions.md (2026-12-01, step 2). */
export const ROOM = {
  nameMin: 1,
  nameMax: 40,
  /** One kingdom colour per member: the client has 20 player colours, and a season takes 3–20 (GDD §2). */
  maxMembers: 20,
  /** The owner can start a season once this many members are in the lobby (GDD §2: 3–20). */
  minPlayersToStart: 3,
  inviteCodeLength: 6,
  /** No 0/O/1/I/L, so a code read aloud or typed on a phone can't be mistaken. Matches the DB check. */
  inviteAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  /** v2 seasons last 21 days whatever the player count (GDD §2). */
  seasonDays: 21,
} as const;
