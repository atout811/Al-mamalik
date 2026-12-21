import { createHash } from 'node:crypto';
import { beforeEach } from 'vitest';
import { setBattleSeedSource } from '../services/battles.ts';

/**
 * A live battle draws a fresh secret seed, so a test that fights would win on one run and lose on the next.
 * Every test gets the same list of seeds instead, in the shape of the real ones. A test may still set its own.
 */
beforeEach(() => {
  let n = 0;
  setBattleSeedSource(() => createHash('md5').update(`test-battle-${n++}`).digest('hex'));
});
