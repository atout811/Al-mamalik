import { describe, expect, it } from 'vitest';
import { BEAST } from '@mamalik/shared';
import { LESSON_TEXT, LessonCourse, lessonFight } from './lessonCourse.ts';

describe('LessonCourse', () => {
  const begin = () => {
    const fight = lessonFight();
    const course = new LessonCourse(fight);
    const go = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        fight.step();
        course.follow();
      }
    };
    return { fight, course, go };
  };
  const toDodge = () => {
    const made = begin();
    const { fight, course, go } = made;
    fight.order(0, { kind: 'move', x: 60, y: 420 });
    go(30);
    fight.order(1, { kind: 'attack', side: 'front' });
    go(40);
    fight.order(0, { kind: 'skill' });
    go(2);
    fight.order(2, { kind: 'skill', at: course.mark ?? { x: 0, y: 0 } });
    go(2);
    return made;
  };

  it('waits for the order it asked for', () => {
    const { course, go } = begin();
    go(60);
    expect(course.step).toBe('move');
  });

  it('goes through every order to the blow', () => {
    expect(toDodge().course.step).toBe('dodge');
  });

  it('asks again when the squad stayed, and ends when it was led away', () => {
    const { fight, course, go } = toDodge();
    go(18 + BEAST.lesson.windup + 10);
    expect(course.again).toBe(true);
    go(30);
    expect(fight.log.beast.acts).toHaveLength(2);
    fight.order(2, { kind: 'move', x: 340, y: 480 });
    go(BEAST.lesson.windup + 10);
    expect(course.step).toBe('end');
  });

  it('does not give away how she is beaten', () => {
    const all = Object.values(LESSON_TEXT).join(' ');
    for (const word of ['ديل', 'بطن', 'رماح', 'يتغرز']) expect(all).not.toContain(word);
  });
});
