import { createRng } from './random.ts';
import { DIPLOMACY, MERCHANT, type MERCHANT_INPUTS, type MERCHANT_OUTPUTS } from './config/politics.ts';
import type { ResourceId } from './config/resources.ts';

export interface Cargo {
  resource: ResourceId;
  amount: number;
}

export interface CaravanView {
  id: string;
  senderId: string;
  recipientId: string;
  offerId: string | null;
  cargo: Cargo;
  delivered: number | null;
  path: string[];
  arrivesAt: number;
  status: 'travelling' | 'delivered' | 'raided';
}

export interface TreatyView {
  id: string;
  proposerId: string;
  recipientId: string;
  durationHours: number;
  status: 'pending' | 'active' | 'rejected' | 'broken' | 'ended';
  offerExpiresAt: number;
  endsAt: number | null;
  noticeBy: string | null;
  brokenBy: string | null;
  feeGold: number;
  /** Kingdom that already asked to renew an active pact (the other side answers with a renew of its own). */
  renewalBy: string | null;
}

export interface TradeView {
  id: string;
  makerId: string;
  takerId: string | null;
  give: Cargo;
  want: Cargo;
  status: 'open' | 'accepted' | 'cancelled';
}

export interface PoliticsView {
  serverNow: number;
  kingdoms: { id: string; name: string; oathbreakerUntil: number | null; satisfaction: number }[];
  treaties: TreatyView[];
  offers: TradeView[];
  caravans: CaravanView[];
}

export function merchantQuote(
  sell: (typeof MERCHANT_INPUTS)[number],
  buy: (typeof MERCHANT_OUTPUTS)[number],
  lots: number,
): { give: Cargo; receive: Cargo; fee: number } {
  const gross = Math.floor(
    (lots * MERCHANT.unitsPerLot * MERCHANT.tradeValueUnits[buy]) / MERCHANT.tradeValueUnits[sell],
  );
  const fee = Math.ceil((gross * MERCHANT.feePct) / 100);
  return {
    give: { resource: sell, amount: lots * MERCHANT.unitsPerLot },
    receive: { resource: buy, amount: gross - fee },
    fee,
  };
}

export function pactFee(oathbreaker: boolean): number {
  return DIPLOMACY.pactGold * (oathbreaker ? DIPLOMACY.betrayalCostMultiplier : 1);
}

export function satisfaction(oathbreaker: boolean): number {
  return 100 - (oathbreaker ? DIPLOMACY.satisfactionLoss : 0);
}

/** Roll once for each distinct hostile kingdom whose territory the caravan crosses. */
export function caravanRaided(caravanId: string, hostileKingdoms: readonly string[]): boolean {
  return hostileKingdoms.some(
    (kingdomId) => createRng(`caravan:${caravanId}:${kingdomId}`).next() < DIPLOMACY.raidChance,
  );
}
