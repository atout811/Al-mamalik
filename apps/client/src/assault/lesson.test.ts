import { describe, expect, it } from 'vitest';
import { FIELD, obey, start, step } from './engine.ts';
import { LESSON, lessonStep } from './lesson.ts';

describe('the training battle', () => {
  it.each([5, 30, 50, 70, 95])('is won by whoever does what Sanad says, wherever he drops: %i', (x) => {
    const b = start(LESSON, 1);
    const asked = new Set<string>();
    while (b.won === null) {
      const { at, waits, text } = lessonStep(b, null);
      asked.add(text);
      if (waits && at === 'land')
        expect(obey(b, { do: 'drop', t: b.t, card: b.hand[0]?.id ?? -1, x, y: FIELD.drop.to })).toBe(true);
      else if (waits && typeof at === 'number') expect(obey(b, { do: 'skill', t: b.t, card: at })).toBe(true);
      step(b);
    }
    expect(b.won).toBe(true);
    // Three squads, the skill, the gate and the flag: nothing is skipped. And it is short.
    expect([...asked]).toHaveLength(6);
    expect(b.t).toBeLessThan(75_000);
  });
});
