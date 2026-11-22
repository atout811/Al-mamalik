import { expect, it } from 'vitest';
import { attackLabel, attackLossText, defendersText } from './quickAttack.ts';

it('names the chosen goal and count with Western digits', () => {
  expect(attackLabel('capture', 30)).toBe('احتل بـ30 جندي');
  expect(attackLabel('capture', 50, { capital: true })).toBe('اخضع بـ50 جندي');
  expect(attackLabel('capture', 50, { capital: true, occupied: true })).toBe('حرّر بـ50 جندي');
  expect(attackLabel('plunder', 15)).toBe('انهب بـ15 جندي');
  expect(attackLabel('burn', 12)).toBe('احرق بـ12 جندي');
  expect(attackLabel('siege', 40)).toBe('حاصر بـ40 جندي');
});

it('labels neither a certain retreat nor a pact break as a normal order', () => {
  expect(attackLabel('plunder', 15, { certainLoss: true })).toBe('هاجم برضه');
  expect(attackLabel('capture', 15, { breakPact: true })).toBe('انقض العهد وهاجم');
  expect(attackLossText(0, { min: 9, max: 11 })).toMatch(/^هتخسر لحد ما ينسحبوا/);
  expect(attackLossText(0.5, { min: 9, max: 11 })).toBe('هتخسر حوالي 9–11 جندي');
  expect(attackLossText(null)).toBeNull();
  expect(defendersText(null, 0)).toBe('عدد الحامية مجهول');
});
