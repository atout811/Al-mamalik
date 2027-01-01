import { expect, it } from 'vitest';
import { backText, endLines, goods, holdsText } from './words.ts';

it('tells a prize in one line', () => {
  expect(goods({ iron: 500 })).toBe('٥٠٠ حديد');
  expect(holdsText({ food: 342, wood: 342, stone: 342, iron: 342, gold: 342 })).toBe('٣٤٢ من كل مورد');
  expect(holdsText({ food: 271, wood: 271, stone: 267, iron: 342, gold: 342 })).toBe(
    'فيه ١٤٩٣ من موارد مختلفة',
  );
  expect(holdsText({ iron: 10, gold: 20 })).toBe(goods({ iron: 10, gold: 20 }));
});

it('says who died on the way only when somebody did', () => {
  expect(backText({ find: 'plain', died: 0 })).toBe('البعثة رجعت');
  expect(backText({ find: 'treasure', died: 9 })).toBe('البعثة رجعت بكنز، ومات ٩');
});

it('a lost fight still tells what it paid, or that it paid nothing', () => {
  expect(endLines({ won: false, paid: { iron: 150 }, chests: 0 }, 20)[1]).toContain('١٥٠ حديد');
  expect(endLines({ won: false, paid: {}, chests: 0 }, 3)[1]).toBe('المرة دي من غير غنيمة');
});
