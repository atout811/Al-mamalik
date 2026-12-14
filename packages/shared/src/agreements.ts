import { z } from 'zod';
import { STOCK_RESOURCES } from './config/economy.ts';
import { ALL_SIM_UNITS } from './config/battleSim.ts';
import { AID } from './config/aid.ts';

export const AGREEMENTS = {
  maxAmount: 100_000,
  maxHours: 24 * 21,
  maxInstallments: 21,
  maxClashes: 21,
  offerHours: 12,
  caravanSpeedFactor: 1,
} as const;

const amount = z.number().int().positive().max(AGREEMENTS.maxAmount);
const price = z.number().int().nonnegative().max(AGREEMENTS.maxAmount);
const hours = z.number().int().positive().max(AGREEMENTS.maxHours);
const id = z.string().uuid();
const resource = z.enum(STOCK_RESOURCES);
const purpose = z.enum(['trade', 'defensive', 'offensive', 'all']);
export type PassagePurpose = Exclude<z.infer<typeof purpose>, 'all'>;

export const AgreementTerms = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('trade'),
      resource,
      amount,
      intervalHours: hours,
      installments: z.number().int().min(1).max(AGREEMENTS.maxInstallments),
      wantResource: resource.optional(),
      wantAmount: amount.optional(),
    }),
    z.object({
      kind: z.literal('protection'),
      regionId: id,
      unit: z.enum(ALL_SIM_UNITS),
      count: z.number().int().min(1).max(AID.maxTroops),
      clashAt: z.number().int().nonnegative().max(8_640_000_000_000_000),
      clashes: z.number().int().min(1).max(AGREEMENTS.maxClashes).optional(),
      price,
    }),
    z.object({ kind: z.literal('passage'), purpose, hours, price }),
  ])
  .refine(
    (terms) =>
      terms.kind !== 'trade' || (terms.wantResource === undefined) === (terms.wantAmount === undefined),
    { message: 'An exchange requires both a requested resource and amount' },
  );
export type AgreementTerms = z.infer<typeof AgreementTerms>;

export const ProposeAgreementCommand = z.object({ otherKingdomId: id, terms: AgreementTerms });
export type ProposeAgreementCommand = z.infer<typeof ProposeAgreementCommand>;
const revision = z.number().int().nonnegative();
export const RespondAgreementCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), revision }),
  z.object({ action: z.literal('decline'), revision }),
  z.object({ action: z.literal('counter'), revision, terms: AgreementTerms }),
]);
export type RespondAgreementCommand = z.infer<typeof RespondAgreementCommand>;

export interface AgreementShipment {
  id: string;
  status: 'traveling' | 'delivered' | 'intercepted' | 'missed';
  arrivesAt: number | null;
}

export interface AgreementView {
  id: string;
  proposerId: string;
  recipientId: string;
  awaitingId: string;
  revision: number;
  terms: AgreementTerms;
  status: 'offered' | 'active' | 'declined' | 'expired' | 'fulfilled' | 'refunded' | 'partial';
  expiresAt: number;
  endsAt: number | null;
  shipments: AgreementShipment[];
}
