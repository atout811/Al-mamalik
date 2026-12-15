import { expect, it } from 'vitest';
import { AgreementTerms } from './agreements.ts';

const trade = { kind: 'trade', intervalHours: 24, installments: 1 } as const;
const ok = (terms: unknown) => AgreementTerms.safeParse(terms).success;

it('takes any mix of resources with separate amounts', () => {
  const terms = { ...trade, send: { food: 300, wood: 150, iron: 40 }, want: { gold: 20, stone: 5 } };
  expect(AgreementTerms.parse(terms)).toEqual(terms);
});

it('rejects empty loads, bad amounts and unknown resources', () => {
  expect(ok({ ...trade, send: {} })).toBe(false);
  expect(ok({ ...trade, send: { food: 1 }, want: {} })).toBe(false);
  for (const food of [0, -5, 1.5, 100_001]) expect(ok({ ...trade, send: { food, wood: 1 } })).toBe(false);
  expect(ok({ ...trade, send: { food: 1, silver: 1 } })).toBe(false);
});

it('reads the old one-resource shape', () => {
  expect(AgreementTerms.parse({ ...trade, resource: 'food', amount: 5 })).toEqual({
    ...trade,
    send: { food: 5 },
  });
  expect(
    AgreementTerms.parse({ ...trade, resource: 'food', amount: 5, wantResource: 'wood', wantAmount: 7 }),
  ).toEqual({ ...trade, send: { food: 5 }, want: { wood: 7 } });
  expect(ok({ ...trade, resource: 'food', amount: 5, wantResource: 'wood' })).toBe(false);
});
