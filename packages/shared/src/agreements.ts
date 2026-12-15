import { z } from 'zod';
import { STOCK_RESOURCES, type StockCost, type StockResource } from './config/economy.ts';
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
/** What one side loads on its caravan: any mix of resources, each with its own amount. */
const cargo = z
  .object({
    food: amount.optional(),
    wood: amount.optional(),
    stone: amount.optional(),
    iron: amount.optional(),
    gold: amount.optional(),
  } satisfies Record<StockResource, z.ZodOptional<typeof amount>>)
  .strict()
  .refine((load) => STOCK_RESOURCES.some((resource) => load[resource]), {
    message: 'A caravan needs at least one resource',
  })
  // JSON has no undefined, so every key present carries an amount.
  .transform((load) => load as StockCost);
const purpose = z.enum(['trade', 'defensive', 'offensive', 'all']);
export type PassagePurpose = Exclude<z.infer<typeof purpose>, 'all'>;

/** Trades saved or sent before mixed cargo carried one resource per side; read them as today's shape. */
function upgradeTrade(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('resource' in value)) return value;
  const { resource, amount, wantResource, wantAmount, ...rest } = value as Record<string, unknown>;
  const wants = wantResource !== undefined || wantAmount !== undefined;
  return {
    ...rest,
    send: { [String(resource)]: amount },
    ...(wants ? { want: { [String(wantResource)]: wantAmount } } : {}),
  };
}

export const AgreementTerms = z.preprocess(
  upgradeTrade,
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('trade'),
      send: cargo,
      want: cargo.optional(),
      intervalHours: hours,
      installments: z.number().int().min(1).max(AGREEMENTS.maxInstallments),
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
  ]),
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
