import { describe, expect, it } from 'vitest';
import { caravanRaided, merchantQuote } from './politics.ts';

describe('trade rules', () => {
  it('rolls repeatable raid outcomes for hostile territory and leaves a safe route alone', () => {
    expect(caravanRaided('shipment', [])).toBe(false);
    expect(caravanRaided('shipment', ['kingdom-0'])).toBe(false);
    expect(caravanRaided('shipment', ['kingdom-0', 'kingdom-3'])).toBe(true);
    expect(caravanRaided('shipment', ['kingdom-3', 'kingdom-0'])).toBe(true);
  });

  it('deducts the merchant fee from the payout for all lots', () => {
    expect(merchantQuote('wood', 'gold', 3)).toEqual({
      give: { resource: 'wood', amount: 300 },
      receive: { resource: 'gold', amount: 60 },
      fee: 15,
    });
  });
});
