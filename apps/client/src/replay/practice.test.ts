import { defenderLessons, rematchLines } from '@mamalik/shared';
import { describe, expect, it } from 'vitest';
import { defaultDefence, PRACTICE_ATTACKS, runAttack, SAMPLE_ATTACK } from './sample.ts';

describe('practice arena', () => {
  it('same attack + seed + layout = the same battle', () => {
    const a = SAMPLE_ATTACK;
    expect(runAttack(a, defaultDefence(), 's').log).toEqual(runAttack(a, defaultDefence(), 's').log);
  });

  it('every made-up army runs and yields lessons', () => {
    for (const a of PRACTICE_ATTACKS) {
      const log = runAttack(a, defaultDefence(), 's').log;
      expect(defenderLessons(log).length).toBeGreaterThan(0);
    }
  });

  it('rematching against an emptied layout shows a weaker defence', () => {
    const a = SAMPLE_ATTACK;
    const before = runAttack(a, defaultDefence(), 's').log;
    const empty = { ...defaultDefence(), pieces: [] };
    const after = runAttack(a, empty, 's').log;
    expect(rematchLines(before, after)).toHaveLength(3);
  });
});
