import { expect, it } from 'vitest';
import { message } from './words.ts';

it('puts the fight and the answers in one message', () => {
  const text = message(
    {
      picked: ['sanad', 'barq'],
      won: true,
      night: false,
      end: 'رجع معايا جيش',
      caught: 3,
      blows: 6,
      early: 1,
      late: 2,
      tries: 2,
      turns: 7,
    },
    [['المعركة', 'ممتعة']],
  );
  expect(text.split('\n')).toEqual([
    'تجربة العقرب: كسبت (المحاولة ٢)',
    'فرقي: سند، برق',
    'الأدوار: ٧',
    'رجع معايا جيش',
    'صدّات مظبوطة: ٣ من ٦',
    'فاتتني: ١ بدري، ٢ متأخر',
    'المعركة: ممتعة',
  ]);
});
