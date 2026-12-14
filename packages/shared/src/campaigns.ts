import { z } from 'zod';
const goal = z.enum(['raid', 'occupy']);
export const ProposeCampaignCommand = z.strictObject({
  allyId: z.string().uuid(),
  ownTargetRegionId: z.string().uuid(),
  allyTargetRegionId: z.string().uuid(),
  ownRole: goal,
  allyRole: goal,
});
export type ProposeCampaignCommand = z.infer<typeof ProposeCampaignCommand>;
export const RespondCampaignCommand = z.strictObject({ action: z.enum(['accept', 'decline', 'withdraw']) });
export type RespondCampaignCommand = z.infer<typeof RespondCampaignCommand>;
export interface CampaignView extends Omit<ProposeCampaignCommand, 'allyId'> {
  id: string;
  proposerId: string;
  recipientId: string;
  clashAt: number;
  status: 'proposed' | 'active' | 'declined' | 'withdrawn' | 'completed';
  proposerArmyId: string | null;
  recipientArmyId: string | null;
}
