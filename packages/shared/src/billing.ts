import { z } from 'zod';

export const billingCheckoutSchema = z.object({
  planCode: z.string().trim().min(1).max(40),
  cycle: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  coupon: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().uuid().optional(),
});
export const stripeTestCheckoutSchema = billingCheckoutSchema.extend({ idempotencyKey: z.string().uuid() });
export const planGrantSchema = z
  .object({
    planCode: z.string().trim().min(1).max(40),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    reason: z.string().trim().min(3).max(1000),
    idempotencyKey: z.string().uuid(),
  })
  .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt), { message: 'End must follow start', path: ['endsAt'] });
export const revokePlanGrantSchema = z.object({ reason: z.string().trim().min(3).max(1000), revision: z.number().int().positive() });
export type BillingCheckoutInput = z.infer<typeof billingCheckoutSchema>;
export type PlanGrantInput = z.infer<typeof planGrantSchema>;

/** Amounts are integer paise; an adjustment records a separately completed, referenced action. */
export const billingCreditReviewSchema = z
  .object({
    action: z.enum(['KEEP', 'ADJUSTMENT']),
    amount: z.number().int().nonnegative().safe(),
    reference: z.string().trim().max(200).default(''),
    reason: z.string().trim().min(3).max(1000),
    revision: z.number().int().positive(),
    idempotencyKey: z.string().uuid(),
  })
  .refine((v) => (v.action === 'KEEP' ? v.amount === 0 : v.amount > 0 && v.reference.length >= 3), {
    message: 'An adjustment requires a positive amount and completed-action reference',
  });
export type BillingCreditReviewInput = z.infer<typeof billingCreditReviewSchema>;
export type BillingCreditEntry = BillingCreditReviewInput & { actorId: string; at: string };
export type BillingCredit = { initial: number; remaining: number; revision: number; entries: BillingCreditEntry[] };

/** Countdown display uses an observed server clock; authorization always stays on the API. */
export function billingDaysRemaining(expiry: string | null | undefined, now: number): number | null {
  const end = expiry ? Date.parse(expiry) : NaN;
  return Number.isFinite(end) && Number.isFinite(now) ? Math.max(0, Math.ceil((end - now) / 86400000)) : null;
}
