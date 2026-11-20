import { describe, expect, it } from 'vitest';
import { JoinSeasonCommand, UpdateProfileCommand } from './commands.ts';

describe('JoinSeasonCommand', () => {
  it('accepts Arabic names and tidies whitespace', () => {
    expect(JoinSeasonCommand.parse({ kingdomName: '  مملكة   الشمال ' })).toEqual({
      kingdomName: 'مملكة الشمال',
    });
  });

  it('rejects names that are too short or too long after trimming', () => {
    expect(JoinSeasonCommand.safeParse({ kingdomName: '   x  ' }).success).toBe(false);
    expect(JoinSeasonCommand.safeParse({ kingdomName: 'ا'.repeat(25) }).success).toBe(false);
  });

  it('rejects missing or non-string names', () => {
    expect(JoinSeasonCommand.safeParse({}).success).toBe(false);
    expect(JoinSeasonCommand.safeParse({ kingdomName: 42 }).success).toBe(false);
  });
});

describe('UpdateProfileCommand', () => {
  it('requires a non-empty display name', () => {
    expect(UpdateProfileCommand.safeParse({ displayName: '   ' }).success).toBe(false);
    expect(UpdateProfileCommand.parse({ displayName: 'هشام' })).toEqual({ displayName: 'هشام' });
  });
});
