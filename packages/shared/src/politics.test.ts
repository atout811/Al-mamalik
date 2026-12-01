import { describe, expect, it } from 'vitest';
import { caravanRaided } from './politics.ts';

describe('trade rules', () => {
  it('rolls repeatable raid outcomes for hostile territory and leaves a safe route alone', () => {
    expect(caravanRaided('shipment', [])).toBe(false);
    expect(caravanRaided('shipment', ['kingdom-0'])).toBe(false);
    expect(caravanRaided('shipment', ['kingdom-0', 'kingdom-3'])).toBe(true);
    expect(caravanRaided('shipment', ['kingdom-3', 'kingdom-0'])).toBe(true);
  });
});
