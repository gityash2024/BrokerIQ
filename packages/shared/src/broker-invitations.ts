import { z } from 'zod';

export const brokerFirmInviteInputSchema = z
  .object({
    idempotencyKey: z.string().uuid().optional(),
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional().or(z.literal('')),
    note: z.string().trim().max(200).nullable().optional(),
    maxUses: z.number().int().min(1).max(10_000).default(1),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();
export const brokerFirmInviteUpdateSchema = brokerFirmInviteInputSchema
  .omit({ email: true, idempotencyKey: true })
  .partial()
  .extend({
    maxUses: z.number().int().min(1).max(10_000).optional(),
    isActive: z.boolean().optional(),
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
export const adminBrokerFirmInviteInputSchema = brokerFirmInviteInputSchema.extend({
  code: z.string().trim().max(40).optional(),
  grantPlanCode: z.string().trim().max(40).nullable().optional(),
  grantMonths: z.number().int().min(0).max(60).optional(),
  grantDays: z.number().int().min(1).max(1825).nullable().optional(),
  isActive: z.boolean().default(true),
});
export const adminBrokerFirmInviteUpdateSchema = adminBrokerFirmInviteInputSchema.partial().extend({
  maxUses: z.number().int().min(1).max(10_000).optional(),
  isActive: z.boolean().optional(),
  expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export const brokerFirmInviteSendSchema = z.object({ idempotencyKey: z.string().uuid() }).strict();
export const brokerFirmInviteDeliveryReviewSchema = z
  .object({ deliveryId: z.string().min(1).max(100), outcome: z.enum(['ACCEPTED', 'FAILED']), reason: z.string().trim().min(10).max(500) })
  .strict();
export type BrokerFirmInviteInput = z.infer<typeof brokerFirmInviteInputSchema>;
export type BrokerFirmInviteUpdate = z.infer<typeof brokerFirmInviteUpdateSchema>;
export type AdminBrokerFirmInviteInput = z.infer<typeof adminBrokerFirmInviteInputSchema>;
export type AdminBrokerFirmInviteUpdate = z.infer<typeof adminBrokerFirmInviteUpdateSchema>;
export type BrokerFirmInviteStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'EXHAUSTED';
export type BrokerFirmInviteDeliveryStatus = 'NOT_SENT' | 'SENDING' | 'ACCEPTED' | 'FAILED' | 'UNCERTAIN';
export interface BrokerFirmInvite {
  id: string;
  code: string;
  note: string | null;
  email: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  maxUses: number;
  uses: number;
  isActive: boolean;
  link: string;
  status: BrokerFirmInviteStatus;
  grant: { planCode: string | null; days: number | null; months: number };
  joined: { id: string; name: string; verification: string; createdAt: string }[];
  delivery: { id?: string | null; status: BrokerFirmInviteDeliveryStatus; requestedAt?: string | null; sentAt?: string | null; errorCode?: string | null };
  createdByOrg?: { name: string } | null;
  grantPlanCode?: string | null;
  grantMonths?: number;
  grantDays?: number | null;
  _count?: { orgs: number };
}
export interface BrokerFirmInviteList {
  items: BrokerFirmInvite[];
  summary: { active: number; joined: number; expired: number; revoked: number; exhausted: number };
  canManage: boolean;
}
