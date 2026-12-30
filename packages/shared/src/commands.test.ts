import { describe, expect, it } from 'vitest';
import { UpdateProfileCommand } from './commands.ts';

describe('UpdateProfileCommand', () => {
  it('requires a non-empty display name', () => {
    expect(UpdateProfileCommand.safeParse({ displayName: '   ' }).success).toBe(false);
    expect(UpdateProfileCommand.parse({ displayName: 'هشام' })).toEqual({ displayName: 'هشام' });
  });
});
